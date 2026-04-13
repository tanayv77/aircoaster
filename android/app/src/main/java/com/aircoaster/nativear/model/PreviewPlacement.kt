package com.aircoaster.nativear.model

import com.google.ar.core.Pose

data class PreviewPlacement(
    val primitiveType: PrimitiveType,
    val pose: Pose? = null,
    val visible: Boolean = false,
    val label: String = "",
)
