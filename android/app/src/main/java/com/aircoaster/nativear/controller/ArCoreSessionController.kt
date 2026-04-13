package com.aircoaster.nativear.controller

import android.app.Activity
import android.util.Log
import com.google.ar.core.ArCoreApk
import com.google.ar.core.Config
import com.google.ar.core.Session
import java.util.EnumSet

class ArCoreSessionController(
    private val activity: Activity,
) {
    companion object {
        private const val TAG = "ArCoreSessionController"
    }

    private var installRequested = false

    @Volatile
    var session: Session? = null
        private set

    @Volatile
    var statusMessage: String = "ARCore waiting to start."
        private set

    @Volatile
    var isSupportedOnDevice: Boolean = true
        private set

    fun ensureSession(): Session? {
        val existing = session
        if (existing != null) {
            statusMessage = "ARCore session ready."
            return existing
        }

        val availability = ArCoreApk.getInstance().checkAvailability(activity)
        when (availability) {
            ArCoreApk.Availability.SUPPORTED_INSTALLED -> {
                statusMessage = "ARCore installed."
                isSupportedOnDevice = true
            }
            ArCoreApk.Availability.SUPPORTED_APK_TOO_OLD,
            ArCoreApk.Availability.SUPPORTED_NOT_INSTALLED,
            -> {
                statusMessage = "Installing or updating Google Play Services for AR."
                isSupportedOnDevice = true
                val installStatus = ArCoreApk.getInstance().requestInstall(activity, !installRequested)
                installRequested = true
                if (installStatus != ArCoreApk.InstallStatus.INSTALLED) {
                    Log.w(TAG, "ARCore install still pending: $installStatus")
                    return null
                }
            }

            else -> {
                isSupportedOnDevice = false
                statusMessage = "ARCore is unsupported on this device."
                Log.e(TAG, "ARCore unsupported: $availability")
                return null
            }
        }

        return try {
            val createdSession = Session(activity, EnumSet.of(Session.Feature.SHARED_CAMERA))
            val config = Config(createdSession).apply {
                focusMode = Config.FocusMode.AUTO
                planeFindingMode = Config.PlaneFindingMode.HORIZONTAL_AND_VERTICAL
                lightEstimationMode = Config.LightEstimationMode.ENVIRONMENTAL_HDR
                depthMode = if (createdSession.isDepthModeSupported(Config.DepthMode.AUTOMATIC)) {
                    Config.DepthMode.AUTOMATIC
                } else {
                    Config.DepthMode.DISABLED
                }
            }
            createdSession.configure(config)
            session = createdSession
            statusMessage = "ARCore session configured with Shared Camera."
            Log.d(TAG, statusMessage)
            createdSession
        } catch (exception: Exception) {
            statusMessage = "Failed to create ARCore session: ${exception.message ?: "unknown error"}"
            Log.e(TAG, statusMessage, exception)
            null
        }
    }

    fun resume() {
        try {
            session?.resume()
            statusMessage = "ARCore session resumed."
        } catch (exception: Exception) {
            statusMessage = "Failed to resume ARCore: ${exception.message ?: "unknown error"}"
            Log.e(TAG, statusMessage, exception)
        }
    }

    fun pause() {
        try {
            session?.pause()
            statusMessage = "ARCore session paused."
        } catch (exception: Exception) {
            statusMessage = "Failed to pause ARCore cleanly."
            Log.e(TAG, statusMessage, exception)
        }
    }

    fun destroy() {
        session?.close()
        session = null
        statusMessage = "ARCore session closed."
    }
}
