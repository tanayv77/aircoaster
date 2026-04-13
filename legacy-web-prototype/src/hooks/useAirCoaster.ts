import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import {
  DEFAULT_GESTURE_STATE,
  DEFAULT_SCENE_SETTINGS,
  TRACKING_PRESETS,
} from "../lib/constants";
import { distance3D, subtractPoint3D } from "../lib/math";
import {
  appendStrokePoint,
  buildSceneObjectFromDraft,
  buildSceneObjectFromPlacement,
  createDraftStroke,
  createPlacementPreview,
  createScenePreview,
  mapCaptureToCursorWorld,
  updatePlacementPreview,
} from "../lib/pathProcessing";
import {
  createSavedSceneDocument,
  loadSceneFromLocalStorage,
  saveSceneToLocalStorage,
} from "../lib/studio/storage";
import { shouldPublishPoint } from "../lib/tracking/filtering";
import type {
  CreationMode,
  PrimitiveShape,
  SavedSceneDocument,
  SceneObject,
  ScenePoint,
  SceneSettings,
  ShapePrimitive,
  StudioState,
  TrackingFrame,
} from "../types/aircoaster";

type StudioAction =
  | { type: "draft/clear" }
  | { type: "mode/set"; mode: CreationMode }
  | { type: "object/deleteSelected" }
  | { type: "object/nudgeSelected"; delta: ScenePoint }
  | { type: "object/select"; objectId: string | null }
  | { type: "scene/clearAll" }
  | { type: "scene/load"; document: SavedSceneDocument; message: string }
  | { type: "scene/saved"; message: string; savedAt: number }
  | { type: "sceneSettings/update"; patch: Partial<SceneSettings> }
  | { type: "shape/set"; shape: ShapePrimitive }
  | { type: "status/set"; message: string }
  | { type: "tracking/frame"; frame: TrackingFrame }
  | { type: "track/replay" }
  | { type: "track/toggleFollow" }
  | { type: "undo/last" };

const EMPTY_MANIPULATION_STATE = {
  dragAnchorObjectPosition: null,
  dragAnchorWorld: null,
  draggingObjectId: null,
} as const;

function formatModeLabel(mode: CreationMode) {
  if (mode === "draw") {
    return "free draw";
  }

  if (mode === "shape") {
    return "shape create";
  }

  if (mode === "select") {
    return "select/move";
  }

  if (mode === "track") {
    return "track";
  }

  return "view";
}

function formatShapeLabel(shape: ShapePrimitive) {
  if (shape === "tube_path") {
    return "tube path";
  }

  if (shape === "anchors") {
    return "anchors";
  }

  return shape;
}

function getReadySummary(mode: CreationMode, shape: ShapePrimitive) {
  if (mode === "shape") {
    return `Ready for ${formatShapeLabel(shape)}`;
  }

  if (mode === "select") {
    return "Ready to select or drag an object";
  }

  if (mode === "view") {
    return "Inspecting scene";
  }

  return `Ready for ${formatModeLabel(mode)}`;
}

function getLatestTrackId(objects: SceneObject[]) {
  const tracks = objects.filter((object) => object.kind === "track");
  return tracks.length > 0 ? tracks[tracks.length - 1].id : null;
}

function resolveActiveTrackId(
  objects: SceneObject[],
  selectedObjectId: string | null,
  previousActiveTrackId: string | null,
) {
  if (
    selectedObjectId &&
    objects.some(
      (object) => object.id === selectedObjectId && object.kind === "track",
    )
  ) {
    return selectedObjectId;
  }

  if (
    previousActiveTrackId &&
    objects.some((object) => object.id === previousActiveTrackId)
  ) {
    return previousActiveTrackId;
  }

  return getLatestTrackId(objects);
}

function findObject(objects: SceneObject[], objectId: string | null) {
  if (!objectId) {
    return null;
  }

  return objects.find((object) => object.id === objectId) ?? null;
}

function isPlacementShape(shape: ShapePrimitive): shape is PrimitiveShape {
  return shape === "sphere" || shape === "box" || shape === "cylinder";
}

function isPathCreationMode(mode: CreationMode, shape: ShapePrimitive) {
  return (
    mode === "draw" ||
    mode === "track" ||
    (mode === "shape" && !isPlacementShape(shape))
  );
}

function createInitialStudioState(): StudioState {
  return {
    activeTrackId: null,
    committedObjects: [],
    gestureState: {
      ...DEFAULT_GESTURE_STATE,
      summary: getReadySummary("draw", "tube_path"),
    },
    inProgressPlacement: null,
    inProgressStroke: null,
    lastSavedAt: null,
    manipulationState: { ...EMPTY_MANIPULATION_STATE },
    replayToken: 0,
    sceneSettings: DEFAULT_SCENE_SETTINGS,
    selectedMode: "draw",
    selectedObjectId: null,
    selectedShape: "tube_path",
    statusMessage: "Raise one hand and pinch to start creating.",
  };
}

