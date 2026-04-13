import { MODE_OPTIONS, SHAPE_OPTIONS } from "../lib/constants";
import type {
  CreationMode,
  GestureState,
  SceneObject,
  ScenePoint,
  SceneSettings,
  ShapePrimitive,
  TrackingSnapshot,
} from "../types/aircoaster";

interface ControlPanelProps {
  activeTrackId: string | null;
  arExportCount: number;
  committedCount: number;
  gestureState: GestureState;
  onClearAll: () => void;
  onClearDraft: () => void;
  onClearSelected: () => void;
  onDeleteSelected: () => void;
  onLoadScene: () => void;
  onNudgeSelected: (delta: ScenePoint) => void;
  onReplayTrack: () => void;
  onSaveScene: () => void;
  onSetMode: (mode: CreationMode) => void;
  onSetShape: (shape: ShapePrimitive) => void;
  onToggleFollowCamera: () => void;
  onTransferAllToAr: () => void;
  onTransferSelectedToAr: () => void;
  onUndoLast: () => void;
  onUpdateSettings: (patch: Partial<SceneSettings>) => void;
  sceneSettings: SceneSettings;
  selectedMode: CreationMode;
  selectedObject: SceneObject | null;
  selectedShape: ShapePrimitive;
  statusMessage: string;
  trackingState: TrackingSnapshot;
}

function formatModeLabel(mode: CreationMode) {
  if (mode === "draw") {
    return "Free Draw";
  }

  if (mode === "shape") {
    return "Shape Create";
  }

  if (mode === "select") {
    return "Select / Move";
  }

  if (mode === "track") {
    return "Track";
  }

  return "View";
}

function formatShapeLabel(shape: ShapePrimitive) {
  if (shape === "tube_path") {
    return "Tube Path";
  }

  if (shape === "anchors") {
    return "Anchors";
  }

  if (shape === "sphere") {
    return "Sphere";
  }

  if (shape === "box") {
    return "Box";
  }

  return "Cylinder";
}

function formatPresetLabel(value: SceneSettings["smoothingPreset"]) {
  if (value === "stable") {
    return "Stable";
  }

  if (value === "responsive") {
    return "Responsive";
  }

  return "Balanced";
}

function formatTrackingQuality(
  quality: TrackingSnapshot["trackingQuality"],
) {
  if (quality === "good") {
    return "Good";
  }

  if (quality === "stabilizing") {
    return "Stabilizing";
  }

  if (quality === "unstable") {
    return "Unstable";
  }

  return "Searching";
}

