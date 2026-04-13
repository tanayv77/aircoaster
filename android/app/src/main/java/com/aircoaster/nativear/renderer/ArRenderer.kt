package com.aircoaster.nativear.renderer

import android.opengl.GLES20
import android.opengl.GLSurfaceView
import com.aircoaster.nativear.interaction.ArInteractionController
import com.aircoaster.nativear.model.PrimitiveType
import com.aircoaster.nativear.state.AnchorRepository
import com.aircoaster.nativear.util.DisplayRotationHelper
import com.aircoaster.nativear.util.MathUtils
import com.google.ar.core.Frame
import com.google.ar.core.LightEstimate
import com.google.ar.core.Pose
import com.google.ar.core.Session
import com.google.ar.core.TrackingState
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10
import kotlin.math.max
import kotlin.math.sqrt

class ArRenderer(
    private val sessionProvider: () -> Session?,
    private val displayRotationHelper: DisplayRotationHelper,
    private val anchorRepository: AnchorRepository,
    private val interactionController: ArInteractionController,
) : GLSurfaceView.Renderer {
    private val backgroundRenderer = BackgroundRenderer()
    private val primitiveRenderer = PrimitiveRenderer()
    private val viewMatrix = FloatArray(16)
    private val projectionMatrix = FloatArray(16)
    private val mainLightDirection = floatArrayOf(0.32f, 0.88f, 0.24f)

    private var viewportWidth = 1
    private var viewportHeight = 1
    private var cameraTextureBound = false
    private var ambientLight = 0.3f
    private var mainLightIntensity = 1f

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        GLES20.glClearColor(0f, 0f, 0f, 0f)
        GLES20.glEnable(GLES20.GL_DEPTH_TEST)
        GLES20.glEnable(GLES20.GL_BLEND)
        GLES20.glBlendFunc(GLES20.GL_SRC_ALPHA, GLES20.GL_ONE_MINUS_SRC_ALPHA)
        backgroundRenderer.createOnGlThread()
        primitiveRenderer.createOnGlThread()
        cameraTextureBound = false
    }

    override fun onSurfaceChanged(gl: GL10?, width: Int, height: Int) {
        viewportWidth = width
        viewportHeight = height
        GLES20.glViewport(0, 0, width, height)
        displayRotationHelper.onSurfaceChanged(width, height)
    }

    override fun onDrawFrame(gl: GL10?) {
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT or GLES20.GL_DEPTH_BUFFER_BIT)
        val session = sessionProvider() ?: return
        displayRotationHelper.updateSessionIfNeeded(session)

        if (!cameraTextureBound) {
            session.setCameraTextureName(backgroundRenderer.textureId)
            cameraTextureBound = true
        }

        val frame = try {
            session.update()
        } catch (_: Exception) {
            return
        }

        backgroundRenderer.draw(frame)
        val camera = frame.camera
        interactionController.onArFrame(frame, camera, viewportWidth, viewportHeight)
        if (camera.trackingState != TrackingState.TRACKING) {
            return
        }

        updateLighting(frame)
        camera.getViewMatrix(viewMatrix, 0)
        camera.getProjectionMatrix(projectionMatrix, 0, 0.1f, 100f)

        for (state in anchorRepository.objects.value) {
            val pose = state.previewPose ?: state.anchor.pose
            val scale = state.previewScale ?: state.localScale
            drawGroundShadow(pose, scale, state.primitiveType, preview = state.previewPose != null, selected = state.selected)

            val groundedPose = groundedPose(pose, scale, state.primitiveType)
            if (state.selected) {
                val outlineModel = MathUtils.composeModelMatrix(groundedPose, scale * 1.14f, state.localYawDegrees)
                primitiveRenderer.draw(
                    primitiveType = state.primitiveType,
                    viewMatrix = viewMatrix,
                    projectionMatrix = projectionMatrix,
                    modelMatrix = outlineModel,
                    color = floatArrayOf(0.43f, 0.84f, 1f, 0.2f),
                    lightDirection = mainLightDirection,
                    ambient = max(0.4f, ambientLight),
                    lightIntensity = max(0.8f, mainLightIntensity * 0.85f),
                )
            }

            val modelMatrix = MathUtils.composeModelMatrix(groundedPose, scale, state.localYawDegrees)
            primitiveRenderer.draw(
                primitiveType = state.primitiveType,
                viewMatrix = viewMatrix,
                projectionMatrix = projectionMatrix,
                modelMatrix = modelMatrix,
                color = state.colorRgba,
                lightDirection = mainLightDirection,
                ambient = ambientLight,
                lightIntensity = mainLightIntensity,
            )
        }

        val preview = interactionController.previewPlacement.value
        if (preview.visible && preview.pose != null) {
            val previewScale = previewScale(preview.primitiveType)
            drawGroundShadow(preview.pose, previewScale, preview.primitiveType, preview = true, selected = false)
            val groundedPreviewPose = groundedPose(preview.pose, previewScale, preview.primitiveType)
            val modelMatrix = MathUtils.composeModelMatrix(
                pose = groundedPreviewPose,
                uniformScale = previewScale,
                yawDegrees = 0f,
            )
            primitiveRenderer.draw(
                primitiveType = preview.primitiveType,
                viewMatrix = viewMatrix,
                projectionMatrix = projectionMatrix,
                modelMatrix = modelMatrix,
                color = floatArrayOf(0.43f, 0.84f, 1f, 0.32f),
                lightDirection = mainLightDirection,
                ambient = max(0.35f, ambientLight),
                lightIntensity = max(0.7f, mainLightIntensity * 0.9f),
            )
        }
    }

    private fun updateLighting(frame: Frame) {
        val lightEstimate = frame.lightEstimate
        if (lightEstimate.state != LightEstimate.State.VALID) {
            ambientLight = 0.3f
            mainLightIntensity = 1f
            mainLightDirection[0] = 0.32f
            mainLightDirection[1] = 0.88f
            mainLightDirection[2] = 0.24f
            return
        }

        val hdrDirection = lightEstimate.getEnvironmentalHdrMainLightDirection()
        if (hdrDirection != null && hdrDirection.size >= 3) {
            normalizeLightDirection(-hdrDirection[0], -hdrDirection[1], -hdrDirection[2])
        }

        val hdrIntensity = lightEstimate.getEnvironmentalHdrMainLightIntensity()
        val averageIntensity = if (hdrIntensity != null && hdrIntensity.size >= 3) {
            (hdrIntensity[0] + hdrIntensity[1] + hdrIntensity[2]) / 3f
        } else {
            lightEstimate.getPixelIntensity()
        }

        mainLightIntensity = MathUtils.clamp(averageIntensity * 0.34f, 0.7f, 1.65f)
        ambientLight = MathUtils.clamp(0.24f + averageIntensity * 0.04f, 0.24f, 0.46f)
    }

    private fun normalizeLightDirection(x: Float, y: Float, z: Float) {
        val magnitude = sqrt(x * x + y * y + z * z)
        if (magnitude < 0.0001f) {
            return
        }
        mainLightDirection[0] = x / magnitude
        mainLightDirection[1] = y / magnitude
        mainLightDirection[2] = z / magnitude
    }

    private fun groundedPose(basePose: Pose, scale: Float, primitiveType: PrimitiveType): Pose {
        return MathUtils.offsetPoseLocalY(basePose, groundingOffsetMeters(scale, primitiveType))
    }

    private fun groundingOffsetMeters(scale: Float, primitiveType: PrimitiveType): Float {
        return when (primitiveType) {
            PrimitiveType.SPHERE -> scale * 0.5f + 0.003f
            PrimitiveType.BOX -> scale * 0.5f + 0.003f
            PrimitiveType.CYLINDER -> scale * 0.5f + 0.003f
            PrimitiveType.ANCHOR -> scale * 0.5f + 0.002f
        }
    }

    private fun drawGroundShadow(
        basePose: Pose,
        scale: Float,
        primitiveType: PrimitiveType,
        preview: Boolean,
        selected: Boolean,
    ) {
        val shadowPose = MathUtils.offsetPoseLocalY(basePose, 0.0035f)
        val footprint = when (primitiveType) {
            PrimitiveType.SPHERE -> scale * 1.15f
            PrimitiveType.BOX -> scale * 1.22f
            PrimitiveType.CYLINDER -> scale * 1.14f
            PrimitiveType.ANCHOR -> scale * 0.82f
        }
        val shadowAlpha = when {
            preview -> 0.12f
            selected -> 0.18f
            else -> 0.15f
        }
        val modelMatrix = MathUtils.composeScaledModelMatrix(
            pose = shadowPose,
            scaleX = footprint,
            scaleY = max(0.004f, scale * 0.035f),
            scaleZ = footprint,
            yawDegrees = 0f,
        )
        primitiveRenderer.draw(
            primitiveType = PrimitiveType.CYLINDER,
            viewMatrix = viewMatrix,
            projectionMatrix = projectionMatrix,
            modelMatrix = modelMatrix,
            color = floatArrayOf(0f, 0f, 0f, shadowAlpha),
            lightDirection = mainLightDirection,
            ambient = 1f,
            lightIntensity = 0f,
        )
    }

    private fun previewScale(primitiveType: PrimitiveType): Float {
        return when (primitiveType) {
            PrimitiveType.SPHERE -> 0.08f
            PrimitiveType.BOX -> 0.09f
            PrimitiveType.CYLINDER -> 0.1f
            PrimitiveType.ANCHOR -> 0.06f
        }
    }
}
