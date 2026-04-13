import { useCallback, useMemo, useReducer } from "react";
import type {
  ArHandInteractionState,
  ArEnvironmentBlendMode,
  ArImportedObject,
  ArInteractionTool,
  ArPlacedObject,
  ArPlacementPrimitive,
  ArPlacementState,
  ArPose,
  ArReferenceSpaceMode,
  ArStrokeObject,
  FeatureSupport,
} from "../types/spatial";

type ArAction =
  | { type: "ar/anchorsSupport"; value: FeatureSupport }
  | { type: "ar/clearAll" }
  | { type: "ar/clearImported" }
  | { type: "ar/clearSelection" }
  | { type: "ar/entering" }
  | { type: "ar/error"; error: string }
  | {
      type: "ar/handState";
      cursorVisible: boolean;
      interactionState: ArHandInteractionState;
      pinchActive: boolean;
      status: string;
      support: FeatureSupport;
    }
  | { type: "ar/hitTestSupport"; value: FeatureSupport }
  | { type: "ar/importObjects"; message: string; objects: ArImportedObject[] }
  | {
      type: "ar/placeAtPose";
      importedObjectId: string | null;
      objectId: string;
      pose: ArPose;
    }
  | {
      type: "ar/referenceSpaceResolved";
      limitedTracking: boolean;
      referenceSpaceMode: ArReferenceSpaceMode;
    }
  | { type: "ar/reticle"; pose: ArPose | null }
  | { type: "ar/selectImported"; objectId: string | null }
  | { type: "ar/selectObject"; objectId: string | null }
  | { type: "ar/sessionEnded" }
  | {
      type: "ar/updateObjectAtPose";
      objectId: string;
      pose: ArPose;
    }
  | {
      type: "ar/sessionStarted";
      domOverlayActive: boolean;
      environmentBlendMode: ArEnvironmentBlendMode;
    }
  | { type: "ar/setInteractionTool"; tool: ArInteractionTool }
  | { type: "ar/setPrimitive"; primitive: ArPlacementPrimitive }
  | { type: "ar/updateObjectSize"; objectId: string; size: number }
  | { type: "ar/updateSelectedAtPose"; pose: ArPose };

function formatPrimitiveLabel(primitive: ArPlacementPrimitive) {
  if (primitive === "anchor") {
    return "Anchor";
  }

  if (primitive === "box") {
    return "Box";
  }

  if (primitive === "cylinder") {
    return "Cylinder";
  }

  return "Sphere";
}

function createInitialArPlacementState(): ArPlacementState {
  return {
    anchorsSupport: "unknown",
    completedArStrokes: [],
    domOverlayActive: false,
    entering: false,
    environmentBlendMode: "unknown",
    error: null,
    handCursorVisible: false,
    handInputSupport: "unknown",
    handInteractionState: "idle",
    handPinchActive: false,
    handStatus: "XR hand input unavailable.",
    hitTestSupport: "unknown",
    importedObjects: [],
    interactionTool: "place",
    limitedTracking: false,
    placedObjects: [],
    referenceSpaceMode: null,
    reticlePose: null,
    reticleVisible: false,
    selectedImportedObjectId: null,
    selectedObjectId: null,
    selectedPrimitive: "sphere",
    sessionActive: false,
    status: "AR mode is inactive.",
  };
}

function getPlacedObjectColor(_objectIndex: number, fallbackColor = "#63f4ff") {
  return fallbackColor;
}

function getPrimitiveSize(primitive: ArPlacementPrimitive) {
  if (primitive === "anchor") {
    return 0.22;
  }

  if (primitive === "cylinder") {
    return 0.18;
  }

  return 0.16;
}

function countArObjects(state: ArPlacementState) {
  return state.placedObjects.length + state.completedArStrokes.length;
}

function updatePlacedObjectPose(
  objects: ArPlacedObject[],
  objectId: string,
  pose: ArPose,
) {
  return objects.map((object) =>
    object.id === objectId
      ? {
          ...object,
          pose,
        }
      : object,
  );
}

function createPrimitivePlacement(
  objectId: string,
  primitive: ArPlacementPrimitive,
  pose: ArPose,
  objectIndex: number,
) {
  return {
    color: getPlacedObjectColor(objectIndex),
    createdAt: Date.now(),
    id: objectId,
    label: `${formatPrimitiveLabel(primitive)} ${objectIndex + 1}`,
    primitive,
    pose,
    size: getPrimitiveSize(primitive),
  } satisfies ArPlacedObject;
}

