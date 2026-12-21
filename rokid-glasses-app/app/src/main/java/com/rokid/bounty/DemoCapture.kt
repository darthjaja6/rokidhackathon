package com.rokid.bounty

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Rect
import android.os.SystemClock
import android.util.Log
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.File
import java.util.concurrent.Executors

// Time-stamp the HUD on the glasses and save only animated regions between screen changes.
class DemoCapture(
    val target: String,
    val id: String,
    folder: File,
    camera: CameraVideo,
    private val view: BountyHudView,
    private val key: String,
    private val finished: (DemoCapture, Throwable?) -> Unit,
) {
    val directory = File(folder, "demos/$id").apply { check(mkdirs()) }
    private val hud = File(directory, "hud.bin")
    private val out = DataOutputStream(hud.outputStream().buffered())
    private val io = Executors.newSingleThreadExecutor()
    private var previous: HudScreenState? = null
    private var previousScanLine: Rect? = null
    private var lastMs = -1L
    private var error: Throwable? = null
    private var stopped = false

    val movie = camera.record(File(directory, "camera.mp4"), {}, ::complete)

    init {
        view.onDemoFrame = ::capture
        view.invalidate()
    }

    private fun capture(state: HudScreenState, animated: Rect?, landed: Boolean) {
        val now = SystemClock.elapsedRealtime()
        val full = previous != state
        if (!full && (animated == null || (!landed && now - lastMs < 30L))) return
        previous = state
        lastMs = now
        val region = if (full) Rect(0, 0, 900, 1200) else Rect(checkNotNull(animated))
        // Clear the old line even when HUD frames were skipped between samples.
        if (!full && state is HudScreenState.QrScan) previousScanLine?.let { region.union(it) }
        previousScanLine = if (state is HudScreenState.QrScan) animated else null
        val image = Bitmap.createBitmap(region.width(), region.height(), Bitmap.Config.ARGB_8888)
        val canvas = Canvas(image)
        canvas.translate(-region.left.toFloat(), -region.top.toFloat())
        canvas.scale(900f / view.width, 1200f / view.height)
        view.drawHud(canvas)
        io.execute {
            try {
                if (error == null) {
                    val buffer = ByteArrayOutputStream()
                    check(image.compress(Bitmap.CompressFormat.PNG, 100, buffer))
                    out.writeLong(now)
                    out.writeInt(region.left)
                    out.writeInt(region.top)
                    out.writeInt(buffer.size())
                    buffer.writeTo(out)
                }
            } catch (e: Exception) {
                error = e
                view.post { stop() }
            } finally {
                image.recycle()
            }
        }
    }

    // Positive lengths are PNG patches. Negative lengths carry the exact AAC cue
    // played by this build, on the same clock as the camera and HUD.
    fun recordSound(resource: Int) {
        if (stopped) return
        val now = SystemClock.elapsedRealtime()
        io.execute {
            try {
                val clip = view.resources.openRawResource(resource).use { it.readBytes() }
                out.writeLong(now)
                out.writeInt(0)
                out.writeInt(0)
                out.writeInt(-clip.size)
                out.write(clip)
            } catch (e: Exception) {
                error = e
                view.post { stop() }
            }
        }
    }

    fun stop() {
        if (stopped) return
        stopped = true
        view.onDemoFrame = null
        movie.stop()
    }

    private fun complete(result: Result<Unit>) {
        stop()
        io.execute {
            val failure = runCatching {
                out.close()
                result.getOrThrow()
                error?.let { throw it }
                check(hud.length() > 0) { "Missing demo HUD" }
                val start = movie.startMs
                File(directory, "startMs").writeText(start.toString())
                BridgeClient.sendDemoFile(target, id, start, hud, key)
                BridgeClient.sendDemoFile(target, id, start, movie.file, key)
                directory.deleteRecursively()
            }.exceptionOrNull()
            if (failure != null) Log.e("RokidBounty", "Demo retained in $directory", failure)
            view.post { finished(this, failure) }
        }
        io.shutdown()
    }
}
