package com.aircoaster.nativear.model

data class HandPoseState(
    val handedness: String? = null,
    val confidence: Float = 0f,
    val indexTip: HandPoint? = null,
    val thumbTip: HandPoint? = null,
    val pinchPoint: HandPoint? = null,
    val pinchDistance: Float = Float.POSITIVE_INFINITY,
    val pinchRatio: Float = Float.POSITIVE_INFINITY,
    val palmSpan: Float = 0f,
    val stable: Boolean = false,
    val trackingQuality: TrackingQuality = TrackingQuality.UNAVAILABLE,
    val visibleHands: Int = 0,
    val timestampMs: Long = 0L,
    val statusMessage: String? = null,
) {
    val isPinching: Boolean
        get() = pinchDistance < 0.05f && pinchRatio < 0.4f && stable
}