function commitDraftStroke(
  state: StudioState,
  timestamp: number,
  statusMessage: string,
): StudioState {
  if (!state.inProgressStroke) {
    return state;
  }

  const committedObject = buildSceneObjectFromDraft(
    state.inProgressStroke,
    state.sceneSettings,
    state.committedObjects.length,
  );

  if (!committedObject) {
    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        candidateSince: null,
        cooldownUntil: timestamp + state.sceneSettings.pinchCooldownMs,
        drawingStartedAt: null,
        phase: "cooldown",
        releaseSince: null,
        summary: "Ignored a tiny accidental stroke",
        trackingLossSince: null,
      },
      inProgressStroke: null,
      statusMessage,
    };
  }

  const committedObjects = [...state.committedObjects, committedObject];
  const activeTrackId =
    committedObject.kind === "track"
      ? committedObject.id
      : resolveActiveTrackId(
          committedObjects,
          state.selectedObjectId,
          state.activeTrackId,
        );

  return {
    ...state,
    activeTrackId,
    committedObjects,
    gestureState: {
      ...state.gestureState,
      candidateSince: null,
      cooldownUntil: timestamp + state.sceneSettings.pinchCooldownMs,
      drawingStartedAt: null,
      phase: "cooldown",
      releaseSince: null,
      summary: `Committed ${committedObject.label}`,
      trackingLossSince: null,
    },
    inProgressStroke: null,
    replayToken:
      committedObject.kind === "track"
        ? state.replayToken + 1
        : state.replayToken,
    statusMessage: `Committed ${committedObject.label}.`,
  };
}

function commitPlacement(state: StudioState, timestamp: number): StudioState {
  if (!state.inProgressPlacement) {
    return state;
  }

  const object = buildSceneObjectFromPlacement(
    state.inProgressPlacement,
    state.sceneSettings,
    state.committedObjects.length,
  );
  const committedObjects = [...state.committedObjects, object];

  return {
    ...state,
    activeTrackId: resolveActiveTrackId(
      committedObjects,
      state.selectedObjectId,
      state.activeTrackId,
    ),
    committedObjects,
    gestureState: {
      ...state.gestureState,
      candidateSince: null,
      cooldownUntil: timestamp + state.sceneSettings.pinchCooldownMs,
      drawingStartedAt: null,
      phase: "cooldown",
      releaseSince: null,
      summary: `Placed ${object.label}`,
      trackingLossSince: null,
    },
    inProgressPlacement: null,
    statusMessage: `Placed ${object.label}.`,
  };
}

function stopDragging(
  state: StudioState,
  timestamp: number,
  statusMessage: string,
  summary = "Object released",
): StudioState {
  return {
    ...state,
    gestureState: {
      ...state.gestureState,
      candidateSince: null,
      cooldownUntil: timestamp + state.sceneSettings.pinchCooldownMs,
      drawingStartedAt: null,
      lastPhaseChangeAt: timestamp,
      phase: "cooldown",
      releaseSince: null,
      summary,
      trackingLossSince: null,
    },
    manipulationState: { ...EMPTY_MANIPULATION_STATE },
    statusMessage,
  };
}

function updateObjectPosition(
  objects: SceneObject[],
  objectId: string,
  nextPosition: ScenePoint,
) {
  return objects.map((object) =>
    object.id === objectId
      ? {
          ...object,
          transform: {
            position: nextPosition,
          },
        }
      : object,
  );
}

function getSelectionRadius(object: SceneObject) {
  if (object.kind === "primitive") {
    return object.size * 1.9;
  }

  if (object.kind === "anchors") {
    return Math.max(0.9, object.size * 4.5);
  }

  if (object.kind === "track") {
    return 1.65;
  }

  return Math.max(0.9, object.radius * 9);
}

function findNearestObject(objects: SceneObject[], cursor: ScenePoint) {
  let closestObject: SceneObject | null = null;
  let closestDistance = Number.POSITIVE_INFINITY;

  for (const object of objects) {
    const distance = distance3D(object.transform.position, cursor);
    const radius = getSelectionRadius(object);

    if (distance <= radius && distance < closestDistance) {
      closestDistance = distance;
      closestObject = object;
    }
  }

  return closestObject;
}

function normalizeSceneSettings(
  currentSettings: SceneSettings,
  patch: Partial<SceneSettings>,
): SceneSettings {
  const nextSettings = {
    ...currentSettings,
    ...patch,
  };

  const pinchStartThreshold = Math.max(0.015, nextSettings.pinchStartThreshold);
  const pinchEndThreshold = Math.max(
    pinchStartThreshold + 0.006,
    nextSettings.pinchEndThreshold,
  );

  return {
    ...nextSettings,
    minStrokePoints: Math.max(3, Math.round(nextSettings.minStrokePoints)),
    movementStep: Math.max(0.05, nextSettings.movementStep),
    pinchCooldownMs: Math.max(40, Math.round(nextSettings.pinchCooldownMs)),
    pinchEndThreshold,
    pinchHoldMs: Math.max(30, Math.round(nextSettings.pinchHoldMs)),
    pinchStartThreshold,
    primitiveSize: Math.max(0.12, nextSettings.primitiveSize),
    releaseConfirmMs: Math.max(30, Math.round(nextSettings.releaseConfirmMs)),
    trackingLossGraceMs: Math.max(
      100,
      Math.round(nextSettings.trackingLossGraceMs),
    ),
  };
}

