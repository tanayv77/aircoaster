package com.aircoaster.nativear.interaction

import android.os.SystemClock
import android.util.Log
import com.aircoaster.nativear.model.ArObjectState
import com.aircoaster.nativear.model.GesturePhase
import com.aircoaster.nativear.model.GestureState
import com.aircoaster.nativear.model.HandPoint
import com.aircoaster.nativear.model.HandPoseState
import com.aircoaster.nativear.model.HudState
import com.aircoaster.nativear.model.InteractionTool
import com.aircoaster.nativear.model.PreviewPlacement
import com.aircoaster.nativear.model.PrimitiveType
import com.aircoaster.nativear.model.TrackingQuality
import com.aircoaster.nativear.state.AnchorRepository
import com.aircoaster.nativear.util.MathUtils
import com.google.ar.core.Camera
import com.google.ar.core.Coordinates2d
import com.google.ar.core.Frame
import com.google.ar.core.HitResult
import com.google.ar.core.Plane
import com.google.ar.core.Point
import com.google.ar.core.Pose
import com.google.ar.core.Session
import com.google.ar.core.Trackable
import com.google.ar.core.TrackingState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

class DefaultHandInteractionController(
    private val anchorRepository: AnchorRepository,
    private val sessionProvider: () -> Session?,
) : ArInteractionController {
    companion object {
        private const val TAG = "HandInteraction"
        private const val PINCH_DISTANCE_START = 0.046f
        private const val PINCH_DISTANCE_END = 0.064f
        private const val PINCH_RATIO_START = 0.36f
        private const val PINCH_RATIO_END = 0.52f
        private const val MIN_INTERACTION_CONFIDENCE = 0.68f
        private const val PINCH_DEBOUNCE_MS = 120L
        private const val RELEASE_CONFIRM_MS = 110L
        private const val PINCH_HOLD_MS = 180L
        private const val COOLDOWN_MS = 260L
        private const val HAND_STATE_STALE_MS = 150L
        private const val HOVER_DISTANCE_METERS = 0.14f
        private const val RESIZE_MULTIPLIER = 1.8f
        private const val RESIZE_DEADZONE = 0.01f
        private const val PREVIEW_GRACE_MS = 120L
        private const val POSE_SLOW_ALPHA = 0.18f
        private const val POSE_FAST_ALPHA = 0.42f
        private const val POSE_MOTION_THRESHOLD_METERS = 0.03f
        private const val POSE_RESET_DISTANCE_METERS = 0.26f
        private const val MOVE_DEADZONE_METERS = 0.012f
    }

    private data class ScreenInteractionPoint(
        val xPx: Float,
        val yPx: Float,
        val transformedByArCore: Boolean,
    )

    private data class PlacementTarget(
        val pose: Pose,
        val trackable: Trackable?,
        val screenPoint: ScreenInteractionPoint,
        val fromCurrentFrame: Boolean,
    )

    private val hudStateFlow = MutableStateFlow(HudState())
    private val previewPlacementFlow = MutableStateFlow(PreviewPlacement(PrimitiveType.BOX))
    private var selectedPrimitive = PrimitiveType.BOX
    private var tool = InteractionTool.PLACE
    private var latestHandState = HandPoseState()
    private var gestureState = GestureState()
    private var resizeStartCursorY = 0f
    private var resizeBaseScale = 1f
    private var debouncedPinchActive = false
    private var pinchCandidateSinceMs = 0L
    private var releaseCandidateSinceMs = 0L
    private var requiresPinchReleaseAfterCommit = false
    private var smoothedPlacementTarget: PlacementTarget? = null
    private var lastStablePlacementTimestampMs = 0L
    private var lastPlacementEvent = "idle"

    override val hudState: StateFlow<HudState> = hudStateFlow
    override val previewPlacement: StateFlow<PreviewPlacement> = previewPlacementFlow

    override fun updateSelectedPrimitive(primitiveType: PrimitiveType) {
        selectedPrimitive = primitiveType
        hudStateFlow.value = hudStateFlow.value.copy(selectedPrimitive = primitiveType)
        previewPlacementFlow.value = previewPlacementFlow.value.copy(primitiveType = primitiveType)
    }

    override fun updateTool(tool: InteractionTool) {
        this.tool = tool
        gestureState = gestureState.copy(
            phase = if (anchorRepository.selectedObject() != null) GesturePhase.SELECTED else GesturePhase.IDLE,
            statusText = defaultInstruction(),
        )
        resetGestureLatch(resetPlacementLock = false)
        smoothedPlacementTarget = null
        lastStablePlacementTimestampMs = 0L
        lastPlacementEvent = "tool-changed"
        hudStateFlow.value = hudStateFlow.value.copy(
            tool = tool,
            instructionText = defaultInstruction(),
            gesturePhase = gestureState.phase,
        )
        anchorRepository.selectedObject()?.let { anchorRepository.clearPreview(it.id) }
    }

    override fun onHandState(handPoseState: HandPoseState) {
        latestHandState = handPoseState
    }

    override fun onArFrame(frame: Frame, camera: Camera, viewportWidth: Int, viewportHeight: Int) {
        if (camera.trackingState != TrackingState.TRACKING) {
            val trackingReason = camera.trackingFailureReason.name.lowercase()
            smoothedPlacementTarget = null
            lastStablePlacementTimestampMs = 0L
            previewPlacementFlow.value = previewPlacementFlow.value.copy(visible = false, pose = null)
            hudStateFlow.value = hudStateFlow.value.copy(
                trackingQuality = TrackingQuality.UNSTABLE,
                arTrackingSummary = "ARCore: ${camera.trackingState.name.lowercase()}",
                planeHitAvailable = false,
                pinchDetected = false,
                selectedObjectId = anchorRepository.selectedObject()?.id,
                interactionSummary = "${tool.name.lowercase()}/${GesturePhase.IDLE.name.lowercase()}",
                diagnosticsText = buildDiagnostics(
                    now = SystemClock.elapsedRealtime(),
                    arTracking = "${camera.trackingState.name.lowercase()} ($trackingReason)",
                    placementTarget = null,
                    hand = latestHandState,
                    pinchDetected = false,
                    selected = anchorRepository.selectedObject(),
                ),
                handSummary = "Hand: waiting",
                instructionText = "AR tracking lost or relocalizing ($trackingReason). Move the phone slowly until tracking recovers.",
                gesturePhase = GesturePhase.IDLE,
            )
            return
        }

        val now = SystemClock.elapsedRealtime()
        val hand = latestHandState
        val pinchPoint = hand.pinchPoint
        val mappedPoint = if (pinchPoint != null) {
            mapInteractionPointToView(frame, pinchPoint, viewportWidth, viewportHeight)
        } else {
            null
        }
        val rawHit = mappedPoint?.let { findPlacementHit(frame, it.xPx, it.yPx) }
        val placementTarget = stabilizePlacementTarget(rawHit, mappedPoint, now)
        val selectedBefore = anchorRepository.selectedObject()
        val hoveredObject = placementTarget?.let { findHoveredObject(it.pose) }
        val (isPinching, pinchReleased) = updatePinchDebounce(hand, now)

        when {
            pinchPoint == null -> {
                clearLivePreview(selectedBefore)
                gestureState = gestureState.copy(
                    phase = if (selectedBefore != null) GesturePhase.SELECTED else GesturePhase.TRACKING,
                    statusText = defaultInstruction(),
                )
                lastPlacementEvent = "hand-missing"
            }

            tool == InteractionTool.PLACE -> handlePlacement(now, placementTarget, isPinching, pinchReleased)
            tool == InteractionTool.MOVE -> handleMove(now, selectedBefore, placementTarget, hoveredObject, isPinching, pinchReleased)
            tool == InteractionTool.RESIZE -> handleResize(now, selectedBefore, hoveredObject, pinchPoint.y, isPinching, pinchReleased)
        }

        val selectedAfter = anchorRepository.selectedObject()
        hudStateFlow.value = hudStateFlow.value.copy(
            trackingQuality = hand.trackingQuality,
            selectedPrimitive = selectedPrimitive,
            tool = tool,
            selectedObjectLabel = selectedObjectLabel(selectedAfter),
            instructionText = gestureState.statusText,
            gesturePhase = gestureState.phase,
            handSummary = buildHandSummary(hand),
            arTrackingSummary = "ARCore: ${camera.trackingState.name.lowercase()}",
            planeHitAvailable = placementTarget?.fromCurrentFrame == true,
            handConfidence = hand.confidence,
            pinchDetected = isPinching,
            selectedObjectId = selectedAfter?.id,
            interactionSummary = "${tool.name.lowercase()}/${gestureState.phase.name.lowercase()}",
            diagnosticsText = buildDiagnostics(
                now = now,
                arTracking = camera.trackingState.name,
                placementTarget = placementTarget,
                hand = hand,
                pinchDetected = isPinching,
                selected = selectedAfter,
            ),
        )
    }

    override fun reset() {
        gestureState = GestureState()
        previewPlacementFlow.value = PreviewPlacement(selectedPrimitive)
        anchorRepository.selectedObject()?.let { anchorRepository.clearPreview(it.id) }
        resetGestureLatch(resetPlacementLock = true)
        smoothedPlacementTarget = null
        lastStablePlacementTimestampMs = 0L
        lastPlacementEvent = "reset"
    }

    private fun handlePlacement(
        now: Long,
        placementTarget: PlacementTarget?,
        isPinching: Boolean,
        pinchReleased: Boolean,
    ) {
        previewPlacementFlow.value = PreviewPlacement(
            primitiveType = selectedPrimitive,
            pose = placementTarget?.pose,
            visible = placementTarget != null,
            label = when {
                placementTarget == null -> "Move your hand until a stable surface is found."
                !placementTarget.fromCurrentFrame -> "Surface pose is stale. Hold until a live hit returns."
                else -> "Pinch-hold to place ${selectedPrimitive.name.lowercase()}."
            },
        )

        if (placementTarget == null) {
            gestureState = gestureState.copy(phase = GesturePhase.TARGETING, statusText = "Move your hand over a detected surface.")
            lastPlacementEvent = "no-hit"
            return
        }

        if (now < gestureState.cooldownUntilMs) {
            gestureState = gestureState.copy(phase = GesturePhase.COOLDOWN, statusText = "Release pinch before placing again.")
            lastPlacementEvent = "cooldown"
            return
        }

        if (requiresPinchReleaseAfterCommit) {
            gestureState = gestureState.copy(phase = GesturePhase.COOLDOWN, statusText = "Release pinch fully before starting another placement.")
            lastPlacementEvent = "await-release"
            return
        }

        if (!placementTarget.fromCurrentFrame) {
            if (!isPinching) {
                gestureState = gestureState.copy(phase = GesturePhase.TARGETING, statusText = "Hold your hand steady until a live surface hit returns.")
            }
            lastPlacementEvent = "stale-hit"
            return
        }

        if (!isPinching) {
            gestureState = gestureState.copy(phase = GesturePhase.TARGETING, statusText = "Pinch-hold to place.")
            lastPlacementEvent = if (pinchReleased) "pinch-released" else "hovering"
            return
        }

        if (gestureState.phase != GesturePhase.PINCH_CANDIDATE) {
            gestureState = gestureState.copy(
                phase = GesturePhase.PINCH_CANDIDATE,
                candidateSinceMs = now,
                statusText = "Hold pinch steady to confirm placement.",
            )
            lastPlacementEvent = "pinch-candidate"
            return
        }

        val holdMs = now - gestureState.candidateSinceMs
        if (holdMs < PINCH_HOLD_MS) {
            gestureState = gestureState.copy(statusText = "Hold pinch steady ${PINCH_HOLD_MS - holdMs} ms longer.")
            lastPlacementEvent = "holding-place"
            return
        }

        val session = sessionProvider() ?: return
        val placed = anchorRepository.addObject(session, placementTarget.pose, placementTarget.trackable, selectedPrimitive)
        if (placed != null) {
            Log.d(TAG, "Placed ${selectedPrimitive.name} object ${placed.id.take(6)}")
            gestureState = gestureState.copy(
                phase = GesturePhase.PLACING,
                cooldownUntilMs = now + COOLDOWN_MS,
                candidateSinceMs = 0L,
                statusText = "Placed ${selectedPrimitive.name.lowercase()} on the live surface hit.",
            )
            requiresPinchReleaseAfterCommit = true
            lastPlacementEvent = "placed"
        } else {
            gestureState = gestureState.copy(phase = GesturePhase.TARGETING, statusText = "Placement failed. Keep the hand steady and try again.")
            lastPlacementEvent = "place-failed"
        }
    }

    private fun handleMove(
        now: Long,
        selected: ArObjectState?,
        placementTarget: PlacementTarget?,
        hoveredObject: ArObjectState?,
        isPinching: Boolean,
        pinchReleased: Boolean,
    ) {
        previewPlacementFlow.value = PreviewPlacement(
            primitiveType = selectedPrimitive,
            pose = placementTarget?.pose,
            visible = false,
            label = "",
        )

        if (selected == null) {
            if (hoveredObject == null) {
                gestureState = gestureState.copy(phase = GesturePhase.TARGETING, statusText = "Hover over an object and pinch-hold to select it.")
                lastPlacementEvent = "move-no-selection"
                return
            }

            if (!isPinching) {
                if (gestureState.phase == GesturePhase.PINCH_CANDIDATE) {
                    gestureState = gestureState.copy(phase = GesturePhase.TARGETING, statusText = "Pinch-hold to select the highlighted object.")
                }
                lastPlacementEvent = "move-hovering"
                return
            }

            if (gestureState.phase != GesturePhase.PINCH_CANDIDATE || gestureState.activeObjectId != hoveredObject.id) {
                gestureState = gestureState.copy(
                    phase = GesturePhase.PINCH_CANDIDATE,
                    activeObjectId = hoveredObject.id,
                    candidateSinceMs = now,
                    statusText = "Hold pinch steady to select the object.",
                )
                lastPlacementEvent = "move-select-candidate"
                return
            }

            val holdMs = now - gestureState.candidateSinceMs
            if (holdMs < PINCH_HOLD_MS) {
                gestureState = gestureState.copy(statusText = "Hold pinch steady ${PINCH_HOLD_MS - holdMs} ms longer to select.")
                lastPlacementEvent = "move-select-hold"
                return
            }

            anchorRepository.selectObject(hoveredObject.id)
            Log.d(TAG, "Selected object ${hoveredObject.id.take(6)} for move")
            gestureState = gestureState.copy(
                phase = GesturePhase.SELECTED,
                activeObjectId = hoveredObject.id,
                cooldownUntilMs = now + COOLDOWN_MS,
                candidateSinceMs = 0L,
                statusText = "Object selected. Pinch-hold again to move it.",
            )
            lastPlacementEvent = "move-selected"
            return
        }

        if (pinchReleased && gestureState.phase == GesturePhase.MOVING) {
            if (placementTarget != null && placementTarget.fromCurrentFrame) {
                val session = sessionProvider() ?: return
                anchorRepository.commitMove(session, selected.id, placementTarget.pose, placementTarget.trackable)
                Log.d(TAG, "Committed move for object ${selected.id.take(6)}")
                gestureState = gestureState.copy(
                    phase = GesturePhase.SELECTED,
                    cooldownUntilMs = now + COOLDOWN_MS,
                    candidateSinceMs = 0L,
                    statusText = "Object move committed and re-anchored.",
                )
                lastPlacementEvent = "move-committed"
            } else {
                anchorRepository.clearPreview(selected.id)
                gestureState = gestureState.copy(
                    phase = GesturePhase.SELECTED,
                    cooldownUntilMs = now + COOLDOWN_MS,
                    candidateSinceMs = 0L,
                    statusText = "Move cancelled because the live surface hit was lost.",
                )
                lastPlacementEvent = "move-cancelled"
            }
            return
        }

        if (now < gestureState.cooldownUntilMs) {
            gestureState = gestureState.copy(phase = GesturePhase.COOLDOWN, statusText = "Wait a moment, then pinch-hold to move again.")
            lastPlacementEvent = "move-cooldown"
            return
        }

        if (!isPinching) {
            anchorRepository.clearPreview(selected.id)
            gestureState = gestureState.copy(phase = GesturePhase.SELECTED, statusText = "Pinch-hold to move the selected object.")
            lastPlacementEvent = if (pinchReleased) "move-release" else "move-selected-idle"
            return
        }

        if (gestureState.phase != GesturePhase.MOVING) {
            if (gestureState.phase != GesturePhase.PINCH_CANDIDATE) {
                gestureState = gestureState.copy(
                    phase = GesturePhase.PINCH_CANDIDATE,
                    activeObjectId = selected.id,
                    candidateSinceMs = now,
                    statusText = "Hold pinch steady to begin moving.",
                )
                lastPlacementEvent = "move-candidate"
                return
            }

            val holdMs = now - gestureState.candidateSinceMs
            if (holdMs < PINCH_HOLD_MS) {
                gestureState = gestureState.copy(statusText = "Hold pinch steady ${PINCH_HOLD_MS - holdMs} ms longer to move.")
                lastPlacementEvent = "move-hold"
                return
            }

            gestureState = gestureState.copy(
                phase = GesturePhase.MOVING,
                activeObjectId = selected.id,
                candidateSinceMs = 0L,
                statusText = "Moving selected object. Release to commit.",
            )
            lastPlacementEvent = "move-active"
        }

        if (placementTarget != null && placementTarget.fromCurrentFrame) {
            val referencePose = selected.previewPose ?: selected.anchor.pose
            if (distanceBetween(placementTarget.pose, referencePose) >= MOVE_DEADZONE_METERS) {
                anchorRepository.updatePreviewPose(selected.id, placementTarget.pose)
                lastPlacementEvent = "move-preview-updated"
            }
        } else {
            lastPlacementEvent = "move-waiting-live-hit"
        }
    }

    private fun handleResize(
        now: Long,
        selected: ArObjectState?,
        hoveredObject: ArObjectState?,
        cursorY: Float,
        isPinching: Boolean,
        pinchReleased: Boolean,
    ) {
        previewPlacementFlow.value = PreviewPlacement(
            primitiveType = selectedPrimitive,
            pose = null,
            visible = false,
            label = "",
        )

        if (selected == null) {
            if (hoveredObject == null) {
                gestureState = gestureState.copy(phase = GesturePhase.TARGETING, statusText = "Hover over an object and pinch-hold to select it for resize.")
                lastPlacementEvent = "resize-no-selection"
                return
            }

            if (!isPinching) {
                if (gestureState.phase == GesturePhase.PINCH_CANDIDATE) {
                    gestureState = gestureState.copy(phase = GesturePhase.TARGETING, statusText = "Pinch-hold to select the highlighted object.")
                }
                lastPlacementEvent = "resize-hovering"
                return
            }

            if (gestureState.phase != GesturePhase.PINCH_CANDIDATE || gestureState.activeObjectId != hoveredObject.id) {
                gestureState = gestureState.copy(
                    phase = GesturePhase.PINCH_CANDIDATE,
                    activeObjectId = hoveredObject.id,
                    candidateSinceMs = now,
                    statusText = "Hold pinch steady to select the object.",
                )
                lastPlacementEvent = "resize-select-candidate"
                return
            }

            val holdMs = now - gestureState.candidateSinceMs
            if (holdMs < PINCH_HOLD_MS) {
                gestureState = gestureState.copy(statusText = "Hold pinch steady ${PINCH_HOLD_MS - holdMs} ms longer to select.")
                lastPlacementEvent = "resize-select-hold"
                return
            }

            anchorRepository.selectObject(hoveredObject.id)
            gestureState = gestureState.copy(
                phase = GesturePhase.SELECTED,
                activeObjectId = hoveredObject.id,
                cooldownUntilMs = now + COOLDOWN_MS,
                candidateSinceMs = 0L,
                statusText = "Object selected. Pinch-hold again to resize.",
            )
            lastPlacementEvent = "resize-selected"
            return
        }

        if (pinchReleased && gestureState.phase == GesturePhase.RESIZING) {
            val finalScale = anchorRepository.selectedObject()?.previewScale ?: selected.localScale
            anchorRepository.commitScale(selected.id, finalScale)
            Log.d(TAG, "Committed scale ${"%.2f".format(finalScale)} for object ${selected.id.take(6)}")
            gestureState = gestureState.copy(
                phase = GesturePhase.SELECTED,
                cooldownUntilMs = now + COOLDOWN_MS,
                candidateSinceMs = 0L,
                statusText = "Scale committed.",
            )
            lastPlacementEvent = "resize-committed"
            return
        }

        if (now < gestureState.cooldownUntilMs) {
            gestureState = gestureState.copy(phase = GesturePhase.COOLDOWN, statusText = "Wait a moment, then pinch-hold to resize again.")
            lastPlacementEvent = "resize-cooldown"
            return
        }

        if (!isPinching) {
            anchorRepository.clearPreview(selected.id)
            gestureState = gestureState.copy(phase = GesturePhase.SELECTED, statusText = "Pinch-hold, then move your hand up or down to resize.")
            lastPlacementEvent = if (pinchReleased) "resize-release" else "resize-selected-idle"
            return
        }

        if (gestureState.phase != GesturePhase.RESIZING) {
            if (gestureState.phase != GesturePhase.PINCH_CANDIDATE) {
                resizeStartCursorY = cursorY
                resizeBaseScale = selected.previewScale ?: selected.localScale
                gestureState = gestureState.copy(
                    phase = GesturePhase.PINCH_CANDIDATE,
                    activeObjectId = selected.id,
                    candidateSinceMs = now,
                    statusText = "Hold pinch steady to begin resizing.",
                )
                lastPlacementEvent = "resize-candidate"
                return
            }

            val holdMs = now - gestureState.candidateSinceMs
            if (holdMs < PINCH_HOLD_MS) {
                gestureState = gestureState.copy(statusText = "Hold pinch steady ${PINCH_HOLD_MS - holdMs} ms longer to resize.")
                lastPlacementEvent = "resize-hold"
                return
            }

            gestureState = gestureState.copy(
                phase = GesturePhase.RESIZING,
                activeObjectId = selected.id,
                candidateSinceMs = 0L,
                statusText = "Move your hand vertically to resize.",
            )
            lastPlacementEvent = "resize-active"
        }

        val delta = resizeStartCursorY - cursorY
        if (kotlin.math.abs(delta) < RESIZE_DEADZONE) {
            lastPlacementEvent = "resize-deadzone"
            return
        }
        val scale = resizeBaseScale * (1f + delta * RESIZE_MULTIPLIER)
        anchorRepository.updatePreviewScale(selected.id, MathUtils.clamp(scale, 0.2f, 2.4f))
        lastPlacementEvent = "resize-preview-updated"
    }

    private fun updatePinchDebounce(hand: HandPoseState, now: Long): Pair<Boolean, Boolean> {
        var released = false
        val handFresh = hand.timestampMs > 0L && now - hand.timestampMs <= HAND_STATE_STALE_MS
        val interactionReady = hand.stable &&
            handFresh &&
            hand.confidence >= MIN_INTERACTION_CONFIDENCE &&
            hand.palmSpan > 0f &&
            hand.pinchDistance <= PINCH_DISTANCE_END

        if (debouncedPinchActive) {
            val pinchStillClosed = hand.pinchDistance <= PINCH_DISTANCE_END && hand.pinchRatio <= PINCH_RATIO_END
            if (!interactionReady || !pinchStillClosed) {
                if (releaseCandidateSinceMs == 0L) {
                    releaseCandidateSinceMs = now
                } else if (now - releaseCandidateSinceMs >= RELEASE_CONFIRM_MS) {
                    debouncedPinchActive = false
                    released = true
                    releaseCandidateSinceMs = 0L
                    pinchCandidateSinceMs = 0L
                    requiresPinchReleaseAfterCommit = false
                }
            } else {
                releaseCandidateSinceMs = 0L
            }
        } else {
            val pinchStartSatisfied =
                interactionReady &&
                    !requiresPinchReleaseAfterCommit &&
                    hand.pinchDistance <= PINCH_DISTANCE_START &&
                    hand.pinchRatio <= PINCH_RATIO_START

            if (pinchStartSatisfied) {
                if (pinchCandidateSinceMs == 0L) {
                    pinchCandidateSinceMs = now
                } else if (now - pinchCandidateSinceMs >= PINCH_DEBOUNCE_MS) {
                    debouncedPinchActive = true
                    pinchCandidateSinceMs = 0L
                }
            } else {
                pinchCandidateSinceMs = 0L
            }
        }

        return debouncedPinchActive to released
    }

    private fun mapInteractionPointToView(
        frame: Frame,
        pinchPoint: HandPoint,
        viewportWidth: Int,
        viewportHeight: Int,
    ): ScreenInteractionPoint {
        val input = floatArrayOf(pinchPoint.x, pinchPoint.y)
        val output = FloatArray(2)
        return try {
            frame.transformCoordinates2d(
                Coordinates2d.IMAGE_NORMALIZED,
                input,
                Coordinates2d.VIEW,
                output,
            )
            ScreenInteractionPoint(
                xPx = MathUtils.clamp(output[0], 0f, (viewportWidth - 1).coerceAtLeast(0).toFloat()),
                yPx = MathUtils.clamp(output[1], 0f, (viewportHeight - 1).coerceAtLeast(0).toFloat()),
                transformedByArCore = true,
            )
        } catch (_: Exception) {
            ScreenInteractionPoint(
                xPx = pinchPoint.x * viewportWidth,
                yPx = pinchPoint.y * viewportHeight,
                transformedByArCore = false,
            )
        }
    }

    private fun findPlacementHit(frame: Frame, cursorX: Float, cursorY: Float): HitResult? {
        val hits = frame.hitTest(cursorX, cursorY)
        return hits.firstOrNull { hit ->
            val trackable = hit.trackable
            trackable is Plane &&
                trackable.type == Plane.Type.HORIZONTAL_UPWARD_FACING &&
                trackable.isPoseInPolygon(hit.hitPose)
        } ?: hits.firstOrNull { hit ->
            when (val trackable = hit.trackable) {
                is Plane -> trackable.isPoseInPolygon(hit.hitPose)
                is Point -> trackable.orientationMode == Point.OrientationMode.ESTIMATED_SURFACE_NORMAL
                else -> false
            }
        }
    }

    private fun stabilizePlacementTarget(rawHit: HitResult?, screenPoint: ScreenInteractionPoint?, now: Long): PlacementTarget? {
        if (screenPoint == null) {
            smoothedPlacementTarget = null
            lastStablePlacementTimestampMs = 0L
            return null
        }

        if (rawHit == null) {
            val previous = smoothedPlacementTarget
            return if (previous != null && now - lastStablePlacementTimestampMs <= PREVIEW_GRACE_MS) {
                previous.copy(screenPoint = screenPoint, fromCurrentFrame = false)
            } else {
                smoothedPlacementTarget = null
                null
            }
        }

        val rawPose = rawHit.hitPose
        val previous = smoothedPlacementTarget
        val blendedPose = when {
            previous == null -> rawPose
            previous.trackable != rawHit.trackable -> rawPose
            distanceBetween(rawPose, previous.pose) > POSE_RESET_DISTANCE_METERS -> rawPose
            distanceBetween(rawPose, previous.pose) > POSE_MOTION_THRESHOLD_METERS ->
                MathUtils.blendedPose(previous.pose, rawPose, POSE_FAST_ALPHA)

            else -> MathUtils.blendedPose(previous.pose, rawPose, POSE_SLOW_ALPHA)
        }

        return PlacementTarget(
            pose = blendedPose,
            trackable = rawHit.trackable,
            screenPoint = screenPoint,
            fromCurrentFrame = true,
        ).also {
            smoothedPlacementTarget = it
            lastStablePlacementTimestampMs = now
        }
    }

    private fun findHoveredObject(hitPose: Pose): ArObjectState? {
        return anchorRepository.objects.value
            .minByOrNull { distanceBetween(hitPose, it.previewPose ?: it.anchor.pose) }
            ?.takeIf { distanceBetween(hitPose, it.previewPose ?: it.anchor.pose) < HOVER_DISTANCE_METERS }
    }

    private fun clearLivePreview(selected: ArObjectState?) {
        previewPlacementFlow.value = previewPlacementFlow.value.copy(visible = false, pose = null)
        selected?.let { anchorRepository.clearPreview(it.id) }
    }

    private fun resetGestureLatch(resetPlacementLock: Boolean) {
        debouncedPinchActive = false
        pinchCandidateSinceMs = 0L
        releaseCandidateSinceMs = 0L
        if (resetPlacementLock) {
            requiresPinchReleaseAfterCommit = false
        }
    }

    private fun selectedObjectLabel(selected: ArObjectState?): String {
        return if (selected == null) {
            "Selected: none"
        } else {
            "Selected: ${selected.primitiveType.name.lowercase()} ${selected.id.take(4)}"
        }
    }

    private fun buildHandSummary(hand: HandPoseState): String {
        return when (hand.trackingQuality) {
            TrackingQuality.STABLE -> {
                val pinch = if (debouncedPinchActive) "pinch" else "ready"
                "Hand: $pinch ${(hand.confidence * 100).toInt()}%"
            }
            TrackingQuality.UNSTABLE -> "Hand: noisy ${(hand.confidence * 100).toInt()}%"
            TrackingQuality.SEARCHING -> "Hand: searching"
            TrackingQuality.UNAVAILABLE -> "Hand: unavailable"
        }
    }

    private fun buildDiagnostics(
        now: Long,
        arTracking: String,
        placementTarget: PlacementTarget?,
        hand: HandPoseState,
        pinchDetected: Boolean,
        selected: ArObjectState?,
    ): String {
        val selectedId = selected?.id?.take(6) ?: "none"
        val handStatus = hand.trackingQuality.name.lowercase()
        val handConfidence = (hand.confidence * 100).toInt()
        val handFresh = hand.timestampMs > 0L && now - hand.timestampMs <= HAND_STATE_STALE_MS
        val interactionReady = hand.stable && handFresh && hand.confidence >= MIN_INTERACTION_CONFIDENCE
        val pinchCandidate = gestureState.phase == GesturePhase.PINCH_CANDIDATE || pinchCandidateSinceMs != 0L
        val holdTimerMs = if (gestureState.candidateSinceMs == 0L) 0L else (now - gestureState.candidateSinceMs).coerceAtLeast(0L)
        val targetSource = when {
            placementTarget == null -> "none"
            placementTarget.fromCurrentFrame -> "live"
            else -> "stale"
        }
        val mappedPoint = placementTarget?.screenPoint
        val mappingText = if (mappedPoint == null) {
            "cursor: none"
        } else {
            val mapKind = if (mappedPoint.transformedByArCore) "arcore-map" else "fallback-map"
            "cursor: ${mappedPoint.xPx.toInt()},${mappedPoint.yPx.toInt()} ($mapKind)"
        }
        val previewState = when {
            previewPlacementFlow.value.visible -> "previewing"
            selected?.previewPose != null -> "moving-preview"
            else -> "anchored"
        }
        return "ARCore: ${arTracking.lowercase()} | Hit: $targetSource | $mappingText | Hand: $handStatus $handConfidence% fresh=$handFresh ready=$interactionReady | Pinch dist=${"%.3f".format(hand.pinchDistance)}/${"%.3f".format(PINCH_DISTANCE_START)} ratio=${"%.2f".format(hand.pinchRatio)}/${"%.2f".format(PINCH_RATIO_START)} | Candidate: $pinchCandidate | Confirmed: $pinchDetected | Hold: ${holdTimerMs}ms/$PINCH_HOLD_MS | Preview: $previewState | Selected ID: $selectedId | Tool/phase: ${tool.name.lowercase()}/${gestureState.phase.name.lowercase()} | Event: $lastPlacementEvent"
    }

    private fun defaultInstruction(): String {
        return when (tool) {
            InteractionTool.PLACE -> "Move the pinch point onto a live surface hit, then pinch-hold to place."
            InteractionTool.MOVE -> "Hover over a placed object, pinch-hold to select, then pinch-hold again to move."
            InteractionTool.RESIZE -> "Select an object, then pinch-hold and move your hand vertically to resize."
        }
    }

    private fun distanceBetween(first: Pose, second: Pose): Float {
        return MathUtils.distance3d(
            first.tx(),
            first.ty(),
            first.tz(),
            second.tx(),
            second.ty(),
            second.tz(),
        )
    }
}
