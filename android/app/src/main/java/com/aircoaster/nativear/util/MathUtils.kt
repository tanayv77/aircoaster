package com.aircoaster.nativear.util

import android.opengl.Matrix
import com.google.ar.core.Pose
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

object MathUtils {
    fun clamp(value: Float, minValue: Float, maxValue: Float): Float {
        return max(minValue, min(value, maxValue))
    }

    fun distance2d(ax: Float, ay: Float, bx: Float, by: Float): Float {
        val dx = ax - bx
        val dy = ay - by
        return sqrt(dx * dx + dy * dy)
    }

    fun distance3d(ax: Float, ay: Float, az: Float, bx: Float, by: Float, bz: Float): Float {
        val dx = ax - bx
        val dy = ay - by
        val dz = az - bz
        return sqrt(dx * dx + dy * dy + dz * dz)
    }

    fun poseToMatrix(pose: Pose): FloatArray {
        return FloatArray(16).also { pose.toMatrix(it, 0) }
    }

    fun composeModelMatrix(pose: Pose, uniformScale: Float, yawDegrees: Float): FloatArray {
        val translationRotation = poseToMatrix(pose)
        val rotation = FloatArray(16)
        val scale = FloatArray(16)
        val model = FloatArray(16)

        Matrix.setIdentityM(rotation, 0)
        Matrix.rotateM(rotation, 0, yawDegrees, 0f, 1f, 0f)
        Matrix.setIdentityM(scale, 0)
        Matrix.scaleM(scale, 0, uniformScale, uniformScale, uniformScale)

        val rotated = FloatArray(16)
        Matrix.multiplyMM(rotated, 0, translationRotation, 0, rotation, 0)
        Matrix.multiplyMM(model, 0, rotated, 0, scale, 0)
        return model
    }

    fun composeScaledModelMatrix(
        pose: Pose,
        scaleX: Float,
        scaleY: Float,
        scaleZ: Float,
        yawDegrees: Float,
    ): FloatArray {
        val translationRotation = poseToMatrix(pose)
        val rotation = FloatArray(16)
        val scale = FloatArray(16)
        val model = FloatArray(16)

        Matrix.setIdentityM(rotation, 0)
        Matrix.rotateM(rotation, 0, yawDegrees, 0f, 1f, 0f)
        Matrix.setIdentityM(scale, 0)
        Matrix.scaleM(scale, 0, scaleX, scaleY, scaleZ)

        val rotated = FloatArray(16)
        Matrix.multiplyMM(rotated, 0, translationRotation, 0, rotation, 0)
        Matrix.multiplyMM(model, 0, rotated, 0, scale, 0)
        return model
    }

    fun offsetPoseLocalY(pose: Pose, offsetMeters: Float): Pose {
        return pose.compose(Pose.makeTranslation(0f, offsetMeters, 0f))
    }

    fun blendedPose(previous: Pose, next: Pose, alpha: Float): Pose {
        val tx = previous.tx() + (next.tx() - previous.tx()) * alpha
        val ty = previous.ty() + (next.ty() - previous.ty()) * alpha
        val tz = previous.tz() + (next.tz() - previous.tz()) * alpha
        return Pose.makeTranslation(tx, ty, tz).compose(
            Pose.makeRotation(next.qx(), next.qy(), next.qz(), next.qw()),
        )
    }
}