function handleNonInteractiveFrame(
  state: StudioState,
  frame: TrackingFrame,
): StudioState {
  const timestamp = frame.timestamp;
  const unstableMessage =
    frame.trackingQuality === "stabilizing"
      ? "Hand reacquired. Stabilizing before interaction resumes."
      : frame.trackingQuality === "unstable"
        ? "Tracking unstable. Holding the last trustworthy pose."
        : "No hand detected. Raise one hand into frame.";
  const hasActiveAction =
    Boolean(state.inProgressStroke) ||
    Boolean(state.manipulationState.draggingObjectId);

  if (hasActiveAction) {
    const trackingLossSince = state.gestureState.trackingLossSince ?? timestamp;

    if (
      timestamp - trackingLossSince <= state.sceneSettings.trackingLossGraceMs
    ) {
      return {
        ...state,
        gestureState: {
          ...state.gestureState,
          summary:
            state.manipulationState.draggingObjectId !== null
              ? "Tracking unstable. Holding object drag..."
              : "Tracking unstable. Holding the current stroke...",
          trackingLossSince,
        },
        statusMessage:
          state.manipulationState.draggingObjectId !== null
            ? "Manipulation paused while tracking stabilizes."
            : "Drawing paused while tracking stabilizes.",
      };
    }

    if (state.inProgressStroke) {
      return commitDraftStroke(
        {
          ...state,
          gestureState: {
            ...state.gestureState,
            trackingLossSince,
          },
        },
        timestamp,
        "Tracking was lost for too long. Finishing the current stroke.",
      );
    }

    return stopDragging(
      state,
      timestamp,
      "Tracking was lost for too long. Dragging stopped.",
      "Stopped dragging after tracking loss",
    );
  }

  return {
    ...state,
    gestureState: {
      ...state.gestureState,
      candidateSince: null,
      drawingStartedAt: null,
      lastPhaseChangeAt: timestamp,
      phase: frame.handDetected ? "hand_detected" : "idle",
      releaseSince: null,
      summary: unstableMessage,
      trackingLossSince: null,
    },
    statusMessage: unstableMessage,
  };
}

