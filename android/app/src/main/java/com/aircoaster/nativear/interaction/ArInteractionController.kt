package com.aircoaster.nativear.interaction

import com.aircoaster.nativear.model.HandPoseState
import com.aircoaster.nativear.model.HudState
import com.aircoaster.nativear.model.InteractionTool
import com.aircoaster.nativear.model.PreviewPlacement
import com.aircoaster.nativear.model.PrimitiveType
import com.google.ar.core.Camera
import com.google.ar.core.Frame
import kotlinx.coroutines.flow.StateFlow

interface ArInteractionController {
    val hudState: StateFlow<HudState>
    val previewPlacement: StateFlow<PreviewPlacement>

    fun updateSelectedPrimitive(primitiveType: PrimitiveType)

    fun updateTool(tool: InteractionTool)

    fun onHandState(handPoseState: HandPoseState)

    fun onArFrame(frame: Frame, camera: Camera, viewportWidth: Int, viewportHeight: Int)

    fun reset()
}
