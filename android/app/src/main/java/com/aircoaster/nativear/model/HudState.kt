package com.aircoaster.nativear.model

data class HudState(
    val selectedPrimitive: PrimitiveType = PrimitiveType.BOX,
    val tool: InteractionTool = InteractionTool.PLACE,
    val trackingQuality: TrackingQuality = TrackingQuality.SEARCHING,
    val selectedObjectLabel: String = "Selected: none",
    val instructionText: String = "Point your hand at a plane and pinch to place.",
    val gesturePhase: GesturePhase = GesturePhase.IDLE,
    val handSummary: String = "Hand: Searching",
    val arTrackingSummary: String = "ARCore: booting",
    val planeHitAvailable: Boolean = false,
    val handConfidence: Float = 0f,
    val pinchDetected: Boolean = false,
    val selectedObjectId: String? = null,
    val interactionSummary: String = "idle",
    val diagnosticsText: String = "Plane hit: no | Pinch: false | Selected: none",
)
