package com.aircoaster.nativear.tracking

import android.content.Context
import android.graphics.Bitmap
import android.media.Image
import android.os.SystemClock
import android.util.Log
import com.aircoaster.nativear.model.HandPoint
import com.aircoaster.nativear.model.HandPoseState
import com.aircoaster.nativear.model.TrackingQuality
import com.aircoaster.nativear.util.AdaptivePointFilter
import com.aircoaster.nativear.util.AdaptiveScalarFilter
import com.aircoaster.nativear.util.MathUtils
import com.aircoaster.nativear.util.Yuv420Converter
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.framework.image.MPImage
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarkerResult
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.hypot
import kotlin.math.max

class MediapipeHandTrackingEngine(
    context: Context,
) : HandTrackingEngine {
    companion object {
        private const val TAG = "HandTrackingEngine"
        private const val INDEX_TIP = 8
        private const val THUMB_TIP = 4
        private const val INDEX_MCP = 5
        private const val PINKY_MCP = 17
        private const val SEARCH_CONFIDENCE = 0.45f
        private const val UNSTABLE_CONFIDENCE = 0.6f
        private const val STABLE_CONFIDENCE = 0.7f
        private const val REACQUIRE_STABILIZATION_MS = 320L
        private const val MIN_STABLE_RESULTS = 4
        private const val LOST_HAND_GRACE_MS = 180L
    }

    private val appContext = context.applicationContext
    private val executor = Executors.newSingleThreadExecutor()
    private val latestStateFlow = MutableStateFlow(HandPoseState())
    private val indexFilter = AdaptivePointFilter(
        slowAlpha = 0.12f,
        fastAlpha = 0.36f,
        motionThreshold = 0.016f,
        outlierThreshold = 0.16f,
    )
    private val thumbFilter = AdaptivePointFilter(
        slowAlpha = 0.12f,
        fastAlpha = 0.34f,
        motionThreshold = 0.016f,
        outlierThreshold = 0.18f,
    )
    private val pinchFilter = AdaptivePointFilter(
        slowAlpha = 0.1f,
        fastAlpha = 0.28f,
        motionThreshold = 0.014f,
        outlierThreshold = 0.14f,
    )
    private val pinchDistanceFilter = AdaptiveScalarFilter(
        slowAlpha = 0.12f,
        fastAlpha = 0.26f,
        motionThreshold = 0.01f,
        outlierThreshold = 0.08f,
    )
    private val palmSpanFilter = AdaptiveScalarFilter(
        slowAlpha = 0.16f,
        fastAlpha = 0.32f,
        motionThreshold = 0.012f,
        outlierThreshold = 0.1f,
    )
    private val processing = AtomicBoolean(false)

    @Volatile
    private var handLandmarker: HandLandmarker? = null

    @Volatile
    private var stabilizationUntilMs: Long = 0L

    @Volatile
    private var stableResultCount: Int = 0

    @Volatile
    private var lastHandSeenElapsedMs: Long = 0L

    override val latestState: StateFlow<HandPoseState> = latestStateFlow

    override fun start() {
        if (handLandmarker != null) {
            return
        }

        try {
            val baseOptions = BaseOptions.builder()
                .setModelAssetPath("hand_landmarker.task")
                .build()

            val options = HandLandmarker.HandLandmarkerOptions.builder()
                .setBaseOptions(baseOptions)
                .setRunningMode(RunningMode.LIVE_STREAM)
                .setNumHands(2)
                .setMinHandDetectionConfidence(0.55f)
                .setMinHandPresenceConfidence(0.55f)
                .setMinTrackingConfidence(0.55f)
                .setResultListener(::onHandResult)
                .setErrorListener { error ->
                    Log.e(TAG, "MediaPipe runtime error: $error")
                    latestStateFlow.value = latestStateFlow.value.copy(
                        stable = false,
                        trackingQuality = TrackingQuality.UNAVAILABLE,
                        statusMessage = "Hand tracking unavailable: $error",
                    )
                }
                .build()

            handLandmarker = HandLandmarker.createFromOptions(appContext, options)
            latestStateFlow.value = latestStateFlow.value.copy(
                trackingQuality = TrackingQuality.SEARCHING,
                statusMessage = "Hand tracker ready. Waiting for shared-camera frames.",
            )
            Log.d(TAG, "MediaPipe Hand Landmarker initialized.")
        } catch (exception: Exception) {
            Log.e(TAG, "Failed to initialize Hand Landmarker", exception)
            latestStateFlow.value = latestStateFlow.value.copy(
                stable = false,
                trackingQuality = TrackingQuality.UNAVAILABLE,
                statusMessage = "Hand tracking failed to initialize: ${exception.message ?: "unknown error"}",
            )
        }
    }

    override fun stop() {
        handLandmarker?.close()
        handLandmarker = null
        stabilizationUntilMs = 0L
        stableResultCount = 0
        lastHandSeenElapsedMs = 0L
        processing.set(false)
        indexFilter.reset()
        thumbFilter.reset()
        pinchFilter.reset()
        pinchDistanceFilter.reset()
        palmSpanFilter.reset()
        latestStateFlow.value = HandPoseState()
    }

    override fun submitImage(image: Image, rotationDegrees: Int, timestampMs: Long) {
        val landmarker = handLandmarker
        if (landmarker == null || !processing.compareAndSet(false, true)) {
            image.close()
            return
        }

        executor.execute {
            try {
                val bitmap = Yuv420Converter.imageToBitmap(image, rotationDegrees)
                image.close()
                submitBitmap(landmarker, bitmap, timestampMs)
            } catch (_: Exception) {
                runCatching { image.close() }
                latestStateFlow.value = latestStateFlow.value.copy(
                    stable = false,
                    trackingQuality = TrackingQuality.UNSTABLE,
                    statusMessage = "Dropped a camera frame while tracking hand.",
                )
            } finally {
                processing.set(false)
            }
        }
    }

    private fun submitBitmap(landmarker: HandLandmarker, bitmap: Bitmap, timestampMs: Long) {
        val mpImage = BitmapImageBuilder(bitmap).build()
        landmarker.detectAsync(mpImage, timestampMs)
    }

    private fun onHandResult(result: HandLandmarkerResult, inputImage: MPImage) {
        val now = SystemClock.elapsedRealtime()
        val landmarks = result.landmarks()
        if (landmarks.isEmpty()) {
            stableResultCount = 0
            val recentlyTracked = lastHandSeenElapsedMs != 0L && now - lastHandSeenElapsedMs <= LOST_HAND_GRACE_MS
            latestStateFlow.value = latestStateFlow.value.copy(
                confidence = 0f,
                stable = false,
                trackingQuality = if (recentlyTracked) TrackingQuality.UNSTABLE else TrackingQuality.SEARCHING,
                visibleHands = 0,
                timestampMs = result.timestampMs(),
                statusMessage = if (recentlyTracked) {
                    "Hand lost briefly. Keep one hand visible and steady."
                } else {
                    "No hand detected in the rear camera feed."
                },
            )
            return
        }

        val primaryLandmarks = landmarks.first()
        val handedness = result.handedness().firstOrNull()?.firstOrNull()
        val handednessLabel = handedness?.categoryName()
        val confidence = handedness?.score() ?: 0f
        val indexPoint = normalized(primaryLandmarks[INDEX_TIP])
        val thumbPoint = normalized(primaryLandmarks[THUMB_TIP])
        val indexMcp = normalized(primaryLandmarks[INDEX_MCP])
        val pinkyMcp = normalized(primaryLandmarks[PINKY_MCP])

        if (latestStateFlow.value.visibleHands == 0) {
            stabilizationUntilMs = now + REACQUIRE_STABILIZATION_MS
            stableResultCount = 0
        }

        val filteredIndex = indexFilter.filter(indexPoint)
        val filteredThumb = thumbFilter.filter(thumbPoint)
        val pinchPoint = pinchFilter.filter(
            HandPoint(
                x = (filteredIndex.x + filteredThumb.x) * 0.5f,
                y = (filteredIndex.y + filteredThumb.y) * 0.5f,
            ),
        )
        val rawDistance = hypot(filteredIndex.x - filteredThumb.x, filteredIndex.y - filteredThumb.y)
        val pinchDistance = pinchDistanceFilter.filter(rawDistance)
        val rawPalmSpan = hypot(indexMcp.x - pinkyMcp.x, indexMcp.y - pinkyMcp.y)
        val palmSpan = palmSpanFilter.filter(max(rawPalmSpan, 0.08f))
        val pinchRatio = pinchDistance / max(palmSpan, 0.08f)
        val interactionReady = confidence >= STABLE_CONFIDENCE && now >= stabilizationUntilMs
        stableResultCount = when {
            interactionReady -> (stableResultCount + 1).coerceAtMost(MIN_STABLE_RESULTS)
            confidence >= UNSTABLE_CONFIDENCE -> 1
            else -> 0
        }
        val stable = stableResultCount >= MIN_STABLE_RESULTS
        lastHandSeenElapsedMs = now

        val trackingQuality = when {
            stable -> TrackingQuality.STABLE
            confidence >= SEARCH_CONFIDENCE -> TrackingQuality.UNSTABLE
            else -> TrackingQuality.SEARCHING
        }
        val statusMessage = when {
            stable -> "Hand locked for interaction."
            confidence < SEARCH_CONFIDENCE -> "Hand confidence is weak. Bring one hand closer to the rear camera."
            now < stabilizationUntilMs -> "Hand reacquired. Hold it steady for a moment."
            stableResultCount > 0 -> "Hand stabilizing ${stableResultCount}/$MIN_STABLE_RESULTS."
            else -> "Hand detected, but too noisy for interaction."
        }

        latestStateFlow.value = HandPoseState(
            handedness = handednessLabel,
            confidence = confidence,
            indexTip = filteredIndex,
            thumbTip = filteredThumb,
            pinchPoint = pinchPoint,
            pinchDistance = pinchDistance,
            pinchRatio = pinchRatio,
            palmSpan = palmSpan,
            stable = stable,
            trackingQuality = trackingQuality,
            visibleHands = landmarks.size,
            timestampMs = result.timestampMs(),
            statusMessage = statusMessage,
        )
    }

    private fun normalized(landmark: NormalizedLandmark): HandPoint {
        return HandPoint(
            x = MathUtils.clamp(landmark.x(), 0f, 1f),
            y = MathUtils.clamp(landmark.y(), 0f, 1f),
        )
    }
}
