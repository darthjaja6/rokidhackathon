package com.rokid.bounty

import android.annotation.SuppressLint
import android.graphics.ImageFormat
import android.os.SystemClock
import android.util.Log
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import java.util.concurrent.atomic.AtomicBoolean

class QrAnalyzer(
    private val composer: ArOverlayComposer,
    private val shouldScanQr: () -> Boolean,
    private val shouldStreamArDebug: () -> Boolean,
    private val onPairedPayload: (PairingPayload) -> Unit,
    private val onArDebugJpeg: (ByteArray) -> Unit,
) : ImageAnalysis.Analyzer {

    companion object {
        private const val TAG = "RokidBounty"
        private const val TELEPHOTO_CROP_RATIO = 0.45f
    }

    private val locked = AtomicBoolean(false)
    private val scanInFlight = AtomicBoolean(false)
    private val scanner = BarcodeScanning.getClient(
        BarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .build()
    )

    private var centerNv21Buffer = ByteArray(0)
    private var centerChromaInitializedLen = 0
    private var scanPassCounter = 0

    @Volatile
    private var lastDebugMs = 0L

    fun reset() {
        locked.set(false)
        lastDebugMs = 0L
    }

    fun close() {
        scanner.close()
    }

    @SuppressLint("UnsafeOptInUsageError")
    override fun analyze(image: ImageProxy) {
        var imageClosedOrTransferred = false
        try {
            val nowMs = SystemClock.elapsedRealtime()
            if (shouldStreamArDebug() && (nowMs - lastDebugMs >= 165L)) {
                val (outW, outH) = composer.prepareFrameBuffer(image)
                val arJpeg = composer.encodeArOverlayJpeg(outW, outH, quality = 76)
                if (arJpeg != null) {
                    lastDebugMs = nowMs
                    onArDebugJpeg(arJpeg)
                }
            }

            if (!shouldScanQr() || locked.get()) return
            val mediaImage = image.image ?: return
            if (!scanInFlight.compareAndSet(false, true)) return

            var scanSubmitted = false
            try {
                scanPassCounter += 1
                val rotDeg = image.imageInfo.rotationDegrees
                val useCenterTelephotoCrop = (scanPassCounter % 2 == 0) &&
                    image.width >= 1600 &&
                    image.height >= 1200

                if (useCenterTelephotoCrop) {
                    val cropInput = buildCenterCropInputImage(image, rotDeg)
                    image.close()
                    imageClosedOrTransferred = true
                    scanner.process(cropInput)
                        .addOnSuccessListener { barcodes -> handleDetectedBarcodes(barcodes) }
                        .addOnFailureListener { err -> Log.w(TAG, "Center QR scan error: ${err.message}") }
                        .addOnCompleteListener { scanInFlight.set(false) }
                    scanSubmitted = true
                } else {
                    val fullInput = InputImage.fromMediaImage(mediaImage, rotDeg)
                    scanner.process(fullInput)
                        .addOnSuccessListener { barcodes -> handleDetectedBarcodes(barcodes) }
                        .addOnFailureListener { err -> Log.w(TAG, "Full QR scan error: ${err.message}") }
                        .addOnCompleteListener {
                            scanInFlight.set(false)
                            image.close()
                        }
                    scanSubmitted = true
                    imageClosedOrTransferred = true
                }
            } finally {
                if (!scanSubmitted) {
                    scanInFlight.set(false)
                }
            }
        } finally {
            if (!imageClosedOrTransferred) {
                image.close()
            }
        }
    }

    private fun buildCenterCropInputImage(image: ImageProxy, rotDeg: Int): InputImage {
        val srcW = image.width
        val srcH = image.height
        val cropW = ((srcW * TELEPHOTO_CROP_RATIO).toInt() and 1.inv()).coerceAtLeast(640)
        val cropH = ((srcH * TELEPHOTO_CROP_RATIO).toInt() and 1.inv()).coerceAtLeast(480)
        val left = ((srcW - cropW) / 2) and 1.inv()
        val top = ((srcH - cropH) / 2) and 1.inv()

        val lumaSize = cropW * cropH
        val totalNv21 = lumaSize + (lumaSize / 2)
        if (centerNv21Buffer.size != totalNv21) {
            centerNv21Buffer = ByteArray(totalNv21)
            centerChromaInitializedLen = 0
        }
        if (centerChromaInitializedLen != totalNv21) {
            centerNv21Buffer.fill(0x80.toByte(), lumaSize, totalNv21)
            centerChromaInitializedLen = totalNv21
        }

        val yPlane = image.planes[0]
        val rowStride = yPlane.rowStride
        val ySlice = yPlane.buffer.duplicate()
        for (row in 0 until cropH) {
            ySlice.position((top + row) * rowStride + left)
            ySlice.get(centerNv21Buffer, row * cropW, cropW)
        }

        return InputImage.fromByteArray(
            centerNv21Buffer,
            cropW,
            cropH,
            rotDeg,
            ImageFormat.NV21
        )
    }

    private fun handleDetectedBarcodes(barcodes: List<Barcode>) {
        for (barcode in barcodes) {
            val raw = barcode.rawValue ?: continue
            val payload = parsePayload(raw)
            if (payload != null && locked.compareAndSet(false, true)) {
                onPairedPayload(payload)
                return
            }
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
