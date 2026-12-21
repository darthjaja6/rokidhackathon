package com.rokid.bounty

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import androidx.core.graphics.PathParser
import androidx.core.graphics.withSave
import kotlin.math.PI
import kotlin.math.sin

/** The checks are a timed glasses demo. Only an accepted upload supplies an earned tier. */
class UploadRenderer(context: Context, private val receipt: ReceiptRenderer) {
    companion object {
        const val UPLOAD_MS = 1100L
        const val CHECKS_MS = 3850L
        const val COIN_MS = 310L
        const val AWARD_MS = 1650L
    }

    // The demo encoder records the entire animated area in 900 x 1200 coordinates.
    val patch = Rect(0, 210, 900, 890)
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = BountyHudView.COLOR_GREEN
        style = Paint.Style.STROKE
        strokeJoin = Paint.Join.ROUND
        strokeCap = Paint.Cap.ROUND
    }
    private val title = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = BountyHudView.COLOR_GREEN
        typeface = HudFonts.displayBold(context)
        textSize = 35f
        textAlign = Paint.Align.CENTER
    }
    private val caption = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = BountyHudView.COLOR_GREEN
        typeface = HudFonts.monoBold(context)
        textSize = 19f
    }
    private val tick = PathParser.createPathFromPathData("M-7 0L-2 5L8 -6")

    private fun progress(ms: Long, duration: Int): Float {
        val t = (ms.toFloat() / duration).coerceIn(0f, 1f)
        return t * t * (3f - 2f * t)
    }

    private fun Canvas.row(text: String, y: Float, elapsed: Long, fade: Float, spinMs: Long = elapsed) = withSave {
        if (elapsed < 0) return@withSave
        val enter = progress(elapsed, 210)
        val done = progress(elapsed - 800, 190)
        caption.alpha = (255 * enter * (1 - fade)).toInt()
        val rowY = y + 12f * (1 - enter) + 8f * fade
        drawText(text, 134f, rowY + 7f, caption)
        translate(99f, rowY)
        line.strokeWidth = 2.6f
        line.alpha = caption.alpha
        if (done == 0f) {
            drawArc(-13f, -13f, 13f, 13f, spinMs * .5f, 225f, false, line)
        } else {
            val size = 1f + .16f * sin(done * PI).toFloat()
            scale(size, size)
            drawCircle(0f, 0f, 13f, line)
            scale(done, done)
            drawPath(tick, line)
        }
    }

    private fun Canvas.celebrate(ms: Long) {
        val captionIn = progress(ms - 360, 250)
        title.alpha = (255 * captionIn * (1 - progress(ms - 915, 220))).toInt()
        drawText("TASK COMPLETE", 240f, 371f - 10f * captionIn, title)
        withSave {
            translate(240f, ReceiptRenderer.CENTER_Y)
            val burst = progress(ms - 380, 500)
            line.alpha = (255 * sin(PI * burst)).toInt()
            line.strokeWidth = 3.2f
            repeat(12) { ray ->
                rotate(30f)
                if (ray == 0 || ray >= 10) return@repeat
                drawLine(0f, 42f + 97f * burst, 0f, 60f + 81f * burst, line)
            }
        }
    }

    fun draw(canvas: Canvas, w: Float, h: Float, state: HudScreenState.Uploading, now: Long) = canvas.withSave {
        fitReceipt(w, h)
        val result = state.result
        // Keep the upload indicator spinning until the bridge accepts the clip.
        val wallMs = now - state.startMs
        val elapsed = if (result == null) minOf(wallMs, UPLOAD_MS) else wallMs - state.waitMs
        val ms = if (result == null) 0L else now - state.revealMs
        val fade = progress(ms, 215)
        if (fade < 1f) {
            title.alpha = (255 * (1 - fade)).toInt()
            drawText("Hang tight...", 240f, 253f + 9f * fade, title)
            row("Uploading", 302f, elapsed - 300, fade, wallMs - 300)
            row("Checking video quality", 352f, elapsed - 1400, fade)
            row("Verifying task steps", 402f, elapsed - 2500, fade)
        }
        if (ms > 0) celebrate(ms)

        // All three phases use the same emblem, anchored at the receipt's center.
        val travel = progress(ms - 80, 460)
        val settle = progress(ms - 540, 210)
        val dock = progress(ms - 925, 470)
        val offset = (177f - ReceiptRenderer.CENTER_Y) * (1 - travel) + 4f * (travel - settle)
        val size = (.86f + .62f * travel - .15f * settle) * (1 - dock) + .89f * dock
        val opacity = when {
            result == null -> 0f
            state.confirmedMs == state.startMs -> 1f
            else -> progress(now - state.confirmedMs, 180)
        }
        val medal = ReceiptRenderer.Medal(
            offsetY = offset,
            scale = size,
            outline = progress(elapsed - 300, 990),
            symbol = progress(elapsed - 1400, 990),
            wings = progress(elapsed - 2500, 990),
            spread = progress(ms - 275, 345),
            opacity = opacity,
        )
        if (opacity < 1f) receipt.drawPending(this, medal)
        if (result != null) {
            receipt.draw(this, 480f, 640f, result, reveal = progress(ms - 1135, 430), medal = medal)
        }
    }
}
