package com.aircoaster.nativear.util

import com.aircoaster.nativear.model.HandPoint
import kotlin.math.hypot

class AdaptivePointFilter(
    private val slowAlpha: Float = 0.15f,
    private val fastAlpha: Float = 0.48f,
    private val motionThreshold: Float = 0.02f,
    private val outlierThreshold: Float = 0.28f,
) {
    private var point: HandPoint? = null

    fun reset() {
        point = null
    }

    fun filter(next: HandPoint): HandPoint {
        val previous = point
        if (previous == null) {
            point = next
            return next
        }

        val distance = hypot(next.x - previous.x, next.y - previous.y)
        if (distance > outlierThreshold) {
            return previous
        }

        val alpha = if (distance > motionThreshold) fastAlpha else slowAlpha
        val filtered = HandPoint(
            x = previous.x + (next.x - previous.x) * alpha,
            y = previous.y + (next.y - previous.y) * alpha,
        )
        point = filtered
        return filtered
    }
}
