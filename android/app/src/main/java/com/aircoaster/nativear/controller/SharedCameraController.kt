package com.aircoaster.nativear.controller

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.camera2.CameraAccessException
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.TotalCaptureResult
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Log
import android.view.Surface
import androidx.core.app.ActivityCompat
import com.aircoaster.nativear.tracking.HandTrackingEngine
import com.google.ar.core.SharedCamera

class SharedCameraController(
    private val activity: Activity,
    private val sessionController: ArCoreSessionController,
    private val handTrackingEngine: HandTrackingEngine,
    private val onArCoreActive: () -> Unit,
    private val onStatusChanged: (String) -> Unit = {},
) {
    companion object {
        private const val TAG = "SharedCameraController"
        private const val CPU_IMAGE_WIDTH = 640
        private const val CPU_IMAGE_HEIGHT = 480
    }

    private val cameraManager = activity.getSystemService(Context.CAMERA_SERVICE) as CameraManager

    private var sharedCamera: SharedCamera? = null
    private var cameraId: String? = null
    private var cameraDevice: CameraDevice? = null
    private var captureSession: CameraCaptureSession? = null
    private var cpuImageReader: ImageReader? = null
    private var previewCaptureRequestBuilder: CaptureRequest.Builder? = null
    private var backgroundThread: HandlerThread? = null
    private var backgroundHandler: Handler? = null

    @Volatile
    var arCoreActive: Boolean = false
        private set

    @Volatile
    var statusMessage: String = "Shared camera idle."
        private set

    @Volatile
    var sharedCameraState: String = "idle"
        private set

    @Volatile
    var rearCameraState: String = "closed"
        private set

    fun start() {
        val session = sessionController.ensureSession() ?: return
        if (backgroundThread == null) {
            val thread = HandlerThread("SharedCameraThread").apply { start() }
            backgroundThread = thread
            backgroundHandler = Handler(thread.looper)
        }

        sharedCamera = session.sharedCamera
        cameraId = session.cameraConfig.cameraId
        val resolvedCameraId = cameraId
        if (resolvedCameraId.isNullOrBlank()) {
            updateSharedCameraState("camera-id-missing", "ARCore did not provide a usable rear camera id.")
            return
        }

        val reader = ImageReader.newInstance(
            CPU_IMAGE_WIDTH,
            CPU_IMAGE_HEIGHT,
            android.graphics.ImageFormat.YUV_420_888,
            3,
        )
        reader.setOnImageAvailableListener({ imageReader ->
            val image = imageReader.acquireLatestImage() ?: return@setOnImageAvailableListener
            if (sharedCameraState != "frames-arriving") {
                updateSharedCameraState("frames-arriving", "Shared camera frames are arriving for hand tracking.")
            }
            handTrackingEngine.submitImage(
                image = image,
                rotationDegrees = rotationToDegrees(activity.windowManager.defaultDisplay.rotation),
                timestampMs = SystemClock.elapsedRealtime(),
            )
        }, backgroundHandler)
        cpuImageReader = reader

        sharedCamera?.setAppSurfaces(resolvedCameraId, listOf(reader.surface))
        updateSharedCameraState("prepared", "Shared camera prepared. Opening rear camera.")
        openCamera()
    }

    fun pause() {
        arCoreActive = false
        sessionController.pause()
        captureSession?.close()
        captureSession = null
        cameraDevice?.close()
        cameraDevice = null
        cpuImageReader?.close()
        cpuImageReader = null
        updateSharedCameraState("paused", "Shared camera paused.")
        updateRearCameraState("closed", "Rear camera closed.")
    }

    fun stop() {
        pause()
        backgroundThread?.quitSafely()
        backgroundThread = null
        backgroundHandler = null
    }

    @SuppressLint("MissingPermission")
    private fun openCamera() {
        if (ActivityCompat.checkSelfPermission(activity, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            updateSharedCameraState("permission-missing", "Camera permission missing.")
            return
        }

        val sharedCamera = sharedCamera ?: return
        val cameraId = cameraId ?: return
        val wrappedCallback = sharedCamera.createARDeviceStateCallback(cameraDeviceStateCallback, backgroundHandler)
        updateRearCameraState("opening", "Opening rear camera.")
        try {
            cameraManager.openCamera(cameraId, wrappedCallback, backgroundHandler)
        } catch (exception: Exception) {
            updateRearCameraState("open-failed", "Rear camera open failed: ${exception.message ?: "unknown error"}")
            Log.e(TAG, "Unable to open rear camera", exception)
        }
    }

    private fun createCameraPreviewSession() {
        val device = cameraDevice ?: return
        val sharedCamera = sharedCamera ?: return
        val reader = cpuImageReader ?: return

        try {
            previewCaptureRequestBuilder = device.createCaptureRequest(CameraDevice.TEMPLATE_RECORD)
            val surfaces = mutableListOf<Surface>().apply {
                addAll(sharedCamera.arCoreSurfaces)
                add(reader.surface)
            }
            surfaces.forEach { surface -> previewCaptureRequestBuilder?.addTarget(surface) }
            val wrappedCallback = sharedCamera.createARSessionStateCallback(cameraSessionStateCallback, backgroundHandler)
            device.createCaptureSession(surfaces, wrappedCallback, backgroundHandler)
        } catch (exception: CameraAccessException) {
            updateSharedCameraState("session-failed", "Unable to create shared preview session.")
            Log.e(TAG, "Unable to create shared preview session", exception)
        }
    }

    private fun setRepeatingCaptureRequest() {
        val request = previewCaptureRequestBuilder?.build() ?: return
        val session = captureSession ?: return
        try {
            session.setRepeatingRequest(request, cameraCaptureCallback, backgroundHandler)
        } catch (exception: CameraAccessException) {
            updateSharedCameraState("repeat-request-failed", "Unable to start repeating shared-camera request.")
            Log.e(TAG, "Unable to set repeating request", exception)
        }
    }

    private fun resumeArCore() {
        if (arCoreActive) {
            return
        }
        sessionController.resume()
        arCoreActive = true
        sharedCamera?.setCaptureCallback(cameraCaptureCallback, backgroundHandler)
        updateSharedCameraState("ar-active", "ARCore resumed on shared rear camera.")
        onArCoreActive()
    }

    private val cameraDeviceStateCallback = object : CameraDevice.StateCallback() {
        override fun onOpened(device: CameraDevice) {
            Log.d(TAG, "Camera opened: ${device.id}")
            updateRearCameraState("opened", "Rear camera opened.")
            cameraDevice = device
            createCameraPreviewSession()
        }

        override fun onDisconnected(device: CameraDevice) {
            updateRearCameraState("disconnected", "Rear camera disconnected.")
            cameraDevice = null
            device.close()
        }

        override fun onError(device: CameraDevice, error: Int) {
            Log.e(TAG, "Camera error: $error")
            updateRearCameraState("error", "Rear camera error: $error")
            cameraDevice = null
            device.close()
        }
    }

    private val cameraSessionStateCallback = object : CameraCaptureSession.StateCallback() {
        override fun onConfigured(session: CameraCaptureSession) {
            captureSession = session
            updateSharedCameraState("configured", "Shared capture session configured.")
            setRepeatingCaptureRequest()
        }
        override fun onConfigureFailed(session: CameraCaptureSession) {
            captureSession = null
            updateSharedCameraState("failed", message = "Shared capture session configuration failed.")
        }
        override fun onActive(session: CameraCaptureSession) {
            resumeArCore()
        }
    }

    private val cameraCaptureCallback = object : CameraCaptureSession.CaptureCallback() {
        override fun onCaptureCompleted(
            session: CameraCaptureSession,
            request: CaptureRequest,
            result: TotalCaptureResult,
        ) {
            super.onCaptureCompleted(session, request, result)
        }
    }

    private fun rotationToDegrees(rotation: Int): Int {
        return when (rotation) {
            Surface.ROTATION_90 -> 90
            Surface.ROTATION_180 -> 180
            Surface.ROTATION_270 -> 270
            else -> 0
        }
    }

    private fun updateSharedCameraState(state: String, message: String) {
        sharedCameraState = state
        statusMessage = message
        Log.d(TAG, message)
        onStatusChanged(message)
    }

    private fun updateRearCameraState(state: String, message: String) {
        rearCameraState = state
        statusMessage = message
        Log.d(TAG, message)
        onStatusChanged(message)
    }
}
