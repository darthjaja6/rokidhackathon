package com.rokid.bounty

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.Shader
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.core.graphics.PathParser
import androidx.core.graphics.withSave
import kotlin.math.abs
import kotlin.random.Random

class TaskGuideRenderer(context: Context) {
    private val display = HudFonts.displayBold(context)
    private val mono = HudFonts.monoBold(context)
    private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = BountyHudView.COLOR_GREEN }
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = BountyHudView.COLOR_GREEN
        strokeJoin = Paint.Join.ROUND
        strokeCap = Paint.Cap.ROUND
        strokeWidth = 2.6f
    }
    private fun path(d: String): Path = PathParser.createPathFromPathData(d)

    private val board = path("M-17 -14H17Q21 -14 21 -10V10Q21 14 17 14H-17Q-21 14 -21 10V-10Q-21 -14 -17 -14ZM-14 -6V6M-7 -14V14M0 -7H10M5 -1H14")
    private val knife = path("M-25 -4H5V8Q-18 10 -25 -4ZM5 -4H21A4 4 0 0 1 21 4H5ZM-14 2H0M11 0h.2M17 0h.2")
    private val leaf = path("M-3 -54Q-1 -66 -13 -73M2 -59Q6 -81 34 -78Q25 -57 2 -59ZM4 -60L24 -73")
    private val peel = path("M-43 -7Q-40 -27 -23 -35M-31 -10h.5M-28 -17h.5M-35 -3h.5")
    private val smallLeaf = path("M0 -16Q3 -27 16 -24Q12 -15 0 -16ZM-10 -3Q-9 -8 -5 -9")
    private val plate = path("M-23 0Q-19 10 0 10Q19 10 23 0M-11 10Q0 15 11 10")
    private val slab = path("M-48 -22L-119 10Q-126 15 -117 18L15 44Q22 46 31 42L117 4Q125 0 116 -4L48 -18M-122 14V23Q-122 27 -115 28L15 54Q22 56 31 52L117 14Q122 11 121 1M-97 12l24 -11M56 10l22 -10M18 45v9")
    private val wedge = path("M-42 -14H42Q35 24 0 24Q-35 24 -42 -14ZM-35 -14Q-29 17 0 17Q29 17 35 -14M0 -14V16M-4 -14L-25 6M4 -14L25 6")
    private val sliceMarks = path("M0 -48V48M-34 -34L34 34M-48 0H48M-34 34L34 -34")
    private val leftHead = path("M-7 -6L-13 0L-7 6")
    private val rightHead = path("M7 -6L13 0L7 6")

    // One repeating tile keeps the glyphs sharp at the 900 x 1200 export size.
    private val rain = Paint(Paint.FILTER_BITMAP_FLAG).apply {
        val tile = Bitmap.createBitmap(256, 256, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(tile)
        val random = Random(19)
        label.typeface = mono
        label.textSize = 18f
        val glyphs = "0123456789+*<>"
        for (x in 0..19) {
            val offset = random.nextInt(8)
            for (y in 0..15) {
                label.alpha = 48 + (y + offset) % 8 * 28
                canvas.drawText(glyphs.random(random).toString(), x * 13f, y * 16f + 14, label)
            }
        }
        shader = BitmapShader(tile, Shader.TileMode.REPEAT, Shader.TileMode.REPEAT)
    }
    private val scroll = Matrix()
    // Only the fruit moves, so the demo recorder can keep the rest of the HUD lossless and static.
    val rainPatch = Rect(525, 240, 769, 490)

    private fun Canvas.text(value: String, x: Float, y: Float, size: Float, title: Boolean = false,
                            left: Boolean = false, alpha: Int = 255) {
        label.typeface = if (title) display else mono
        label.textSize = size
        label.alpha = alpha
        label.textAlign = if (left) Paint.Align.LEFT else Paint.Align.CENTER
        drawText(value, x, y, label)
    }

    private fun Canvas.orange(x: Float, y: Float, size: Float, phase: Float? = null) = withSave {
        translate(x, y)
        scale(size, size)
        if (phase != null) {
            scroll.setScale(.5f, .5f)
            scroll.postTranslate(0f, 128f * phase)
            rain.shader.setLocalMatrix(scroll)
            drawCircle(0f, 0f, 53f, rain)
        }
        drawCircle(0f, 0f, 55f, line)
        drawPath(leaf, line)
        drawPath(peel, line)
    }

    private fun Canvas.overview(phase: Float) {
        text("> KITCHEN / 45s", 66f, 151f, 16f, left = true)
        text("SLICE AN", 64f, 198f, 43f, title = true, left = true)
        text("ORANGE", 64f, 245f, 48f, title = true, left = true)
        val cursor = 70f + label.measureText("ORANGE")
        drawRect(cursor, 215f, cursor + 11f, 245f, label)
        orange(345f, 192f, 1.06f, phase)
        withSave { translate(102f, 320f); drawPath(board, line) }
        withSave { translate(209f, 320f); rotate(-35f); drawPath(knife, line) }
        withSave {
            translate(293f, 323f)
            drawCircle(0f, 0f, 16f, line)
            drawPath(smallLeaf, line)
        }
        withSave {
            translate(378f, 320f)
            drawOval(-23f, -7f, 23f, 7f, line)
            drawOval(-14f, -3f, 14f, 3f, line)
            drawPath(plate, line)
        }
        text("Cutting board", 102f, 366f, 15.5f)
        text("Knife", 209f, 366f, 15.5f)
        text("Orange", 293f, 366f, 15.5f)
        text("Plate", 378f, 366f, 15.5f)
    }

    private fun Canvas.portion(x: Float, y: Float, angle: Float) = withSave {
        translate(x, y)
        rotate(angle)
        drawPath(wedge, line)
    }

    private fun Canvas.step(page: Int) {
        text("> STEP 0$page / 03", 240f, 138f, 19f)
        withSave {
            translate(240f, 235f)
            line.strokeWidth = 3.2f
            when (page) {
                1 -> {
                    drawPath(slab, line)
                    orange(0f, -20f, .76f)
                }
                2 -> {
                    withSave {
                        translate(-42f, 17f)
                        scale(.88f, .88f)
                        drawCircle(0f, 0f, 55f, line)
                        drawCircle(0f, 0f, 48f, line)
                        drawPath(sliceMarks, line)
                    }
                    withSave {
                        translate(32f, -46f)
                        rotate(-20f)
                        scale(2.3f, 2.3f)
                        line.strokeWidth = 1.3f
                        drawPath(knife, line)
                    }
                    line.strokeWidth = 3.2f
                    portion(58f, 28f, -18f)
                }
                3 -> {
                    drawArc(-129f, -25f, 129f, 55f, -37f, 254f, false, line)
                    drawArc(-129f, -14f, 129f, 66f, 0f, 180f, false, line)
                    drawArc(-108f, -10f, 108f, 43f, 11f, 158f, false, line)
                    portion(-55f, 1f, 13f)
                    portion(55f, 1f, -13f)
                    portion(0f, -32f, 0f)
                }
            }
            line.strokeWidth = 2.6f
        }
        val (first, second) = instructions[page - 1]
        text(first, 240f, 345f, 30f, title = true)
        text(second, 240f, 380f, 30f, title = true)
    }

    private val instructions = listOf(
        "Place the orange" to "on the cutting board.",
        "Cut the orange" to "into wedges.",
        "Arrange the orange" to "wedges on the plate.",
    )

    private val hints = listOf("Slide left for steps", "Slide left/right for steps", "Slide right to go back")

    private fun Canvas.paragraph(value: String, y: Float, size: Float, title: Boolean) = withSave {
        val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = BountyHudView.COLOR_GREEN
            typeface = if (title) display else mono
            textSize = size
        }
        val layout = StaticLayout.Builder.obtain(value, 0, value.length, paint, 380)
            .setAlignment(Layout.Alignment.ALIGN_CENTER).setIncludePad(false).build()
        translate(240f, y)
        val factor = minOf(1f, (if (title) 128f else 106f) / layout.height)
        scale(factor, factor)
        translate(-190f, -layout.height / 2f)
        layout.draw(this)
    }

    private fun Canvas.taskPage(task: HudTask, page: Int) {
        if (page == 0) {
            text("> " + task.environment.uppercase(), 240f, 144f, 16f)
            paragraph(task.title, 228f, 37f, true)
            paragraph(task.props.joinToString("  /  "), 346f, 19f, false)
        } else {
            text("> STEP $page / ${task.steps.size}", 240f, 152f, 19f)
            paragraph(task.steps[page - 1], 270f, 31f, true)
        }
    }

    private fun Canvas.swipeHint(position: Float, steps: Int) = withSave {
        // Keep the shared hint still between intermediate steps.
        val first = (1f - position).coerceIn(0f, 1f)
        val last = (position - (steps - 1)).coerceIn(0f, 1f)
        val selected = 1f - first + last
        clipRect(-18f, -15f, 345f, 15f)
        for ((index, hint) in hints.withIndex()) {
            val offset = index - selected
            if (abs(offset) < 1f) withSave {
                translate(0f, 28f * offset)
                val opacity = 1f - abs(offset)
                line.alpha = (255 * opacity).toInt()
                drawLine(-13f, 0f, 13f, 0f, line)
                if (index != hints.lastIndex) drawPath(leftHead, line)
                if (index != 0) drawPath(rightHead, line)
                text(hint, 25f, 6f, 16.5f, left = true, alpha = (220 * opacity).toInt())
            }
        }
        line.alpha = 255
    }

    fun draw(canvas: Canvas, width: Float, height: Float, task: HudTask, position: Float, phase: Float) = canvas.withSave {
        scale(width / 480f, height / 640f)
        for (index in 0..task.steps.size) {
            val offset = index - position
            if (abs(offset) < 1f) withSave {
                translate(480f * offset, 0f)
                when {
                    !task.illustrated -> taskPage(task, index)
                    index == 0 -> overview(phase)
                    else -> step(index)
                }
            }
        }
        translate(105f, 431f)
        swipeHint(position, task.steps.size)
        drawCircle(0f, 36f, 10f, line)
        drawCircle(0f, 36f, 3f, line)
        text("TAP WHEN YOU'RE READY", 25f, 43f, 20f, left = true)
    }
}
