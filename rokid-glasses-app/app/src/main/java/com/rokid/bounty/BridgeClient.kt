package com.rokid.bounty

import org.json.JSONObject
import java.io.BufferedOutputStream
import java.io.File
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.UUID
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class BridgeAuthException(message: String) : IllegalStateException(message)
class BridgeConflictException(message: String) : IllegalStateException(message)

object BridgeClient {

    fun discoverBridgeUrl(port: Int = 8787): String? {
        val probe = "ROKID_BOUNTY_DISCOVER".toByteArray(StandardCharsets.UTF_8)
        val targets = LinkedHashSet<InetAddress>()
        val ifaces = NetworkInterface.getNetworkInterfaces()
        while (ifaces != null && ifaces.hasMoreElements()) {
            val iface = ifaces.nextElement()
            if (!iface.isUp || iface.isLoopback) continue
            for (ia in iface.interfaceAddresses) {
                val bcast = ia.broadcast
                if (bcast != null) targets.add(bcast)
            }
        }
        targets.add(InetAddress.getByName("255.255.255.255"))

        DatagramSocket().use { socket ->
            socket.broadcast = true
            socket.soTimeout = 650
            var sentCount = 0
            var lastSendError: IOException? = null
            for (addr in targets) {
                try {
                    socket.send(DatagramPacket(probe, probe.size, addr, port))
                    sentCount += 1
                } catch (err: IOException) {
                    lastSendError = err
                }
            }
            if (sentCount == 0) {
                throw lastSendError ?: IOException("No broadcast network interface available")
            }
            val buf = ByteArray(256)
            val reply = DatagramPacket(buf, buf.size)
            try {
                socket.receive(reply)
            } catch (_: SocketTimeoutException) {
                return null
            }
            val url = String(reply.data, 0, reply.length, StandardCharsets.UTF_8).trim().trimEnd('/')
            return if (url.startsWith("http://") || url.startsWith("https://")) url else null
        }
    }

