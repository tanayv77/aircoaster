import type { ExperienceMode } from "../types/spatial";

interface ExperienceModePanelProps {
  arAvailable: boolean;
  arImportCount: number;
  handArAvailable: boolean;
  mode: ExperienceMode;
  onSetMode: (mode: ExperienceMode) => void;
}

export function ExperienceModePanel({
  arAvailable,
  arImportCount,
  handArAvailable,
  mode,
  onSetMode,
}: ExperienceModePanelProps) {
  return (
    <section className="panel-shell experience-mode-shell">
      <div className="panel-header">
        <div>
          <p className="eyebrow">App Mode</p>
          <h2>Choose the right creation surface</h2>
        </div>
        <span className="status-pill">
          {mode === "hand_draw"
            ? "Using Studio Mode"
            : mode === "hand_ar"
              ? "Using Hand AR"
              : "Using Real AR"}
        </span>
      </div>

      <div className="segmented-row">
        <button
          type="button"
          className={mode === "hand_draw" ? "is-active" : undefined}
          onClick={() => onSetMode("hand_draw")}
        >
          Studio
        </button>
        <button
          type="button"
          className={mode === "hand_ar" ? "is-active" : undefined}
          disabled={!handArAvailable}
          onClick={() => onSetMode("hand_ar")}
        >
          Hand AR (experimental)
        </button>
        <button
          type="button"
          className={mode === "ar" ? "is-active" : undefined}
          disabled={!arAvailable}
          onClick={() => onSetMode("ar")}
        >
          Real AR (stable)
        </button>
      </div>

      <div className="stats-grid capability-grid">
        <article className="stat-card">
          <span>Studio</span>
          <strong>Webcam + MediaPipe</strong>
        </article>
        <article className="stat-card">
          <span>Hand AR</span>
          <strong>Rear camera + gesture overlay</strong>
        </article>
        <article className="stat-card">
          <span>Real AR</span>
          <strong>WebXR hit test + tap</strong>
        </article>
        <article className="stat-card">
          <span>Imported For AR</span>
          <strong>{arImportCount}</strong>
        </article>
      </div>

      <p className="muted-copy">
        Studio is the full local creation workspace. Hand AR is the experimental rear-camera overlay mode with MediaPipe gestures. Real AR is immersive WebXR placement and stays tap-driven.
      </p>
    </section>
  );
}