function handlePathCreationFrame(
  state: StudioState,
  frame: TrackingFrame,
): StudioState {
  if (!frame.position) {
    return state;
  }

  const timestamp = frame.timestamp;
  const pinchActive =
    frame.pinchDistance !== null &&
    frame.pinchDistance <= state.sceneSettings.pinchStartThreshold;
  const pinchReleased =
    frame.pinchDistance !== null &&
    frame.pinchDistance >= state.sceneSettings.pinchEndThreshold;
  const preset = TRACKING_PRESETS[state.sceneSettings.smoothingPreset];
  const recoveredAfterLoss =
    state.gestureState.trackingLossSince !== null &&
    state.inProgressStroke !== null;

  if (recoveredAfterLoss && state.inProgressStroke) {
    const lastPoint =
      state.inProgressStroke.filteredPoints[
        state.inProgressStroke.filteredPoints.length - 1
      ];

    if (
      lastPoint &&
      distance3D(lastPoint, frame.position) > preset.maxJumpDistance * 1.35
    ) {
      return commitDraftStroke(
        state,
        timestamp,
        "Tracking resumed too far from the draft. Finishing the stroke to avoid a jump.",
      );
    }
  }

  if (
    state.gestureState.phase === "release_candidate" &&
    state.inProgressStroke &&
    !pinchReleased
  ) {
    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        phase: "drawing",
        releaseSince: null,
        summary: "Release cancelled. Continuing stroke.",
        trackingLossSince: null,
      },
      statusMessage: "Drawing",
    };
  }

  if (state.inProgressStroke && state.gestureState.phase === "drawing") {
    if (pinchReleased) {
      return {
        ...state,
        gestureState: {
          ...state.gestureState,
          lastPhaseChangeAt: timestamp,
          phase: "release_candidate",
          releaseSince: state.gestureState.releaseSince ?? timestamp,
          summary: "Release confirmed soon will finish the stroke",
          trackingLossSince: null,
        },
        statusMessage: "Release pinch to finish this stroke.",
      };
    }

    const lastPublishedPoint =
      state.inProgressStroke.filteredPoints[
        state.inProgressStroke.filteredPoints.length - 1
      ];
    const canPublish =
      distance3D(lastPublishedPoint, frame.position) >=
        state.sceneSettings.jitterThreshold &&
      shouldPublishPoint(
        lastPublishedPoint,
        frame.position,
        state.sceneSettings.smoothingPreset,
      );

    if (!canPublish) {
      if (state.gestureState.trackingLossSince === null) {
        return state;
      }

      return {
        ...state,
        gestureState: {
          ...state.gestureState,
          trackingLossSince: null,
        },
      };
    }

    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        summary: "Drawing",
        trackingLossSince: null,
      },
      inProgressStroke: appendStrokePoint(state.inProgressStroke, frame.position),
      statusMessage: "Drawing",
    };
  }

  if (state.gestureState.phase === "release_candidate" && state.inProgressStroke) {
    if (
      state.gestureState.releaseSince !== null &&
      timestamp - state.gestureState.releaseSince >=
        state.sceneSettings.releaseConfirmMs
    ) {
      return commitDraftStroke(
        state,
        timestamp,
        "Committed stroke after release confirmation.",
      );
    }

    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        summary: "Release held. Finishing stroke...",
        trackingLossSince: null,
      },
      statusMessage: "Release held. Finishing stroke...",
    };
  }

  const holdBlocked =
    pinchActive && timestamp < state.gestureState.cooldownUntil;

  if (pinchActive && !holdBlocked) {
    const candidateSince = state.gestureState.candidateSince ?? timestamp;
    const holdDuration = timestamp - candidateSince;

    if (holdDuration >= state.sceneSettings.pinchHoldMs) {
      const draft = createDraftStroke(
        state.selectedMode,
        state.selectedShape,
        frame.position,
        timestamp,
      );

      return {
        ...state,
        gestureState: {
          ...state.gestureState,
          candidateSince,
          drawingStartedAt: timestamp,
          lastPhaseChangeAt: timestamp,
          phase: "drawing",
          releaseSince: null,
          summary: "Drawing",
          trackingLossSince: null,
        },
        inProgressPlacement: null,
        inProgressStroke: draft,
        statusMessage: "Drawing",
      };
    }

    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        candidateSince,
        lastPhaseChangeAt:
          state.gestureState.phase === "pinch_candidate"
            ? state.gestureState.lastPhaseChangeAt
            : timestamp,
        phase: "pinch_candidate",
        releaseSince: null,
        summary: "Pinch held. Starting a stroke...",
        trackingLossSince: null,
      },
      statusMessage: "Pinch held. Starting a stroke...",
    };
  }

  return {
    ...state,
    gestureState: {
      ...state.gestureState,
      candidateSince: null,
      drawingStartedAt: null,
      lastPhaseChangeAt: timestamp,
      phase: "hand_detected",
      releaseSince: null,
      summary: getReadySummary(state.selectedMode, state.selectedShape),
      trackingLossSince: null,
    },
    statusMessage: getReadySummary(state.selectedMode, state.selectedShape),
  };
}

function handlePlacementFrame(
  state: StudioState,
  frame: TrackingFrame,
): StudioState {
  if (!frame.position || !isPlacementShape(state.selectedShape)) {
    return state;
  }

  const timestamp = frame.timestamp;
  const pinchActive =
    frame.pinchDistance !== null &&
    frame.pinchDistance <= state.sceneSettings.pinchStartThreshold;
  const placement = state.inProgressPlacement
    ? updatePlacementPreview(state.inProgressPlacement, frame.position)
    : createPlacementPreview(state.selectedShape, frame.position, timestamp);

  if (pinchActive && timestamp >= state.gestureState.cooldownUntil) {
    const candidateSince = state.gestureState.candidateSince ?? timestamp;

    if (timestamp - candidateSince >= state.sceneSettings.pinchHoldMs) {
      return commitPlacement(
        {
          ...state,
          inProgressPlacement: placement,
        },
        timestamp,
      );
    }

    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        candidateSince,
        lastPhaseChangeAt:
          state.gestureState.phase === "pinch_candidate"
            ? state.gestureState.lastPhaseChangeAt
            : timestamp,
        phase: "pinch_candidate",
        releaseSince: null,
        summary: `Pinch held. Placing ${formatShapeLabel(state.selectedShape)}...`,
        trackingLossSince: null,
      },
      inProgressPlacement: placement,
      statusMessage: `Previewing ${formatShapeLabel(state.selectedShape)}.`,
    };
  }

  return {
    ...state,
    gestureState: {
      ...state.gestureState,
      candidateSince: null,
      lastPhaseChangeAt: timestamp,
      phase: "hand_detected",
      releaseSince: null,
      summary: `Previewing ${formatShapeLabel(state.selectedShape)}`,
      trackingLossSince: null,
    },
    inProgressPlacement: placement,
    statusMessage: `Previewing ${formatShapeLabel(state.selectedShape)}.`,
  };
}

