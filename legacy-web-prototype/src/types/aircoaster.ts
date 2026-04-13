export type CreationMode = "draw" | "shape" | "select" | "track" | "view";

export type GesturePhase =
  | "idle"
  | "hand_detected"
  | "pinch_candidate"
  | "drawing"
  | "release_candidate"
  | "selecting"
  | "dragging_object"
  | "cooldown";

export type ShapePrimitive =
  | "tube_path"
  | "anchors"
  | "sphere"
  | "box"
  | "cylinder";

export type SceneObjectKind =
  | "stroke"
  | "anchors"
  | "track"
  | "primitive";

export type PrimitiveShape = "sphere" | "box" | "cylinder";

export type TrackingPresetName = "stable" | "balanced" | "responsive";

export type TrackingQuality = "unavailable" | "unstable" | "stabilizing" | "good";

export interface LandmarkPoint {
  x: number;
  y: number;
  z: number;
}

export interface CapturePoint extends LandmarkPoint {
  t: number;
}

export interface ScenePoint {
  x: number;
  y: number;
  z: number;
}

export interface TrackingSnapshot {
  cameraReady: boolean;
  error: string | null;
  frameTimestamp: number | null;
  handDetected: boolean;
  handedness: string | null;
  landmarks: LandmarkPoint[] | null;
  lastSeenAt: number | null;
  permissionState: "unknown" | "prompting" | "granted" | "denied";
  pinchDistance: number | null;
  position: CapturePoint | null;
  stable: boolean;
  status: string;
  trackingConfidence: number | null;
  trackingQuality: TrackingQuality;
}

export interface TrackingFrame {
  confidence: number | null;
  handDetected: boolean;
  handedness: string | null;
  landmarks: LandmarkPoint[] | null;
  pinchDistance: number | null;
  position: CapturePoint | null;
  reacquired: boolean;
  rejectedFrame: boolean;
  stable: boolean;
  timestamp: number;
  trackingQuality: TrackingQuality;
}

export interface GestureState {
  candidateSince: number | null;
  cooldownUntil: number;
  drawingStartedAt: number | null;
  lastPhaseChangeAt: number | null;
  phase: GesturePhase;
  releaseSince: number | null;
  summary: string;
  trackingLossSince: number | null;
}

export interface SelectionState {
  selectedObjectId: string | null;
}

export interface ManipulationState {
  dragAnchorObjectPosition: ScenePoint | null;
  dragAnchorWorld: ScenePoint | null;
  draggingObjectId: string | null;
}

export interface InProgressStroke {
  createdAt: number;
  filteredPoints: CapturePoint[];
  id: string;
  mode: CreationMode;
  previewPoints: ScenePoint[];
  primitive: ShapePrimitive;
  rawPoints: CapturePoint[];
  totalLength: number;
}

export interface InProgressPlacement {
  createdAt: number;
  id: string;
  position: ScenePoint;
  primitive: PrimitiveShape;
}

export interface SceneObjectTransform {
  position: ScenePoint;
}

interface BaseSceneObject {
  color: string;
  createdAt: number;
  id: string;
  kind: SceneObjectKind;
  label: string;
  transform: SceneObjectTransform;
}

export interface StrokeSceneObject extends BaseSceneObject {
  kind: "stroke";
  points: ScenePoint[];
  radius: number;
  style: "tube" | "ribbon";
}

export interface AnchorSceneObject extends BaseSceneObject {
  kind: "anchors";
  markerShape: "sphere" | "box";
  points: ScenePoint[];
  size: number;
}

export interface TrackSceneObject extends BaseSceneObject {
  kind: "track";
  points: ScenePoint[];
  railOffset: number;
  speed: number;
}

export interface PrimitiveSceneObject extends BaseSceneObject {
  kind: "primitive";
  primitive: PrimitiveShape;
  size: number;
}

export type SceneObject =
  | AnchorSceneObject
  | PrimitiveSceneObject
  | StrokeSceneObject
  | TrackSceneObject;

export interface PathPreview {
  color: string;
  kind: "path";
  points: ScenePoint[];
}

export interface PrimitivePreview {
  color: string;
  kind: "primitive";
  position: ScenePoint;
  primitive: PrimitiveShape;
  size: number;
}

export type ScenePreview = PathPreview | PrimitivePreview | null;

export interface TrackingPreset {
  adaptiveFastAlpha: number;
  adaptiveSlowAlpha: number;
  maxAcceptedPointRateHz: number;
  maxJumpDistance: number;
  minConfidence: number;
  pointDistance: number;
  reacquireStabilizationMs: number;
}

export interface SceneSettings {
  followCamera: boolean;
  jitterThreshold: number;
  markerSize: number;
  minPointDistance: number;
  minStrokeLength: number;
  minStrokePoints: number;
  movementStep: number;
  pinchCooldownMs: number;
  pinchEndThreshold: number;
  pinchHoldMs: number;
  pinchStartThreshold: number;
  primitiveSize: number;
  releaseConfirmMs: number;
  smoothingPreset: TrackingPresetName;
  strokeRadius: number;
  trackSpeed: number;
  trackingLossGraceMs: number;
}

export interface StudioState {
  activeTrackId: string | null;
  committedObjects: SceneObject[];
  gestureState: GestureState;
  inProgressPlacement: InProgressPlacement | null;
  inProgressStroke: InProgressStroke | null;
  lastSavedAt: number | null;
  manipulationState: ManipulationState;
  replayToken: number;
  sceneSettings: SceneSettings;
  selectedMode: CreationMode;
  selectedObjectId: string | null;
  selectedShape: ShapePrimitive;
  statusMessage: string;
}

export interface SavedSceneDocument {
  committedObjects: SceneObject[];
  savedAt: number;
  sceneSettings: SceneSettings;
  selectedMode: CreationMode;
  selectedShape: ShapePrimitive;
  version: number;
}

export interface StrokeMetrics {
  length: number;
  pointCount: number;
}
