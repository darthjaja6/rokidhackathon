package com.rokid.bounty

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.Typeface
import androidx.core.graphics.PathParser
import androidx.core.graphics.withSave
import java.util.Locale
import kotlin.math.abs

// The processing animation and the final receipt share the same lens coordinates.
internal fun Canvas.fitReceipt(width: Float, height: Float) {
    val ratio = minOf(width / 480f, height / 352f)
    translate((width - 480f * ratio) / 2f, (height - 640f * ratio) * .45f)
    scale(ratio, ratio)
}

/** The receipt and the upgrade target stay fixed while only the middle row scrolls. */
class ReceiptRenderer {
    // Offset is relative to the earned badge's final position in the carousel.
    data class Medal(
        val offsetY: Float = 0f,
        val scale: Float = .89f,
        val outline: Float = 1f,
        val symbol: Float = 1f,
        val wings: Float = 1f,
        val spread: Float = 1f,
        val opacity: Float = 1f,
    )
    companion object {
        const val ROW_Y = 134f
        const val CENTER_Y = (640f - 352f) * .45f + ROW_Y
    }
    private val resting = Medal()
    private val ink = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = BountyHudView.COLOR_GREEN
        strokeJoin = Paint.Join.ROUND
        strokeCap = Paint.Cap.ROUND
    }
    private val medium = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = BountyHudView.COLOR_GREEN
        textAlign = Paint.Align.CENTER
    }

    private fun path(data: String): Path = PathParser.createPathFromPathData(data)

    private class Badge(val outline: Path, val symbol: Path, val stroke: Float = 0f) {
        val border = PathMeasure(outline, true)
    }
    private val trace = Path()
    private val unranked = Badge(
        path("M0 -39L33 -22L30 13L17 28L0 39L-17 28L-30 13L-33 -22Z"),
        path("M0 -21Q3 -3 20 0Q3 3 0 21Q-3 3 -20 0Q-3 -3 0 -21Z"),
    )

    private val badges = mapOf(
        "Bronze" to Badge(
            path("M0 -37 31 -17 31 16 0 37 -31 16 -31 -17Z"),
            path("M-16 8 0 -13 16 8 16 16 0 -3 -16 16Z"),
        ),
        "Silver" to Badge(
            path("M0 -38 33 -22 29 15 0 38 -29 15 -33 -22Z"),
            path("M0 -20 Q3 -4 18 0 Q3 3 0 19 Q-3 3 -18 0 Q-3 -4 0 -20Z"),
        ),
        "Gold" to Badge(
            path("M0 -39 35 -23 30 13 17 28 0 39 -17 28 -30 13 -35 -23Z"),
            path("M0 -20 6 -7 20 -6 10 4 12 18 0 11 -12 18 -10 4 -20 -6 -6 -7Z"),
        ),
        "Platinum" to Badge(
            path("M0 -40 19 -24 36 -30 32 9 20 25 0 40 -20 25 -32 9 -36 -30 -19 -24Z"),
            path("M-18 -9 -8 -1 0 -18 8 -1 18 -9 14 8 -14 8Z M-13 12H13V16H-13Z"),
        ),
        "Diamond" to Badge(
            path("M0 -41 17 -25 36 -33 33 -9 40 0 26 22 0 41 -26 22 -40 0 -33 -9 -36 -33 -17 -25Z"),
            path("M-20 -5 -11 -15 11 -15 20 -5 0 18Z M-20 -5H20 M-11 -15 -6 -5 0 18 6 -5 11 -15"),
            stroke = 3.5f,
        ),
    )
    private val wing = path("M-45 -9 -84 -17 Q-81 -7 -72 -4 L-46 1Z M-44 6 -69 1 Q-65 10 -57 12 L-40 15Z M-37 20 -53 17 Q-46 26 -31 26Z")
    private val spark = path("M0 -9 Q1 -2 8 0 Q1 2 0 9 Q-1 2 -8 0 Q-1 -2 0 -9Z")
    private val lock = path("M-5 -3V-6 A5 5 0 0 1 5 -6V-3")
    private val check = path("M-7 0 -2 5 8 -6")
    private val arrow = path("M45 -10 55 0 45 10")
    private val swipe = path("M-13 0h26 M-7 -6l-6 6 6 6 M7 -6l6 6 -6 6")

    private fun paint(stroke: Float = 0f, alpha: Int = 255, color: Int = BountyHudView.COLOR_GREEN): Paint {
        ink.color = color
        ink.alpha = alpha
        ink.style = if (stroke == 0f) Paint.Style.FILL else Paint.Style.STROKE
        ink.strokeWidth = stroke
        return ink
    }

    private fun Canvas.text(value: String, x: Float, y: Float, size: Float, bold: Boolean = false, alpha: Int = 255) {
        label.typeface = if (bold) Typeface.DEFAULT_BOLD else medium
        label.textSize = size
        label.alpha = alpha
        drawText(value, x, y, label)
    }

    private fun Canvas.drawBadge(tier: Tier, offset: Float, position: Int, reveal: Float, medal: Medal) = withSave {
        val focus = (1f - abs(offset)).coerceAtLeast(0f)
        val current = position == 0
        val brightness = if (current) 255 else 153 + (102 * focus).toInt()
        val alpha = (brightness * reveal).toInt()
        translate(240f + offset * 160f, ROW_Y)
        text("${tier.name} +${tier.bonus}%", 0f, 68f + 9f * (1 - reveal), 18f + 4f * focus, true, alpha)
        if (abs(offset) > .5f) withSave {
            scale(if (offset < 0f) -1f else 1f, 1f)
            drawPath(arrow, paint(4f, (alpha * (1f - 2f * focus)).toInt()))
        }
        if (current) translate(0f, medal.offsetY)
        val ratio = .62f + (medal.scale - .62f) * focus
        scale(ratio, ratio)
        val intensity = if (current) (255 * medal.opacity).toInt() else alpha
        drawEmblem(badges.getValue(tier.name), if (current) focus else 0f, intensity, medal)
        if (!current) {
            translate(31f, 22f)
            drawCircle(0f, 0f, 16f, paint(color = Color.BLACK))
            if (position < 0) {
                drawCircle(0f, 0f, 13.5f, paint(alpha = alpha))
                drawPath(check, paint(3.5f, color = Color.BLACK))
            } else {
                drawPath(lock, paint(3.5f, alpha))
                drawRoundRect(-10f, -3f, 10f, 12f, 3f, 3f, paint(alpha = alpha))
                drawLine(0f, 2f, 0f, 7f, paint(3f, color = Color.BLACK))
            }
        }
    }

    // Animate the checks while the server is still determining the earned tier.
    fun drawPending(canvas: Canvas, medal: Medal) = canvas.withSave {
        translate(240f, CENTER_Y + medal.offsetY)
        scale(medal.scale, medal.scale)
        drawEmblem(unranked, 1f, (255 * (1 - medal.opacity)).toInt(), medal)
    }

    private fun Canvas.drawEmblem(badge: Badge, focus: Float, alpha: Int, medal: Medal) {
        val wings = focus * medal.wings
        if (wings > 0f) {
            val shine = paint(alpha = (alpha * wings).toInt())
            // Open each wing from its attachment point on the shield.
            for (side in -1..1 step 2) withSave {
                scale(side.toFloat(), 1f)
                rotate(-30f * (1f - medal.spread), -40f, 5f)
                scale(.55f + .45f * medal.spread, 1f, -40f, 5f)
                drawPath(wing, shine)
            }
            withSave { translate(-55f, -29f); drawPath(spark, shine) }
            withSave { translate(61f, -26f); drawPath(spark, shine) }
            withSave { translate(47f, -35f); scale(.5f, .5f); drawPath(spark, shine) }
        }

        drawPath(badge.outline, paint(alpha = alpha * 8 / 100))
        if (medal.outline < 1f) {
            drawPath(badge.outline, paint(4.5f, alpha / 3))
            val half = badge.border.length * .5f
            trace.rewind()
            badge.border.getSegment(half * (1 - medal.outline), half * (1 + medal.outline), trace, true)
            drawPath(trace, paint(4.5f, alpha))
        } else {
            drawPath(badge.outline, paint(4.5f, alpha))
        }
        withSave {
            scale(.78f, .78f)
            drawPath(badge.outline, paint(3f, (alpha * .4f * medal.outline).toInt()))
        }
        if (medal.symbol < 1f) drawPath(badge.symbol, paint(2f, (alpha * .3f * (1 - medal.symbol)).toInt()))
        if (medal.symbol > 0f) withSave {
            scale(medal.symbol, medal.symbol)
            drawPath(badge.symbol, paint(badge.stroke, alpha))
        }
    }

    fun draw(
        canvas: Canvas, width: Float, height: Float, state: HudScreenState.ResultPass,
        position: Float = state.selected.toFloat(), reveal: Float = 1f, medal: Medal = resting,
    ) = canvas.withSave {
        // Keep all actions above the lower lens edge, also when drawing the HD overlay.
        fitReceipt(width, height)
        translate(0f, CENTER_Y - ROW_Y)
        val receipt = state.receipt
        for ((index, tier) in receipt.tiers.withIndex()) {
            val offset = index - position
            if (abs(offset) < 2f && (reveal > 0f || index == receipt.tierIndex)) {
                drawBadge(tier, offset, index - receipt.tierIndex, reveal, medal)
            }
        }
        if (reveal == 0f) return@withSave
        val alpha = (255 * reveal).toInt()
        translate(0f, 10f * (1f - reveal))
        val earned = receipt.tiers[receipt.tierIndex]
        val next = receipt.tiers.getOrNull(receipt.tierIndex + 1)
        val goal = if (next == null) {
            "Highest level reached"
        } else {
            val left = next.required - receipt.completed
            val tasks = if (left == 1) "task" else "tasks"
            "$left more $tasks to ${next.name}"
        }

        text("+${dollars(receipt.baseCents + receipt.bonusCents)}", 240f, 51f, 50f, bold = true, alpha = alpha)
        val parts = listOf(dollars(receipt.baseCents), " base", " + ", dollars(receipt.bonusCents),
            " ${earned.name} bonus", " (${earned.bonus}%)")
        label.textSize = 19f
        label.typeface = medium
        var x = (480f - label.measureText(parts.joinToString(""))) / 2f
        parts.forEachIndexed { i, part ->
            val size = label.measureText(part)
            text(part, x + size / 2, 79f, 19f, alpha = if (i == 1 || i == 4) (153 * reveal).toInt() else alpha)
            x += size
        }

        text(goal, 240f, 242f, 23f, alpha = alpha)
        translate(143f, 278f)
        drawPath(swipe, paint(2.4f, alpha))
        drawCircle(0f, 30f, 9f, paint(2.4f, alpha))
        drawCircle(0f, 30f, 2.5f, paint(2.4f, alpha))
        label.textAlign = Paint.Align.LEFT
        text("Swipe to browse levels", 27f, 6f, 18f, alpha = alpha)
        text("Tap to claim new task", 27f, 36f, 18f, alpha = alpha)
        label.textAlign = Paint.Align.CENTER
    }

    private fun dollars(cents: Int) = String.format(Locale.US, "$%.2f", cents / 100.0)
}
