import type {
  CreationMode,
  GestureState,
  TrackingPresetName,
  SceneSettings,
  ShapePrimitive,
  TrackingPreset,
  TrackingSnapshot,
} from "../types/aircoaster";
import type {
  ArPlacementPrimitive,
  HandArState,
  HandArTrackingSnapshot,
} from "../types/spatial";

export const TRACK_GROUND_Y = -3.1;
export const LOCAL_STORAGE_KEY = "aircoaster.studio.scene.v2";
export const SAVED_SCENE_VERSION = 2;

export const MODE_OPTIONS: CreationMode[] = [
  "draw",
  "shape",
  "select",
  "track",
  "view",
];

export const SHAPE_OPTIONS: ShapePrimitive[] = [
  "tube_path",
  "anchors",
  "sphere",
  "box",
  "cylinder",
];

export const AR_PRIMITIVE_OPTIONS: ArPlacementPrimitive[] = [
  "sphere",
  "box",
  "cylinder",
  "anchor",
];

export const AR_DRAW_SETTINGS = {
  commitChaikinPasses: 2,
  maxJumpDistance: 0.32,
  minStrokeLength: 0.16,
  minStrokePoints: 5,
  pointDistance: 0.018,
  previewChaikinPasses: 1,
  previewSpacing: 0.018,
  resampleSpacing: 0.024,
  sampleIntervalMs: 26,
  strokeRadius: 0.014,
} as const;

export const HAND_AR_CAMERA_FOV = 48;

export const TRACKING_PRESETS: Record<TrackingPresetName, TrackingPreset> = {
  balanced: {
    adaptiveFastAlpha: 0.48,
    adaptiveSlowAlpha: 0.2,
    maxAcceptedPointRateHz: 28,
    maxJumpDistance: 0.18,
    minConfidence: 0.45,
    pointDistance: 0.014,
    reacquireStabilizationMs: 160,
  },
  responsive: {
    adaptiveFastAlpha: 0.62,
    adaptiveSlowAlpha: 0.28,
    maxAcceptedPointRateHz: 36,
    maxJumpDistance: 0.24,
    minConfidence: 0.4,
    pointDistance: 0.011,
    reacquireStabilizationMs: 110,
  },
  stable: {
    adaptiveFastAlpha: 0.38,
    adaptiveSlowAlpha: 0.14,
    maxAcceptedPointRateHz: 22,
    maxJumpDistance: 0.14,
    minConfidence: 0.5,
    pointDistance: 0.018,
    reacquireStabilizationMs: 220,
  },
};

export const OBJECT_COLORS = [
  "#63f4ff",
  "#ff8a55",
  "#7dffb2",
  "#ffd86e",
  "#c78bff",
  "#ff7ca3",
] as const;

export const DEFAULT_SCENE_SETTINGS: SceneSettings = {
  followCamera: false,
  jitterThreshold: 0.0035,
  markerSize: 0.2,
  minPointDistance: 0.014,
  minStrokeLength: 0.18,
  minStrokePoints: 6,
  movementStep: 0.22,
  pinchCooldownMs: 120,
  pinchEndThreshold: 0.068,
  pinchHoldMs: 110,
  pinchStartThreshold: 0.05,
  primitiveSize: 0.48,
  releaseConfirmMs: 110,
  smoothingPreset: "balanced",
  strokeRadius: 0.09,
  trackSpeed: 2.8,
  trackingLossGraceMs: 320,
};

export const DEFAULT_TRACKING_SNAPSHOT: TrackingSnapshot = {
  cameraReady: false,
  error: null,
  frameTimestamp: null,
  handDetected: false,
  handedness: null,
  landmarks: null,
  lastSeenAt: null,
  permissionState: "unknown",
  pinchDistance: null,
  position: null,
  stable: false,
  status: "Preparing camera...",
  trackingConfidence: null,
  trackingQuality: "unavailable",
};

export const DEFAULT_HAND_AR_TRACKING_SNAPSHOT: HandArTrackingSnapshot = {
  cameraPose: {
    position: { x: 0, y: 0, z: 0 },
    quaternion: { w: 1, x: 0, y: 0, z: 0 },
  },
  cameraReady: false,
  error: null,
  frameTimestamp: null,
  hands: [],
  permissionState: "unknown",
  poseTrackingStatus: "Using a static pseudo-camera. Enable device orientation if available for better spatial stability.",
  poseTrackingSupport: "unknown",
  primaryCursor: null,
  primaryWorldPoint: null,
  rearCameraConfirmed: false,
  rearCameraRequested: true,
  secondaryCursor: null,
  secondaryWorldPoint: null,
  stable: false,
  status: "Preparing rear camera...",
  trackingConfidence: null,
  trackingQuality: "unavailable",
};

export const DEFAULT_HAND_AR_STATE: HandArState = {
  hoveredObjectId: null,
  interactionState: "idle",
  objects: [],
  selectedObjectId: null,
  selectedPrimitive: "sphere",
  statusMessage: "Raise one hand in front of the rear camera to begin placing objects.",
  tracking: DEFAULT_HAND_AR_TRACKING_SNAPSHOT,
  trackingPreset: "balanced" satisfies TrackingPresetName,
};

export const DEFAULT_GESTURE_STATE: GestureState = {
  candidateSince: null,
  cooldownUntil: 0,
  drawingStartedAt: null,
  lastPhaseChangeAt: null,
  phase: "idle",
  releaseSince: null,
  summary: "Idle",
  trackingLossSince: null,
};

export const PATH_PROCESSING = {
  commitChaikinPasses: 3,
  previewChaikinPasses: 1,
  resampleSpacing: 0.02,
  sceneDepthSpan: 11.5,
  scenePreviewDepthSpan: 8.4,
} as const;

export const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
];
