package com.aircoaster.nativear.model

import com.google.ar.core.Anchor
import com.google.ar.core.Pose

data class ArObjectState(
    val id: String,
    val primitiveType: PrimitiveType,
    val anchor: Anchor,
    val localScale: Float = 1f,
    val localYawDegrees: Float = 0f,
    val colorRgba: FloatArray = floatArrayOf(0.43f, 0.84f, 1f, 1f),
    val selected: Boolean = false,
    val previewPose: Pose? = null,
    val previewScale: Float? = null,
)
