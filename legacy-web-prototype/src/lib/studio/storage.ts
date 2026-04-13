import {
  DEFAULT_SCENE_SETTINGS,
  LOCAL_STORAGE_KEY,
  SAVED_SCENE_VERSION,
} from "../constants";
import { isFinitePoint } from "../math";
import type {
  CreationMode,
  PrimitiveShape,
  SavedSceneDocument,
  SceneObject,
  ScenePoint,
  SceneSettings,
  ShapePrimitive,
  StudioState,
  TrackingPresetName,
} from "../../types/aircoaster";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCreationMode(value: unknown): value is CreationMode {
  return (
    value === "draw" ||
    value === "shape" ||
    value === "select" ||
    value === "track" ||
    value === "view"
  );
}

function isShapePrimitive(value: unknown): value is ShapePrimitive {
  return (
    value === "tube_path" ||
    value === "anchors" ||
    value === "sphere" ||
    value === "box" ||
    value === "cylinder"
  );
}

function isTrackingPresetName(value: unknown): value is TrackingPresetName {
  return value === "stable" || value === "balanced" || value === "responsive";
}

function isPrimitiveShape(value: unknown): value is PrimitiveShape {
  return value === "sphere" || value === "box" || value === "cylinder";
}

function parsePoint(value: unknown) {
  if (!isRecord(value)) {
    return null;
  }

  const point = {
    x: Number(value.x),
    y: Number(value.y),
    z: Number(value.z),
  } satisfies ScenePoint;

  return isFinitePoint(point) ? point : null;
}

function parsePointArray(value: unknown) {
  if (!Array.isArray(value)) {
    return null;
  }

  const points = value.map((entry) => parsePoint(entry)).filter(Boolean) as ScenePoint[];
  return points.length > 0 ? points : null;
}

function parseSceneSettings(value: unknown): SceneSettings | null {
  if (!isRecord(value)) {
    return null;
  }

  const presetName = isTrackingPresetName(value.smoothingPreset)
    ? value.smoothingPreset
    : DEFAULT_SCENE_SETTINGS.smoothingPreset;

  const nextSettings = {
    ...DEFAULT_SCENE_SETTINGS,
    followCamera:
      typeof value.followCamera === "boolean"
        ? value.followCamera
        : DEFAULT_SCENE_SETTINGS.followCamera,
    jitterThreshold: Number(value.jitterThreshold),
    markerSize: Number(value.markerSize),
    minPointDistance: Number(value.minPointDistance),
    minStrokeLength: Number(value.minStrokeLength),
    minStrokePoints: Number(value.minStrokePoints),
    movementStep: Number(value.movementStep),
    pinchCooldownMs: Number(value.pinchCooldownMs),
    pinchEndThreshold: Number(value.pinchEndThreshold),
    pinchHoldMs: Number(value.pinchHoldMs),
    pinchStartThreshold: Number(value.pinchStartThreshold),
    primitiveSize: Number(value.primitiveSize),
    releaseConfirmMs: Number(value.releaseConfirmMs),
    smoothingPreset: presetName,
    strokeRadius: Number(value.strokeRadius),
    trackSpeed: Number(value.trackSpeed),
    trackingLossGraceMs: Number(value.trackingLossGraceMs),
  } satisfies SceneSettings;

  return Number.isFinite(nextSettings.jitterThreshold) &&
    Number.isFinite(nextSettings.markerSize) &&
    Number.isFinite(nextSettings.minPointDistance) &&
    Number.isFinite(nextSettings.minStrokeLength) &&
    Number.isFinite(nextSettings.minStrokePoints) &&
    Number.isFinite(nextSettings.movementStep) &&
    Number.isFinite(nextSettings.pinchCooldownMs) &&
    Number.isFinite(nextSettings.pinchEndThreshold) &&
    Number.isFinite(nextSettings.pinchHoldMs) &&
    Number.isFinite(nextSettings.pinchStartThreshold) &&
    Number.isFinite(nextSettings.primitiveSize) &&
    Number.isFinite(nextSettings.releaseConfirmMs) &&
    Number.isFinite(nextSettings.strokeRadius) &&
    Number.isFinite(nextSettings.trackSpeed) &&
    Number.isFinite(nextSettings.trackingLossGraceMs)
    ? nextSettings
    : null;
}