function createImportedPlacement(
  objectId: string,
  importedObject: ArImportedObject,
  pose: ArPose,
) {
  if (importedObject.kind === "primitive") {
    return {
      object: {
        color: importedObject.color,
        createdAt: Date.now(),
        id: objectId,
        label: importedObject.label,
        primitive: importedObject.primitive,
        pose,
        size: importedObject.size,
      } satisfies ArPlacedObject,
      type: "primitive" as const,
    };
  }

  return {
    object: {
      color: importedObject.color,
      createdAt: Date.now(),
      id: objectId,
      kind: "stroke",
      label: importedObject.label,
      points: importedObject.points,
      radius: importedObject.radius,
      transform: {
        position: pose.position,
      },
    } satisfies ArStrokeObject,
    type: "stroke" as const,
  };
}

function arReducer(state: ArPlacementState, action: ArAction): ArPlacementState {
  if (action.type === "ar/anchorsSupport") {
    return {
      ...state,
      anchorsSupport: action.value,
    };
  }

  if (action.type === "ar/entering") {
    return {
      ...state,
      entering: true,
      error: null,
      status: "Starting immersive AR session...",
    };
  }

  if (action.type === "ar/sessionStarted") {
    return {
      ...state,
      domOverlayActive: action.domOverlayActive,
      entering: false,
      environmentBlendMode: action.environmentBlendMode,
      error: null,
      handInteractionState: "fallback",
      hitTestSupport: "supported",
      sessionActive: true,
      status: "AR session active. Camera passthrough is expected if the browser is compositing immersive AR correctly.",
    };
  }

  if (action.type === "ar/referenceSpaceResolved") {
    return {
      ...state,
      limitedTracking: action.limitedTracking,
      referenceSpaceMode: action.referenceSpaceMode,
      status: action.limitedTracking
        ? "Real AR active in limited tracking mode (no floor alignment)."
        : "Real AR active with floor-aligned tracking.",
    };
  }

  if (action.type === "ar/sessionEnded") {
    return {
      ...state,
      anchorsSupport: "unknown",
      domOverlayActive: false,
      entering: false,
      environmentBlendMode: "unknown",
      error: null,
      handCursorVisible: false,
      handInputSupport: "unknown",
      handInteractionState: "idle",
      handPinchActive: false,
      handStatus: "XR hand input inactive.",
      limitedTracking: false,
      referenceSpaceMode: null,
      reticlePose: null,
      reticleVisible: false,
      selectedObjectId: null,
      sessionActive: false,
      status: "Real AR session ended.",
    };
  }

  if (action.type === "ar/error") {
    return {
      ...state,
      domOverlayActive: false,
      entering: false,
      error: action.error,
      sessionActive: false,
      status: action.error,
    };
  }

  if (action.type === "ar/hitTestSupport") {
    return {
      ...state,
      hitTestSupport: action.value,
    };
  }

  if (action.type === "ar/handState") {
    return {
      ...state,
      handCursorVisible: action.cursorVisible,
      handInputSupport: action.support,
      handInteractionState: action.interactionState,
      handPinchActive: action.pinchActive,
      handStatus: action.status,
    };
  }

  if (action.type === "ar/reticle") {
    return {
      ...state,
      reticlePose: action.pose,
      reticleVisible: action.pose !== null,
      status:
        action.pose !== null
          ? state.selectedImportedObjectId
            ? "Reticle ready. Place the selected imported studio object."
            : state.selectedObjectId
              ? "Reticle ready. Move the selected AR object to the reticle or place a new one."
              : "Reticle ready. Place a primitive or imported studio object."
          : "Searching for a usable surface. Move the phone slowly toward a floor, wall, or table.",
    };
  }

  if (action.type === "ar/setPrimitive") {
    return {
      ...state,
      selectedImportedObjectId: null,
      selectedPrimitive: action.primitive,
      status: `${formatPrimitiveLabel(action.primitive)} selected for AR placement.`,
    };
  }

  if (action.type === "ar/setInteractionTool") {
    return {
      ...state,
      interactionTool: action.tool,
      status:
        action.tool === "place"
          ? "Placement tool active. Use XR hand pinch where available, or tap fallback."
          : action.tool === "move"
            ? "Move tool active. Select an object, then move it with XR hand input where available."
            : "Resize tool active. Select a primitive, then resize it with XR hand input where available.",
    };
  }

  if (action.type === "ar/importObjects") {
    const nextImportedObjects = [...state.importedObjects, ...action.objects];
    return {
      ...state,
      importedObjects: nextImportedObjects,
      selectedImportedObjectId:
        action.objects.length > 0
          ? action.objects[action.objects.length - 1].id
          : state.selectedImportedObjectId,
      status: action.message,
    };
  }

  if (action.type === "ar/selectImported") {
    const selectedImported =
      state.importedObjects.find((object) => object.id === action.objectId) ?? null;

    return {
      ...state,
      selectedImportedObjectId: selectedImported?.id ?? null,
      status: selectedImported
        ? `Selected imported ${selectedImported.label} for AR placement.`
        : "Imported AR object selection cleared.",
    };
  }

  if (action.type === "ar/placeAtPose") {
    const selectedImported =
      state.importedObjects.find(
        (object) => object.id === action.importedObjectId,
      ) ?? null;

    if (selectedImported) {
      const placement = createImportedPlacement(
        action.objectId,
        selectedImported,
        action.pose,
      );

      if (placement.type === "primitive") {
        return {
          ...state,
          placedObjects: [...state.placedObjects, placement.object],
          selectedObjectId: placement.object.id,
          status: `Placed imported ${placement.object.label} in AR.`,
        };
      }

      return {
        ...state,
        completedArStrokes: [...state.completedArStrokes, placement.object],
        selectedObjectId: placement.object.id,
        status: `Placed imported ${placement.object.label} in AR.`,
      };
    }

    const nextObject = createPrimitivePlacement(
      action.objectId,
      state.selectedPrimitive,
      action.pose,
      countArObjects(state),
    );

    return {
      ...state,
      placedObjects: [...state.placedObjects, nextObject],
      selectedObjectId: nextObject.id,
      status: `Placed ${nextObject.label} in real AR.`,
    };
  }

  if (action.type === "ar/updateSelectedAtPose") {
    if (!state.selectedObjectId) {
      return state;
    }

    if (state.placedObjects.some((object) => object.id === state.selectedObjectId)) {
      return {
        ...state,
        placedObjects: updatePlacedObjectPose(
          state.placedObjects,
          state.selectedObjectId,
          action.pose,
        ),
        status: "Moved the selected AR object to the reticle.",
      };
    }

    return {
      ...state,
      completedArStrokes: state.completedArStrokes.map((stroke) =>
        stroke.id === state.selectedObjectId
          ? {
              ...stroke,
              transform: {
                position: action.pose.position,
              },
            }
          : stroke,
      ),
      status: "Moved the selected imported AR path to the reticle.",
    };
  }

  if (action.type === "ar/updateObjectAtPose") {
    if (state.placedObjects.some((object) => object.id === action.objectId)) {
      return {
        ...state,
        placedObjects: updatePlacedObjectPose(
          state.placedObjects,
          action.objectId,
          action.pose,
        ),
        status: "Updated the selected AR object.",
      };
    }

    return {
      ...state,
      completedArStrokes: state.completedArStrokes.map((stroke) =>
        stroke.id === action.objectId
          ? {
              ...stroke,
              transform: {
                position: action.pose.position,
              },
            }
          : stroke,
      ),
      status: "Updated the selected imported AR path.",
    };
  }

  if (action.type === "ar/updateObjectSize") {
    return {
      ...state,
      placedObjects: state.placedObjects.map((object) =>
        object.id === action.objectId
          ? {
              ...object,
              size: action.size,
            }
          : object,
      ),
      status: "Updated the selected AR object size.",
    };
  }

  if (action.type === "ar/selectObject") {
    const selectedObject =
      state.placedObjects.find((object) => object.id === action.objectId) ??
      state.completedArStrokes.find((stroke) => stroke.id === action.objectId) ??
      null;

    return {
      ...state,
      selectedObjectId: selectedObject?.id ?? null,
      status: selectedObject
        ? `Selected ${selectedObject.label} in AR.`
        : "AR selection cleared.",
    };
  }

  if (action.type === "ar/clearSelection") {
    return {
      ...state,
      selectedObjectId: null,
      status: "AR selection cleared.",
    };
  }

  if (action.type === "ar/clearImported") {
    return {
      ...state,
      importedObjects: [],
      selectedImportedObjectId: null,
      status: "Cleared imported studio objects from the AR tray.",
    };
  }

  if (action.type === "ar/clearAll") {
    return {
      ...state,
      completedArStrokes: [],
      placedObjects: [],
      selectedObjectId: null,
      status: "Cleared all AR-placed objects for this session.",
    };
  }

  return state;
}

