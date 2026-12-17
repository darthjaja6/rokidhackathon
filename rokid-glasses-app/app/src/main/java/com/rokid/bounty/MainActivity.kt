package com.rokid.bounty

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Color
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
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
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.video.FallbackStrategy
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.camera.video.Recorder
import androidx.camera.video.Recording
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.Observer
import java.io.File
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
        private const val RESULT_AUTO_ADVANCE_MS = 2800L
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
    private var activeQrPrompt: String = ""
    private var qrSuppressSyncReplay: Boolean = false
    private var cameraSawError: Boolean = false
    private var cameraNeedsRebind: Boolean = false
    private var activeRecording: Recording? = null
    @Volatile
    private var captureSessionId: Long = 0L
    private var recordingPreparing = false
    @Volatile
    private var stoppingRecording = false
    private var cancelCurrentRecording = false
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
    private var settledPayout: Double = 0.0
    private var qrWarningLine: String = ""
    private var errorTitle: String = ""
    private var errorDetail: String = ""
    private var pollNetworkFailed = false
    private var consecutivePollErrors = 0

    private var pollActive = false
    private var pollInFlight = false
    private val discoveredBridgeUrl = java.util.concurrent.atomic.AtomicReference("")
    @Volatile
    private var debugStreamEnabled: Boolean = false
    private val debugProbeBusy = java.util.concurrent.atomic.AtomicBoolean(false)
    private val debugPostBusy = java.util.concurrent.atomic.AtomicBoolean(false)
    private val recordTickInFlight = java.util.concurrent.atomic.AtomicBoolean(false)
    private val arOverlayComposer = ArOverlayComposer()

    private lateinit var hudView: BountyHudView

    private val deferredHudSnapshotRunnable = Runnable {
        if (isFinishing || isDestroyed || !::hudView.isInitialized) return@Runnable
        val w = if (hudView.width > 0) hudView.width else ArOverlayComposer.HUD_W
        val h = if (hudView.height > 0) hudView.height else ArOverlayComposer.HUD_H
        if (hudView.isLayoutRequested || hudView.width <= 0 || hudView.height <= 0) {
            hudView.measure(
                View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY)
            )
            hudView.layout(0, 0, w, h)
        }
        arOverlayComposer.updateHudSnapshotOnUiThread(hudView)
    }

    private fun refreshHudSnapshot() {
        if (!::hudView.isInitialized) return
        uiHandler.removeCallbacks(deferredHudSnapshotRunnable)
        uiHandler.post(deferredHudSnapshotRunnable)
    }

    private val resultAutoAdvanceRunnable = Runnable {
        if (isFinishing || isDestroyed) return@Runnable
        advanceFromResultHud()
    }

    private val qrAnalyzer = QrAnalyzer(
        composer = arOverlayComposer,
        shouldScanQr = { mode == HudMode.QR_SCAN },
        shouldStreamArDebug = { debugStreamEnabled && arOverlayComposer.hasHudSnapshot() },
        onPairedPayload = { payload ->
            uiHandler.post { handleDecodedQr(payload) }
        },
        onArDebugJpeg = { jpegBytes ->
            dispatchArDebugFrame(jpegBytes)
        }
    )

    private val rebindCameraRunnable = Runnable {
        if (isFinishing || isDestroyed || !cameraNeedsRebind || !cameraAvailable) return@Runnable
        if (mode == HudMode.QR_SCAN) {
            bindQrCamera()
        } else {
            syncIdleDebugCamera()
        }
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
            if (mode == HudMode.QR_SCAN && qrWarningLine != activeQrPrompt) {
                qrWarningLine = activeQrPrompt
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

    private fun resolveTargetBridgeUrl(): String {
        val paired = serverUrl
        if (paired.isNotEmpty()) return paired
        val existing = discoveredBridgeUrl.get()
        if (existing.isNotEmpty()) return existing
        val found = try {
            BridgeClient.discoverBridgeUrl() ?: ""
        } catch (err: Exception) {
            Log.w(TAG, "Bridge UDP discovery error: ${err.message}")
            ""
        }
        if (found.isNotEmpty() && !discoveredBridgeUrl.compareAndSet("", found)) {
            return discoveredBridgeUrl.get()
        }
        return found
    }

    private fun clearDiscoveredBridgeOnQrError(failedTarget: String) {
        if (mode == HudMode.QR_SCAN && serverUrl.isEmpty()) {
            discoveredBridgeUrl.compareAndSet(failedTarget, "")
        }
    }

    private fun applyRemoteDebugFlag(enabled: Boolean) {
        if (enabled == debugStreamEnabled) return
        uiHandler.post {
            if (isFinishing || isDestroyed) return@post
            if (debugStreamEnabled != enabled) {
                debugStreamEnabled = enabled
                if (enabled) {
                    refreshHudSnapshot()
                }
                syncIdleDebugCamera()
            }
        }
    }

    private fun probeUnpairedDebugState() {
        if (debugStreamEnabled || mode != HudMode.QR_SCAN || isFinishing || isDestroyed) return
        if (!debugProbeBusy.compareAndSet(false, true)) return
        try {
            previewExecutor.execute {
                try {
                    val target = resolveTargetBridgeUrl()
                    if (target.isNotEmpty() && mode == HudMode.QR_SCAN) {
                        try {
                            val remoteDebug = BridgeClient.fetchDebugEnabled(target)
                            applyRemoteDebugFlag(remoteDebug)
                        } catch (err: Exception) {
                            Log.w(TAG, "Debug state probe error: ${err.message}")
                            clearDiscoveredBridgeOnQrError(target)
                        }
                    }
                } finally {
                    debugProbeBusy.set(false)
                }
            }
        } catch (_: RejectedExecutionException) {
            debugProbeBusy.set(false)
        }
    }

    private fun dispatchArDebugFrame(jpegBytes: ByteArray) {
        if (!debugStreamEnabled || isFinishing || isDestroyed) return
        if (!debugPostBusy.compareAndSet(false, true)) return
        try {
            previewExecutor.execute {
                try {
                    val target = resolveTargetBridgeUrl()
                    if (target.isNotEmpty() && debugStreamEnabled) {
                        try {
                            val remoteDebug = BridgeClient.postDebugFrameJpeg(target, jpegBytes)
                            applyRemoteDebugFlag(remoteDebug)
                        } catch (err: Exception) {
                            Log.w(TAG, "AR debug stream error: ${err.message}")
                            clearDiscoveredBridgeOnQrError(target)
                        }
                    }
                } finally {
                    debugPostBusy.set(false)
                }
            }
        } catch (_: RejectedExecutionException) {
            debugPostBusy.set(false)
        }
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

            val task = currentTask
            val url = serverUrl
            val tok = pairingToken
            val expectedSessionId = captureSessionId
            if (!recordingPreparing &&
                !stoppingRecording &&
                recordStartMs > 0L &&
                task != null &&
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
                            BridgeClient.reportRecordingState(url, tok, true, task.id, elapsedSec)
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
            if (mode == HudMode.QR_SCAN && hasCameraPermission() && !debugStreamEnabled) {
                probeUnpairedDebugState()
            }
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
                                uiHandler.removeCallbacks(resultAutoAdvanceRunnable)
                                resetSessionFields()
                                ensureCameraPermissionAndStart()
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
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.BLACK
        window.navigationBarColor = Color.BLACK

        powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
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

        hudView = BountyHudView(this) {
            if (debugStreamEnabled) {
                refreshHudSnapshot()
            }
        }.apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }
        setContentView(hudView)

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
        if (!pollActive) {
            pollActive = true
            uiHandler.post(pollRunnable)
        }
    }

    override fun onDestroy() {
        pollActive = false
        if (availabilityRegistered) {
            cameraManager.unregisterAvailabilityCallback(cameraAvailabilityCallback)
            availabilityRegistered = false
        }
        uiHandler.removeCallbacksAndMessages(null)
        abortActiveCapture()
        cameraLifecycle.destroy()
        arOverlayComposer.releaseUiResources()
        if (keepAliveLock?.isHeld == true) {
            keepAliveLock?.release()
        }
        try {
            cameraExecutor.execute { qrAnalyzer.close() }
        } catch (_: RejectedExecutionException) {
            qrAnalyzer.close()
        }
        cameraExecutor.shutdown()
        previewExecutor.shutdown()
        controlExecutor.shutdown()
        uploadExecutor.shutdown()
        super.onDestroy()
    }

    private fun unbindCamera() {
        uiHandler.removeCallbacks(rebindCameraRunnable)
        boundCameraRole = BoundCameraRole.NONE
        cameraSawError = false
        cameraNeedsRebind = false
        observedCameraInfo?.cameraState?.removeObserver(cameraStateObserver)
        observedCameraInfo = null
        cameraProvider?.unbindAll()
        cameraLifecycle.deactivate()
    }

    private fun abortActiveCapture() {
        captureSessionId += 1
        uiHandler.removeCallbacks(recordTickRunnable)
        cancelCurrentRecording = true
        activeRecording?.stop()
        activeRecording = null
        recordingPreparing = false
        stoppingRecording = false
        recordStartMs = 0L
        recordingElapsedSec = 0
        imuRecorder.stop()
        unbindCamera()
    }

    private fun resetSessionFields() {
        clearPairingPrefs()
        currentTask = null
        consecutivePollErrors = 0
        pollNetworkFailed = false
    }

    private fun hasCameraPermission(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    private fun ensureCameraPermissionAndStart(qrPrompt: String = "") {
        if (isFinishing || isDestroyed) return
        if (!hasCameraPermission()) {
            requestCameraPermission.launch(Manifest.permission.CAMERA)
            return
        }
        if (serverUrl.isNotEmpty() && pairingToken.isNotEmpty()) {
            resumeSavedSession()
        } else {
            enterQrScanMode(qrPrompt)
        }
    }

    private fun unpairAndReturnToScan() {
        uiHandler.removeCallbacks(resultAutoAdvanceRunnable)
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

    private fun enterQrScanMode(warning: String) {
        if (isFinishing || isDestroyed) return
        uiHandler.removeCallbacks(resultAutoAdvanceRunnable)
        if (!hasCameraPermission()) {
            requestCameraPermission.launch(Manifest.permission.CAMERA)
            return
        }
        abortActiveCapture()
        discoveredBridgeUrl.set("")
        activeQrPrompt = warning
        qrWarningLine = warning
        mode = HudMode.QR_SCAN
        qrAnalyzer.reset()
        renderHud()
        bindQrCamera()
    }

    @SuppressLint("ExperimentalCamera2Interop")
    private fun bindQrCamera() {
        if (isFinishing || isDestroyed || mode != HudMode.QR_SCAN) return
        val provider = cameraProvider ?: return
        unbindCamera()
        qrAnalyzer.reset()

        @Suppress("DEPRECATION")
        val analysisBuilder = ImageAnalysis.Builder()
            .setTargetResolution(Size(3024, 4032))
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
        Camera2Interop.Extender(analysisBuilder)
            .setCaptureRequestOption(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, Range(15, 15))
            .setCaptureRequestOption(CaptureRequest.CONTROL_AE_EXPOSURE_COMPENSATION, -3)
        val analysis = analysisBuilder.build().also {
            it.setAnalyzer(cameraExecutor, qrAnalyzer)
        }

        cameraLifecycle.activate()
        val camera = provider.bindToLifecycle(cameraLifecycle, CameraSelector.DEFAULT_BACK_CAMERA, analysis)
        boundCameraRole = BoundCameraRole.QR_SCAN
        observedCameraInfo = camera.cameraInfo
        qrSuppressSyncReplay = true
        try {
            camera.cameraInfo.cameraState.observe(cameraLifecycle, cameraStateObserver)
        } finally {
            qrSuppressSyncReplay = false
        }
    }

    private fun syncIdleDebugCamera() {
        if (isFinishing || isDestroyed) return
        if (mode == HudMode.QR_SCAN || mode == HudMode.RECORDING || recordingPreparing || activeRecording != null) {
            return
        }
        if (!debugStreamEnabled || !hasCameraPermission()) {
            if (boundCameraRole == BoundCameraRole.IDLE_DEBUG) {
                unbindCamera()
            }
            return
        }
        if (boundCameraRole == BoundCameraRole.IDLE_DEBUG) return
        val provider = cameraProvider ?: return
        unbindCamera()
        qrAnalyzer.reset()

        @Suppress("DEPRECATION")
        val analysis = ImageAnalysis.Builder()
            .setTargetResolution(Size(540, 720))
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .build()
            .also { it.setAnalyzer(cameraExecutor, qrAnalyzer) }

        cameraLifecycle.activate()
        val camera = provider.bindToLifecycle(cameraLifecycle, CameraSelector.DEFAULT_BACK_CAMERA, analysis)
        boundCameraRole = BoundCameraRole.IDLE_DEBUG
        observedCameraInfo = camera.cameraInfo
        qrSuppressSyncReplay = true
        try {
            camera.cameraInfo.cameraState.observe(cameraLifecycle, cameraStateObserver)
        } finally {
            qrSuppressSyncReplay = false
        }
    }

    private fun handleDecodedQr(payload: PairingPayload) {
        if (isFinishing || isDestroyed || mode != HudMode.QR_SCAN) return
        uiHandler.removeCallbacks(resultAutoAdvanceRunnable)
        discoveredBridgeUrl.set(payload.serverUrl)
        unbindCamera()
        mode = HudMode.CLAIMING
        wakeScreenBriefly()
        renderHud()

        val bat = readBatteryPct()
        controlExecutor.execute {
            val result = runCatching {
                BridgeClient.pair(
                    serverUrl = payload.serverUrl,
                    pairingToken = payload.pairingToken,
                    deviceId = deviceId,
                    batteryPct = bat,
                )
            }
            uiHandler.post {
                if (isFinishing || isDestroyed || mode != HudMode.CLAIMING) return@post
                result.onSuccess { snap ->
                    val task = checkNotNull(snap.activeTask) { "Claim response missing activeTask" }
                    serverUrl = payload.serverUrl
                    pairingToken = payload.pairingToken
                    savePairingPrefs(serverUrl, pairingToken)
                    debugStreamEnabled = snap.debugEnabled
                    consecutivePollErrors = 0
                    pollNetworkFailed = false
                    currentTask = task
                    mode = HudMode.TASK_READY
                    renderHud()
                }.onFailure { err ->
                    val msg = when (err) {
                        is BridgeAuthException -> "QR EXPIRED · REOPEN TASK ON WEB"
                        is BridgeConflictException -> "NO PENDING TASK · REOPEN QR ON WEB"
                        else -> "CLAIM FAILED · CHECK WI-FI"
                    }
                    enterQrScanMode(msg)
                }
            }
        }
    }

    private fun resumeSavedSession() {
        if (isFinishing || isDestroyed) return
        uiHandler.removeCallbacks(resultAutoAdvanceRunnable)
        unbindCamera()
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
                        enterQrScanMode("")
                    }
                }.onFailure {
                    resetSessionFields()
                    enterQrScanMode("")
                }
            }
        }
    }

    private fun applyPollSnapshot(snap: PollSnapshot, initial: Boolean = false) {
        val task = snap.activeTask
        if (!snap.paired || task == null) {
            uiHandler.removeCallbacks(resultAutoAdvanceRunnable)
            resetSessionFields()
            ensureCameraPermissionAndStart()
            return
        }

        if (debugStreamEnabled != snap.debugEnabled) {
            debugStreamEnabled = snap.debugEnabled
            if (debugStreamEnabled) {
                refreshHudSnapshot()
            }
            syncIdleDebugCamera()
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
            mode = HudMode.TASK_READY
            renderHud()
        }
    }

    private fun advanceFromResultHud() {
        uiHandler.removeCallbacks(resultAutoAdvanceRunnable)
        when (mode) {
            HudMode.RESULT_PASS -> {
                ensureCameraPermissionAndStart()
            }

            HudMode.RESULT_RETRY -> {
                val task = currentTask
                if (task != null &&
                    serverUrl.isNotEmpty() &&
                    pairingToken.isNotEmpty() &&
                    hasCameraPermission()
                ) {
                    mode = HudMode.TASK_READY
                    renderHud()
                } else {
                    resetSessionFields()
                    ensureCameraPermissionAndStart()
                }
            }

            else -> {}
        }
    }

    private fun showErrorHud(title: String, detail: String) {
        uiHandler.removeCallbacks(resultAutoAdvanceRunnable)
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

    @SuppressLint("ExperimentalCamera2Interop")
    private fun startRecordingClip(task: HudTask) {
        if (isFinishing || isDestroyed) return
        if (!hasCameraPermission()) {
            ensureCameraPermissionAndStart()
            return
        }
        val provider = cameraProvider ?: return
        if (recordingPreparing || stoppingRecording || activeRecording != null) return

        uiHandler.removeCallbacks(resultAutoAdvanceRunnable)
        val sessionId = ++captureSessionId
        unbindCamera()
        val recorder = Recorder.Builder()
            .setQualitySelector(
                QualitySelector.from(
                    Quality.FHD,
                    FallbackStrategy.higherQualityOrLowerThan(Quality.FHD)
                )
            )
            .build()
        val videoCaptureBuilder = VideoCapture.Builder(recorder)
        Camera2Interop.Extender(videoCaptureBuilder).setCaptureRequestOption(
            CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE,
            Range(30, 30)
        )
        val videoCapture = videoCaptureBuilder.build()
        cameraLifecycle.activate()
        if (debugStreamEnabled) {
            qrAnalyzer.reset()
            @Suppress("DEPRECATION")
            val debugAnalysis = ImageAnalysis.Builder()
                .setTargetResolution(Size(480, 640))
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .build()
                .also { it.setAnalyzer(cameraExecutor, qrAnalyzer) }
            provider.bindToLifecycle(
                cameraLifecycle,
                CameraSelector.DEFAULT_BACK_CAMERA,
                videoCapture,
                debugAnalysis
            )
        } else {
            provider.bindToLifecycle(cameraLifecycle, CameraSelector.DEFAULT_BACK_CAMERA, videoCapture)
        }
        boundCameraRole = BoundCameraRole.RECORDING

        val clipDir = File(cacheDir, "clips").apply { mkdirs() }
        val stamp = System.currentTimeMillis()
        val videoFile = File(clipDir, "pov_${task.id}_$stamp.mp4")
        val imuFile = File(clipDir, "imu_${task.id}_$stamp.jsonl")

        recordingPreparing = true
        stoppingRecording = false
        cancelCurrentRecording = false
        recordStartMs = 0L
        recordingElapsedSec = 0
        mode = HudMode.RECORDING
        renderHud()
        uiHandler.removeCallbacks(recordTickRunnable)
        uiHandler.post(recordTickRunnable)

        val outputOptions = FileOutputOptions.Builder(videoFile).build()
        activeRecording = videoCapture.output
            .prepareRecording(this, outputOptions)
            .start(ContextCompat.getMainExecutor(this)) { event ->
                if (sessionId != captureSessionId) {
                    if (event is VideoRecordEvent.Finalize) {
                        videoFile.delete()
                        imuFile.delete()
                    }
                    return@start
                }
                when (event) {
                    is VideoRecordEvent.Start -> {
                        if (stoppingRecording || cancelCurrentRecording) return@start
                        try {
                            imuRecorder.start(imuFile)
                        } catch (err: Exception) {
                            abortActiveCapture()
                            videoFile.delete()
                            imuFile.delete()
                            showErrorHud("IMU SENSOR ERROR", err.message ?: "100Hz IMU failed to initialize.")
                            return@start
                        }
                        recordingPreparing = false
                        recordStartMs = SystemClock.elapsedRealtime()
                        uiHandler.removeCallbacks(recordTickRunnable)
                        uiHandler.post(recordTickRunnable)
                    }

                    is VideoRecordEvent.Finalize -> {
                        uiHandler.removeCallbacks(recordTickRunnable)
                        imuRecorder.stop()
                        val durationMs = if (recordStartMs > 0L) {
                            (SystemClock.elapsedRealtime() - recordStartMs).coerceAtLeast(0L)
                        } else {
                            0L
                        }
                        activeRecording = null
                        recordingPreparing = false
                        stoppingRecording = false
                        recordStartMs = 0L
                        recordingElapsedSec = 0
                        unbindCamera()

                        val url = serverUrl
                        val tok = pairingToken
                        if (url.isNotEmpty() && tok.isNotEmpty()) {
                            controlExecutor.execute {
                                try {
                                    BridgeClient.reportRecordingState(url, tok, false, task.id, 0)
                                } catch (err: Exception) {
                                    Log.w(TAG, "Failed to report recording stop: ${err.message}")
                                }
                            }
                        }

                        if (cancelCurrentRecording) {
                            videoFile.delete()
                            imuFile.delete()
                            mode = HudMode.TASK_READY
                            renderHud()
                        } else if (event.hasError()) {
                            videoFile.delete()
                            imuFile.delete()
                            showErrorHud(
                                "CAMERA RECORD ERROR",
                                "CameraX error code ${event.error}. Tap touchpad to return to task."
                            )
                        } else {
                            uploadFinishedClip(task, durationMs, videoFile, imuFile)
                        }
                    }
                }
            }
    }

    private fun stopRecordingClip(cancel: Boolean) {
        val rec = activeRecording ?: return
        if (stoppingRecording) return
        if (!cancel && (recordingPreparing || recordStartMs <= 0L || SystemClock.elapsedRealtime() - recordStartMs < 750L)) {
            return
        }
        stoppingRecording = true
        cancelCurrentRecording = cancel
        rec.stop()
    }

    private fun uploadFinishedClip(
        task: HudTask,
        durationMs: Long,
        videoFile: File,
        imuFile: File,
    ) {
        val uploadSessionId = captureSessionId
        mode = HudMode.UPLOADING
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
            videoFile.delete()
            imuFile.delete()

            uiHandler.post {
                if (isFinishing || isDestroyed) return@post
                if (uploadSessionId != captureSessionId || mode != HudMode.UPLOADING) {
                    return@post
                }
                res.onSuccess { verdict ->
                    uiHandler.removeCallbacks(resultAutoAdvanceRunnable)
                    if (verdict.passed) {
                        settledPayout = verdict.payout
                        resetSessionFields()
                        mode = HudMode.RESULT_PASS
                    } else {
                        mode = HudMode.RESULT_RETRY
                    }
                    wakeScreenBriefly()
                    renderHud()
                    uiHandler.postDelayed(resultAutoAdvanceRunnable, RESULT_AUTO_ADVANCE_MS)
                }.onFailure { err ->
                    if (err is BridgeAuthException) {
                        resetSessionFields()
                        ensureCameraPermissionAndStart()
                    } else {
                        showErrorHud(
                            "WI-FI UPLOAD FAILED",
                            err.message?.take(80) ?: "Could not reach bridge server."
                        )
                    }
                }
            }
        }
    }

    private fun isConfirmKey(keyCode: Int): Boolean {
        return keyCode == KeyEvent.KEYCODE_ENTER ||
            keyCode == KeyEvent.KEYCODE_DPAD_CENTER
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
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
                        stopRecordingClip(cancel = false)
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
            HudMode.TASK_READY -> {
                val task = checkNotNull(currentTask) { "HudMode.TASK_READY requires non-null currentTask" }
                HudScreenState.TaskReady(task)
            }
            HudMode.RECORDING -> HudScreenState.Recording(recordingElapsedSec)
            HudMode.UPLOADING -> HudScreenState.Uploading
            HudMode.RESULT_PASS -> HudScreenState.ResultPass(settledPayout)
            HudMode.RESULT_RETRY -> HudScreenState.ResultRetry
            HudMode.ERROR -> HudScreenState.Error(errorTitle, errorDetail)
        }
        hudView.setScreenState(nextState)
        refreshHudSnapshot()
        syncIdleDebugCamera()
    }

    private fun readBatteryPct(): Int {
        val pct = batteryManager.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        return pct.coerceIn(0, 100)
    }

    @Suppress("DEPRECATION")
    private fun wakeScreenBriefly() {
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