export function ControlPanel({
  activeTrackId,
  arExportCount,
  committedCount,
  gestureState,
  onClearAll,
  onClearDraft,
  onClearSelected,
  onDeleteSelected,
  onLoadScene,
  onNudgeSelected,
  onReplayTrack,
  onSaveScene,
  onSetMode,
  onSetShape,
  onToggleFollowCamera,
  onTransferAllToAr,
  onTransferSelectedToAr,
  onUndoLast,
  onUpdateSettings,
  sceneSettings,
  selectedMode,
  selectedObject,
  selectedShape,
  statusMessage,
  trackingState,
}: ControlPanelProps) {
  const moveStep = sceneSettings.movementStep;

  return (
    <section className="toolbar-card">
      <div className="toolbar-copy">
        <p className="eyebrow">Hand Draw Mode</p>
        <h1>Camera-based creation studio</h1>
        <p className="lede">
          Fully local webcam + MediaPipe creation with persistent 3D objects,
          track replay, and export into AR Mode when you want to place those
          creations in the real world later.
        </p>
      </div>

      <div className="toolbar-status">
        <span className="status-pill">{statusMessage}</span>
        <span className="status-pill">
          {committedCount} committed {committedCount === 1 ? "object" : "objects"}
        </span>
        <span className="status-pill">AR tray: {arExportCount}</span>
        {selectedObject ? (
          <span className="status-pill is-selected">
            Selected: {selectedObject.label}
          </span>
        ) : null}
      </div>

      <div className="stats-grid control-diagnostics">
        <article className="stat-card">
          <span>Gesture State</span>
          <strong>{gestureState.phase}</strong>
        </article>
        <article className="stat-card">
          <span>Pinch Distance</span>
          <strong>{trackingState.pinchDistance?.toFixed(3) ?? "--"}</strong>
        </article>
        <article className="stat-card">
          <span>Tracking Quality</span>
          <strong>{formatTrackingQuality(trackingState.trackingQuality)}</strong>
        </article>
        <article className="stat-card">
          <span>Current Mode</span>
          <strong>{formatModeLabel(selectedMode)}</strong>
        </article>
        <article className="stat-card">
          <span>Smoothing Preset</span>
          <strong>{formatPresetLabel(sceneSettings.smoothingPreset)}</strong>
        </article>
        <article className="stat-card">
          <span>Selected Object</span>
          <strong>{selectedObject ? selectedObject.kind : "None"}</strong>
        </article>
      </div>

      <div className="toolbar-controls">
        <div className="control-group">
          <span className="group-label">Mode</span>
          <div className="segmented-row">
            {MODE_OPTIONS.map((mode) => (
              <button
                key={mode}
                type="button"
                className={selectedMode === mode ? "is-active" : undefined}
                onClick={() => onSetMode(mode)}
              >
                {formatModeLabel(mode)}
              </button>
            ))}
          </div>
        </div>

        {selectedMode === "shape" ? (
          <div className="control-group">
            <span className="group-label">Shape Type</span>
            <div className="segmented-row">
              {SHAPE_OPTIONS.map((shape) => (
                <button
                  key={shape}
                  type="button"
                  className={selectedShape === shape ? "is-active" : undefined}
                  onClick={() => onSetShape(shape)}
                >
                  {formatShapeLabel(shape)}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="control-group">
          <span className="group-label">Smoothing Preset</span>
          <div className="segmented-row">
            {(["stable", "balanced", "responsive"] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                className={
                  sceneSettings.smoothingPreset === preset ? "is-active" : undefined
                }
                onClick={() =>
                  onUpdateSettings({
                    smoothingPreset: preset,
                  })
                }
              >
                {formatPresetLabel(preset)}
              </button>
            ))}
          </div>
        </div>

        <div className="slider-grid">
          <label className="slider-field">
            <span>Pinch Start Threshold</span>
            <div className="slider-row">
              <input
                type="range"
                min="0.02"
                max="0.1"
                step="0.002"
                value={sceneSettings.pinchStartThreshold}
                onChange={(event) =>
                  onUpdateSettings({
                    pinchStartThreshold: Number(event.target.value),
                  })
                }
              />
              <strong>{sceneSettings.pinchStartThreshold.toFixed(3)}</strong>
            </div>
          </label>

          <label className="slider-field">
            <span>Pinch End Threshold</span>
            <div className="slider-row">
              <input
                type="range"
                min="0.03"
                max="0.14"
                step="0.002"
                value={sceneSettings.pinchEndThreshold}
                onChange={(event) =>
                  onUpdateSettings({
                    pinchEndThreshold: Number(event.target.value),
                  })
                }
              />
              <strong>{sceneSettings.pinchEndThreshold.toFixed(3)}</strong>
            </div>
          </label>

          <label className="slider-field">
            <span>Pinch Hold Time</span>
            <div className="slider-row">
              <input
                type="range"
                min="40"
                max="220"
                step="10"
                value={sceneSettings.pinchHoldMs}
                onChange={(event) =>
                  onUpdateSettings({
                    pinchHoldMs: Number(event.target.value),
                  })
                }
              />
              <strong>{sceneSettings.pinchHoldMs}ms</strong>
            </div>
          </label>

          <label className="slider-field">
            <span>Release Confirm Time</span>
            <div className="slider-row">
              <input
                type="range"
                min="40"
                max="220"
                step="10"
                value={sceneSettings.releaseConfirmMs}
                onChange={(event) =>
                  onUpdateSettings({
                    releaseConfirmMs: Number(event.target.value),
                  })
                }
              />
              <strong>{sceneSettings.releaseConfirmMs}ms</strong>
            </div>
          </label>

          <label className="slider-field">
            <span>Primitive Size</span>
            <div className="slider-row">
              <input
                type="range"
                min="0.18"
                max="1.1"
                step="0.02"
                value={sceneSettings.primitiveSize}
                onChange={(event) =>
                  onUpdateSettings({
                    primitiveSize: Number(event.target.value),
                  })
                }
              />
              <strong>{sceneSettings.primitiveSize.toFixed(2)}</strong>
            </div>
          </label>

          <label className="slider-field">
            <span>Move Step</span>
            <div className="slider-row">
              <input
                type="range"
                min="0.08"
                max="0.8"
                step="0.02"
                value={sceneSettings.movementStep}
                onChange={(event) =>
                  onUpdateSettings({
                    movementStep: Number(event.target.value),
                  })
                }
              />
              <strong>{sceneSettings.movementStep.toFixed(2)}</strong>
            </div>
          </label>
        </div>

        <div className="control-group">
          <span className="group-label">Selection Move Controls</span>
          <div className="nudge-grid">
            <button
              type="button"
              onClick={() => onNudgeSelected({ x: -moveStep, y: 0, z: 0 })}
              disabled={!selectedObject}
            >
              Left
            </button>
            <button
              type="button"
              onClick={() => onNudgeSelected({ x: moveStep, y: 0, z: 0 })}
              disabled={!selectedObject}
            >
              Right
            </button>
            <button
              type="button"
              onClick={() => onNudgeSelected({ x: 0, y: moveStep, z: 0 })}
              disabled={!selectedObject}
            >
              Up
            </button>
            <button
              type="button"
              onClick={() => onNudgeSelected({ x: 0, y: -moveStep, z: 0 })}
              disabled={!selectedObject}
            >
              Down
            </button>
            <button
              type="button"
              onClick={() => onNudgeSelected({ x: 0, y: 0, z: -moveStep })}
              disabled={!selectedObject}
            >
              Near
            </button>
            <button
              type="button"
              onClick={() => onNudgeSelected({ x: 0, y: 0, z: moveStep })}
              disabled={!selectedObject}
            >
              Far
            </button>
          </div>
        </div>

        <div className="button-row">
          <button type="button" onClick={onClearDraft}>
            Clear In-Progress
          </button>
          <button type="button" onClick={onUndoLast} disabled={committedCount === 0}>
            Undo Last
          </button>
          <button type="button" onClick={onClearSelected} disabled={!selectedObject}>
            Clear Selection
          </button>
          <button type="button" onClick={onDeleteSelected} disabled={!selectedObject}>
            Delete Selected
          </button>
          <button type="button" onClick={onClearAll} disabled={committedCount === 0}>
            Clear All
          </button>
          <button type="button" onClick={onSaveScene}>
            Save Scene
          </button>
          <button type="button" onClick={onLoadScene}>
            Load Scene
          </button>
          <button
            type="button"
            onClick={onTransferSelectedToAr}
            disabled={!selectedObject}
          >
            Send Selected To AR
          </button>
          <button
            type="button"
            onClick={onTransferAllToAr}
            disabled={committedCount === 0}
          >
            Send All To AR
          </button>
          <button type="button" onClick={onReplayTrack} disabled={!activeTrackId}>
            Replay Track
          </button>
          <button
            type="button"
            className={sceneSettings.followCamera ? "is-active" : undefined}
            onClick={onToggleFollowCamera}
            disabled={!activeTrackId}
          >
            Follow Camera
          </button>
        </div>
      </div>
    </section>
  );
}
