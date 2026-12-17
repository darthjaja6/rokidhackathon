package com.rokid.bounty

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.view.View
import androidx.camera.core.ImageProxy
import java.io.ByteArrayOutputStream

class ArOverlayComposer {

    companion object {
        const val HUD_W = 480
        const val HUD_H = 640
        private const val OUT_SHORT = 540
        private const val OUT_LONG = 720
    }

    private var uiHudBitmap: Bitmap? = null
    private var uiHudCanvas: Canvas? = null

    @Volatile
    private var latestHudPixels: IntArray? = null

    private var frameArgb = IntArray(0)

    fun updateHudSnapshotOnUiThread(rootView: View): Boolean {
        val vw = rootView.width
        val vh = rootView.height
        if (vw <= 0 || vh <= 0) return false

        var bmp = uiHudBitmap
        var canvas = uiHudCanvas
        if (bmp == null || canvas == null) {
            bmp = Bitmap.createBitmap(HUD_W, HUD_H, Bitmap.Config.ARGB_8888)
            canvas = Canvas(bmp)
            uiHudBitmap = bmp
            uiHudCanvas = canvas
        }

        bmp.eraseColor(Color.BLACK)
        val saveCount = canvas.save()
        canvas.scale(HUD_W.toFloat() / vw.toFloat(), HUD_H.toFloat() / vh.toFloat())
        rootView.draw(canvas)
        canvas.restoreToCount(saveCount)

        val snap = IntArray(HUD_W * HUD_H)
        bmp.getPixels(snap, 0, HUD_W, 0, 0, HUD_W, HUD_H)
        latestHudPixels = snap
        return true
    }

    fun hasHudSnapshot(): Boolean = latestHudPixels != null

    fun releaseUiResources() {
        uiHudCanvas = null
        uiHudBitmap?.recycle()
        uiHudBitmap = null
        latestHudPixels = null
    }

    fun prepareFrameBuffer(image: ImageProxy): Pair<Int, Int> {
        val srcW = image.width
        val srcH = image.height
        val rotDeg = image.imageInfo.rotationDegrees

        val yPlane = image.planes[0]
        val uPlane = image.planes[1]
        val vPlane = image.planes[2]

        val yRowStride = yPlane.rowStride
        val uRowStride = uPlane.rowStride
        val vRowStride = vPlane.rowStride
        val uPixStride = uPlane.pixelStride
        val vPixStride = vPlane.pixelStride

        val yBuf = yPlane.buffer
        val uBuf = uPlane.buffer
        val vBuf = vPlane.buffer

        val isQuarterTurn = rotDeg == 90 || rotDeg == 270
        val uprightW = if (isQuarterTurn) srcH else srcW
        val uprightH = if (isQuarterTurn) srcW else srcH
        val outW = if (uprightW <= uprightH) OUT_SHORT else OUT_LONG
        val outH = if (uprightW <= uprightH) OUT_LONG else OUT_SHORT
        val total = outW * outH
        if (frameArgb.size != total) {
            frameArgb = IntArray(total)
        }

        for (oy in 0 until outH) {
            for (ox in 0 until outW) {
                val sx: Int
                val sy: Int
                when (rotDeg) {
                    90 -> {
                        sx = oy * srcW / outH
                        sy = (outW - 1 - ox) * srcH / outW
                    }
                    180 -> {
                        sx = (outW - 1 - ox) * srcW / outW
                        sy = (outH - 1 - oy) * srcH / outH
                    }
                    270 -> {
                        sx = (outH - 1 - oy) * srcW / outH
                        sy = ox * srcH / outW
                    }
                    else -> {
                        sx = ox * srcW / outW
                        sy = oy * srcH / outH
                    }
                }

                val yIdx = sy * yRowStride + sx
                val uvRow = sy shr 1
                val uvCol = sx shr 1
                val uIdx = uvRow * uRowStride + uvCol * uPixStride
                val vIdx = uvRow * vRowStride + uvCol * vPixStride

                val yVal = yBuf.get(yIdx).toInt() and 0xFF
                val uVal = (uBuf.get(uIdx).toInt() and 0xFF) - 128
                val vVal = (vBuf.get(vIdx).toInt() and 0xFF) - 128

                val y1192 = 1192 * (yVal - 16).coerceAtLeast(0)
                val r = ((y1192 + 1634 * vVal) shr 10).coerceIn(0, 255)
                val g = ((y1192 - 833 * vVal - 400 * uVal) shr 10).coerceIn(0, 255)
                val b = ((y1192 + 2066 * uVal) shr 10).coerceIn(0, 255)

                frameArgb[oy * outW + ox] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
            }
        }
        return outW to outH
    }

