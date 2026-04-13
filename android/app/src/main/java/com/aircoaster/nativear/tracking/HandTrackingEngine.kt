package com.aircoaster.nativear.tracking

import android.media.Image
import com.aircoaster.nativear.model.HandPoseState
import kotlinx.coroutines.flow.StateFlow

interface HandTrackingEngine {
    val latestState: StateFlow<HandPoseState>

    fun start()

    fun stop()

    fun submitImage(image: Image, rotationDegrees: Int, timestampMs: Long)
}