function handleSelectFrame(
  state: StudioState,
  frame: TrackingFrame,
): StudioState {
  if (!frame.position) {
    return state;
  }

  const timestamp = frame.timestamp;
  const pinchActive =
    frame.pinchDistance !== null &&
    frame.pinchDistance <= state.sceneSettings.pinchStartThreshold;
  const pinchReleased =
    frame.pinchDistance !== null &&
    frame.pinchDistance >= state.sceneSettings.pinchEndThreshold;
  const cursor = mapCaptureToCursorWorld(frame.position);
  const selectedObject = findObject(state.committedObjects, state.selectedObjectId);
  const hoverObject = findNearestObject(state.committedObjects, cursor);

  if (
    state.manipulationState.draggingObjectId &&
    state.gestureState.trackingLossSince !== null
  ) {
    const draggedObject = findObject(
      state.committedObjects,
      state.manipulationState.draggingObjectId,
    );

    if (draggedObject) {
      return {
        ...state,
        gestureState: {
          ...state.gestureState,
          summary: `Resumed dragging ${draggedObject.label}`,
          trackingLossSince: null,
        },
        manipulationState: {
          dragAnchorObjectPosition: draggedObject.transform.position,
          dragAnchorWorld: cursor,
          draggingObjectId: draggedObject.id,
        },
        statusMessage: `Dragging ${draggedObject.label}.`,
      };
    }
  }

  if (state.manipulationState.draggingObjectId) {
    const objectId = state.manipulationState.draggingObjectId;
    const draggedObject = findObject(state.committedObjects, objectId);

    if (!draggedObject) {
      return stopDragging(
        state,
        timestamp,
        "The selected object no longer exists.",
        "Drag cancelled",
      );
    }

    if (state.gestureState.phase === "release_candidate" && !pinchReleased) {
      return {
        ...state,
        gestureState: {
          ...state.gestureState,
          phase: "dragging_object",
          releaseSince: null,
          summary: `Continuing drag for ${draggedObject.label}`,
          trackingLossSince: null,
        },
        statusMessage: `Dragging ${draggedObject.label}.`,
      };
    }

    if (pinchReleased) {
      if (
        state.gestureState.releaseSince !== null &&
        timestamp - state.gestureState.releaseSince >=
          state.sceneSettings.releaseConfirmMs
      ) {
        return stopDragging(
          state,
          timestamp,
          `Dropped ${draggedObject.label}.`,
          `Dropped ${draggedObject.label}`,
        );
      }

      return {
        ...state,
        gestureState: {
          ...state.gestureState,
          lastPhaseChangeAt: timestamp,
          phase: "release_candidate",
          releaseSince: state.gestureState.releaseSince ?? timestamp,
          summary: `Release to drop ${draggedObject.label}`,
          trackingLossSince: null,
        },
        statusMessage: `Release to drop ${draggedObject.label}.`,
      };
    }

    if (
      !state.manipulationState.dragAnchorWorld ||
      !state.manipulationState.dragAnchorObjectPosition
    ) {
      return stopDragging(
        state,
        timestamp,
        "Drag anchors were lost. Stopping manipulation.",
        "Drag cancelled",
      );
    }

    const delta = subtractPoint3D(cursor, state.manipulationState.dragAnchorWorld);
    const nextPosition = {
      x: state.manipulationState.dragAnchorObjectPosition.x + delta.x,
      y: state.manipulationState.dragAnchorObjectPosition.y + delta.y,
      z: state.manipulationState.dragAnchorObjectPosition.z + delta.z,
    };

    return {
      ...state,
      committedObjects: updateObjectPosition(
        state.committedObjects,
        objectId,
        nextPosition,
      ),
      gestureState: {
        ...state.gestureState,
        lastPhaseChangeAt: timestamp,
        phase: "dragging_object",
        releaseSince: null,
        summary: `Dragging ${draggedObject.label}`,
        trackingLossSince: null,
      },
      statusMessage: `Manipulating ${draggedObject.label}.`,
    };
  }

  const hoverOrSelected = selectedObject ?? hoverObject;
  const holdBlocked =
    pinchActive && timestamp < state.gestureState.cooldownUntil;

  if (pinchActive && hoverOrSelected && !holdBlocked) {
    const candidateSince = state.gestureState.candidateSince ?? timestamp;

    if (timestamp - candidateSince >= state.sceneSettings.pinchHoldMs) {
      return {
        ...state,
        gestureState: {
          ...state.gestureState,
          candidateSince,
          lastPhaseChangeAt: timestamp,
          phase: "dragging_object",
          releaseSince: null,
          summary: `Dragging ${hoverOrSelected.label}`,
          trackingLossSince: null,
        },
        manipulationState: {
          dragAnchorObjectPosition: hoverOrSelected.transform.position,
          dragAnchorWorld: cursor,
          draggingObjectId: hoverOrSelected.id,
        },
        selectedObjectId: hoverOrSelected.id,
        statusMessage: `Dragging ${hoverOrSelected.label}.`,
      };
    }

    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        candidateSince,
        lastPhaseChangeAt:
          state.gestureState.phase === "pinch_candidate"
            ? state.gestureState.lastPhaseChangeAt
            : timestamp,
        phase: "pinch_candidate",
        releaseSince: null,
        summary: `Pinch held. Starting drag for ${hoverOrSelected.label}...`,
        trackingLossSince: null,
      },
      statusMessage: `Pinch held. Starting drag for ${hoverOrSelected.label}...`,
    };
  }

  if (pinchActive && !hoverOrSelected && !holdBlocked) {
    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        candidateSince: state.gestureState.candidateSince ?? timestamp,
        lastPhaseChangeAt: timestamp,
        phase: "pinch_candidate",
        releaseSince: null,
        summary: "No object is close enough to drag",
        trackingLossSince: null,
      },
      statusMessage: "Move your hand closer to an object or click one in the scene.",
    };
  }

  if (selectedObject) {
    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        candidateSince: null,
        lastPhaseChangeAt: timestamp,
        phase: "selecting",
        releaseSince: null,
        summary: `Selected ${selectedObject.label}. Pinch to drag.`,
        trackingLossSince: null,
      },
      statusMessage: `Selected ${selectedObject.label}. Pinch to drag or use move controls.`,
    };
  }

  if (hoverObject) {
    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        candidateSince: null,
        lastPhaseChangeAt: timestamp,
        phase: "selecting",
        releaseSince: null,
        summary: `Hovering ${hoverObject.label}. Pinch to drag.`,
        trackingLossSince: null,
      },
      statusMessage: `Hovering ${hoverObject.label}. Pinch to select and drag.`,
    };
  }

  return {
    ...state,
    gestureState: {
      ...state.gestureState,
      candidateSince: null,
      lastPhaseChangeAt: timestamp,
      phase: "hand_detected",
      releaseSince: null,
      summary: "Move near an object or click one in the scene",
      trackingLossSince: null,
    },
    statusMessage: "Move your hand near a scene object or click one to select it.",
  };
}

