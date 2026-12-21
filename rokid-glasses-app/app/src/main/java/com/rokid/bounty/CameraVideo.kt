package com.rokid.bounty

import android.annotation.SuppressLint
import android.graphics.SurfaceTexture
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.opengl.Matrix
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.util.Size
import android.view.Surface
import androidx.camera.core.CameraInfo
import androidx.camera.core.DynamicRange
import androidx.camera.core.SurfaceRequest
import androidx.camera.core.impl.ConstantObservable
import androidx.camera.core.processing.OpenGlRenderer
import androidx.camera.core.processing.ShaderProvider
import androidx.camera.video.MediaSpec
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.camera.video.Recorder
import androidx.camera.video.VideoOutput
import androidx.camera.video.VideoSpec
import java.io.File

// One encoder feeds the full demo and, between taps, a separate task MP4.
// All codec and muxer calls run on the same thread. Neither waits for Wi-Fi.
@SuppressLint("RestrictedApi")
class CameraVideo(
    private val rotation: Int,
    private val qrAnalyzer: QrAnalyzer,
    private val onError: (Throwable) -> Unit,
) : VideoOutput {
    private val thread = HandlerThread("bounty-video").apply { start() }
    private val worker = Handler(thread.looper)
    private val main = Handler(Looper.getMainLooper())
    private var encoder: MediaCodec? = null
    private var encoderSurface: Surface? = null
    private val renderer = OpenGlRenderer()
    private val movies = mutableSetOf<Movie>()
    private var closed = false

    override fun getMediaCapabilities(cameraInfo: CameraInfo) = Recorder.getVideoCapabilities(cameraInfo)
    override fun getMediaSpec() = ConstantObservable.withValue(
        MediaSpec.builder().setVideoSpec(
            VideoSpec.builder().setQualitySelector(QualitySelector.from(Quality.FHD)).build()
        ).build()
    )

    inner class Movie(
        val file: File,
        val onStart: () -> Unit,
        val onFinish: (Result<Unit>) -> Unit,
    ) {
        @Volatile var frames = 0
            private set
        @Volatile var startMs = 0L
            private set
        private var muxer: MediaMuxer? = null
        private var track = -1
        private var firstUs = 0L

        fun write(codec: MediaCodec, index: Int, info: MediaCodec.BufferInfo) {
            if (muxer == null) {
                if (info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME == 0) return
                val out = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
                muxer = out
                out.setOrientationHint(rotation)
                track = out.addTrack(codec.outputFormat)
                out.start()
                firstUs = info.presentationTimeUs
                // Sensor timestamps include sleep. A video Surface can instead use
                // the monotonic clock. Map its first PTS onto the HUD's elapsed clock.
                val pts = firstUs / 1000
                val elapsed = SystemClock.elapsedRealtime()
                val uptime = SystemClock.uptimeMillis()
                startMs = if (kotlin.math.abs(pts - uptime) < kotlin.math.abs(pts - elapsed)) {
                    pts + elapsed - uptime
                } else pts
                Log.i("RokidBounty", "First camera frame at $startMs, encoder latency ${elapsed - startMs} ms")
                main.post(onStart)
            }
            val relative = MediaCodec.BufferInfo().apply {
                set(info.offset, info.size, info.presentationTimeUs - firstUs, info.flags)
            }
            muxer!!.writeSampleData(track, checkNotNull(codec.getOutputBuffer(index)), relative)
            frames++
        }

        fun stop() { worker.post { finish() } }

        fun finish(error: Throwable? = null) {
            if (!movies.remove(this)) return
            val result = runCatching {
                try {
                    muxer?.stop()
                } finally {
                    muxer?.release()
                }
                error?.let { throw it }
                check(frames > 0) { "No encoded video frames" }
            }
            main.post { onFinish(result) }
        }
    }

    fun record(file: File, onStart: () -> Unit, onFinish: (Result<Unit>) -> Unit): Movie {
        val movie = Movie(file, onStart, onFinish)
        worker.post {
            movies.add(movie)
            worker.postDelayed({
                if (movie in movies && movie.frames == 0) {
                    movie.finish(IllegalStateException("No camera frames. Close other camera apps and retry."))
                }
            }, 8000L)
            try {
                encoder?.setParameters(Bundle().apply { putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0) })
            } catch (e: Exception) {
                movie.finish(e)
            }
        }
        return movie
    }

    private val callback = object : MediaCodec.Callback() {
        override fun onInputBufferAvailable(codec: MediaCodec, index: Int) = Unit
        override fun onOutputFormatChanged(codec: MediaCodec, format: MediaFormat) {
            Log.i("RokidBounty", "Video encoder: $format")
        }
        override fun onError(codec: MediaCodec, e: MediaCodec.CodecException) = fail(e)
        override fun onOutputBufferAvailable(codec: MediaCodec, index: Int, info: MediaCodec.BufferInfo) {
            if (closed) return
            try {
                if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
                    for (movie in movies.toList()) {
                        try {
                            movie.write(codec, index, info)
                        } catch (e: Exception) {
                            movie.finish(e)
                        }
                    }
                }
            } finally {
                codec.releaseOutputBuffer(index, false)
            }
        }
    }

    override fun onSurfaceRequested(request: SurfaceRequest) {
        worker.post {
            if (closed || encoder != null) {
                request.willNotProvideSurface()
                if (!closed) fail(IllegalStateException("Camera surface replaced"))
                return@post
            }
            try {
                val size = request.resolution
                check(size.width == 1920 && size.height == 1080) { "Expected FHD, got $size" }
                val mime = MediaFormat.MIMETYPE_VIDEO_AVC
                val format = MediaFormat.createVideoFormat(mime, size.width, size.height).apply {
                    setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
                    setInteger(MediaFormat.KEY_FRAME_RATE, 30)
                    setInteger(MediaFormat.KEY_BIT_RATE, 16_000_000)
                    setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
                    setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0)
                }
                val codec = MediaCodec.createEncoderByType(mime)
                encoder = codec
                codec.setCallback(callback, worker)
                codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
                val input = codec.createInputSurface()
                encoderSurface = input
                codec.start()
                val source = createCameraTexture(size, input)
                val cameraSurface = Surface(source)
                // CameraX can still be writing after the encoder stops.
                request.provideSurface(cameraSurface, { it.run() }) {
                    cameraSurface.release()
                    source.release()
                }
            } catch (e: Exception) {
                request.willNotProvideSurface()
                fail(e)
            }
        }
    }

    // Share the full-resolution video stream with ML Kit. The display preview loses
    // fine QR details and the glasses cannot bind a third camera stream.
    private fun createCameraTexture(size: Size, output: Surface): SurfaceTexture {
        renderer.init(DynamicRange.SDR, ShaderProvider.DEFAULT)
        renderer.registerOutputSurface(output)
        val source = SurfaceTexture(renderer.textureName)
        source.setDefaultBufferSize(size.width, size.height)
        val transform = FloatArray(16)
        val region = QrRegion(size.width, size.height)
        val scanSize = Size(region.pixels, region.pixels)
        val sx = region.side.toFloat() / size.width
        val sy = region.side.toFloat() / size.height
        val scanTransform = FloatArray(16)
        source.setOnFrameAvailableListener({ frame ->
            if (closed) return@setOnFrameAvailableListener
            try {
                frame.updateTexImage()
                frame.getTransformMatrix(transform)
                // Preserve sensor orientation. The MP4 track already carries its rotation.
                Matrix.translateM(transform, 0, 0.5f, 0.5f, 0f)
                Matrix.rotateM(transform, 0, -rotation.toFloat(), 0f, 0f, 1f)
                Matrix.translateM(transform, 0, -0.5f, -0.5f, 0f)
                val timestampNs = frame.timestamp
                renderer.render(timestampNs, transform, output)
                qrAnalyzer.analyzeVideoFrame(timestampNs, rotation) {
                    // Crop on the GPU before readback. GL rows run bottom to top.
                    Matrix.translateM(scanTransform, 0, transform, 0, (1f - sx) / 2, (1f + sy) / 2, 0f)
                    Matrix.scaleM(scanTransform, 0, sx, -sy, 1f)
                    renderer.snapshot(scanSize, scanTransform)
                }
            } catch (e: Exception) {
                fail(e)
            }
        }, worker)
        return source
    }

    private fun fail(e: Throwable) {
        if (closed) return
        main.post { onError(e) }
        release(e)
    }

    fun close() { worker.post { release(null) } }

    private fun release(error: Throwable?) {
        if (closed) return
        closed = true
        movies.toList().forEach { it.finish(error) }
        renderer.release()
        encoderSurface?.release()
        encoder?.release()
        thread.quitSafely()
    }
}
