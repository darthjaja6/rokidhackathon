package com.rokid.bounty

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.SystemClock
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.util.TypedValue
import android.view.View
import java.util.Locale
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

sealed interface HudScreenState {
    data class QrScan(val warning: String = "") : HudScreenState
    data object Claiming : HudScreenState
    data class TaskReady(val task: HudTask, val page: Int = 0) : HudScreenState {
        fun browse(delta: Int) = copy(page = (page + delta).coerceIn(0, task.steps.size))
    }
    data class Recording(val elapsedSec: Int) : HudScreenState
    data class Uploading(
        val startMs: Long,
        val result: ResultPass? = null,
        val confirmedMs: Long = startMs,
    ) : HudScreenState {
        val waitMs = (confirmedMs - startMs - UploadRenderer.UPLOAD_MS).coerceAtLeast(0L)
        val revealMs = startMs + waitMs + UploadRenderer.CHECKS_MS
    }
    data class ResultPass(val receipt: Receipt, val selected: Int = receipt.tierIndex) : HudScreenState {
        fun browse(delta: Int) = copy(selected = (selected + delta).coerceIn(receipt.tiers.indices))
    }
    data object ResultRetry : HudScreenState
    data class Error(val title: String, val detail: String) : HudScreenState
}

class BountyHudView(context: Context) : View(context) {

    companion object {
        private const val SLIDE_MS = 320L
        private const val SETTLE_MS = 100L
        private const val OVERSHOOT = .012f
        private val COLOR_BG = Color.BLACK
        val COLOR_GREEN = Color.parseColor("#40FF5E")
        private val COLOR_GREEN_DIM = Color.parseColor("#9940FF5E")
        private val COLOR_TRACK_DIM = Color.parseColor("#1440FF5E")
        private val COLOR_FRAME_DIM = Color.parseColor("#6640FF5E")
    }

