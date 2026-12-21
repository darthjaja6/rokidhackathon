package com.rokid.bounty

import android.graphics.Bitmap
import android.graphics.Matrix
import android.util.Log
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import java.util.concurrent.atomic.AtomicBoolean

// Leave room around the HUD guide for camera/eye offset. Enlarging just this
// region keeps small phone codes readable without feeding ML Kit the whole scene.
internal class QrRegion(width: Int, height: Int) {
    val side = minOf(width, height) * 4 / 5
    val pixels = side * 3 / 2

    fun crop(source: Bitmap): Bitmap {
        val scale = pixels.toFloat() / side
        return Bitmap.createBitmap(
            source, (source.width - side) / 2, (source.height - side) / 2,
            side, side, Matrix().apply { setScale(scale, scale) }, true
        )
    }
}

class QrAnalyzer(
    private val shouldScanQr: () -> Boolean,
    private val onTaskCode: (TaskCode) -> Unit,
) : ImageAnalysis.Analyzer {

    companion object {
        private const val TAG = "RokidBounty"
        private const val VIDEO_SAMPLE_NS = 150_000_000L
    }

    private val locked = AtomicBoolean(false)
    private val videoBusy = AtomicBoolean(false)
    private var lastSampleNs = 0L
    private val scanner = BarcodeScanning.getClient(
        BarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .build()
    )

    fun reset() {
        locked.set(false)
    }

    fun close() {
        scanner.close()
    }

    override fun analyze(image: ImageProxy) {
        if (!shouldScanQr() || locked.get()) {
            image.close()
            return
        }
        // KEEP_ONLY_LATEST delivers the next frame after ML Kit releases this one.
        scan(image.imageInfo.rotationDegrees, image::close) {
            val source = image.toBitmap()
            try {
                QrRegion(source.width, source.height).crop(source)
            } finally {
                source.recycle()
            }
        }
    }

    // Called on the video thread. Only read pixels when the scanner is ready.
    fun analyzeVideoFrame(timestampNs: Long, rotation: Int, snapshot: () -> Bitmap) {
        if (!shouldScanQr() || locked.get() || timestampNs - lastSampleNs < VIDEO_SAMPLE_NS) return
        if (!videoBusy.compareAndSet(false, true)) return
        lastSampleNs = timestampNs
        scan(rotation, { videoBusy.set(false) }, snapshot)
    }

    private fun scan(rotation: Int, release: () -> Unit, snapshot: () -> Bitmap) {
        var frame: Bitmap? = null
        fun finish() {
            frame?.recycle()
            release()
        }
        val task = try {
            val bitmap = snapshot()
            frame = bitmap
            scanner.process(InputImage.fromBitmap(bitmap, rotation))
        } catch (e: Exception) {
            finish()
            throw e
        }
        task.addOnSuccessListener(::handleDetectedBarcodes)
            .addOnFailureListener { Log.w(TAG, "QR scan error", it) }
            .addOnCompleteListener { finish() }
    }

    private fun handleDetectedBarcodes(barcodes: List<Barcode>) {
        for (barcode in barcodes) {
            val raw = barcode.rawValue?.trim() ?: continue
            val code = if (BuildConfig.DEBUG && raw == HudTask.orange.id.uppercase()) {
                TaskCode.Demo
            } else {
                parsePayload(raw) ?: continue
            }
            if (shouldScanQr() && locked.compareAndSet(false, true)) onTaskCode(code)
            return
        }
    }

    private fun parsePayload(raw: String): PairingPayload? {
        val trimmed = raw.trim()
        if (trimmed.startsWith("RB1/")) {
            val parts = trimmed.split('/')
            if (parts.size != 3) return null
            val addrHex = parts[1]
            val token = parts[2].trim()
            if (addrHex.length != 12 || token.isEmpty() || !addrHex.all { it in '0'..'9' || it in 'A'..'F' || it in 'a'..'f' }) {
                return null
            }
            val octets = IntArray(4)
            for (i in 0 until 4) {
                val v = addrHex.substring(i * 2, i * 2 + 2).toIntOrNull(16) ?: return null
                if (v !in 0..255) return null
                octets[i] = v
            }
            val port = addrHex.substring(8, 12).toIntOrNull(16) ?: return null
            if (port !in 1..65535) return null
            val ip = "${octets[0]}.${octets[1]}.${octets[2]}.${octets[3]}"
            return PairingPayload(
                serverUrl = "http://$ip:$port",
                pairingToken = token,
            )
        }
        if (trimmed.startsWith("RB2/")) {
            val body = trimmed.removePrefix("RB2/")
            val sep = body.lastIndexOf('/')
            if (sep <= 0 || sep >= body.lastIndex) return null
            val serverUrl = body.substring(0, sep).trim().trimEnd('/')
            val token = body.substring(sep + 1).trim()
            if (!serverUrl.startsWith("http://") && !serverUrl.startsWith("https://")) return null
            if (token.isEmpty()) return null
            return PairingPayload(
                serverUrl = serverUrl,
                pairingToken = token,
            )
        }
        return null
    }
}
