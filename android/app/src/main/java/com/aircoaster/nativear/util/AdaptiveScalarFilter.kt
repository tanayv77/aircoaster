package com.aircoaster.nativear.util

import kotlin.math.abs

class AdaptiveScalarFilter(
    private val slowAlpha: Float = 0.18f,
    private val fastAlpha: Float = 0.42f,
    private val motionThreshold: Float = 0.018f,
    private val outlierThreshold: Float = 0.18f,
) {
    private var value: Float? = null

    fun reset() {
        value = null
    }

    fun filter(next: Float): Float {
        val previous = value
        if (previous == null) {
            value = next
            return next
        }

        val delta = abs(next - previous)
        if (delta > outlierThreshold) {
            return previous
        }

        val alpha = if (delta > motionThreshold) fastAlpha else slowAlpha
        val filtered = previous + (next - previous) * alpha
        value = filtered
        return filtered
    }
}
