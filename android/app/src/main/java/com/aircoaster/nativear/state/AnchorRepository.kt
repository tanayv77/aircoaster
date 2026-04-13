package com.aircoaster.nativear.state

import com.aircoaster.nativear.model.ArObjectState
import com.aircoaster.nativear.model.PrimitiveType
import com.google.ar.core.Pose
import com.google.ar.core.Session
import com.google.ar.core.Trackable
import kotlinx.coroutines.flow.StateFlow

interface AnchorRepository {
    val objects: StateFlow<List<ArObjectState>>

    fun addObject(session: Session, pose: Pose, trackable: Trackable?, primitiveType: PrimitiveType): ArObjectState?

    fun selectObject(objectId: String?)

    fun updatePreviewPose(objectId: String, pose: Pose?)

    fun commitMove(session: Session, objectId: String, pose: Pose, trackable: Trackable?): ArObjectState?

    fun updatePreviewScale(objectId: String, scale: Float?)

    fun commitScale(objectId: String, scale: Float): ArObjectState?

    fun clearPreview(objectId: String)

    fun deleteSelected()

    fun clearAll()

    fun selectedObject(): ArObjectState?
}