    private val sansMedium: Typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)

    private val qrTitlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = HudFonts.displayBold(context)
        color = COLOR_GREEN
        textAlign = Paint.Align.CENTER
        letterSpacing = 0.14f
    }

    private val qrGuidePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = sansMedium
        color = COLOR_GREEN
        textAlign = Paint.Align.CENTER
    }

    private val statusTitlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = HudFonts.displayBold(context)
        color = COLOR_GREEN
        textSize = sp(21.5f)
        textAlign = Paint.Align.CENTER
        letterSpacing = 0.08f
    }

    private val taskRenderer = TaskGuideRenderer(context)
    private val receiptRenderer = ReceiptRenderer()
    private val uploadRenderer = UploadRenderer(context, receiptRenderer)

    private val retryHeroPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = HudFonts.displayBold(context)
        color = COLOR_GREEN
        textSize = sp(30f)
        textAlign = Paint.Align.LEFT
        letterSpacing = 0.06f
    }

    private val errorTitlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = HudFonts.displayBold(context)
        color = COLOR_GREEN
        textSize = sp(19.5f)
        textAlign = Paint.Align.CENTER
        letterSpacing = 0.06f
    }

    private val errorDetailPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = sansMedium
        color = COLOR_GREEN
        textSize = sp(13.5f)
    }

    private val promptGreenPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = HudFonts.monoBold(context)
        color = COLOR_GREEN
        textSize = sp(12f)
        textAlign = Paint.Align.CENTER
        letterSpacing = 0.03f
    }

    private val promptDimPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = HudFonts.monoBold(context)
        color = COLOR_GREEN_DIM
        textSize = sp(11.5f)
        textAlign = Paint.Align.CENTER
        letterSpacing = 0.03f
    }

    private val warningPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = HudFonts.monoBold(context)
        color = COLOR_GREEN
        textSize = sp(11.5f)
        textAlign = Paint.Align.CENTER
        letterSpacing = 0.05f
    }

    private val recTimerPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = HudFonts.monoBold(context)
        color = COLOR_GREEN
        textSize = sp(16.5f)
        textAlign = Paint.Align.LEFT
        letterSpacing = 0.05f
    }

    private val framePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = dpF(1.5f)
        color = COLOR_FRAME_DIM
    }

    private val cornerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = dpF(3f)
        strokeCap = Paint.Cap.SQUARE
        color = COLOR_GREEN
    }

    private val iconStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        color = COLOR_GREEN
    }

    private val iconFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = COLOR_GREEN
    }

    private val solidFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }

    private val qrLineGradient = LinearGradient(
        0f, 0f, 1f, 0f,
        intArrayOf(COLOR_FRAME_DIM, COLOR_GREEN_DIM, COLOR_FRAME_DIM),
        null,
        Shader.TileMode.CLAMP
    )
    private val qrLinePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        strokeWidth = dpF(1f)
        shader = qrLineGradient
        alpha = 190
    }

    private val gradientMatrix = Matrix()

    private val scratchRect = RectF()
    private val scratchPath = Path()

    private var screenState: HudScreenState = HudScreenState.QrScan()
    private var animProgress = 0f
    private var scanLineY = 0f

    private var cachedErrorDetail: String = ""
    private var cachedErrorWidth = 0
    private var errorDetailLayout: StaticLayout? = null

    private var modeStart = SystemClock.uptimeMillis()
    private var frameTime = modeStart
    private var slideStart = 0L
    private var slideFrom = 0f
    private var slideTo = 0f
    private val slidePatch = Rect(0, 180, 900, 855)

    private fun HudScreenState.index() = when (this) {
        is HudScreenState.TaskReady -> page.toFloat()
        is HudScreenState.ResultPass -> selected.toFloat()
        else -> 0f
    }

    // Retarget from the visible position, including when a swipe reverses mid-flight.
    private fun position(now: Long): Float {
        val elapsed = now - slideStart
        if (slideFrom == slideTo || elapsed >= SLIDE_MS + SETTLE_MS) return slideTo
        // Ease in and out of the main travel, then settle the last few pixels.
        val progress = if (elapsed < SLIDE_MS) {
            (1f + OVERSHOOT) * smoothStep(elapsed.toFloat() / SLIDE_MS)
        } else {
            1f + OVERSHOOT * (1f - smoothStep((elapsed - SLIDE_MS).toFloat() / SETTLE_MS))
        }
        return slideFrom + (slideTo - slideFrom) * progress
    }

    private fun smoothStep(t: Float) = t * t * (3f - 2f * t)

    fun setScreenState(next: HudScreenState) {
        if (screenState == next) return
        val now = SystemClock.uptimeMillis()
        val modeChanged = screenState::class != next::class
        slideFrom = if (modeChanged) next.index() else position(now)
        slideTo = next.index()
        slideStart = now
        if (modeChanged) modeStart = now
        screenState = next
        invalidate()
    }

    var onDemoFrame: ((HudScreenState, Rect?, Boolean) -> Unit)? = null

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val now = SystemClock.uptimeMillis()
        frameTime = now
        drawHud(canvas)
        val sliding = slideFrom != slideTo
        val landed = sliding && now - slideStart >= SLIDE_MS + SETTLE_MS
        val patch = when (val state = screenState) {
            is HudScreenState.QrScan ->
                animationRect(width / 2f, scanLineY, scratchRect.width() / 2f, dpF(3f))
            is HudScreenState.TaskReady -> when {
                sliding -> slidePatch
                state.page == 0 && state.task.illustrated -> taskRenderer.rainPatch
                else -> null
            }
            is HudScreenState.ResultPass -> if (sliding) slidePatch else null
            is HudScreenState.Recording -> animationRect(dpF(32f), dpF(44f), dpF(7f), dpF(7f))
            is HudScreenState.Uploading -> uploadRenderer.patch
            HudScreenState.Claiming ->
                animationRect(width / 2f, height * 0.485f + dpF(21f), width * 0.29f, dpF(6f))
            else -> null
        }
        onDemoFrame?.invoke(screenState, patch, landed)
        if (landed) slideFrom = slideTo
        if (patch != null) postInvalidateOnAnimation()
    }

    private fun animationRect(x: Float, y: Float, dx: Float, dy: Float) = Rect(
        ((x - dx) * 900 / width).toInt(), ((y - dy) * 1200 / height).toInt(),
        ((x + dx) * 900 / width).toInt(), ((y + dy) * 1200 / height).toInt()
    )

    // Share this display frame's clock with the lossless demo patch and wireless mirror.
    fun drawHud(canvas: Canvas) {
        val now = maxOf(frameTime, slideStart)
        animProgress = ((now - modeStart) % 1750L) / 1750f
        canvas.drawColor(COLOR_BG)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        when (val s = screenState) {
            is HudScreenState.QrScan -> drawQrScan(canvas, w, h, s.warning)
            HudScreenState.Claiming -> drawClaiming(canvas, w, h)
            is HudScreenState.TaskReady -> taskRenderer.draw(canvas, w, h, s.task, position(now), animProgress)
            is HudScreenState.Recording -> drawRecording(canvas, w, h, s.elapsedSec)
            is HudScreenState.Uploading -> uploadRenderer.draw(canvas, w, h, s, now)
            is HudScreenState.ResultPass -> receiptRenderer.draw(canvas, w, h, s, position(now))
            HudScreenState.ResultRetry -> drawResultRetry(canvas, w, h)
            is HudScreenState.Error -> drawError(canvas, w, h, s.title, s.detail)
        }
    }

    private fun drawQrScan(canvas: Canvas, w: Float, h: Float, warning: String) {
        val boxSize = minOf(w * .61f, h * .46f)
        val cx = w * 0.5f
        val cy = h * .476f
        val left = cx - boxSize * 0.5f
        val top = cy - boxSize * 0.5f
        val right = cx + boxSize * 0.5f
        val bottom = cy + boxSize * 0.5f
        scratchRect.set(left, top, right, bottom)

        qrTitlePaint.textSize = w * .064f
        canvas.drawText("SCAN QR CODE", cx, top - h * .04f, qrTitlePaint)
        qrGuidePaint.textSize = w * .04f
        canvas.drawText("Open a task on the Rokid Bounty site.", cx, bottom + h * .055f, qrGuidePaint)
        canvas.drawText("Tap Claim on Glasses, then scan the code.", cx, bottom + h * .1f, qrGuidePaint)
        canvas.drawRect(scratchRect, framePaint)

        val arm = dpF(24f)
        canvas.drawLine(left, top, left + arm, top, cornerPaint)
        canvas.drawLine(left, top, left, top + arm, cornerPaint)

        canvas.drawLine(right - arm, top, right, top, cornerPaint)
        canvas.drawLine(right, top, right, top + arm, cornerPaint)

        canvas.drawLine(left, bottom - arm, left, bottom, cornerPaint)
        canvas.drawLine(left, bottom, left + arm, bottom, cornerPaint)

        canvas.drawLine(right - arm, bottom, right, bottom, cornerPaint)
        canvas.drawLine(right, bottom - arm, right, bottom, cornerPaint)

        val inset = dpF(5f)
        gradientMatrix.setScale(boxSize - 2 * inset, 1f)
        gradientMatrix.postTranslate(left + inset, 0f)
        qrLineGradient.setLocalMatrix(gradientMatrix)
        scanLineY = cy - (boxSize * 0.5f - inset) * cos(2 * PI * animProgress).toFloat()
        canvas.drawLine(left + inset, scanLineY, right - inset, scanLineY, qrLinePaint)

        if (warning.isNotEmpty()) {
            val clipped = TextUtils.ellipsize(
                warning,
                warningPaint,
                w - dpF(40f),
                TextUtils.TruncateAt.END
            ).toString()
            canvas.drawText(clipped, cx, bottom + h * .15f, warningPaint)
        }
    }

    private fun drawClaiming(canvas: Canvas, w: Float, h: Float) {
        val cx = w * 0.5f
        val textY = h * 0.485f
        canvas.drawText("FETCHING TASK...", cx, textY, statusTitlePaint)

        val barW = minOf(w * 0.56f, dpF(178f))
        val barH = dpF(4.5f)
        val barLeft = cx - barW * 0.5f
        val barTop = textY + dpF(18f)
        val barRight = barLeft + barW
        val barBottom = barTop + barH
        val radius = barH * 0.5f

        solidFillPaint.color = COLOR_TRACK_DIM
        scratchRect.set(barLeft, barTop, barRight, barBottom)
        canvas.drawRoundRect(scratchRect, radius, radius, solidFillPaint)

        val segW = barW * 0.42f
        val travel = barW + segW
        val segLeft = (barLeft - segW + animProgress * travel).coerceIn(barLeft, barRight)
        val segRight = (barLeft - segW + animProgress * travel + segW).coerceIn(barLeft, barRight)
        if (segRight > segLeft + 1f) {
            solidFillPaint.color = COLOR_GREEN
            scratchRect.set(segLeft, barTop, segRight, barBottom)
            canvas.drawRoundRect(scratchRect, radius, radius, solidFillPaint)
        }
    }

    private fun drawRecording(canvas: Canvas, w: Float, h: Float, elapsedSec: Int) {
        val dotCx = dpF(32f)
        val dotCy = dpF(44f)
        val pulse = 0.5f + 0.5f * sin(animProgress * 2.0 * PI).toFloat()
        val alpha = ((0.35f + 0.65f * pulse) * 255f).toInt().coerceIn(0, 255)

        solidFillPaint.color = COLOR_GREEN
        solidFillPaint.alpha = alpha
        canvas.drawCircle(dotCx, dotCy, dpF(4.5f), solidFillPaint)
        solidFillPaint.alpha = 255

        val safeSec = elapsedSec.coerceAtLeast(0)
        val timerText = String.format(Locale.US, "%02d:%02d", safeSec / 60, safeSec % 60)
        val fm = recTimerPaint.fontMetrics
        val textBaseline = dotCy - (fm.ascent + fm.descent) * 0.5f
        canvas.drawText(timerText, dotCx + dpF(12f), textBaseline, recTimerPaint)

        canvas.drawText("Tap right temple to stop", w * 0.5f, h - dpF(34f), promptDimPaint)
    }

    private fun drawResultRetry(canvas: Canvas, w: Float, h: Float) {
        val label = "RETRY"
        val textWidth = retryHeroPaint.measureText(label)
        val iconSize = dpF(20f)
        val gap = dpF(13f)
        val totalWidth = iconSize + gap + textWidth
        val startX = (w - totalWidth) * 0.5f
        val heroCenterY = h * 0.47f

        val r = iconSize * 0.45f
        val arcCx = startX + iconSize * 0.5f
        val arcCy = heroCenterY
        iconStrokePaint.strokeWidth = dpF(2.8f)
        scratchRect.set(arcCx - r, arcCy - r, arcCx + r, arcCy + r)
        canvas.drawArc(scratchRect, -35f, 290f, false, iconStrokePaint)

        val tipAngleRad = (-35.0) * PI / 180.0
        val tipX = arcCx + (r * cos(tipAngleRad)).toFloat()
        val tipY = arcCy + (r * sin(tipAngleRad)).toFloat()
        val head = dpF(4.8f)
        scratchPath.reset()
        scratchPath.moveTo(tipX + head * 0.45f, tipY + head * 0.72f)
        scratchPath.lineTo(tipX - head * 0.92f, tipY + head * 0.18f)
        scratchPath.lineTo(tipX + head * 0.14f, tipY - head * 0.85f)
        scratchPath.close()
        canvas.drawPath(scratchPath, iconFillPaint)

        val fm = retryHeroPaint.fontMetrics
        val baselineY = heroCenterY - (fm.ascent + fm.descent) * 0.5f
        canvas.drawText(label, startX + iconSize + gap, baselineY, retryHeroPaint)

        canvas.drawText(
            "Check phone for details",
            w * 0.5f,
            baselineY + dpF(30f),
            promptGreenPaint
        )
    }

    private fun drawError(canvas: Canvas, w: Float, h: Float, title: String, detail: String) {
        val cx = w * 0.5f
        val contentW = (w - dpF(56f)).toInt().coerceAtLeast(100)
        if (cachedErrorDetail != detail || cachedErrorWidth != contentW || errorDetailLayout == null) {
            cachedErrorDetail = detail
            cachedErrorWidth = contentW
            errorDetailLayout = buildStaticLayout(
                detail,
                errorDetailPaint,
                contentW,
                Layout.Alignment.ALIGN_CENTER
            )
        }
        val detailLayout = errorDetailLayout!!
        val titleClipped = TextUtils.ellipsize(
            title,
            errorTitlePaint,
            w - dpF(40f),
            TextUtils.TruncateAt.END
        ).toString()

        val titleY = h * 0.43f
        canvas.drawText(titleClipped, cx, titleY, errorTitlePaint)
        drawLayoutAt(canvas, detailLayout, (w - contentW) * 0.5f, titleY + dpF(16f))

        canvas.drawText("Tap right temple to continue", cx, h - dpF(34f), promptDimPaint)
    }

    private fun buildStaticLayout(
        text: String,
        paint: TextPaint,
        widthPx: Int,
        alignment: Layout.Alignment,
    ): StaticLayout {
        return StaticLayout.Builder.obtain(text, 0, text.length, paint, widthPx)
            .setAlignment(alignment)
            .setLineSpacing(0f, 1.16f)
            .setIncludePad(false)
            .build()
    }

    private fun drawLayoutAt(canvas: Canvas, layout: StaticLayout, x: Float, y: Float) {
        val save = canvas.save()
        canvas.translate(x, y)
        layout.draw(canvas)
        canvas.restoreToCount(save)
    }

    private fun dpF(v: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics)

    private fun sp(v: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, v, resources.displayMetrics)
}
