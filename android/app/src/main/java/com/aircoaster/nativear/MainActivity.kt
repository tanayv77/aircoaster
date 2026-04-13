package com.aircoaster.nativear

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import android.util.Log
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.aircoaster.nativear.controller.ArCoreSessionController
import com.aircoaster.nativear.controller.SharedCameraController
import com.aircoaster.nativear.databinding.ActivityMainBinding
import com.aircoaster.nativear.interaction.DefaultHandInteractionController
import com.aircoaster.nativear.model.HudState
import com.aircoaster.nativear.model.InteractionTool
import com.aircoaster.nativear.model.PrimitiveType
import com.aircoaster.nativear.renderer.ArRenderer
import com.aircoaster.nativear.state.DefaultAnchorRepository
import com.aircoaster.nativear.tracking.MediapipeHandTrackingEngine
import com.aircoaster.nativear.util.DisplayRotationHelper
import kotlinx.coroutines.launch

class MainActivity : AppCompatActivity() {
    companion object {
        private const val TAG = "MainActivity"
    }

    private lateinit var binding: ActivityMainBinding
    private lateinit var displayRotationHelper: DisplayRotationHelper
    private lateinit var sessionController: ArCoreSessionController
    private lateinit var sharedCameraController: SharedCameraController
    private lateinit var handTrackingEngine: MediapipeHandTrackingEngine
    private lateinit var anchorRepository: DefaultAnchorRepository
    private lateinit var interactionController: DefaultHandInteractionController
    private lateinit var renderer: ArRenderer

    private var runtimeStarted = false
    private var lastRuntimeStatusMessage: String? = null

