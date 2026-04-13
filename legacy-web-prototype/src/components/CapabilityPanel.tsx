import type { CreationMode } from "../types/aircoaster";
import type {
  DeviceCapabilities,
  ExperienceMode,
  RuntimeSurfaceMode,
} from "../types/spatial";

interface CapabilityPanelProps {
  activeStudioMode: CreationMode;
  experienceMode: ExperienceMode;
  capabilities: DeviceCapabilities;
  currentSurface: RuntimeSurfaceMode;
}

function yesNo(value: boolean) {
  return value ? "Yes" : "No";
}

function formatRuntimeSurface(surface: RuntimeSurfaceMode) {
  if (surface === "immersive_ar") {
    return "Real AR";
  }

  if (surface === "mobile_fallback") {
    return "Mobile Fallback";
  }

  if (surface === "camera_overlay_ar") {
    return "Hand AR Overlay";
  }

  return "Desktop Studio";
}

export function CapabilityPanel({
  activeStudioMode,
  experienceMode,
  capabilities,
  currentSurface,
}: CapabilityPanelProps) {
  return (
    <section className="panel-shell capability-shell">
      <div className="panel-header">
        <div>
          <p className="eyebrow">Capabilities</p>
          <h2>Device + runtime debug panel</h2>
        </div>
        <span className="status-pill">
          {experienceMode === "ar"
            ? "Real AR Selected"
            : experienceMode === "hand_ar"
              ? "Hand AR Selected"
              : "Studio Selected"}
        </span>
      </div>

      <div className="stats-grid capability-grid">
        <article className="stat-card">
          <span>Device Type</span>
          <strong>{capabilities.deviceType}</strong>
        </article>
        <article className="stat-card">
          <span>Layout Mode</span>
          <strong>{capabilities.layoutMode}</strong>
        </article>
        <article className="stat-card">
          <span>Secure Context</span>
          <strong>{yesNo(capabilities.secureContext)}</strong>
        </article>
        <article className="stat-card">
          <span>Camera API</span>
          <strong>{yesNo(capabilities.cameraApiAvailable)}</strong>
        </article>
        <article className="stat-card">
          <span>WebXR Available</span>
          <strong>{yesNo(capabilities.webxrAvailable)}</strong>
        </article>
        <article className="stat-card">
          <span>Immersive AR</span>
          <strong>{yesNo(capabilities.immersiveArSupported)}</strong>
        </article>
        <article className="stat-card">
          <span>Hit Test</span>
          <strong>{capabilities.hitTestSupport.replace("_", " ")}</strong>
        </article>
        <article className="stat-card">
          <span>Pointer Input</span>
          <strong>{capabilities.pointerInput}</strong>
        </article>
        <article className="stat-card">
          <span>App Mode</span>
          <strong>
            {experienceMode === "ar"
              ? "Real AR"
              : experienceMode === "hand_ar"
                ? "Hand AR"
                : "Studio"}
          </strong>
        </article>
        <article className="stat-card">
          <span>Active Surface</span>
          <strong>{formatRuntimeSurface(currentSurface)}</strong>
        </article>
        <article className="stat-card">
          <span>Studio Mode</span>
          <strong>{activeStudioMode}</strong>
        </article>
        <article className="stat-card">
          <span>Fallback Surface</span>
          <strong>{formatRuntimeSurface(capabilities.recommendedSurface)}</strong>
        </article>
        <article className="stat-card">
          <span>Touch Input</span>
          <strong>{yesNo(capabilities.touchInputAvailable)}</strong>
        </article>
      </div>
    </section>
  );
}
