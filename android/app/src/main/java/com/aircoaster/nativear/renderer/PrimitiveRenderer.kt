package com.aircoaster.nativear.renderer

import android.opengl.GLES20
import android.opengl.Matrix
import com.aircoaster.nativear.model.PrimitiveType

class PrimitiveRenderer {
    private val meshCache = mutableMapOf<PrimitiveType, MeshBuffers>()
    private val defaultLightDirection = floatArrayOf(0.32f, 0.88f, 0.24f)
    private var program = 0
    private var positionHandle = 0
    private var normalHandle = 0
    private var mvpHandle = 0
    private var modelHandle = 0
    private var colorHandle = 0
    private var lightHandle = 0
    private var ambientHandle = 0
    private var lightIntensityHandle = 0

    fun createOnGlThread() {
        program = ShaderUtils.createProgram(VERTEX_SHADER, FRAGMENT_SHADER)
        positionHandle = GLES20.glGetAttribLocation(program, "aPosition")
        normalHandle = GLES20.glGetAttribLocation(program, "aNormal")
        mvpHandle = GLES20.glGetUniformLocation(program, "uMvp")
        modelHandle = GLES20.glGetUniformLocation(program, "uModel")
        colorHandle = GLES20.glGetUniformLocation(program, "uColor")
        lightHandle = GLES20.glGetUniformLocation(program, "uLightDir")
        ambientHandle = GLES20.glGetUniformLocation(program, "uAmbient")
        lightIntensityHandle = GLES20.glGetUniformLocation(program, "uLightIntensity")
    }

    fun draw(
        primitiveType: PrimitiveType,
        viewMatrix: FloatArray,
        projectionMatrix: FloatArray,
        modelMatrix: FloatArray,
        color: FloatArray,
        lightDirection: FloatArray = defaultLightDirection,
        ambient: Float = 0.28f,
        lightIntensity: Float = 1f,
    ) {
        val mesh = meshCache.getOrPut(primitiveType) { PrimitiveMeshes.create(primitiveType) }
        val viewModel = FloatArray(16)
        val mvp = FloatArray(16)
        Matrix.multiplyMM(viewModel, 0, viewMatrix, 0, modelMatrix, 0)
        Matrix.multiplyMM(mvp, 0, projectionMatrix, 0, viewModel, 0)

        GLES20.glUseProgram(program)
        GLES20.glEnableVertexAttribArray(positionHandle)
        GLES20.glEnableVertexAttribArray(normalHandle)
        GLES20.glVertexAttribPointer(positionHandle, 3, GLES20.GL_FLOAT, false, 0, mesh.positions)
        GLES20.glVertexAttribPointer(normalHandle, 3, GLES20.GL_FLOAT, false, 0, mesh.normals)
        GLES20.glUniformMatrix4fv(mvpHandle, 1, false, mvp, 0)
        GLES20.glUniformMatrix4fv(modelHandle, 1, false, modelMatrix, 0)
        GLES20.glUniform4fv(colorHandle, 1, color, 0)
        GLES20.glUniform3fv(lightHandle, 1, lightDirection, 0)
        GLES20.glUniform1f(ambientHandle, ambient)
        GLES20.glUniform1f(lightIntensityHandle, lightIntensity)
        GLES20.glDrawElements(GLES20.GL_TRIANGLES, mesh.indexCount, GLES20.GL_UNSIGNED_SHORT, mesh.indices)
        GLES20.glDisableVertexAttribArray(positionHandle)
        GLES20.glDisableVertexAttribArray(normalHandle)
    }

    companion object {
        private const val VERTEX_SHADER = """
            uniform mat4 uMvp;
            uniform mat4 uModel;
            attribute vec3 aPosition;
            attribute vec3 aNormal;
            varying vec3 vNormal;

            void main() {
              vNormal = mat3(uModel) * aNormal;
              gl_Position = uMvp * vec4(aPosition, 1.0);
            }
        """

        private const val FRAGMENT_SHADER = """
            precision mediump float;
            uniform vec4 uColor;
            uniform vec3 uLightDir;
            uniform float uAmbient;
            uniform float uLightIntensity;
            varying vec3 vNormal;

            void main() {
              vec3 normal = normalize(vNormal);
              vec3 lightDir = normalize(uLightDir);
              float diffuse = max(dot(normal, lightDir), 0.0);
              float light = clamp(uAmbient + diffuse * uLightIntensity, 0.0, 1.8);
              gl_FragColor = vec4(uColor.rgb * light, uColor.a);
            }
        """
    }
}
