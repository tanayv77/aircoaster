package com.aircoaster.nativear.state

import com.aircoaster.nativear.model.ArObjectState
import com.aircoaster.nativear.model.PrimitiveType
import com.aircoaster.nativear.util.MathUtils
import com.google.ar.core.Pose
import com.google.ar.core.Session
import com.google.ar.core.Trackable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.util.UUID

class DefaultAnchorRepository : AnchorRepository {
    private val objectsFlow = MutableStateFlow<List<ArObjectState>>(emptyList())
    private val lock = Any()

    override val objects: StateFlow<List<ArObjectState>> = objectsFlow

    override fun addObject(session: Session, pose: Pose, trackable: Trackable?, primitiveType: PrimitiveType): ArObjectState? {
        val anchor = try {
            trackable?.createAnchor(pose) ?: session.createAnchor(pose)
        } catch (_: Exception) {
            return null
        }

        val newObject = ArObjectState(
            id = UUID.randomUUID().toString(),
            primitiveType = primitiveType,
            anchor = anchor,
            localScale = defaultScaleFor(primitiveType),
            colorRgba = defaultColorFor(primitiveType),
            selected = true,
        )

        synchronized(lock) {
            objectsFlow.value = objectsFlow.value.map { it.copy(selected = false) } + newObject
        }
        return newObject
    }

    override fun selectObject(objectId: String?) {
        synchronized(lock) {
            objectsFlow.value = objectsFlow.value.map { it.copy(selected = it.id == objectId) }
        }
    }

    override fun updatePreviewPose(objectId: String, pose: Pose?) {
        synchronized(lock) {
            objectsFlow.value = objectsFlow.value.map { state ->
                if (state.id == objectId) state.copy(previewPose = pose) else state
            }
        }
    }

    override fun commitMove(session: Session, objectId: String, pose: Pose, trackable: Trackable?): ArObjectState? {
        synchronized(lock) {
            val current = objectsFlow.value.firstOrNull { it.id == objectId } ?: return null
            val newAnchor = try {
                trackable?.createAnchor(pose) ?: session.createAnchor(pose)
            } catch (_: Exception) {
                return null
            }
            current.anchor.detach()
            val updated = current.copy(anchor = newAnchor, previewPose = null, selected = true)
            objectsFlow.value = objectsFlow.value.map { if (it.id == objectId) updated else it.copy(selected = false) }
            return updated
        }
    }

    override fun updatePreviewScale(objectId: String, scale: Float?) {
        synchronized(lock) {
            objectsFlow.value = objectsFlow.value.map { state ->
                if (state.id == objectId) state.copy(previewScale = scale?.let { MathUtils.clamp(it, 0.15f, 3.5f) }) else state
            }
        }
    }

    override fun commitScale(objectId: String, scale: Float): ArObjectState? {
        synchronized(lock) {
            val current = objectsFlow.value.firstOrNull { it.id == objectId } ?: return null
            val clampedScale = MathUtils.clamp(scale, 0.15f, 3.5f)
            val updated = current.copy(localScale = clampedScale, previewScale = null)
            objectsFlow.value = objectsFlow.value.map { if (it.id == objectId) updated else it }
            return updated
        }
    }

    override fun clearPreview(objectId: String) {
        synchronized(lock) {
            objectsFlow.value = objectsFlow.value.map { state ->
                if (state.id == objectId) state.copy(previewPose = null, previewScale = null) else state
            }
        }
    }

    override fun deleteSelected() {
        synchronized(lock) {
            val selectedId = objectsFlow.value.firstOrNull { it.selected }?.id ?: return
            objectsFlow.value.firstOrNull { it.id == selectedId }?.anchor?.detach()
            objectsFlow.value = objectsFlow.value.filterNot { it.id == selectedId }
        }
    }

    override fun clearAll() {
        synchronized(lock) {
            objectsFlow.value.forEach { it.anchor.detach() }
            objectsFlow.value = emptyList()
        }
    }

    override fun selectedObject(): ArObjectState? = objectsFlow.value.firstOrNull { it.selected }

    private fun defaultScaleFor(primitiveType: PrimitiveType): Float {
        return when (primitiveType) {
            PrimitiveType.SPHERE -> 0.08f
            PrimitiveType.BOX -> 0.09f
            PrimitiveType.CYLINDER -> 0.1f
            PrimitiveType.ANCHOR -> 0.06f
        }
    }

    private fun defaultColorFor(primitiveType: PrimitiveType): FloatArray {
        return when (primitiveType) {
            PrimitiveType.SPHERE -> floatArrayOf(0.42f, 0.85f, 1f, 1f)
            PrimitiveType.BOX -> floatArrayOf(0.62f, 0.92f, 0.78f, 1f)
            PrimitiveType.CYLINDER -> floatArrayOf(1f, 0.77f, 0.42f, 1f)
            PrimitiveType.ANCHOR -> floatArrayOf(1f, 0.47f, 0.47f, 1f)
        }
    }
}