function parseSceneObject(value: unknown): SceneObject | null {
  if (!isRecord(value)) {
    return null;
  }

  const transformPosition = parsePoint(value.transform && isRecord(value.transform) ? value.transform.position : null);

  if (!transformPosition) {
    return null;
  }

  const baseObject = {
    color: String(value.color ?? "#63f4ff"),
    createdAt: Number(value.createdAt ?? Date.now()),
    id: String(value.id ?? crypto.randomUUID()),
    label: String(value.label ?? "Scene Object"),
    transform: {
      position: transformPosition,
    },
  };

  if (!Number.isFinite(baseObject.createdAt)) {
    return null;
  }

  if (value.kind === "primitive") {
    const size = Number(value.size);

    if (!Number.isFinite(size) || !isPrimitiveShape(value.primitive)) {
      return null;
    }

    return {
      ...baseObject,
      kind: "primitive",
      primitive: value.primitive,
      size,
    };
  }

  const points = parsePointArray(value.points);

  if (!points) {
    return null;
  }

  if (value.kind === "stroke") {
    const radius = Number(value.radius);

    if (!Number.isFinite(radius)) {
      return null;
    }

    return {
      ...baseObject,
      kind: "stroke",
      points,
      radius,
      style: value.style === "ribbon" ? "ribbon" : "tube",
    };
  }

  if (value.kind === "anchors") {
    const size = Number(value.size);

    if (!Number.isFinite(size)) {
      return null;
    }

    return {
      ...baseObject,
      kind: "anchors",
      markerShape: value.markerShape === "box" ? "box" : "sphere",
      points,
      size,
    };
  }

  if (value.kind === "track") {
    const railOffset = Number(value.railOffset);
    const speed = Number(value.speed);

    if (!Number.isFinite(railOffset) || !Number.isFinite(speed)) {
      return null;
    }

    return {
      ...baseObject,
      kind: "track",
      points,
      railOffset,
      speed,
    };
  }

  return null;
}

export function createSavedSceneDocument(
  state: Pick<
    StudioState,
    "committedObjects" | "sceneSettings" | "selectedMode" | "selectedShape"
  >,
): SavedSceneDocument {
  return {
    committedObjects: state.committedObjects,
    savedAt: Date.now(),
    sceneSettings: state.sceneSettings,
    selectedMode: state.selectedMode,
    selectedShape: state.selectedShape,
    version: SAVED_SCENE_VERSION,
  };
}

export function serializeSceneDocument(document: SavedSceneDocument) {
  return JSON.stringify(document, null, 2);
}

export function deserializeSceneDocument(raw: string) {
  try {
    const parsed = JSON.parse(raw) as unknown;

    if (!isRecord(parsed)) {
      return {
        document: null,
        error: "Saved scene data is not an object.",
        warning: null,
      };
    }

    if (Number(parsed.version) !== SAVED_SCENE_VERSION) {
      return {
        document: null,
        error: "Saved scene version is not supported by this build.",
        warning: null,
      };
    }

    const selectedMode = isCreationMode(parsed.selectedMode)
      ? parsed.selectedMode
      : null;
    const selectedShape = isShapePrimitive(parsed.selectedShape)
      ? parsed.selectedShape
      : null;
    const sceneSettings = parseSceneSettings(parsed.sceneSettings);

    if (!selectedMode || !selectedShape || !sceneSettings) {
      return {
        document: null,
        error: "Saved scene settings are malformed.",
        warning: null,
      };
    }

    if (!Array.isArray(parsed.committedObjects)) {
      return {
        document: null,
        error: "Saved scene object list is malformed.",
        warning: null,
      };
    }

    const committedObjects = parsed.committedObjects
      .map((entry) => parseSceneObject(entry))
      .filter(Boolean) as SceneObject[];

    const warning =
      committedObjects.length !== parsed.committedObjects.length
        ? "Some malformed scene objects were skipped while loading."
        : null;

    return {
      document: {
        committedObjects,
        savedAt: Number(parsed.savedAt ?? Date.now()),
        sceneSettings,
        selectedMode,
        selectedShape,
        version: SAVED_SCENE_VERSION,
      } satisfies SavedSceneDocument,
      error: null,
      warning,
    };
  } catch {
    return {
      document: null,
      error: "Saved scene JSON could not be parsed.",
      warning: null,
    };
  }
}

export function loadSceneFromLocalStorage() {
  const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);

  if (!raw) {
    return {
      document: null,
      error: null,
      warning: null,
    };
  }

  return deserializeSceneDocument(raw);
}

export function saveSceneToLocalStorage(document: SavedSceneDocument) {
  window.localStorage.setItem(
    LOCAL_STORAGE_KEY,
    serializeSceneDocument(document),
  );
}