function applyTrackingFrame(
  state: StudioState,
  frame: TrackingFrame,
): StudioState {
  const isInteractiveFrame =
    frame.handDetected &&
    frame.position !== null &&
    frame.stable &&
    !frame.rejectedFrame;

  if (!isInteractiveFrame) {
    return handleNonInteractiveFrame(state, frame);
  }

  if (state.selectedMode === "view") {
    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        candidateSince: null,
        lastPhaseChangeAt: frame.timestamp,
        phase: "hand_detected",
        releaseSince: null,
        summary: "View mode active",
        trackingLossSince: null,
      },
      statusMessage: "Inspecting the scene. Switch modes to create or manipulate.",
    };
  }

  if (state.selectedMode === "select") {
    return handleSelectFrame(state, frame);
  }

  if (state.selectedMode === "shape" && isPlacementShape(state.selectedShape)) {
    return handlePlacementFrame(state, frame);
  }

  if (isPathCreationMode(state.selectedMode, state.selectedShape)) {
    return handlePathCreationFrame(state, frame);
  }

  return state;
}

function studioReducer(state: StudioState, action: StudioAction): StudioState {
  if (action.type === "tracking/frame") {
    return applyTrackingFrame(state, action.frame);
  }

  if (action.type === "draft/clear") {
    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        candidateSince: null,
        drawingStartedAt: null,
        phase: "idle",
        releaseSince: null,
        summary: getReadySummary(state.selectedMode, state.selectedShape),
        trackingLossSince: null,
      },
      inProgressPlacement: null,
      inProgressStroke: null,
      manipulationState: { ...EMPTY_MANIPULATION_STATE },
      statusMessage: "Cleared the current in-progress action.",
    };
  }

  if (action.type === "mode/set") {
    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        candidateSince: null,
        drawingStartedAt: null,
        phase: "idle",
        releaseSince: null,
        summary: getReadySummary(action.mode, state.selectedShape),
        trackingLossSince: null,
      },
      inProgressPlacement: null,
      inProgressStroke: null,
      manipulationState: { ...EMPTY_MANIPULATION_STATE },
      sceneSettings:
        action.mode !== "track" && state.sceneSettings.followCamera
          ? {
              ...state.sceneSettings,
              followCamera: false,
            }
          : state.sceneSettings,
      selectedMode: action.mode,
      statusMessage: getReadySummary(action.mode, state.selectedShape),
    };
  }

  if (action.type === "shape/set") {
    return {
      ...state,
      gestureState: {
        ...state.gestureState,
        candidateSince: null,
        drawingStartedAt: null,
        phase: "idle",
        releaseSince: null,
        summary: getReadySummary(state.selectedMode, action.shape),
        trackingLossSince: null,
      },
      inProgressPlacement: null,
      inProgressStroke: null,
      selectedShape: action.shape,
      statusMessage: getReadySummary(state.selectedMode, action.shape),
    };
  }

  if (action.type === "sceneSettings/update") {
    return {
      ...state,
      sceneSettings: normalizeSceneSettings(state.sceneSettings, action.patch),
      statusMessage: "Updated interaction settings.",
    };
  }

  if (action.type === "object/select") {
    const selectedObject = findObject(state.committedObjects, action.objectId);
    return {
      ...state,
      activeTrackId:
        selectedObject?.kind === "track"
          ? selectedObject.id
          : resolveActiveTrackId(
              state.committedObjects,
              action.objectId,
              state.activeTrackId,
            ),
      selectedObjectId: selectedObject?.id ?? null,
      statusMessage: selectedObject
        ? `Selected ${selectedObject.label}.`
        : "Selection cleared.",
    };
  }

  if (action.type === "object/deleteSelected") {
    if (!state.selectedObjectId) {
      return {
        ...state,
        statusMessage: "No object is selected.",
      };
    }

    const deletedObject = findObject(state.committedObjects, state.selectedObjectId);
    const committedObjects = state.committedObjects.filter(
      (object) => object.id !== state.selectedObjectId,
    );

    return {
      ...state,
      activeTrackId: resolveActiveTrackId(
        committedObjects,
        null,
        state.activeTrackId,
      ),
      committedObjects,
      manipulationState: { ...EMPTY_MANIPULATION_STATE },
      selectedObjectId: null,
      statusMessage: deletedObject
        ? `Deleted ${deletedObject.label}.`
        : "Deleted the selected object.",
    };
  }

  if (action.type === "object/nudgeSelected") {
    const selectedObject = findObject(state.committedObjects, state.selectedObjectId);

    if (!selectedObject) {
      return {
        ...state,
        statusMessage: "Select an object before moving it.",
      };
    }

    const nextPosition = {
      x: selectedObject.transform.position.x + action.delta.x,
      y: selectedObject.transform.position.y + action.delta.y,
      z: selectedObject.transform.position.z + action.delta.z,
    };

    return {
      ...state,
      committedObjects: updateObjectPosition(
        state.committedObjects,
        selectedObject.id,
        nextPosition,
      ),
      statusMessage: `Moved ${selectedObject.label}.`,
    };
  }

  if (action.type === "scene/clearAll") {
    return {
      ...state,
      activeTrackId: null,
      committedObjects: [],
      inProgressPlacement: null,
      inProgressStroke: null,
      manipulationState: { ...EMPTY_MANIPULATION_STATE },
      selectedObjectId: null,
      statusMessage: "Cleared all committed objects.",
    };
  }

  if (action.type === "undo/last") {
    if (state.committedObjects.length === 0) {
      return {
        ...state,
        statusMessage: "Nothing to undo.",
      };
    }

    const committedObjects = state.committedObjects.slice(0, -1);
    const removedObject = state.committedObjects[state.committedObjects.length - 1];
    const selectedObjectId =
      state.selectedObjectId === removedObject.id ? null : state.selectedObjectId;

    return {
      ...state,
      activeTrackId: resolveActiveTrackId(
        committedObjects,
        selectedObjectId,
        state.activeTrackId,
      ),
      committedObjects,
      selectedObjectId,
      statusMessage: `Undid ${removedObject.label}.`,
    };
  }

  if (action.type === "track/toggleFollow") {
    return {
      ...state,
      sceneSettings: {
        ...state.sceneSettings,
        followCamera: !state.sceneSettings.followCamera,
      },
      statusMessage: state.sceneSettings.followCamera
        ? "Follow camera disabled."
        : "Follow camera enabled.",
    };
  }

  if (action.type === "track/replay") {
    return {
      ...state,
      replayToken: state.replayToken + 1,
      statusMessage: state.activeTrackId
        ? "Replaying active track."
        : "Replaying available tracks.",
    };
  }

  if (action.type === "scene/load") {
    return {
      ...state,
      activeTrackId: resolveActiveTrackId(
        action.document.committedObjects,
        null,
        null,
      ),
      committedObjects: action.document.committedObjects,
      gestureState: {
        ...DEFAULT_GESTURE_STATE,
        summary: getReadySummary(
          action.document.selectedMode,
          action.document.selectedShape,
        ),
      },
      inProgressPlacement: null,
      inProgressStroke: null,
      lastSavedAt: action.document.savedAt,
      manipulationState: { ...EMPTY_MANIPULATION_STATE },
      sceneSettings: normalizeSceneSettings(
        DEFAULT_SCENE_SETTINGS,
        action.document.sceneSettings,
      ),
      selectedMode: action.document.selectedMode,
      selectedObjectId: null,
      selectedShape: action.document.selectedShape,
      statusMessage: action.message,
    };
  }

  if (action.type === "scene/saved") {
    return {
      ...state,
      lastSavedAt: action.savedAt,
      statusMessage: action.message,
    };
  }

  if (action.type === "status/set") {
    return {
      ...state,
      statusMessage: action.message,
    };
  }

  return state;
}

