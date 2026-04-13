import type {
  LandmarkPoint,
  PrimitiveShape,
  SceneObjectKind,
  ScenePoint,
  TrackingPresetName,
  TrackingQuality,
} from "./aircoaster";

export type DeviceType = "desktop" | "mobile" | "tablet";
export type LayoutMode = "desktop" | "mobile";
export type PointerInputKind = "mouse" | "touch" | "hybrid";
export type ExperienceMode = "hand_draw" | "hand_ar" | "ar";
export type RuntimeSurfaceMode =
  | "desktop_studio"
  | "mobile_fallback"
  | "camera_overlay_ar"
  | "immersive_ar";
export type FeatureSupport =
  | "supported"
  | "unsupported"
  | "unavailable"
  | "unknown"
  | "session_required";
export type ArPlacementPrimitive = PrimitiveShape | "anchor";
export type ArReferenceSpaceMode = "local-floor" | "local" | "viewer";
export type ArEnvironmentBlendMode =
  | "alpha-blend"
  | "additive"
  | "opaque"
  | "unknown";
export type ArInteractionTool = "place" | "move" | "resize";
export type ArHandInteractionState =
  | "idle"
  | "targeting"
  | "selected"
  | "placing"
  | "moving"
  | "resizing"
  | "fallback";
export type HandArInteractionState =
  | "idle"
  | "tracking"
  | "targeting"
  | "pinch_candidate"
  | "placing"
  | "moving"
  | "scaling"
  | "cooldown"
  | "unavailable";

export interface DeviceCapabilities {
  cameraApiAvailable: boolean;
  deviceType: DeviceType;
  hitTestSupport: FeatureSupport;
  immersiveArSupported: boolean;
  isMobileLike: boolean;
  layoutMode: LayoutMode;
  pointerInput: PointerInputKind;
  recommendedSurface: Exclude<RuntimeSurfaceMode, "immersive_ar">;
  secureContext: boolean;
  touchInputAvailable: boolean;
  webxrAvailable: boolean;
}

export interface QuaternionValue {
  w: number;
  x: number;
  y: number;
  z: number;
}

export interface ArPose {
  position: ScenePoint;
  quaternion: QuaternionValue;
}

export interface ArPlacedObject {
  color: string;
  createdAt: number;
  id: string;
  label: string;
  primitive: ArPlacementPrimitive;
  size: number;
  pose: ArPose;
}

export interface ArStrokeObject {
  color: string;
  createdAt: number;
  id: string;
  kind: "stroke";
  label: string;
  points: ScenePoint[];
  radius: number;
  transform: {
    position: ScenePoint;
  };
}

export interface ArImportedPrimitive {
  color: string;
  id: string;
  kind: "primitive";
  label: string;
  primitive: ArPlacementPrimitive;
  size: number;
  sourceKind: SceneObjectKind;
}

export interface ArImportedStroke {
  color: string;
  id: string;
  kind: "stroke";
  label: string;
  points: ScenePoint[];
  radius: number;
  sourceKind: SceneObjectKind;
}

export type ArImportedObject = ArImportedPrimitive | ArImportedStroke;

export interface ArRuntimeDebug {
  anchorsActive: number;
  baseLayerActive: boolean;
  bodyBackground: string;
  canvasBackground: string;
  canvasDisplay: string;
  canvasOpacity: string;
  canvasVisibility: string;
  clearAlpha: number;
  domCanvasHidden: boolean;
  domOverlayActive: boolean;
  environmentBlendMode: ArEnvironmentBlendMode;
  hostBackground: string;
  hostOpacity: string;
  rendererPresenting: boolean;
  rootBackground: string;
  sceneBackgroundNull: boolean;
  sessionActive: boolean;
}

export interface ArPlacementState {
  anchorsSupport: FeatureSupport;
  completedArStrokes: ArStrokeObject[];
  domOverlayActive: boolean;
  environmentBlendMode: ArEnvironmentBlendMode;
  entering: boolean;
  error: string | null;
  handCursorVisible: boolean;
  handInputSupport: FeatureSupport;
  handInteractionState: ArHandInteractionState;
  handPinchActive: boolean;
  handStatus: string;
  hitTestSupport: FeatureSupport;
  importedObjects: ArImportedObject[];
  interactionTool: ArInteractionTool;
  limitedTracking: boolean;
  placedObjects: ArPlacedObject[];
  referenceSpaceMode: ArReferenceSpaceMode | null;
  reticlePose: ArPose | null;
  reticleVisible: boolean;
  selectedImportedObjectId: string | null;
  selectedObjectId: string | null;
  selectedPrimitive: ArPlacementPrimitive;
  sessionActive: boolean;
  status: string;
}

export interface HandArCursor {
  depth: number;
  t: number;
  x: number;
  y: number;
  z: number;
}

export interface HandArCameraPose {
  position: ScenePoint;
  quaternion: QuaternionValue;
}

export interface HandArDetectedHand {
  confidence: number | null;
  handedness: string | null;
  landmarks: LandmarkPoint[];
  pinchDistance: number | null;
}

export interface HandArObject {
  color: string;
  createdAt: number;
  id: string;
  label: string;
  primitive: ArPlacementPrimitive;
  rotation: number;
  placementDepth: number;
  size: number;
  worldPosition: ScenePoint;
}

export interface HandArTrackingSnapshot {
  cameraPose: HandArCameraPose;
  cameraReady: boolean;
  error: string | null;
  frameTimestamp: number | null;
  hands: HandArDetectedHand[];
  permissionState: "unknown" | "prompting" | "granted" | "denied";
  poseTrackingSupport: FeatureSupport;
  poseTrackingStatus: string;
  primaryCursor: HandArCursor | null;
  primaryWorldPoint: ScenePoint | null;
  rearCameraConfirmed: boolean;
  rearCameraRequested: boolean;
  secondaryCursor: HandArCursor | null;
  secondaryWorldPoint: ScenePoint | null;
  stable: boolean;
  status: string;
  trackingConfidence: number | null;
  trackingQuality: TrackingQuality;
}

export interface HandArState {
  hoveredObjectId: string | null;
  interactionState: HandArInteractionState;
  objects: HandArObject[];
  selectedObjectId: string | null;
  selectedPrimitive: ArPlacementPrimitive;
  statusMessage: string;
  tracking: HandArTrackingSnapshot;
  trackingPreset: TrackingPresetName;
}
