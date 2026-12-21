package com.rokid.bounty

import android.graphics.Bitmap
import android.graphics.Canvas
import java.io.ByteArrayOutputStream

// The preview and the HUD travel independently. Only the camera pixels use JPEG.
class DemoFrameEncoder {
    companion object {
        const val PREVIEW_WIDTH = 900
        const val PREVIEW_HEIGHT = 1200
    }

    // Draw at the exact overlay size in the 1080 x 1440 export.
    private val hud by lazy { Bitmap.createBitmap(900, 1200, Bitmap.Config.ARGB_8888) }
    private val canvas by lazy { Canvas(hud) }

    // Called on the UI thread while the previous frame is no longer in flight.
    fun captureHud(view: BountyHudView) {
        val saved = canvas.save()
        canvas.scale(hud.width.toFloat() / view.width, hud.height.toFloat() / view.height)
        view.drawHud(canvas)
        canvas.restoreToCount(saved)
    }

    fun encodeHud(): ByteArray = encode(hud, Bitmap.CompressFormat.PNG, 100)

    fun encodePreview(frame: Bitmap): ByteArray {
        val preview = Bitmap.createScaledBitmap(frame, 540, 720, true)
        return try { encode(preview, Bitmap.CompressFormat.JPEG, 85) } finally { preview.recycle() }
    }

    private fun encode(bitmap: Bitmap, format: Bitmap.CompressFormat, quality: Int): ByteArray {
        val output = ByteArrayOutputStream(64 * 1024)
        check(bitmap.compress(format, quality, output)) { "Could not encode demo layer: $format" }
        return output.toByteArray()
    }
}