    fun encodeArOverlayJpeg(outW: Int, outH: Int, quality: Int = 76): ByteArray? {
        val hud = latestHudPixels ?: return null
        val out = frameArgb.copyOf()

        val maxBoxW = (outW * 84) / 100
        val maxBoxH = (outH * 84) / 100
        val boxW: Int
        val boxH: Int
        if (maxBoxW * HUD_H <= maxBoxH * HUD_W) {
            boxW = maxBoxW
            boxH = (maxBoxW * HUD_H) / HUD_W
        } else {
            boxH = maxBoxH
            boxW = (maxBoxH * HUD_W) / HUD_H
        }
        val boxLeft = (outW - boxW) / 2
        val boxTop = (outH - boxH) / 2
        val boxRight = boxLeft + boxW
        val boxBottom = boxTop + boxH

        for (oy in boxTop until boxBottom) {
            val hy = ((oy - boxTop) * HUD_H) / boxH
            val hRow = hy * HUD_W
            val outRow = oy * outW
            for (ox in boxLeft until boxRight) {
                val hx = ((ox - boxLeft) * HUD_W) / boxW
                val bg = out[outRow + ox]
                var br = ((bg shr 16) and 0xFF) * 224 / 255
                var bgG = ((bg shr 8) and 0xFF) * 224 / 255
                var bb = (bg and 0xFF) * 224 / 255

                val hPx = hud[hRow + hx]
                val hr = (hPx shr 16) and 0xFF
                val hg = (hPx shr 8) and 0xFF
                val hb = hPx and 0xFF
                val lum = maxOf(hr, hg, hb)

                if (lum > 10) {
                    val wgR = ((hr * 115 + lum * 40) / 255).coerceIn(0, 255)
                    val wgG = maxOf(hg, lum)
                    val wgB = ((hb * 115 + lum * 52) / 255).coerceIn(0, 255)
                    val keepBg = (255 - (lum * 225) / 255).coerceIn(24, 255)
                    br = ((br * keepBg) / 255 + wgR).coerceIn(0, 255)
                    bgG = ((bgG * keepBg) / 255 + wgG).coerceIn(0, 255)
                    bb = ((bb * keepBg) / 255 + wgB).coerceIn(0, 255)
                } else if (hasBrightHudNeighbor(hud, hx, hy)) {
                    br = (br * 125) / 255
                    bgG = (bgG * 125) / 255
                    bb = (bb * 125) / 255
                }

                out[outRow + ox] = (0xFF shl 24) or (br shl 16) or (bgG shl 8) or bb
            }
        }

        drawEyeboxCornerTicks(out, outW, outH, boxLeft, boxTop, boxRight - 1, boxBottom - 1)
        return compressArgb(out, outW, outH, quality)
    }

    private fun hasBrightHudNeighbor(hud: IntArray, hx: Int, hy: Int): Boolean {
        val x0 = (hx - 2).coerceAtLeast(0)
        val x1 = (hx + 2).coerceAtMost(HUD_W - 1)
        val y0 = (hy - 2).coerceAtLeast(0)
        val y1 = (hy + 2).coerceAtMost(HUD_H - 1)
        val c1 = hud[y0 * HUD_W + hx]
        if (((c1 shr 8) and 0xFF) > 56) return true
        val c2 = hud[y1 * HUD_W + hx]
        if (((c2 shr 8) and 0xFF) > 56) return true
        val c3 = hud[hy * HUD_W + x0]
        if (((c3 shr 8) and 0xFF) > 56) return true
        val c4 = hud[hy * HUD_W + x1]
        return ((c4 shr 8) and 0xFF) > 56
    }

    private fun drawEyeboxCornerTicks(
        pixels: IntArray,
        w: Int,
        h: Int,
        left: Int,
        top: Int,
        right: Int,
        bottom: Int,
    ) {
        val tick = 14
        val color = (0xFF shl 24) or (0x14 shl 16) or (0xC8 shl 8) or 0x3C
        for (i in 0 until tick) {
            setPx(pixels, w, h, left + i, top, color)
            setPx(pixels, w, h, left, top + i, color)
            setPx(pixels, w, h, right - i, top, color)
            setPx(pixels, w, h, right, top + i, color)
            setPx(pixels, w, h, left + i, bottom, color)
            setPx(pixels, w, h, left, bottom - i, color)
            setPx(pixels, w, h, right - i, bottom, color)
            setPx(pixels, w, h, right, bottom - i, color)
        }
    }

    private fun setPx(pixels: IntArray, w: Int, h: Int, x: Int, y: Int, color: Int) {
        if (x in 0 until w && y in 0 until h) {
            pixels[y * w + x] = color
        }
    }

    private fun compressArgb(pixels: IntArray, w: Int, h: Int, quality: Int): ByteArray {
        val bmp = Bitmap.createBitmap(pixels, w, h, Bitmap.Config.ARGB_8888)
        val baos = ByteArrayOutputStream(36 * 1024)
        bmp.compress(Bitmap.CompressFormat.JPEG, quality, baos)
        bmp.recycle()
        return baos.toByteArray()
    }
}