export function useArPlacement() {
  const [state, dispatch] = useReducer(
    arReducer,
    undefined,
    createInitialArPlacementState,
  );

  const beginEnteringAr = useCallback(() => {
    dispatch({
      type: "ar/entering",
    });
  }, []);

  const markArSessionStarted = useCallback(
    ({
      domOverlayActive,
      environmentBlendMode,
    }: {
      domOverlayActive: boolean;
      environmentBlendMode: ArEnvironmentBlendMode;
    }) => {
      dispatch({
        type: "ar/sessionStarted",
        domOverlayActive,
        environmentBlendMode,
      });
    },
    [],
  );

  const markArSessionEnded = useCallback(() => {
    dispatch({
      type: "ar/sessionEnded",
    });
  }, []);

  const setArError = useCallback((error: string) => {
    dispatch({
      type: "ar/error",
      error,
    });
  }, []);

  const setHitTestSupport = useCallback((value: FeatureSupport) => {
    dispatch({
      type: "ar/hitTestSupport",
      value,
    });
  }, []);

  const setAnchorsSupport = useCallback((value: FeatureSupport) => {
    dispatch({
      type: "ar/anchorsSupport",
      value,
    });
  }, []);

  const setReticlePose = useCallback((pose: ArPose | null) => {
    dispatch({
      type: "ar/reticle",
      pose,
    });
  }, []);

  const setReferenceSpaceMode = useCallback(
    (referenceSpaceMode: ArReferenceSpaceMode, limitedTracking: boolean) => {
      dispatch({
        type: "ar/referenceSpaceResolved",
        limitedTracking,
        referenceSpaceMode,
      });
    },
    [],
  );

  const setArPrimitive = useCallback((primitive: ArPlacementPrimitive) => {
    dispatch({
      type: "ar/setPrimitive",
      primitive,
    });
  }, []);

  const setInteractionTool = useCallback((tool: ArInteractionTool) => {
    dispatch({
      type: "ar/setInteractionTool",
      tool,
    });
  }, []);

  const setHandState = useCallback(
    (payload: {
      cursorVisible: boolean;
      interactionState: ArHandInteractionState;
      pinchActive: boolean;
      status: string;
      support: FeatureSupport;
    }) => {
      dispatch({
        type: "ar/handState",
        ...payload,
      });
    },
    [],
  );

  const importStudioObjects = useCallback(
    (objects: ArImportedObject[], message: string) => {
      dispatch({
        type: "ar/importObjects",
        message,
        objects,
      });
    },
    [],
  );

  const clearImportedObjects = useCallback(() => {
    dispatch({
      type: "ar/clearImported",
    });
  }, []);

  const selectImportedObject = useCallback((objectId: string | null) => {
    dispatch({
      type: "ar/selectImported",
      objectId,
    });
  }, []);

  const placeAtReticle = useCallback(() => {
    if (!state.reticlePose) {
      return null;
    }

    const selectedImported =
      state.importedObjects.find(
        (object) => object.id === state.selectedImportedObjectId,
      ) ?? null;
    const objectId = crypto.randomUUID();

    dispatch({
      type: "ar/placeAtPose",
      pose: state.reticlePose,
      objectId,
      importedObjectId: selectedImported?.id ?? null,
    });
    return objectId;
  }, [state.importedObjects, state.reticlePose, state.selectedImportedObjectId]);

  const moveSelectedToReticle = useCallback(() => {
    if (!state.selectedObjectId || !state.reticlePose) {
      return null;
    }

    dispatch({
      type: "ar/updateSelectedAtPose",
      pose: state.reticlePose,
    });
    return state.selectedObjectId;
  }, [state.reticlePose, state.selectedObjectId]);

  const commitObjectPose = useCallback((objectId: string, pose: ArPose) => {
    dispatch({
      type: "ar/updateObjectAtPose",
      objectId,
      pose,
    });
  }, []);

  const commitObjectSize = useCallback((objectId: string, size: number) => {
    dispatch({
      type: "ar/updateObjectSize",
      objectId,
      size,
    });
  }, []);

  const selectArObject = useCallback((objectId: string | null) => {
    dispatch({
      type: "ar/selectObject",
      objectId,
    });
  }, []);

  const clearArSelection = useCallback(() => {
    dispatch({
      type: "ar/clearSelection",
    });
  }, []);

  const clearArObjects = useCallback(() => {
    dispatch({
      type: "ar/clearAll",
    });
  }, []);

  const importedObjectChips = useMemo(
    () =>
      state.importedObjects.map((object) => ({
        id: object.id,
        kind: object.kind,
        label: object.label,
      })),
    [state.importedObjects],
  );

  const arObjectChips = useMemo(
    () => [
      ...state.placedObjects.map((object) => ({
        id: object.id,
        kind: "primitive" as const,
        label: object.label,
      })),
      ...state.completedArStrokes.map((stroke) => ({
        id: stroke.id,
        kind: "stroke" as const,
        label: stroke.label,
      })),
    ],
    [state.completedArStrokes, state.placedObjects],
  );

  return {
    ...state,
    arObjectChips,
    beginEnteringAr,
    commitObjectPose,
    commitObjectSize,
    clearArObjects,
    clearArSelection,
    clearImportedObjects,
    importStudioObjects,
    importedObjectChips,
    markArSessionEnded,
    markArSessionStarted,
    moveSelectedToReticle,
    placeAtReticle,
    selectArObject,
    selectImportedObject,
    setAnchorsSupport,
    setArError,
    setHandState,
    setInteractionTool,
    setArPrimitive,
    setHitTestSupport,
    setReferenceSpaceMode,
    setReticlePose,
  };
}