    private fun demoProof(key: String, message: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key.toByteArray(), "HmacSHA256"))
        return android.util.Base64.encodeToString(mac.doFinal(message.toByteArray()), android.util.Base64.NO_WRAP)
    }

    fun postDebugFrame(
        serverUrl: String,
        jpeg: ByteArray,
        hud: ByteArray,
        key: String,
    ) {
        val conn = (URL("$serverUrl/api/glasses/debug_frame").openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = false
            requestMethod = "POST"
            doOutput = true
            connectTimeout = 1500
            readTimeout = 2000
            setFixedLengthStreamingMode(jpeg.size + hud.size)
            setRequestProperty("Content-Type", "application/octet-stream")
            setRequestProperty("X-Camera-Bytes", jpeg.size.toString())
            setRequestProperty("X-Demo-Proof", demoProof(key, "preview|${jpeg.size}|${jpeg.size + hud.size}"))
        }
        try {
            conn.outputStream.use {
                it.write(jpeg)
                it.write(hud)
            }
            val code = conn.responseCode
            val text = readStream(conn, code)
            if (code !in 200..299) {
                throw IllegalStateException("Debug frame HTTP $code: $text")
            }
        } finally {
            conn.disconnect()
        }
    }

    data class DemoControl(val enabled: Boolean, val id: String)

    fun demoControl(serverUrl: String, active: DemoCapture?, key: String): DemoControl {
        // A LAN discovery reply or a task QR alone must not turn on the demo camera.
        val nonce = UUID.randomUUID().toString()
        val heartbeat = JSONObject().put("nonce", nonce)
        if (active != null) {
            heartbeat.put("id", active.id)
            heartbeat.put("frames", active.movie.frames)
        }
        val id = heartbeat.optString("id", "")
        val frames = heartbeat.optInt("frames", 0)
        heartbeat.put("proof", demoProof(key, "control|$nonce|$id|$frames"))
        val json = postJson("$serverUrl/api/glasses/demo_state", heartbeat)
        val control = DemoControl(json.getBoolean("enabled"), json.getString("id"))
        val proof = demoProof(key, "$nonce|$serverUrl|${control.enabled}|${control.id}")
        check(proof == json.getString("proof")) { "Unlinked demo host" }
        return control
    }

    fun sendDemoFile(serverUrl: String, id: String, startMs: Long, file: File, key: String) {
        val conn = (URL("$serverUrl/api/glasses/demo/" + file.name).openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = false
            requestMethod = "POST"
            doOutput = true
            connectTimeout = 5000
            readTimeout = 60000
            setRequestProperty("Content-Type", "application/octet-stream")
            setRequestProperty("X-Demo-Id", id)
            setRequestProperty("X-Demo-Proof", demoProof(key, "file|$id|$startMs|${file.name}|${file.length()}"))
            setRequestProperty("X-Start-Ms", startMs.toString())
            setFixedLengthStreamingMode(file.length())
        }
        try {
            conn.outputStream.buffered(128 * 1024).use { out ->
                file.inputStream().use { it.copyTo(out, 128 * 1024) }
            }
            val code = conn.responseCode
            val text = readStream(conn, code)
            check(code in 200..299) { "Demo upload HTTP $code: $text" }
        } finally {
            conn.disconnect()
        }
    }

    fun pair(
        serverUrl: String,
        pairingToken: String,
        deviceId: String,
        batteryPct: Int,
    ): PollSnapshot {
        val body = JSONObject().apply {
            put("pairingToken", pairingToken)
            put("deviceId", deviceId)
            put("batteryPct", batteryPct)
        }
        val resp = postJson("$serverUrl/api/glasses/pair", body)
        return parseSnapshot(resp)
    }

    fun unpair(serverUrl: String, pairingToken: String) {
        val body = JSONObject().apply {
            put("pairingToken", pairingToken)
        }
        postJson("$serverUrl/api/glasses/unpair", body)
    }

    fun poll(
        serverUrl: String,
        pairingToken: String,
        deviceId: String,
        batteryPct: Int,
        recordingActive: Boolean,
    ): PollSnapshot {
        val recFlag = if (recordingActive) 1 else 0
        val url =
            "$serverUrl/api/glasses/poll?token=${encode(pairingToken)}&device=${encode(deviceId)}&battery=$batteryPct&rec=$recFlag"
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 3500
            readTimeout = 5000
        }
        try {
            val code = conn.responseCode
            val text = readStream(conn, code)
            if (code == 403) {
                throw BridgeAuthException("Pairing token rejected (HTTP 403)")
            }
            if (code !in 200..299) {
                throw IllegalStateException("Poll HTTP $code: $text")
            }
            return parseSnapshot(JSONObject(text))
        } finally {
            conn.disconnect()
        }
    }

    fun reportRecordingState(
        serverUrl: String,
        pairingToken: String,
        recording: Boolean,
        taskId: String,
        elapsedSec: Int,
    ) {
        val body = JSONObject().apply {
            put("pairingToken", pairingToken)
            put("recording", recording)
            put("taskId", taskId)
            put("elapsedSec", elapsedSec)
        }
        postJson("$serverUrl/api/glasses/recording_state", body)
    }

    fun uploadRecording(
        serverUrl: String,
        pairingToken: String,
        taskId: String,
        durationMs: Long,
        videoFile: File,
        imuFile: File,
    ): Receipt? {
        val boundary = "----RokidBountyBoundary${System.currentTimeMillis()}"
        val conn = (URL("$serverUrl/api/glasses/upload").openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = false
            requestMethod = "POST"
            doOutput = true
            connectTimeout = 5000
            readTimeout = 30000
            setChunkedStreamingMode(64 * 1024)
            setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
        }
        try {
            BufferedOutputStream(conn.outputStream, 64 * 1024).use { out ->
                writeField(out, boundary, "pairingToken", pairingToken)
                writeField(out, boundary, "taskId", taskId)
                writeField(out, boundary, "durationMs", durationMs.toString())
                writeFilePart(out, boundary, "video", videoFile.name, "video/mp4", videoFile)
                writeFilePart(out, boundary, "imu", imuFile.name, "application/x-ndjson", imuFile)
                out.write("--$boundary--\r\n".toByteArray(StandardCharsets.UTF_8))
                out.flush()
            }
            val code = conn.responseCode
            val text = readStream(conn, code)
            if (code == 403) {
                throw BridgeAuthException("Pairing token rejected (HTTP 403)")
            }
            if (code !in 200..299) {
                throw IllegalStateException("Upload HTTP $code: $text")
            }
            val json = JSONObject(text)
            return parseVerdict(json.getJSONObject("verdict"))
        } finally {
            conn.disconnect()
        }
    }

    private fun postJson(url: String, payload: JSONObject): JSONObject {
        val bytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = false
            requestMethod = "POST"
            doOutput = true
            connectTimeout = 4000
            readTimeout = 6000
            setFixedLengthStreamingMode(bytes.size)
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
        }
        try {
            conn.outputStream.use { it.write(bytes) }
            val code = conn.responseCode
            val text = readStream(conn, code)
            if (code == 403) {
                throw BridgeAuthException("Pairing token rejected (HTTP 403)")
            }
            if (code == 409) {
                throw BridgeConflictException("Claim conflict (HTTP 409): $text")
            }
            if (code !in 200..299) {
                throw IllegalStateException("HTTP $code: $text")
            }
            return JSONObject(text)
        } finally {
            conn.disconnect()
        }
    }

    private fun writeField(
        out: BufferedOutputStream,
        boundary: String,
        name: String,
        value: String,
    ) {
        val part = buildString {
            append("--").append(boundary).append("\r\n")
            append("Content-Disposition: form-data; name=\"").append(name).append("\"\r\n\r\n")
            append(value).append("\r\n")
        }
        out.write(part.toByteArray(StandardCharsets.UTF_8))
    }

    private fun writeFilePart(
        out: BufferedOutputStream,
        boundary: String,
        fieldName: String,
        fileName: String,
        mimeType: String,
        file: File,
    ) {
        val header = buildString {
            append("--").append(boundary).append("\r\n")
            append("Content-Disposition: form-data; name=\"").append(fieldName)
                .append("\"; filename=\"").append(fileName).append("\"\r\n")
            append("Content-Type: ").append(mimeType).append("\r\n\r\n")
        }
        out.write(header.toByteArray(StandardCharsets.UTF_8))
        file.inputStream().use { input ->
            input.copyTo(out, 32 * 1024)
        }
        out.write("\r\n".toByteArray(StandardCharsets.UTF_8))
    }

    private fun readStream(conn: HttpURLConnection, code: Int): String {
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        return stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() } ?: ""
    }

    private fun encode(s: String): String = java.net.URLEncoder.encode(s, "UTF-8")

    private fun parseSnapshot(json: JSONObject): PollSnapshot {
        val paired = json.getBoolean("paired")
        val activeObj = if (json.isNull("activeTask")) null else json.getJSONObject("activeTask")
        return PollSnapshot(
            paired = paired,
            activeTask = activeObj?.let { task ->
                fun strings(key: String) = task.getJSONArray(key).let { array ->
                    List(array.length()) { array.getString(it) }
                }
                HudTask(
                    task.getString("id"), task.getString("title"), task.getString("environmentPhrase"),
                    strings("checklistItems"), strings("steps"),
                )
            },
        )
    }

    private fun parseVerdict(obj: JSONObject): Receipt? {
        if (!obj.getBoolean("passed")) return null
        val receipt = obj.getJSONObject("receipt")
        val tiers = receipt.getJSONArray("tiers")
        return Receipt(
            baseCents = receipt.getInt("baseCents"),
            bonusCents = receipt.getInt("bonusCents"),
            completed = receipt.getInt("completed"),
            tierIndex = receipt.getInt("tierIndex"),
            tiers = List(tiers.length()) { i ->
                val tier = tiers.getJSONObject(i)
                Tier(tier.getString("name"), tier.getInt("required"), tier.getInt("bonus"))
            },
        )
    }
}
