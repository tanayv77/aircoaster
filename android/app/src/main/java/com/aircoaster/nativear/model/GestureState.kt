package com.aircoaster.nativear.model

data class GestureState(
    val phase: GesturePhase = GesturePhase.IDLE,
    val activeObjectId: String? = null,
    val candidateSinceMs: Long = 0L,
    val cooldownUntilMs: Long = 0L,
    val handLostGraceUntilMs: Long = 0L,
    val statusText: String = "Searching for hand",
)