    private val cameraPermissionLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) {
            updateRuntimeStatus("Camera permission granted. Starting shared-camera AR.")
            startNativeRuntime()
        } else {
            Log.w(TAG, "Camera permission denied by user.")
            updateRuntimeStatus("Camera permission denied. Open Android Settings > Apps > AirCoaster Native AR > Permissions and enable Camera.")
            Toast.makeText(this, "Camera permission is required for ARCore and hand tracking.", Toast.LENGTH_LONG).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        updateRuntimeStatus("Bootstrapping native AR runtime.")

        displayRotationHelper = DisplayRotationHelper(this)
        sessionController = ArCoreSessionController(this)
        anchorRepository = DefaultAnchorRepository()
        handTrackingEngine = MediapipeHandTrackingEngine(this)
        interactionController = DefaultHandInteractionController(anchorRepository) { sessionController.session }
        renderer = ArRenderer(
            sessionProvider = { sessionController.session },
            displayRotationHelper = displayRotationHelper,
            anchorRepository = anchorRepository,
            interactionController = interactionController,
        )
        sharedCameraController = SharedCameraController(
            activity = this,
            sessionController = sessionController,
            handTrackingEngine = handTrackingEngine,
            onArCoreActive = {
                runOnUiThread {
                    updateRuntimeStatus("Rear camera active. ARCore tracking is live.")
                }
            },
            onStatusChanged = { message ->
                runOnUiThread {
                    updateRuntimeStatus(message)
                }
            },
        )

        configureGlSurfaceView()
        bindHudControls()
        observeState()
    }

    override fun onResume() {
        super.onResume()
        displayRotationHelper.onResume()
        binding.glSurfaceView.onResume()
        ensureCameraPermissionAndStart()
    }

    override fun onPause() {
        binding.glSurfaceView.onPause()
        displayRotationHelper.onPause()
        sharedCameraController.pause()
        handTrackingEngine.stop()
        runtimeStarted = false
        super.onPause()
    }

    override fun onDestroy() {
        sharedCameraController.stop()
        sessionController.destroy()
        super.onDestroy()
    }

    private fun configureGlSurfaceView() {
        binding.glSurfaceView.preserveEGLContextOnPause = true
        binding.glSurfaceView.setEGLContextClientVersion(2)
        binding.glSurfaceView.setRenderer(renderer)
        binding.glSurfaceView.renderMode = android.opengl.GLSurfaceView.RENDERMODE_CONTINUOUSLY
    }

    private fun bindHudControls() {
        binding.toolToggleGroup.check(binding.toolPlaceButton.id)
        binding.toolToggleGroup.addOnButtonCheckedListener { _, checkedId, isChecked ->
            if (!isChecked) return@addOnButtonCheckedListener
            val tool = when (checkedId) {
                binding.toolMoveButton.id -> InteractionTool.MOVE
                binding.toolResizeButton.id -> InteractionTool.RESIZE
                else -> InteractionTool.PLACE
            }
            interactionController.updateTool(tool)
        }

        binding.primitiveToggleGroup.check(binding.primitiveBoxButton.id)
        binding.primitiveToggleGroup.addOnButtonCheckedListener { _, checkedId, isChecked ->
            if (!isChecked) return@addOnButtonCheckedListener
            val primitiveType = when (checkedId) {
                binding.primitiveSphereButton.id -> PrimitiveType.SPHERE
                binding.primitiveCylinderButton.id -> PrimitiveType.CYLINDER
                binding.primitiveAnchorButton.id -> PrimitiveType.ANCHOR
                else -> PrimitiveType.BOX
            }
            interactionController.updateSelectedPrimitive(primitiveType)
        }

        binding.deleteSelectedButton.setOnClickListener {
            anchorRepository.deleteSelected()
        }
        binding.clearAllButton.setOnClickListener {
            anchorRepository.clearAll()
            interactionController.reset()
        }
        binding.resetSessionButton.setOnClickListener {
            anchorRepository.clearAll()
            interactionController.reset()
            sharedCameraController.stop()
            sessionController.destroy()
            runtimeStarted = false
            ensureCameraPermissionAndStart()
        }
    }

    private fun observeState() {
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch {
                    handTrackingEngine.latestState.collect { state ->
                        interactionController.onHandState(state)
                        when {
                            state.statusMessage != null && state.trackingQuality == com.aircoaster.nativear.model.TrackingQuality.UNAVAILABLE -> {
                                updateRuntimeStatus("${state.statusMessage} AR remains active, but hand interaction is degraded.")
                            }
                            state.trackingQuality == com.aircoaster.nativear.model.TrackingQuality.UNSTABLE && state.statusMessage != null -> {
                                updateRuntimeStatus(state.statusMessage)
                            }
                            state.statusMessage?.contains("Waiting for shared-camera frames", ignoreCase = true) == true -> {
                                updateRuntimeStatus(state.statusMessage)
                            }
                            state.trackingQuality == com.aircoaster.nativear.model.TrackingQuality.STABLE -> {
                                updateRuntimeStatus("AR active. Hand tracking locked.")
                            }
                            state.trackingQuality == com.aircoaster.nativear.model.TrackingQuality.SEARCHING -> {
                                updateRuntimeStatus("AR active. Rear camera feed is live; hand tracker is searching.")
                            }
                        }
                    }
                }
                launch {
                    interactionController.hudState.collect(::renderHud)
                }
            }
        }
    }

    private fun renderHud(state: HudState) {
        binding.statusObjectType.text = "Object: ${label(state.selectedPrimitive.name)}"
        binding.statusTool.text = "Tool: ${label(state.tool.name)}"
        binding.statusTracking.text = state.handSummary.replaceFirstChar { if (it.isLowerCase()) it.titlecase() else it.toString() }
        binding.statusSelection.text = state.selectedObjectLabel
        binding.statusInstruction.text = state.instructionText
        val modeLabel = if (state.trackingQuality == com.aircoaster.nativear.model.TrackingQuality.UNAVAILABLE) "degraded-hand-mode" else "normal-hand-mode"
        binding.statusDiagnostics.text =
            "${state.diagnosticsText} | SharedCam: ${sharedCameraController.sharedCameraState} | RearCam: ${sharedCameraController.rearCameraState} | Mode: $modeLabel"
    }

    private fun ensureCameraPermissionAndStart() {
        val permissionState = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
        if (permissionState == PackageManager.PERMISSION_GRANTED) {
            updateRuntimeStatus("Camera permission already granted. Starting ARCore shared-camera flow.")
            startNativeRuntime()
        } else {
            updateRuntimeStatus("Camera permission required before ARCore and hand tracking can start.")
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private fun startNativeRuntime() {
        if (runtimeStarted) {
            return
        }
        if (sessionController.ensureSession() == null) {
            val message = sessionController.statusMessage
            updateRuntimeStatus(message)
            Toast.makeText(this, message, Toast.LENGTH_LONG).show()
            return
        }

        handTrackingEngine.start()
        sharedCameraController.start()
        runtimeStarted = true
        updateRuntimeStatus(sharedCameraController.statusMessage)
    }

    private fun label(raw: String): String {
        return raw.lowercase().replaceFirstChar { if (it.isLowerCase()) it.titlecase() else it.toString() }
    }

    private fun updateRuntimeStatus(message: String) {
        if (lastRuntimeStatusMessage == message) {
            return
        }
        lastRuntimeStatusMessage = message
        binding.statusRuntime.text = "Runtime: $message"
        Log.d(TAG, message)
    }
}
