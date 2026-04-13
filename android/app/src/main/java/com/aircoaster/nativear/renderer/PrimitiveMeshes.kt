package com.aircoaster.nativear.renderer

import android.opengl.GLES20
import com.aircoaster.nativear.model.PrimitiveType
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.nio.ShortBuffer
import kotlin.math.cos
import kotlin.math.sin

data class MeshBuffers(
    val positions: FloatBuffer,
    val normals: FloatBuffer,
    val indices: ShortBuffer,
    val indexCount: Int,
)

object PrimitiveMeshes {
    fun create(primitiveType: PrimitiveType): MeshBuffers {
        return when (primitiveType) {
            PrimitiveType.SPHERE -> sphere()
            PrimitiveType.BOX -> box()
            PrimitiveType.CYLINDER -> cylinder()
            PrimitiveType.ANCHOR -> anchor()
        }
    }

    private fun box(): MeshBuffers {
        val positions = floatArrayOf(
            -0.5f, -0.5f, 0.5f, 0.5f, -0.5f, 0.5f, 0.5f, 0.5f, 0.5f, -0.5f, 0.5f, 0.5f,
            -0.5f, -0.5f, -0.5f, -0.5f, 0.5f, -0.5f, 0.5f, 0.5f, -0.5f, 0.5f, -0.5f, -0.5f,
            -0.5f, 0.5f, -0.5f, -0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, 0.5f, -0.5f,
            -0.5f, -0.5f, -0.5f, 0.5f, -0.5f, -0.5f, 0.5f, -0.5f, 0.5f, -0.5f, -0.5f, 0.5f,
            0.5f, -0.5f, -0.5f, 0.5f, 0.5f, -0.5f, 0.5f, 0.5f, 0.5f, 0.5f, -0.5f, 0.5f,
            -0.5f, -0.5f, -0.5f, -0.5f, -0.5f, 0.5f, -0.5f, 0.5f, 0.5f, -0.5f, 0.5f, -0.5f,
        )
        val normals = floatArrayOf(
            0f, 0f, 1f, 0f, 0f, 1f, 0f, 0f, 1f, 0f, 0f, 1f,
            0f, 0f, -1f, 0f, 0f, -1f, 0f, 0f, -1f, 0f, 0f, -1f,
            0f, 1f, 0f, 0f, 1f, 0f, 0f, 1f, 0f, 0f, 1f, 0f,
            0f, -1f, 0f, 0f, -1f, 0f, 0f, -1f, 0f, 0f, -1f, 0f,
            1f, 0f, 0f, 1f, 0f, 0f, 1f, 0f, 0f, 1f, 0f, 0f,
            -1f, 0f, 0f, -1f, 0f, 0f, -1f, 0f, 0f, -1f, 0f, 0f,
        )
        val indices = shortArrayOf(
            0, 1, 2, 0, 2, 3,
            4, 5, 6, 4, 6, 7,
            8, 9, 10, 8, 10, 11,
            12, 13, 14, 12, 14, 15,
            16, 17, 18, 16, 18, 19,
            20, 21, 22, 20, 22, 23,
        )
        return mesh(positions, normals, indices)
    }

    private fun cylinder(segments: Int = 20): MeshBuffers {
        val positions = mutableListOf<Float>()
        val normals = mutableListOf<Float>()
        val indices = mutableListOf<Short>()

        for (index in 0..segments) {
            val angle = (Math.PI * 2.0 * index / segments).toFloat()
            val x = cos(angle)
            val z = sin(angle)
            positions += listOf(x * 0.5f, -0.5f, z * 0.5f, x * 0.5f, 0.5f, z * 0.5f)
            normals += listOf(x, 0f, z, x, 0f, z)
        }

        for (index in 0 until segments) {
            val start = (index * 2).toShort()
            indices += listOf(start, (start + 1).toShort(), (start + 2).toShort())
            indices += listOf((start + 1).toShort(), (start + 3).toShort(), (start + 2).toShort())
        }

        return mesh(positions.toFloatArray(), normals.toFloatArray(), indices.toShortArray())
    }

    private fun sphere(latitudeBands: Int = 12, longitudeBands: Int = 12): MeshBuffers {
        val positions = mutableListOf<Float>()
        val normals = mutableListOf<Float>()
        val indices = mutableListOf<Short>()

        for (lat in 0..latitudeBands) {
            val theta = lat * Math.PI / latitudeBands
            val sinTheta = sin(theta).toFloat()
            val cosTheta = cos(theta).toFloat()

            for (lon in 0..longitudeBands) {
                val phi = lon * 2.0 * Math.PI / longitudeBands
                val sinPhi = sin(phi).toFloat()
                val cosPhi = cos(phi).toFloat()
                val x = cosPhi * sinTheta
                val y = cosTheta
                val z = sinPhi * sinTheta
                positions += listOf(x * 0.5f, y * 0.5f, z * 0.5f)
                normals += listOf(x, y, z)
            }
        }

        for (lat in 0 until latitudeBands) {
            for (lon in 0 until longitudeBands) {
                val first = (lat * (longitudeBands + 1) + lon).toShort()
                val second = (first + longitudeBands + 1).toShort()
                indices += listOf(first, second, (first + 1).toShort())
                indices += listOf(second, (second + 1).toShort(), (first + 1).toShort())
            }
        }

        return mesh(positions.toFloatArray(), normals.toFloatArray(), indices.toShortArray())
    }

    private fun anchor(): MeshBuffers {
        val positions = floatArrayOf(
            0f, 0.5f, 0f,
            -0.2f, 0f, 0.2f,
            0.2f, 0f, 0.2f,
            0.2f, 0f, -0.2f,
            -0.2f, 0f, -0.2f,
            0f, -0.5f, 0f,
        )
        val normals = floatArrayOf(
            0f, 1f, 0f,
            -0.5f, 0f, 0.5f,
            0.5f, 0f, 0.5f,
            0.5f, 0f, -0.5f,
            -0.5f, 0f, -0.5f,
            0f, -1f, 0f,
        )
        val indices = shortArrayOf(
            0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1,
            5, 2, 1, 5, 3, 2, 5, 4, 3, 5, 1, 4,
        )
        return mesh(positions, normals, indices)
    }

    private fun mesh(positions: FloatArray, normals: FloatArray, indices: ShortArray): MeshBuffers {
        return MeshBuffers(
            positions = floatBuffer(positions),
            normals = floatBuffer(normals),
            indices = shortBuffer(indices),
            indexCount = indices.size,
        )
    }

    private fun floatBuffer(data: FloatArray): FloatBuffer {
        return ByteBuffer.allocateDirect(data.size * 4)
            .order(ByteOrder.nativeOrder())
            .asFloatBuffer()
            .apply {
                put(data)
                position(0)
            }
    }

    private fun shortBuffer(data: ShortArray): ShortBuffer {
        return ByteBuffer.allocateDirect(data.size * 2)
            .order(ByteOrder.nativeOrder())
            .asShortBuffer()
            .apply {
                put(data)
                position(0)
            }
    }
}