export function useAirCoaster() {
  const [state, dispatch] = useReducer(
    studioReducer,
    undefined,
    createInitialStudioState,
  );
  const didHydrateRef = useRef(false);
  const skipNextAutoSaveRef = useRef(true);

  useEffect(() => {
    const restored = loadSceneFromLocalStorage();

    if (restored.document) {
      const warningSuffix = restored.warning ? ` ${restored.warning}` : "";
      dispatch({
        type: "scene/load",
        document: restored.document,
        message: `Restored the last local scene.${warningSuffix}`,
      });
    } else if (restored.error) {
      dispatch({
        type: "status/set",
        message: restored.error,
      });
    }

    didHydrateRef.current = true;
  }, []);

  useEffect(() => {
    if (!didHydrateRef.current) {
      return;
    }

    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      return;
    }

    const saveTimer = window.setTimeout(() => {
      const document = createSavedSceneDocument({
        committedObjects: state.committedObjects,
        sceneSettings: state.sceneSettings,
        selectedMode: state.selectedMode,
        selectedShape: state.selectedShape,
      });

      saveSceneToLocalStorage(document);
    }, 280);

    return () => {
      window.clearTimeout(saveTimer);
    };
  }, [
    state.committedObjects,
    state.sceneSettings,
    state.selectedMode,
    state.selectedShape,
  ]);

  const scenePreview = useMemo(
    () =>
      createScenePreview(
        state.inProgressStroke,
        state.inProgressPlacement,
        state.sceneSettings,
        state.committedObjects.length,
      ),
    [
      state.committedObjects.length,
      state.inProgressPlacement,
      state.inProgressStroke,
      state.sceneSettings,
    ],
  );

  const selectedObject = useMemo(
    () => findObject(state.committedObjects, state.selectedObjectId),
    [state.committedObjects, state.selectedObjectId],
  );

  const handleTrackingFrame = useCallback((frame: TrackingFrame) => {
    dispatch({
      type: "tracking/frame",
      frame,
    });
  }, []);

  const setSelectedMode = useCallback((mode: CreationMode) => {
    dispatch({
      type: "mode/set",
      mode,
    });
  }, []);

  const setSelectedShape = useCallback((shape: ShapePrimitive) => {
    dispatch({
      type: "shape/set",
      shape,
    });
  }, []);

  const updateSceneSettings = useCallback((patch: Partial<SceneSettings>) => {
    dispatch({
      type: "sceneSettings/update",
      patch,
    });
  }, []);

  const clearInProgressStroke = useCallback(() => {
    dispatch({
      type: "draft/clear",
    });
  }, []);

  const clearAllCommittedObjects = useCallback(() => {
    dispatch({
      type: "scene/clearAll",
    });
  }, []);

  const undoLastCommittedObject = useCallback(() => {
    dispatch({
      type: "undo/last",
    });
  }, []);

  const saveScene = useCallback(() => {
    const document = createSavedSceneDocument({
      committedObjects: state.committedObjects,
      sceneSettings: state.sceneSettings,
      selectedMode: state.selectedMode,
      selectedShape: state.selectedShape,
    });

    saveSceneToLocalStorage(document);
    dispatch({
      type: "scene/saved",
      message: `Saved scene locally at ${new Date(document.savedAt).toLocaleTimeString()}.`,
      savedAt: document.savedAt,
    });
  }, [
    state.committedObjects,
    state.sceneSettings,
    state.selectedMode,
    state.selectedShape,
  ]);

  const loadScene = useCallback(() => {
    const restored = loadSceneFromLocalStorage();

    if (restored.document) {
      const warningSuffix = restored.warning ? ` ${restored.warning}` : "";
      dispatch({
        type: "scene/load",
        document: restored.document,
        message: `Loaded local scene.${warningSuffix}`,
      });
      return;
    }

    dispatch({
      type: "status/set",
      message: restored.error ?? "No saved local scene was found.",
    });
  }, []);

  const replayActiveTrack = useCallback(() => {
    dispatch({
      type: "track/replay",
    });
  }, []);

  const toggleFollowCamera = useCallback(() => {
    dispatch({
      type: "track/toggleFollow",
    });
  }, []);

  const setSelectedObject = useCallback((objectId: string | null) => {
    dispatch({
      type: "object/select",
      objectId,
    });
  }, []);

  const clearSelectedObject = useCallback(() => {
    dispatch({
      type: "object/select",
      objectId: null,
    });
  }, []);

  const deleteSelectedObject = useCallback(() => {
    dispatch({
      type: "object/deleteSelected",
    });
  }, []);

  const nudgeSelectedObject = useCallback((delta: ScenePoint) => {
    dispatch({
      type: "object/nudgeSelected",
      delta,
    });
  }, []);

  return {
    ...state,
    clearAllCommittedObjects,
    clearInProgressStroke,
    clearSelectedObject,
    deleteSelectedObject,
    handleTrackingFrame,
    loadScene,
    nudgeSelectedObject,
    replayActiveTrack,
    saveScene,
    scenePreview,
    selectedObject,
    setSelectedMode,
    setSelectedObject,
    setSelectedShape,
    toggleFollowCamera,
    undoLastCommittedObject,
    updateSceneSettings,
  };
}
