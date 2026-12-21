package com.rokid.bounty

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.media.AudioAttributes
import android.media.SoundPool
import android.net.ConnectivityManager
import android.os.BatteryManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.util.Range
import android.util.Size
import android.view.KeyEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.camera2.interop.Camera2Interop
import androidx.camera.core.CameraInfo
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.UseCase
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.video.VideoCapture
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.Observer
import java.io.File
import java.io.IOException
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

class MainActivity : ComponentActivity() {

    private enum class HudMode {
        QR_SCAN,
        CLAIMING,
        TASK_READY,
        RECORDING,
        UPLOADING,
        RESULT_PASS,
        RESULT_RETRY,
        ERROR,
    }

    private enum class BoundCameraRole {
        NONE,
        QR_SCAN,
        IDLE_DEBUG,
        RECORDING,
    }

    companion object {
        private const val TAG = "RokidBounty"
        private const val FETCH_MIN_MS = 800L
        private const val RETRY_AUTO_ADVANCE_MS = 2800L
        private const val PREFS_NAME = "rokid_bounty_prefs"
        private const val KEY_SERVER_URL = "server_url"
        private const val KEY_PAIRING_TOKEN = "pairing_token"
    }

    private val requestCameraPermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            ensureCameraPermissionAndStart()
        } else {
            showErrorHud(
                "CAMERA ACCESS REQUIRED",
                "Grant camera permission to scan task QR codes and record POV clips."
            )
        }
    }

    private class ActiveCameraLifecycle : LifecycleOwner {
        private val registry = LifecycleRegistry(this)
        private var destroyed = false
        override val lifecycle: Lifecycle get() = registry

        fun activate() {
            if (!destroyed) {
                registry.currentState = Lifecycle.State.RESUMED
            }
        }

        fun deactivate() {
            if (!destroyed && registry.currentState.isAtLeast(Lifecycle.State.STARTED)) {
                registry.currentState = Lifecycle.State.CREATED
            }
        }

        fun destroy() {
            if (destroyed) return
            destroyed = true
            if (!registry.currentState.isAtLeast(Lifecycle.State.CREATED)) {
                registry.currentState = Lifecycle.State.CREATED
            }
            registry.currentState = Lifecycle.State.DESTROYED
        }
    }

    private val cameraLifecycle = ActiveCameraLifecycle()

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    confirmDownMode = null
                    stopCameraSession()
                }
                Intent.ACTION_SCREEN_ON -> {
                    syncCamera()
                }
            }
        }
    }

    private lateinit var sounds: SoundPool
    private val soundIds = mutableMapOf<Int, Int>()
    private var activeSound = 0

    private fun playCue(resource: Int) {
        if (!powerManager.isInteractive || !lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) return
        activeSound = sounds.play(soundIds.getValue(resource), .75f, .75f, 1, 0, 1f)
        if (activeSound != 0) demo?.recordSound(resource)
        else Log.w(TAG, "Unable to play HUD sound $resource")
    }

    private val uiHandler = Handler(Looper.getMainLooper())
    private val controlExecutor = Executors.newSingleThreadExecutor()
    private val uploadExecutor = Executors.newSingleThreadExecutor()
    private val previewExecutor = Executors.newSingleThreadExecutor()
    private val cameraExecutor = Executors.newSingleThreadExecutor()

    private lateinit var imuRecorder: ImuRecorder
    private lateinit var powerManager: PowerManager
    private lateinit var batteryManager: BatteryManager
    private lateinit var cameraManager: CameraManager
    private lateinit var backCameraId: String
    private var cameraAvailable: Boolean = true
    private var availabilityRegistered: Boolean = false
    private var keepAliveLock: PowerManager.WakeLock? = null

    private var cameraProvider: ProcessCameraProvider? = null
    private var boundCameraRole: BoundCameraRole = BoundCameraRole.NONE
    private var observedCameraInfo: CameraInfo? = null
    private var qrSuppressSyncReplay: Boolean = false
    private var cameraSawError: Boolean = false
    private var cameraNeedsRebind: Boolean = false
    private var video: CameraVideo? = null
    private var activeRecording: CameraVideo.Movie? = null
    @Volatile
    private var captureSessionId: Long = 0L
    private var recordingPreparing = false
    @Volatile
    private var stoppingRecording = false
    private var cancelCurrentRecording = false
    private var interrupted = false
    private var recordStartMs = 0L
    private var recordingElapsedSec = 0

    @Volatile
    private var mode: HudMode = HudMode.QR_SCAN
    private var confirmDownMode: HudMode? = null
    @Volatile
    private var serverUrl: String = ""
    private var pairingToken: String = ""
    private lateinit var deviceId: String

    private var currentTask: HudTask? = null
    private lateinit var guide: HudScreenState.TaskReady
    private lateinit var upload: HudScreenState.Uploading
    private lateinit var settlement: HudScreenState.ResultPass
    private var qrWarningLine: String = ""
    private var errorTitle: String = ""
    private var errorDetail: String = ""
    private var pollNetworkFailed = false
    private var consecutivePollErrors = 0

    private var pollActive = false
    private var pollInFlight = false
    private val discoveredBridgeUrl = java.util.concurrent.atomic.AtomicReference("")
    private var debugTarget = ""
    private var demo: DemoCapture? = null
    private var lastDemoId = ""
    private val demoExecutor = Executors.newSingleThreadExecutor()
    private var probing = false
    private val demoKey by lazy {
        val key = File(filesDir, "demo.key")
        if (key.exists()) key.readText().trim() else ""
    }
    private var lastControlMs = 0L
    private var hasPreview = false
    private var previewBusy = false
    private val recordTickInFlight = java.util.concurrent.atomic.AtomicBoolean(false)
    private val demoEncoder = DemoFrameEncoder()
    private lateinit var hudView: BountyHudView
    private lateinit var debugPreview: PreviewView

    // The web mirror is independent of both MP4 writers and the control channel.
    private val mirrorTick = object : Runnable {
        override fun run() {
            if (isFinishing || isDestroyed || !powerManager.isInteractive) return
            uiHandler.postDelayed(this, 500L)
            val target = debugTarget
            if (target.isEmpty() || previewBusy ||
                debugPreview.previewStreamState.value != PreviewView.StreamState.STREAMING) return
            val frame = debugPreview.bitmap ?: return
            demoEncoder.captureHud(hudView)
            previewBusy = true
            previewExecutor.execute {
                try {
                    BridgeClient.postDebugFrame(target, demoEncoder.encodePreview(frame), demoEncoder.encodeHud(), demoKey)
                } catch (err: Exception) {
                    Log.w(TAG, "Live preview: ${err.message}")
                } finally {
                    frame.recycle()
                    uiHandler.post { previewBusy = false }
                }
            }
        }
    }

    private val retryAutoAdvanceRunnable = Runnable {
        if (isFinishing || isDestroyed || mode != HudMode.RESULT_RETRY) return@Runnable
        advanceFromResultHud()
    }

    private val qrAnalyzer = QrAnalyzer(
        shouldScanQr = { mode == HudMode.QR_SCAN },
        onTaskCode = { code -> uiHandler.post {
            Log.i(TAG, "Task QR decoded")
            beginTask(code)
        } }
    )

    private val rebindCameraRunnable = Runnable {
        if (isFinishing || isDestroyed || !cameraNeedsRebind || !cameraAvailable) return@Runnable
        unbindCamera()
        syncCamera()
    }

    private val cameraAvailabilityCallback = object : CameraManager.AvailabilityCallback() {
        override fun onCameraAvailable(cameraId: String) {
            if (cameraId != backCameraId) return
            cameraAvailable = true
            if (!isFinishing && !isDestroyed && cameraNeedsRebind) {
                scheduleCameraRebind()
            }
        }

        override fun onCameraUnavailable(cameraId: String) {
            if (cameraId != backCameraId) return
            cameraAvailable = false
        }
    }

    private val cameraStateObserver = Observer<CameraState> { state ->
        if (qrSuppressSyncReplay || isFinishing || isDestroyed) return@Observer
        if (boundCameraRole != BoundCameraRole.QR_SCAN && boundCameraRole != BoundCameraRole.IDLE_DEBUG) {
            return@Observer
        }
        val err = state.error
        if (state.type == CameraState.Type.OPENING) {
            cameraNeedsRebind = false
            uiHandler.removeCallbacks(rebindCameraRunnable)
        }
        if (state.type == CameraState.Type.OPEN && err == null) {
            cameraSawError = false
            cameraNeedsRebind = false
            uiHandler.removeCallbacks(rebindCameraRunnable)
            if (mode == HudMode.QR_SCAN && qrWarningLine.isNotEmpty()) {
                qrWarningLine = ""
                renderHud()
            }
            return@Observer
        }
        if (err != null) {
            cameraSawError = true
            if (mode == HudMode.QR_SCAN) {
                val nextWarning = when (err.code) {
                    CameraState.ERROR_CAMERA_IN_USE,
                    CameraState.ERROR_MAX_CAMERAS_IN_USE ->
                        "CAMERA BUSY · STOP SYSTEM RECORDING"
                    else ->
                        "CAMERA RECOVERING…"
                }
                if (qrWarningLine != nextWarning) {
                    qrWarningLine = nextWarning
                    wakeScreenBriefly()
                    renderHud()
                }
            }
        }
        if ((state.type == CameraState.Type.CLOSED || state.type == CameraState.Type.PENDING_OPEN) &&
            (err != null || cameraSawError)
        ) {
            cameraNeedsRebind = true
            if (cameraAvailable) {
                scheduleCameraRebind()
            }
        }
    }

    private fun scheduleCameraRebind() {
        uiHandler.removeCallbacks(rebindCameraRunnable)
        uiHandler.postDelayed(rebindCameraRunnable, 350L)
    }

    private val demoPoll = object : Runnable {
        override fun run() {
            if (!pollActive || isFinishing || isDestroyed) return
            uiHandler.postDelayed(this, 500L)
            if (demoKey.isEmpty() || probing || !hasCameraPermission() || cameraProvider == null ||
                !powerManager.isInteractive || !lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) return
            probing = true
            val active = demo
            val known = active?.target ?: serverUrl.ifEmpty { discoveredBridgeUrl.get() }
            demoExecutor.execute {
                val response = runCatching {
                    val target = known.ifEmpty { BridgeClient.discoverBridgeUrl().orEmpty() }
                    if (target.isEmpty()) null else target to BridgeClient.demoControl(target, active, demoKey)
                }
                uiHandler.post {
                    probing = false
                    if (!pollActive || isFinishing || isDestroyed || !powerManager.isInteractive ||
                        !lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED) || demo !== active) return@post
                    response.onSuccess { reply ->
                        if (reply == null) return@onSuccess
                        val (target, status) = reply
                        lastControlMs = SystemClock.elapsedRealtime()
                        discoveredBridgeUrl.set(target)
                        debugTarget = if (status.enabled) target else ""
                        if (active != null && active.id != status.id) stopDemo()
                        if (status.enabled && status.id.isNotEmpty() && lastDemoId != status.id) {
                            lastDemoId = status.id
                            startDemo(target, status.id)
                        }
                        syncCamera()
                    }.onFailure { err ->
                        Log.w(TAG, "Demo control: ${err.message}")
                        discoveredBridgeUrl.set("")
                        if (SystemClock.elapsedRealtime() - lastControlMs > 8000) {
                            debugTarget = ""
                            stopDemo()
                            syncCamera()
                        }
                    }
                }
            }
        }
    }

    private fun startDemo(target: String, id: String) {
        try {
            require(id.matches(Regex("[0-9a-f]{32}")))
            val camera = ensureVideo()
            demo = DemoCapture(target, id, filesDir, camera, hudView, demoKey) { clip, error ->
                if (demo === clip) {
                    demo = null
                    syncCamera()
                }
                if (error != null) Log.e(TAG, "Demo failed: ${error.message}")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Cannot start demo", e)
            showErrorHud("DEMO RECORD ERROR", e.message.orEmpty())
        }
    }

    private fun stopDemo() {
        demo?.stop()
        demo = null
    }

    private fun stopCameraSession() {
        sounds.stop(activeSound)
        debugTarget = ""
        stopDemo()
        if (activeRecording != null && !stoppingRecording) {
            interrupted = true
            stopRecordingClip(cancel = false)
        }
        unbindCamera()
    }

    private val recordTickRunnable = object : Runnable {
        override fun run() {
            if (mode != HudMode.RECORDING) return
            val elapsedSec = if (recordingPreparing || recordStartMs <= 0L) {
                0
            } else {
                ((SystemClock.elapsedRealtime() - recordStartMs) / 1000L).toInt().coerceAtLeast(0)
            }
            recordingElapsedSec = elapsedSec
            renderHud()

            val taskId = currentTask?.id
            val url = serverUrl
            val tok = pairingToken
            val expectedSessionId = captureSessionId
            if (!recordingPreparing &&
                !stoppingRecording &&
                recordStartMs > 0L &&
                taskId != null &&
                url.isNotEmpty() &&
                tok.isNotEmpty() &&
                recordTickInFlight.compareAndSet(false, true)
            ) {
                try {
                    controlExecutor.execute {
                        try {
                            if (expectedSessionId != captureSessionId ||
                                mode != HudMode.RECORDING ||
                                stoppingRecording
                            ) {
                                return@execute
                            }
                            BridgeClient.reportRecordingState(url, tok, true, taskId, elapsedSec)
                        } catch (err: Exception) {
                            Log.w(TAG, "Failed to report recording tick: ${err.message}")
                        } finally {
                            recordTickInFlight.set(false)
                        }
                    }
                } catch (_: RejectedExecutionException) {
                    recordTickInFlight.set(false)
                }
            }
            uiHandler.postDelayed(this, 1000L)
        }
    }

    private val pollRunnable = object : Runnable {
        override fun run() {
            if (!pollActive || isFinishing || isDestroyed) return
            val url = serverUrl
            val tok = pairingToken
            if (pollInFlight ||
                !hasCameraPermission() ||
                url.isEmpty() ||
                tok.isEmpty() ||
                mode == HudMode.QR_SCAN ||
                mode == HudMode.CLAIMING ||
                mode == HudMode.UPLOADING ||
                mode == HudMode.RESULT_PASS
            ) {
                uiHandler.postDelayed(this, 1000L)
                return
            }
            pollInFlight = true
            val bat = readBatteryPct()
            val isRec = mode == HudMode.RECORDING && !recordingPreparing && recordStartMs > 0L
            val expectedToken = tok
            controlExecutor.execute {
                val res = runCatching {
                    BridgeClient.poll(url, tok, deviceId, bat, isRec)
                }
                uiHandler.post {
                    pollInFlight = false
                    if (!pollActive || isFinishing || isDestroyed) return@post
                    if (hasCameraPermission() &&
                        pairingToken == expectedToken &&
                        mode != HudMode.QR_SCAN &&
                        mode != HudMode.CLAIMING &&
                        mode != HudMode.UPLOADING &&
                        mode != HudMode.RESULT_PASS
                    ) {
                        res.onSuccess { snap ->
                            consecutivePollErrors = 0
                            if (pollNetworkFailed && mode == HudMode.ERROR) {
                                pollNetworkFailed = false
                                if (currentTask != null) {
                                    mode = HudMode.TASK_READY
                                    renderHud()
                                }
                            }
                            applyPollSnapshot(snap)
                        }.onFailure { err ->
                            if (err is BridgeAuthException) {
                                handlePairingLost()
                            } else {
                                consecutivePollErrors += 1
                                if (consecutivePollErrors >= 3 &&
                                    mode != HudMode.RECORDING &&
                                    mode != HudMode.UPLOADING &&
                                    !pollNetworkFailed
                                ) {
                                    pollNetworkFailed = true
                                    showErrorHud(
                                        "BRIDGE UNREACHABLE",
                                        err.message?.take(72) ?: "Check Wi-Fi connection to bridge server."
                                    )
                                }
                            }
                        }
                    }
                    if (pollActive) {
                        uiHandler.postDelayed(this, 1000L)
                    }
                }
            }
        }
    }

    @SuppressLint("HardwareIds")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        sounds = SoundPool.Builder().setMaxStreams(1).setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_GAME)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
        ).build()
        for (resource in listOf(R.raw.scan_ok, R.raw.reward_coins)) {
            soundIds[resource] = sounds.load(this, resource, 1)
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.BLACK
        window.navigationBarColor = Color.BLACK

        powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
        val screenFilter = IntentFilter(Intent.ACTION_SCREEN_OFF).apply {
            addAction(Intent.ACTION_SCREEN_ON)
        }
        ContextCompat.registerReceiver(this, screenReceiver, screenFilter, ContextCompat.RECEIVER_NOT_EXPORTED)
        batteryManager = getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        cameraManager = getSystemService(Context.CAMERA_SERVICE) as CameraManager
        backCameraId = checkNotNull(
            cameraManager.cameraIdList.firstOrNull { id ->
                cameraManager.getCameraCharacteristics(id)
                    .get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK
            }
        ) { "No back-facing camera available on device" }
        cameraManager.registerAvailabilityCallback(cameraAvailabilityCallback, uiHandler)
        availabilityRegistered = true
        imuRecorder = ImuRecorder(this)

        val androidId = Settings.Secure.getString(contentResolver, Settings.Secure.ANDROID_ID)
        require(!androidId.isNullOrBlank()) { "ANDROID_ID unavailable on device" }
        deviceId = "RG-${androidId.takeLast(4).uppercase(Locale.US)}"

        keepAliveLock = powerManager.newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK,
            "rokidbounty:keepalive"
        ).apply {
            setReferenceCounted(false)
            acquire()
        }

        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        serverUrl = prefs.getString(KEY_SERVER_URL, "") ?: ""
        pairingToken = prefs.getString(KEY_PAIRING_TOKEN, "") ?: ""

        // The opaque HUD covers the preview. Only the wireless composite uses its pixels.
        debugPreview = PreviewView(this).apply {
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        }
        hudView = BountyHudView(this)
        setContentView(FrameLayout(this).apply {
            addView(debugPreview, DemoFrameEncoder.PREVIEW_WIDTH, DemoFrameEncoder.PREVIEW_HEIGHT)
            addView(hudView, FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
        })

        mode = if (serverUrl.isNotEmpty() && pairingToken.isNotEmpty()) {
            HudMode.CLAIMING
        } else {
            HudMode.QR_SCAN
        }
        renderHud()
        hideSystemBars()

        val future = ProcessCameraProvider.getInstance(this)
        future.addListener(
            {
                if (isFinishing || isDestroyed) return@addListener
                cameraProvider = future.get()
                ensureCameraPermissionAndStart()
            },
            ContextCompat.getMainExecutor(this)
        )
    }

    override fun onResume() {
        super.onResume()
        hideSystemBars()
        syncCamera()
        if (!pollActive) {
            pollActive = true
            uiHandler.post(pollRunnable)
            uiHandler.post(demoPoll)
        }
    }

    override fun onStop() {
        stopCameraSession()
        super.onStop()
    }

    override fun onDestroy() {
        unregisterReceiver(screenReceiver)
        pollActive = false
        if (availabilityRegistered) {
            cameraManager.unregisterAvailabilityCallback(cameraAvailabilityCallback)
            availabilityRegistered = false
        }
        uiHandler.removeCallbacksAndMessages(null)
        stopCameraSession()
        sounds.release()
        cameraLifecycle.destroy()
        if (keepAliveLock?.isHeld == true) {
            keepAliveLock?.release()
        }
        try {
            cameraExecutor.execute { qrAnalyzer.close() }
        } catch (_: RejectedExecutionException) {
            qrAnalyzer.close()
        }
        cameraExecutor.shutdown()
        demoExecutor.shutdown()
        previewExecutor.shutdown()
        controlExecutor.shutdown()
        uploadExecutor.shutdown()
        super.onDestroy()
    }

    private fun bindCamera(provider: ProcessCameraProvider, role: BoundCameraRole, vararg uses: UseCase) {
        // LIMITED cameras support Preview + VideoCapture, but not YUV analysis + FHD video.
        val outputs = uses.toMutableList()
        // Keep the preview bound through a recording so toggling streaming never interrupts the file.
        val withPreview = debugTarget.isNotEmpty() || role == BoundCameraRole.RECORDING
        if (withPreview) {
            outputs.add(Preview.Builder().build().apply { setSurfaceProvider(debugPreview.surfaceProvider) })
        }
        cameraLifecycle.activate()
        val camera = provider.bindToLifecycle(cameraLifecycle, CameraSelector.DEFAULT_BACK_CAMERA, *outputs.toTypedArray())
        boundCameraRole = role
        hasPreview = withPreview
        if (withPreview) uiHandler.post(mirrorTick)
        if (role == BoundCameraRole.RECORDING) return
        observedCameraInfo = camera.cameraInfo
        qrSuppressSyncReplay = true
        try {
            camera.cameraInfo.cameraState.observe(cameraLifecycle, cameraStateObserver)
        } finally {
            qrSuppressSyncReplay = false
        }
    }

    private fun unbindCamera() {
        uiHandler.removeCallbacks(mirrorTick)
        video?.close()
        video = null
        uiHandler.removeCallbacks(rebindCameraRunnable)
        boundCameraRole = BoundCameraRole.NONE
        cameraSawError = false
        cameraNeedsRebind = false
        observedCameraInfo?.cameraState?.removeObserver(cameraStateObserver)
        observedCameraInfo = null
        cameraProvider?.unbindAll()
        cameraLifecycle.deactivate()
    }

    private fun resetSessionFields() {
        clearPairingPrefs()
        currentTask = null
        consecutivePollErrors = 0
        pollNetworkFailed = false
    }

    private fun hasCameraPermission(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    private fun ensureCameraPermissionAndStart() {
        if (isFinishing || isDestroyed) return
        if (!hasCameraPermission()) {
            requestCameraPermission.launch(Manifest.permission.CAMERA)
            return
        }
        if (serverUrl.isNotEmpty() && pairingToken.isNotEmpty()) {
            resumeSavedSession()
        } else {
            enterQrScanMode()
        }
    }

    private fun unpairAndReturnToScan() {
        uiHandler.removeCallbacks(retryAutoAdvanceRunnable)
        val oldUrl = serverUrl
        val oldToken = pairingToken
        resetSessionFields()
        if (oldUrl.isNotEmpty() && oldToken.isNotEmpty()) {
            controlExecutor.execute {
                try {
                    BridgeClient.unpair(oldUrl, oldToken)
                } catch (err: Exception) {
                    Log.w(TAG, "Unpair notify failed: ${err.message}")
                }
            }
        }
        ensureCameraPermissionAndStart()
    }

    private fun enterQrScanMode() {
        if (isFinishing || isDestroyed) return
        uiHandler.removeCallbacks(retryAutoAdvanceRunnable)
        if (!hasCameraPermission()) {
            requestCameraPermission.launch(Manifest.permission.CAMERA)
            return
        }
        qrWarningLine = ""
        mode = HudMode.QR_SCAN
        qrAnalyzer.reset()
        renderHud()
    }

    private fun bindQrCamera(provider: ProcessCameraProvider) {
        qrAnalyzer.reset()

        val resolution = ResolutionSelector.Builder()
            .setResolutionStrategy(
                ResolutionStrategy(Size(1600, 1200), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER)
            )
            .build()
        val analysis = ImageAnalysis.Builder()
            .setResolutionSelector(resolution)
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .build()
            .also { it.setAnalyzer(cameraExecutor, qrAnalyzer) }

        bindCamera(provider, BoundCameraRole.QR_SCAN, analysis)
        Log.i(TAG, "QR analysis resolution: ${analysis.resolutionInfo?.resolution}")
    }

    private fun syncCamera() {
        val provider = cameraProvider ?: return
        if (!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED) || !hasCameraPermission() ||
            !powerManager.isInteractive || isFinishing || isDestroyed) return
        if (demo != null || activeRecording != null) return
        val desired = when {
            mode == HudMode.QR_SCAN -> BoundCameraRole.QR_SCAN
            debugTarget.isNotEmpty() -> BoundCameraRole.IDLE_DEBUG
            else -> BoundCameraRole.NONE
        }
        if (boundCameraRole == desired &&
            (desired != BoundCameraRole.QR_SCAN || hasPreview == debugTarget.isNotEmpty())) return
        unbindCamera()
        when (desired) {
            BoundCameraRole.QR_SCAN -> bindQrCamera(provider)
            BoundCameraRole.IDLE_DEBUG -> bindCamera(provider, desired)
            else -> Unit
        }
    }

    @SuppressLint("ExperimentalCamera2Interop")
    private fun ensureVideo(): CameraVideo {
        video?.let { return it }
        unbindCamera()
        val rotation = checkNotNull(cameraManager.getCameraCharacteristics(backCameraId)
            .get(CameraCharacteristics.SENSOR_ORIENTATION))
        val output = CameraVideo(rotation, qrAnalyzer) { e ->
            Log.e(TAG, "Camera encoder failed", e)
            if (!isFinishing && !isDestroyed) {
                stopDemo()
                showErrorHud("CAMERA RECORD ERROR", e.message.orEmpty())
            }
        }
        val builder = VideoCapture.Builder(output)
        Camera2Interop.Extender(builder).setCaptureRequestOption(
            CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, Range(30, 30)
        )
        try {
            bindCamera(checkNotNull(cameraProvider), BoundCameraRole.RECORDING, builder.build())
        } catch (err: Exception) {
            output.close()
            throw err
        }
        video = output
        return output
    }

    private fun beginTask(code: TaskCode) {
        if (isFinishing || isDestroyed || mode != HudMode.QR_SCAN) return
        uiHandler.removeCallbacks(retryAutoAdvanceRunnable)
        mode = HudMode.CLAIMING
        wakeScreenBriefly()
        renderHud()

        playCue(R.raw.scan_ok)
        val readyAt = SystemClock.uptimeMillis() + FETCH_MIN_MS
        val payload = when (code) {
            TaskCode.Demo -> {
                currentTask = HudTask.orange
                scheduleTaskGuide(readyAt)
                return
            }
            is PairingPayload -> code
        }
        val bat = readBatteryPct()
        controlExecutor.execute {
            val result = runCatching {
                val claim = BridgeClient.pair(
                    serverUrl = payload.serverUrl,
                    pairingToken = payload.pairingToken,
                    deviceId = deviceId,
                    batteryPct = bat,
                )
                checkNotNull(claim.activeTask) { "Claim response missing activeTask" }
            }
            uiHandler.post {
                if (isFinishing || isDestroyed || mode != HudMode.CLAIMING) return@post
                result.onSuccess { task ->
                    serverUrl = payload.serverUrl
                    pairingToken = payload.pairingToken
                    savePairingPrefs(serverUrl, pairingToken)
                    discoveredBridgeUrl.set(serverUrl)
                    consecutivePollErrors = 0
                    pollNetworkFailed = false
                    currentTask = task
                    scheduleTaskGuide(readyAt)
                }.onFailure { err ->
                    Log.w(TAG, "Task claim failed", err)
                    val msg = when {
                        err is BridgeAuthException -> "QR EXPIRED · REOPEN TASK ON WEB"
                        err is BridgeConflictException -> "NO PENDING TASK · REOPEN QR ON WEB"
                        err !is IOException -> "CLAIM FAILED · CHECK BRIDGE"
                        getSystemService(ConnectivityManager::class.java).activeNetwork == null ->
                            "GLASSES OFFLINE · CONNECT WI-FI"
                        else -> "BRIDGE UNREACHABLE · CHECK WI-FI"
                    }
                    showErrorHud("TASK NOT CLAIMED", msg)
                }
            }
        }
    }

    private fun resumeSavedSession() {
        if (isFinishing || isDestroyed) return
        uiHandler.removeCallbacks(retryAutoAdvanceRunnable)
        mode = HudMode.CLAIMING
        renderHud()

        val url = serverUrl
        val tok = pairingToken
        val bat = readBatteryPct()
        controlExecutor.execute {
            val res = runCatching {
                BridgeClient.poll(url, tok, deviceId, bat, false)
            }
            uiHandler.post {
                if (isFinishing || isDestroyed || mode != HudMode.CLAIMING) return@post
                res.onSuccess { snap ->
                    if (snap.paired && snap.activeTask != null) {
                        applyPollSnapshot(snap, initial = true)
                    } else {
                        resetSessionFields()
                        enterQrScanMode()
                    }
                }.onFailure {
                    resetSessionFields()
                    enterQrScanMode()
                }
            }
        }
    }

    private fun handlePairingLost() {
        debugTarget = ""
        uiHandler.removeCallbacks(retryAutoAdvanceRunnable)
        resetSessionFields()
        if (mode == HudMode.RECORDING) {
            stopRecordingClip(cancel = false)
            return
        }
        ensureCameraPermissionAndStart()
    }

    private fun applyPollSnapshot(snap: PollSnapshot, initial: Boolean = false) {
        val task = snap.activeTask
        if (!snap.paired || task == null) {
            handlePairingLost()
            return
        }

        if ((mode == HudMode.RECORDING ||
                mode == HudMode.UPLOADING ||
                mode == HudMode.RESULT_RETRY ||
                mode == HudMode.RESULT_PASS) && !initial
        ) {
            currentTask = task
            return
        }

        if (mode == HudMode.ERROR && !initial) {
            currentTask = task
            return
        }

        if (initial || currentTask != task || mode != HudMode.TASK_READY) {
            currentTask = task
            pollNetworkFailed = false
            showTaskGuide()
        }
    }

    private fun scheduleTaskGuide(readyAt: Long) {
        uiHandler.postAtTime({
            if (!isFinishing && !isDestroyed && mode == HudMode.CLAIMING) showTaskGuide()
        }, readyAt)
    }

    private fun showTaskGuide() {
        guide = HudScreenState.TaskReady(checkNotNull(currentTask))
        mode = HudMode.TASK_READY
        renderHud()
    }

    private fun advanceFromResultHud() {
        uiHandler.removeCallbacks(retryAutoAdvanceRunnable)
        when (mode) {
            HudMode.RESULT_PASS -> {
                ensureCameraPermissionAndStart()
            }

            HudMode.RESULT_RETRY -> {
                val taskId = currentTask?.id
                if (taskId != null &&
                    serverUrl.isNotEmpty() &&
                    pairingToken.isNotEmpty() &&
                    hasCameraPermission()
                ) {
                    showTaskGuide()
                } else {
                    resetSessionFields()
                    ensureCameraPermissionAndStart()
                }
            }

            else -> {}
        }
    }

    private fun showErrorHud(title: String, detail: String) {
        uiHandler.removeCallbacks(retryAutoAdvanceRunnable)
        errorTitle = title
        errorDetail = detail
        mode = HudMode.ERROR
        wakeScreenBriefly()
        renderHud()
    }

    private fun dismissErrorHud() {
        consecutivePollErrors = 0
        pollNetworkFailed = false
        if (!hasCameraPermission() ||
            serverUrl.isEmpty() ||
            pairingToken.isEmpty() ||
            currentTask == null
        ) {
            resetSessionFields()
            ensureCameraPermissionAndStart()
            return
        }
        mode = HudMode.TASK_READY
        renderHud()
    }

    private fun startRecordingClip(task: HudTask) {
        val taskId = task.id
        if (!powerManager.isInteractive || isFinishing || isDestroyed) return
        if (!hasCameraPermission()) {
            ensureCameraPermissionAndStart()
            return
        }
        if (cameraProvider == null || activeRecording != null) return
        val camera = try {
            ensureVideo()
        } catch (err: Exception) {
            showErrorHud("CAMERA RECORD ERROR", err.message.orEmpty())
            return
        }
        uiHandler.removeCallbacks(retryAutoAdvanceRunnable)
        val sessionId = ++captureSessionId
        val clipDir = File(filesDir, "clips").apply { mkdirs() }
        val stamp = System.currentTimeMillis()
        val videoFile = File(clipDir, "pov_${taskId}_$stamp.mp4")
        val imuFile = File(clipDir, "imu_${taskId}_$stamp.jsonl")
        recordingPreparing = true
        stoppingRecording = false
        cancelCurrentRecording = false
        interrupted = false
        recordStartMs = 0L
        recordingElapsedSec = 0
        mode = HudMode.RECORDING
        activeRecording = camera.record(videoFile, onStart = {
            if (sessionId == captureSessionId && !stoppingRecording && !isDestroyed) {
                try {
                    imuRecorder.start(imuFile)
                    recordingPreparing = false
                    recordStartMs = SystemClock.elapsedRealtime()
                    uiHandler.post(recordTickRunnable)
                } catch (err: Exception) {
                    stopRecordingClip(cancel = true)
                    showErrorHud("IMU SENSOR ERROR", err.message.orEmpty())
                }
            }
        }) { result ->
            uiHandler.removeCallbacks(recordTickRunnable)
            imuRecorder.stop()
            val durationMs = if (recordStartMs > 0) SystemClock.elapsedRealtime() - recordStartMs else 0L
            activeRecording = null
            recordingPreparing = false
            stoppingRecording = false
            recordStartMs = 0L
            recordingElapsedSec = 0
            if (isDestroyed || isFinishing) return@record
            val url = serverUrl
            val tok = pairingToken
            if (url.isNotEmpty() && tok.isNotEmpty()) {
                controlExecutor.execute {
                    try {
                        BridgeClient.reportRecordingState(url, tok, false, taskId, 0)
                    } catch (err: Exception) {
                        Log.w(TAG, "Failed to report recording stop: ${err.message}")
                    }
                }
            }
            if (cancelCurrentRecording) {
                videoFile.delete()
                imuFile.delete()
                if (mode == HudMode.RECORDING) mode = HudMode.TASK_READY
                renderHud()
            } else if (result.isFailure) {
                showErrorHud("CAMERA RECORD ERROR", result.exceptionOrNull()?.message.orEmpty())
            } else if (imuFile.length() == 0L) {
                showErrorHud("CAPTURE INTERRUPTED", "Video saved on glasses without motion data.")
            } else if (interrupted || (!task.offline && tok.isEmpty())) {
                showErrorHud("CAPTURE SAVED", "Video and motion data saved on glasses.")
            } else {
                finishSubmission(task, durationMs, videoFile, imuFile)
            }
        }
        renderHud()
    }

    private fun stopRecordingClip(cancel: Boolean) {
        val rec = activeRecording ?: return
        if (stoppingRecording) return
        stoppingRecording = true
        cancelCurrentRecording = cancel
        rec.stop()
    }

    private fun finishSubmission(
        task: HudTask,
        durationMs: Long,
        videoFile: File,
        imuFile: File,
    ) {
        val uploadSessionId = captureSessionId
        upload = HudScreenState.Uploading(SystemClock.uptimeMillis())
        mode = HudMode.UPLOADING
        if (task.offline) {
            // Keep the actual clip and IMU locally. The phone is only a display for the QR.
            val receipt = Receipt(
                baseCents = 850, bonusCents = 85, completed = 6, tierIndex = 2,
                tiers = listOf(
                    Tier("Bronze", 0, 0), Tier("Silver", 2, 5), Tier("Gold", 4, 10),
                    Tier("Platinum", 8, 15), Tier("Diamond", 16, 20),
                ),
            )
            playSettlement(receipt, uploadSessionId, upload.startMs)
            return
        }
        renderHud()

        val url = serverUrl
        val tok = pairingToken
        uploadExecutor.execute {
            val res = runCatching {
                BridgeClient.uploadRecording(
                    serverUrl = url,
                    pairingToken = tok,
                    taskId = task.id,
                    durationMs = durationMs,
                    videoFile = videoFile,
                    imuFile = imuFile,
                )
            }
            if (res.isSuccess) {
                videoFile.delete()
                imuFile.delete()
            }

            uiHandler.post {
                if (isFinishing || isDestroyed) return@post
                if (uploadSessionId != captureSessionId || mode != HudMode.UPLOADING) {
                    return@post
                }
                res.onSuccess { receipt ->
                    uiHandler.removeCallbacks(retryAutoAdvanceRunnable)
                    if (receipt != null) {
                        discoveredBridgeUrl.set(url)
                        playSettlement(receipt, uploadSessionId, SystemClock.uptimeMillis())
                        return@post
                    } else {
                        mode = HudMode.RESULT_RETRY
                        uiHandler.postDelayed(retryAutoAdvanceRunnable, RETRY_AUTO_ADVANCE_MS)
                    }
                    wakeScreenBriefly()
                    renderHud()
                }.onFailure { err ->
                    Log.w(TAG, "Upload failed, kept ${videoFile.name} and ${imuFile.name}", err)
                    if (err is BridgeAuthException) {
                        debugTarget = ""
                        resetSessionFields()
                    }
                    showErrorHud("UPLOAD FAILED", "Video and motion data saved on glasses. Tap to continue.")
                }
            }
        }
    }

    private fun playSettlement(receipt: Receipt, uploadSessionId: Long, confirmedMs: Long) {
        settlement = HudScreenState.ResultPass(receipt)
        resetSessionFields()
        upload = upload.copy(result = settlement, confirmedMs = confirmedMs)
        fun stillUploading() = uploadSessionId == captureSessionId && mode == HudMode.UPLOADING &&
            !isFinishing && !isDestroyed
        uiHandler.postAtTime({
            if (stillUploading()) playCue(R.raw.reward_coins)
        }, upload.revealMs + UploadRenderer.COIN_MS)
        uiHandler.postAtTime({
            if (stillUploading()) {
                mode = HudMode.RESULT_PASS
                renderHud()
            }
        }, upload.revealMs + UploadRenderer.AWARD_MS)
        wakeScreenBriefly()
        renderHud()
    }

    private fun isConfirmKey(keyCode: Int): Boolean {
        return keyCode == KeyEvent.KEYCODE_ENTER ||
            keyCode == KeyEvent.KEYCODE_DPAD_CENTER
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if ((mode == HudMode.TASK_READY || mode == HudMode.RESULT_PASS) &&
            (keyCode == KeyEvent.KEYCODE_DPAD_LEFT || keyCode == KeyEvent.KEYCODE_DPAD_RIGHT)
        ) {
            if (event.repeatCount == 0) {
                confirmDownMode = null
                val pageDelta = if (keyCode == KeyEvent.KEYCODE_DPAD_LEFT) 1 else -1
                if (mode == HudMode.TASK_READY) {
                    guide = guide.browse(pageDelta)
                } else {
                    settlement = settlement.browse(pageDelta)
                }
                renderHud()
            }
            return true
        }

        if (isConfirmKey(keyCode)) {
            if (event.repeatCount == 0) {
                confirmDownMode = mode
                event.startTracking()
            }
            return true
        }

        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (event.repeatCount > 0) return true
            when (mode) {
                HudMode.RECORDING -> {
                    stopRecordingClip(cancel = true)
                    return true
                }

                HudMode.RESULT_PASS, HudMode.RESULT_RETRY -> {
                    advanceFromResultHud()
                    return true
                }

                HudMode.ERROR -> {
                    if (!hasCameraPermission()) {
                        finish()
                    } else {
                        dismissErrorHud()
                    }
                    return true
                }

                HudMode.UPLOADING, HudMode.CLAIMING -> return true

                HudMode.TASK_READY -> {
                    unpairAndReturnToScan()
                    return true
                }

                HudMode.QR_SCAN -> {
                    finish()
                    return true
                }
            }
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onKeyLongPress(keyCode: Int, event: KeyEvent): Boolean {
        if (isConfirmKey(keyCode)) {
            val downMode = confirmDownMode
            confirmDownMode = null
            if (downMode == mode) {
                when (mode) {
                    HudMode.TASK_READY, HudMode.RESULT_RETRY, HudMode.ERROR -> {
                        unpairAndReturnToScan()
                        return true
                    }

                    HudMode.RESULT_PASS -> {
                        advanceFromResultHud()
                        return true
                    }

                    else -> {}
                }
            }
        }
        return super.onKeyLongPress(keyCode, event)
    }

    override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean {
        if (isConfirmKey(keyCode)) {
            val downMode = confirmDownMode
            confirmDownMode = null
            if (event.isTracking &&
                !event.isCanceled &&
                (event.flags and KeyEvent.FLAG_CANCELED_LONG_PRESS) == 0 &&
                downMode == mode
            ) {
                when (mode) {
                    HudMode.TASK_READY -> {
                        currentTask?.let { startRecordingClip(it) }
                    }

                    HudMode.RECORDING -> {
                        if (!recordingPreparing && SystemClock.elapsedRealtime() - recordStartMs >= 750L) {
                            stopRecordingClip(cancel = false)
                        }
                    }

                    HudMode.RESULT_PASS, HudMode.RESULT_RETRY -> {
                        advanceFromResultHud()
                    }

                    HudMode.ERROR -> {
                        dismissErrorHud()
                    }

                    HudMode.QR_SCAN, HudMode.CLAIMING, HudMode.UPLOADING -> {}
                }
            }
            return true
        }
        return super.onKeyUp(keyCode, event)
    }

    private fun renderHud() {
        val nextState: HudScreenState = when (mode) {
            HudMode.QR_SCAN -> HudScreenState.QrScan(qrWarningLine)
            HudMode.CLAIMING -> HudScreenState.Claiming
            HudMode.TASK_READY -> guide
            HudMode.RECORDING -> HudScreenState.Recording(recordingElapsedSec)
            HudMode.UPLOADING -> upload
            HudMode.RESULT_PASS -> settlement
            HudMode.RESULT_RETRY -> HudScreenState.ResultRetry
            HudMode.ERROR -> HudScreenState.Error(errorTitle, errorDetail)
        }
        hudView.setScreenState(nextState)
        syncCamera()
    }

    private fun readBatteryPct(): Int {
        val pct = batteryManager.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        return pct.coerceIn(0, 100)
    }

    @Suppress("DEPRECATION")
    private fun wakeScreenBriefly() {
        if (!powerManager.isInteractive) return
        try {
            val wl = powerManager.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
                "rokidbounty:wakeup"
            )
            wl.setReferenceCounted(false)
            wl.acquire(3500L)
        } catch (err: Exception) {
            Log.w(TAG, "WakeLock acquire failed: ${err.message}")
        }
    }

    private fun hideSystemBars() {
        window.insetsController?.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
    }

    private fun savePairingPrefs(url: String, token: String) {
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SERVER_URL, url)
            .putString(KEY_PAIRING_TOKEN, token)
            .apply()
    }

    private fun clearPairingPrefs() {
        serverUrl = ""
        pairingToken = ""
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .clear()
            .apply()
    }
}
