package com.rokid.bounty

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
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
import android.view.animation.LinearInterpolator
import java.util.Locale
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

sealed interface HudScreenState {
    data class QrScan(val warning: String = "") : HudScreenState
    data object Claiming : HudScreenState
    data class TaskReady(val task: HudTask) : HudScreenState
    data class Recording(val elapsedSec: Int) : HudScreenState
    data object Uploading : HudScreenState
    data class ResultPass(val payout: Double) : HudScreenState
    data object ResultRetry : HudScreenState
    data class Error(val title: String, val detail: String) : HudScreenState
}

class BountyHudView(
    context: Context,
    private val onAnimatedTick: () -> Unit,
) : View(context) {

    companion object {
        private val COLOR_BG = Color.BLACK
        private val COLOR_BRIGHT = Color.WHITE
        private val COLOR_GREEN = Color.parseColor("#18FF4A")
        private val COLOR_GREEN_DIM = Color.parseColor("#12A836")
        private val COLOR_TRACK_DIM = Color.parseColor("#0B4A1B")
        private val COLOR_FRAME_DIM = Color.parseColor("#0F6E26")
        private val COLOR_BEAM_EDGE = Color.parseColor("#B4FFCA")
    }

    private val sansMedium: Typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)

    private val qrTitlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = HudFonts.displayBold(context)
        color = COLOR_BRIGHT
        textSize = sp(22f)
        textAlign = Paint.Align.CENTER
        letterSpacing = 0.14f
    }

    private val statusTitlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = HudFonts.displayBold(context)
        color = COLOR_BRIGHT
        textSize = sp(21.5f)
        textAlign = Paint.Align.CENTER
        letterSpacing = 0.08f
    }

    private val passHeroPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = HudFonts.displayBold(context)
        color = COLOR_BRIGHT
        textSize = sp(34f)
        textAlign = Paint.Align.LEFT
        letterSpacing = 0.04f
    }

    private val retryHeroPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = HudFonts.displayBold(context)
        color = COLOR_BRIGHT
        textSize = sp(30f)
        textAlign = Paint.Align.LEFT
        letterSpacing = 0.06f
    }

    private val errorTitlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = HudFonts.displayBold(context)
        color = COLOR_BRIGHT
        textSize = sp(19.5f)
        textAlign = Paint.Align.CENTER
        letterSpacing = 0.06f
    }

    private val leadProsePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = sansMedium
        color = COLOR_GREEN
        textSize = sp(13.5f)
    }

    private val bodyProsePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = sansMedium
        color = COLOR_BRIGHT
        textSize = sp(14f)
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
        color = COLOR_BRIGHT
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
        color = COLOR_BRIGHT
    }

    private val iconFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = COLOR_BRIGHT
    }

    private val solidFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }

    private val trailHeightPx = dpF(58f)
    private val qrBeamGradient = LinearGradient(
        0f,
        -trailHeightPx,
        0f,
        0f,
        intArrayOf(
            Color.argb(0x00, 0x18, 0xFF, 0x4A),
            Color.argb(0x32, 0x18, 0xFF, 0x4A),
            Color.argb(0xA4, 0x18, 0xFF, 0x4A),
        ),
        floatArrayOf(0f, 0.58f, 1f),
        Shader.TileMode.CLAMP
    )

    private val uploadBeamWidthPx = dpF(132f)
    private val uploadBeamGradient = LinearGradient(
        -uploadBeamWidthPx,
        0f,
        0f,
        0f,
        intArrayOf(
            Color.argb(0x00, 0x18, 0xFF, 0x4A),
            Color.parseColor("#13B83A"),
            COLOR_GREEN,
            COLOR_BEAM_EDGE,
        ),
        floatArrayOf(0f, 0.45f, 0.85f, 1f),
        Shader.TileMode.CLAMP
    )

    private val gradientMatrix = Matrix()

    private val qrTrailPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        shader = qrBeamGradient
    }

    private val uploadFlowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        shader = uploadBeamGradient
    }

    private val laserEdgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = dpF(2.2f)
        color = COLOR_BEAM_EDGE
    }

    private val scratchRect = RectF()
    private val scratchPath = Path()

    private var screenState: HudScreenState = HudScreenState.QrScan()
    private var animProgress = 0f
    private var lastNotifyMs = 0L

    private var cachedTask: HudTask? = null
    private var cachedTaskWidth = 0
    private var envLeadLayout: StaticLayout? = null
    private var checklistLayouts: List<StaticLayout> = emptyList()
    private var stepsLeadLayout: StaticLayout? = null
    private var stepLayouts: List<StaticLayout> = emptyList()

    private var cachedErrorDetail: String = ""
    private var cachedErrorWidth = 0
    private var errorDetailLayout: StaticLayout? = null

    private val loopAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
        duration = 1750L
        repeatCount = ValueAnimator.INFINITE
        repeatMode = ValueAnimator.RESTART
        interpolator = LinearInterpolator()
        addUpdateListener { anim ->
            animProgress = anim.animatedValue as Float
            invalidate()
            val now = SystemClock.elapsedRealtime()
            if (now - lastNotifyMs >= 160L) {
                lastNotifyMs = now
                onAnimatedTick()
            }
        }
    }

    fun setScreenState(next: HudScreenState) {
        if (screenState == next) return
        val modeChanged = screenState::class != next::class
        screenState = next
        if (modeChanged) {
            animProgress = 0f
        }
        syncAnimatorState()
        invalidate()
    }

    private fun requiresAnimation(state: HudScreenState): Boolean =
        when (state) {
            is HudScreenState.QrScan,
            HudScreenState.Claiming,
            is HudScreenState.Recording,
            HudScreenState.Uploading -> true
            is HudScreenState.TaskReady,
            is HudScreenState.ResultPass,
            HudScreenState.ResultRetry,
            is HudScreenState.Error -> false
        }

    private fun syncAnimatorState() {
        val wantAnim = isAttachedToWindow && requiresAnimation(screenState)
        if (wantAnim) {
            if (!loopAnimator.isStarted) {
                loopAnimator.start()
            }
        } else if (loopAnimator.isStarted) {
            loopAnimator.cancel()
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        syncAnimatorState()
    }

    override fun onDetachedFromWindow() {
        loopAnimator.cancel()
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        canvas.drawColor(COLOR_BG)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        when (val s = screenState) {
            is HudScreenState.QrScan -> drawQrScan(canvas, w, h, s.warning)
            HudScreenState.Claiming -> drawClaiming(canvas, w, h)
            is HudScreenState.TaskReady -> drawTaskReady(canvas, w, h, s.task)
            is HudScreenState.Recording -> drawRecording(canvas, w, h, s.elapsedSec)
            HudScreenState.Uploading -> drawUploading(canvas, w, h)
            is HudScreenState.ResultPass -> drawResultPass(canvas, w, h, s.payout)
            HudScreenState.ResultRetry -> drawResultRetry(canvas, w, h)
            is HudScreenState.Error -> drawError(canvas, w, h, s.title, s.detail)
        }
    }

    private fun drawQrScan(canvas: Canvas, w: Float, h: Float, warning: String) {
        val boxSize = minOf(w * 0.72f, h * 0.54f, dpF(236f))
        val cx = w * 0.5f
        val cy = h * 0.53f
        val left = cx - boxSize * 0.5f
        val top = cy - boxSize * 0.5f
        val right = cx + boxSize * 0.5f
        val bottom = cy + boxSize * 0.5f
        scratchRect.set(left, top, right, bottom)

        canvas.drawText("SCAN QR CODE", cx, top - dpF(22f), qrTitlePaint)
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

        val pad = dpF(5f)
        val innerLeft = left + pad
        val innerRight = right - pad
        val innerTop = top + pad
        val innerBottom = bottom - pad
        val sweepSpan = (innerBottom - innerTop).coerceAtLeast(1f)
        val scanY = innerTop + animProgress * sweepSpan

        val edgeFade = when {
            animProgress < 0.08f -> (animProgress / 0.08f).coerceIn(0f, 1f)
            animProgress > 0.92f -> ((1f - animProgress) / 0.08f).coerceIn(0f, 1f)
            else -> 1f
        }
        val alphaInt = (edgeFade * 255f).toInt().coerceIn(0, 255)

        val save = canvas.save()
        canvas.clipRect(innerLeft, innerTop, innerRight, innerBottom)
        gradientMatrix.setTranslate(0f, scanY)
        qrBeamGradient.setLocalMatrix(gradientMatrix)
        qrTrailPaint.alpha = alphaInt
        val trailTop = (scanY - trailHeightPx).coerceAtLeast(innerTop)
        canvas.drawRect(innerLeft, trailTop, innerRight, scanY, qrTrailPaint)

        laserEdgePaint.alpha = alphaInt
        canvas.drawLine(innerLeft, scanY, innerRight, scanY, laserEdgePaint)
        canvas.restoreToCount(save)

        if (warning.isNotEmpty()) {
            val clipped = TextUtils.ellipsize(
                warning,
                warningPaint,
                w - dpF(40f),
                TextUtils.TruncateAt.END
            ).toString()
            canvas.drawText(clipped, cx, bottom + dpF(26f), warningPaint)
        }
    }

    private fun drawClaiming(canvas: Canvas, w: Float, h: Float) {
        val cx = w * 0.5f
        val textY = h * 0.485f
        canvas.drawText("CLAIMING TASK...", cx, textY, statusTitlePaint)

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

    private fun ensureTaskLayouts(task: HudTask, contentWidth: Int) {
        if (cachedTask == task && cachedTaskWidth == contentWidth && envLeadLayout != null) return
        cachedTask = task
        cachedTaskWidth = contentWidth

        envLeadLayout = buildStaticLayout(
            "You need to be in ${task.environmentPhrase}, with these in front of you:",
            leadProsePaint,
            contentWidth,
            Layout.Alignment.ALIGN_NORMAL
        )
        val itemWidth = (contentWidth - dpF(4f).toInt()).coerceAtLeast(80)
        checklistLayouts = task.checklistItems.map { item ->
            buildStaticLayout("·  $item", bodyProsePaint, itemWidth, Layout.Alignment.ALIGN_NORMAL)
        }
        stepsLeadLayout = buildStaticLayout(
            "Once recording starts, do these step by step:",
            leadProsePaint,
            contentWidth,
            Layout.Alignment.ALIGN_NORMAL
        )
        stepLayouts = task.steps.mapIndexed { idx, step ->
            buildStaticLayout("${idx + 1}. $step", bodyProsePaint, contentWidth, Layout.Alignment.ALIGN_NORMAL)
        }
    }

    private fun drawTaskReady(canvas: Canvas, w: Float, h: Float, task: HudTask) {
        val padX = dpF(26f)
        val contentW = (w - padX * 2f).toInt().coerceAtLeast(100)
        ensureTaskLayouts(task, contentW)

        val envLead = envLeadLayout ?: return
        val stepLead = stepsLeadLayout ?: return

        val promptY = h - dpF(34f)
        canvas.drawText("Ready? Tap touchpad to start", w * 0.5f, promptY, promptGreenPaint)

        val afterLeadGap = dpF(9f)
        val itemGap = dpF(5f)
        val sectionGap = dpF(22f)
        val stepGap = dpF(6f)

        var totalProseH = envLead.height + afterLeadGap
        for (i in checklistLayouts.indices) {
            totalProseH += checklistLayouts[i].height
            if (i < checklistLayouts.lastIndex) totalProseH += itemGap
        }
        totalProseH += sectionGap + stepLead.height + afterLeadGap
        for (i in stepLayouts.indices) {
            totalProseH += stepLayouts[i].height
            if (i < stepLayouts.lastIndex) totalProseH += stepGap
        }

        val maxContentBottom = promptY - dpF(24f)
        val defaultTop = dpF(58f)
        val startY = if (defaultTop + totalProseH <= maxContentBottom) {
            defaultTop
        } else {
            (maxContentBottom - totalProseH).coerceAtLeast(dpF(28f))
        }

        val save = canvas.save()
        canvas.clipRect(0f, 0f, w, maxContentBottom)

        var curY = startY
        drawLayoutAt(canvas, envLead, padX, curY)
        curY += envLead.height + afterLeadGap

        val bulletX = padX + dpF(2f)
        for (i in checklistLayouts.indices) {
            val layout = checklistLayouts[i]
            drawLayoutAt(canvas, layout, bulletX, curY)
            curY += layout.height + if (i < checklistLayouts.lastIndex) itemGap else 0f
        }

        curY += sectionGap
        drawLayoutAt(canvas, stepLead, padX, curY)
        curY += stepLead.height + afterLeadGap

        for (i in stepLayouts.indices) {
            val layout = stepLayouts[i]
            drawLayoutAt(canvas, layout, padX, curY)
            curY += layout.height + if (i < stepLayouts.lastIndex) stepGap else 0f
        }

        canvas.restoreToCount(save)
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

        canvas.drawText("Tap touchpad to stop", w * 0.5f, h - dpF(34f), promptDimPaint)
    }

    private fun drawUploading(canvas: Canvas, w: Float, h: Float) {
        val cx = w * 0.5f
        val textY = h * 0.485f
        canvas.drawText("UPLOADING...", cx, textY, statusTitlePaint)

        val barW = minOf(w * 0.56f, dpF(178f))
        val barH = dpF(5f)
        val barLeft = cx - barW * 0.5f
        val barTop = textY + dpF(18f)
        val barRight = barLeft + barW
        val barBottom = barTop + barH
        val radius = barH * 0.5f

        solidFillPaint.color = COLOR_TRACK_DIM
        scratchRect.set(barLeft, barTop, barRight, barBottom)
        canvas.drawRoundRect(scratchRect, radius, radius, solidFillPaint)

        val travel = barW + uploadBeamWidthPx
        val leadX = barLeft + animProgress * travel

        val save = canvas.save()
        scratchPath.reset()
        scratchPath.addRoundRect(scratchRect, radius, radius, Path.Direction.CW)
        canvas.clipPath(scratchPath)

        gradientMatrix.setTranslate(leadX, 0f)
        uploadBeamGradient.setLocalMatrix(gradientMatrix)
        val beamLeft = (leadX - uploadBeamWidthPx).coerceAtLeast(barLeft)
        val beamRight = leadX.coerceAtMost(barRight)
        if (beamRight > beamLeft) {
            canvas.drawRect(beamLeft, barTop, beamRight, barBottom, uploadFlowPaint)
        }
        canvas.restoreToCount(save)
    }

    private fun drawResultPass(canvas: Canvas, w: Float, h: Float, payout: Double) {
        val amountText = String.format(Locale.US, "+$%.2f", payout)
        val textWidth = passHeroPaint.measureText(amountText)
        val iconSize = dpF(23f)
        val gap = dpF(14f)
        val totalWidth = iconSize + gap + textWidth
        val startX = (w - totalWidth) * 0.5f
        val centerY = h * 0.5f

        iconStrokePaint.strokeWidth = dpF(3.4f)
        scratchPath.reset()
        scratchPath.moveTo(startX, centerY + iconSize * 0.04f)
        scratchPath.lineTo(startX + iconSize * 0.36f, centerY + iconSize * 0.40f)
        scratchPath.lineTo(startX + iconSize, centerY - iconSize * 0.36f)
        canvas.drawPath(scratchPath, iconStrokePaint)

        val fm = passHeroPaint.fontMetrics
        val baselineY = centerY - (fm.ascent + fm.descent) * 0.5f
        canvas.drawText(amountText, startX + iconSize + gap, baselineY, passHeroPaint)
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

        canvas.drawText("Tap touchpad to continue", cx, h - dpF(34f), promptDimPaint)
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
