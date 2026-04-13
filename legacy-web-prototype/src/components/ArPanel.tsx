import { useEffect, useRef, useState } from "react";
import { AR_PRIMITIVE_OPTIONS } from "../lib/constants";
import type {
  ArInteractionTool,
  ArPose,
  ArPlacementPrimitive,
  ArPlacementState,
  ArRuntimeDebug,
  DeviceCapabilities,
  FeatureSupport,
} from "../types/spatial";

interface ArPanelProps {
  arStudio: ArPlacementState & {
    arObjectChips: Array<{
      id: string;
      kind: "primitive" | "stroke";
      label: string;
    }>;
    beginEnteringAr: () => void;
    commitObjectPose: (objectId: string, pose: ArPose) => void;
    commitObjectSize: (objectId: string, size: number) => void;
    clearArObjects: () => void;
    clearArSelection: () => void;
    clearImportedObjects: () => void;
    importedObjectChips: Array<{
      id: string;
      kind: "primitive" | "stroke";
      label: string;
    }>;
    markArSessionEnded: () => void;
    markArSessionStarted: (payload: {
      domOverlayActive: boolean;
      environmentBlendMode: ArPlacementState["environmentBlendMode"];
    }) => void;
    moveSelectedToReticle: () => string | null;
    placeAtReticle: () => string | null;
    selectArObject: (objectId: string | null) => void;
    selectImportedObject: (objectId: string | null) => void;
    setAnchorsSupport: (value: ArPlacementState["anchorsSupport"]) => void;
    setArError: (error: string) => void;
    setHandState: (payload: {
      cursorVisible: boolean;
      interactionState: ArPlacementState["handInteractionState"];
      pinchActive: boolean;
      status: string;
      support: ArPlacementState["handInputSupport"];
    }) => void;
    setInteractionTool: (tool: ArInteractionTool) => void;
    setArPrimitive: (primitive: ArPlacementPrimitive) => void;
    setHitTestSupport: (value: ArPlacementState["hitTestSupport"]) => void;
    setReferenceSpaceMode: (
      referenceSpaceMode: NonNullable<ArPlacementState["referenceSpaceMode"]>,
      limitedTracking: boolean,
    ) => void;
    setReticlePose: (pose: ArPlacementState["reticlePose"]) => void;
  };
  capabilities: DeviceCapabilities;
}

interface ArPlacementExperienceHandle {
  dispose: () => void;
  endSession: () => Promise<void>;
  resize: () => void;
  setInteractionTool: (tool: ArInteractionTool) => void;
  setPlacementPrimitive: (primitive: ArPlacementPrimitive) => void;
  setPreviewEnabled: (enabled: boolean) => void;
  setSelectedObject: (objectId: string | null) => void;
  startSession: (overlayRoot?: HTMLElement) => Promise<void>;
  syncObjects: (objects: ArPlacementState["placedObjects"]) => void;
  syncStrokeState: (strokes: ArPlacementState["completedArStrokes"]) => void;
}

const AR_TOOL_OPTIONS: ArInteractionTool[] = ["place", "move", "resize"];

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

function formatFeatureSupport(value: ArPlacementState["hitTestSupport"]) {
  return value === "supported" ? "Hit Test Ready" : `Hit Test: ${value.replace("_", " ")}`;
}

function formatSupportLabel(value: FeatureSupport) {
  if (value === "session_required") {
    return "available";
  }

  return value.replace("_", " ");
}

function formatToolLabel(tool: ArInteractionTool) {
  if (tool === "move") {
    return "Move";
  }

  if (tool === "resize") {
    return "Resize";
  }

  return "Place";
}

function formatHandStateLabel(state: ArPlacementState["handInteractionState"]) {
  if (state === "fallback") {
    return "Fallback";
  }

  if (state === "idle") {
    return "Idle";
  }

  return state.replace("_", " ");
}

export function ArPanel({ arStudio, capabilities }: ArPanelProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const overlayRootRef = useRef<HTMLDivElement | null>(null);
  const experienceRef = useRef<ArPlacementExperienceHandle | null>(null);
  const [runtimeDebug, setRuntimeDebug] = useState<ArRuntimeDebug | null>(null);
  const [overlayBackground, setOverlayBackground] = useState("transparent");
  const [panelStatus, setPanelStatus] = useState("Preparing AR runtime...");
  const [runtimeReady, setRuntimeReady] = useState(false);

  useEffect(() => {
    let isMounted = true;
    let resizeObserver: ResizeObserver | null = null;

    async function loadExperience() {
      if (!hostRef.current) {
        return;
      }

      const { ArPlacementExperience } = await import(
        "../lib/three/ArPlacementExperience"
      );

      if (!isMounted || !hostRef.current) {
        return;
      }

      const experience = new ArPlacementExperience(hostRef.current, {
        onAnchorsSupportChange: arStudio.setAnchorsSupport,
        onCommitObjectPose: arStudio.commitObjectPose,
        onCommitObjectSize: arStudio.commitObjectSize,
        onFallbackMoveRequest: arStudio.moveSelectedToReticle,
        onFallbackPlaceRequest: arStudio.placeAtReticle,
        onHandStateChange: arStudio.setHandState,
        onHitTestSupportChange: arStudio.setHitTestSupport,
        onReferenceSpaceResolved: arStudio.setReferenceSpaceMode,
        onRuntimeDebugChange: setRuntimeDebug,
        onReticlePoseChange: arStudio.setReticlePose,
        onSelectObjectRequest: arStudio.selectArObject,
        onSessionEnded: arStudio.markArSessionEnded,
        onSessionStarted: arStudio.markArSessionStarted,
      });

      resizeObserver = new ResizeObserver(() => {
        experience.resize();
      });
      resizeObserver.observe(hostRef.current);
      experience.syncObjects(arStudio.placedObjects);
      experience.syncStrokeState(arStudio.completedArStrokes);
      experience.setInteractionTool(arStudio.interactionTool);
      experience.setPlacementPrimitive(arStudio.selectedPrimitive);
      experience.setPreviewEnabled(arStudio.selectedImportedObjectId === null);
      experience.setSelectedObject(arStudio.selectedObjectId);
      experienceRef.current = experience;
      setRuntimeReady(true);
      setPanelStatus("AR runtime ready");
    }

    loadExperience().catch((caughtError) => {
      const message =
        caughtError instanceof Error
          ? caughtError.message
          : "AR runtime failed to load.";
      setRuntimeReady(false);
      setPanelStatus(message);
    });

    return () => {
      isMounted = false;
      resizeObserver?.disconnect();
      experienceRef.current?.dispose();
      experienceRef.current = null;
    };
  }, []);

  useEffect(() => {
    experienceRef.current?.syncObjects(arStudio.placedObjects);
  }, [arStudio.placedObjects]);

  useEffect(() => {
    experienceRef.current?.syncStrokeState(arStudio.completedArStrokes);
  }, [arStudio.completedArStrokes]);

  useEffect(() => {
    experienceRef.current?.setInteractionTool(arStudio.interactionTool);
  }, [arStudio.interactionTool]);

  useEffect(() => {
    experienceRef.current?.setPlacementPrimitive(arStudio.selectedPrimitive);
  }, [arStudio.selectedPrimitive]);

  useEffect(() => {
    experienceRef.current?.setPreviewEnabled(
      arStudio.selectedImportedObjectId === null,
    );
  }, [arStudio.selectedImportedObjectId]);

  useEffect(() => {
    experienceRef.current?.setSelectedObject(arStudio.selectedObjectId);
  }, [arStudio.selectedObjectId]);

  useEffect(() => {
    if (!overlayRootRef.current) {
      return;
    }

    const updateOverlayDebug = () => {
      if (!overlayRootRef.current) {
        return;
      }

      const overlayStyle = window.getComputedStyle(overlayRootRef.current);
      setOverlayBackground(overlayStyle.backgroundColor);
    };

    updateOverlayDebug();
    window.addEventListener("resize", updateOverlayDebug);

    return () => {
      window.removeEventListener("resize", updateOverlayDebug);
    };
  }, [arStudio.sessionActive]);

  const canEnterAr =
    capabilities.secureContext &&
    capabilities.webxrAvailable &&
    capabilities.immersiveArSupported;
  const canStartAr = canEnterAr && runtimeReady && !arStudio.entering;
  const arSetupPhase = arStudio.sessionActive
    ? "in_session"
    : arStudio.entering
      ? "entering"
      : arStudio.error
        ? "failed"
        : canEnterAr
          ? runtimeReady
            ? "pre_entry_ready"
            : "preparing_runtime"
          : "fallback_active";
  const phaseLabel =
    arSetupPhase === "in_session"
      ? "Inside Real AR"
      : arSetupPhase === "entering"
        ? "Entering AR"
        : arSetupPhase === "failed"
          ? "AR Session Failed"
          : arSetupPhase === "pre_entry_ready"
            ? "AR Setup"
            : arSetupPhase === "preparing_runtime"
              ? "Preparing AR Runtime"
              : "Fallback Only";
  const phaseInstructions =
    arSetupPhase === "in_session"
      ? "Real camera passthrough should now be coming from the immersive AR session. Native XR hand interaction is used when this browser exposes it; otherwise the app falls back to reticle and tap controls."
      : arSetupPhase === "entering"
        ? "The browser is requesting the immersive AR session. If prompted, allow AR access. The camera view appears only after the session actually starts."
        : arSetupPhase === "failed"
          ? arStudio.error ?? "The AR session did not start successfully."
          : arSetupPhase === "pre_entry_ready"
            ? "This is the AR setup screen. There is no hand tracking here, and there is no fake pre-entry camera preview. Real camera passthrough appears only after Enter Real AR succeeds."
            : arSetupPhase === "preparing_runtime"
              ? "The AR runtime is loading. The Enter Real AR button enables as soon as the immersive runtime is ready."
              : "This device/browser cannot start a true immersive AR session here, so AR mode remains unavailable.";
  const trackingModeNote = arStudio.referenceSpaceMode
    ? arStudio.limitedTracking
      ? arStudio.referenceSpaceMode === "viewer"
        ? "Using very limited tracking mode (viewer reference space, no floor alignment)."
        : "Using limited tracking mode (no floor alignment)."
      : "Using floor-aligned tracking."
    : null;
  const canClearAll =
    arStudio.placedObjects.length > 0 || arStudio.completedArStrokes.length > 0;
  const importedSelection =
    arStudio.importedObjectChips.find(
      (object) => object.id === arStudio.selectedImportedObjectId,
    ) ?? null;
  const selectedObjectChip =
    arStudio.arObjectChips.find((object) => object.id === arStudio.selectedObjectId) ??
    null;
  const xrHandsAvailable =
    arStudio.handInputSupport === "supported" ||
    arStudio.handInputSupport === "session_required";
  const passthroughLabel =
    arStudio.environmentBlendMode === "opaque"
      ? "Passthrough unavailable"
      : runtimeDebug?.rendererPresenting &&
          runtimeDebug.baseLayerActive &&
          runtimeDebug.sceneBackgroundNull &&
          runtimeDebug.clearAlpha === 0 &&
          runtimeDebug.domCanvasHidden
        ? "Camera passthrough expected"
        : "Passthrough not confirmed";
  const reticleLabel = arStudio.reticleVisible
    ? "Reticle ready"
    : arStudio.hitTestSupport === "supported"
      ? "Move phone slowly to detect surfaces"
      : "Reticle searching";
  const interactionSummary =
    arStudio.interactionTool === "place"
      ? xrHandsAvailable
        ? "Pinch with your XR-tracked hand to place when supported. Tap is still available as fallback."
        : "XR hands are not available here, so placement uses the reticle and tap/button fallback."
      : arStudio.interactionTool === "move"
        ? xrHandsAvailable
          ? "Hover near an object with your XR-tracked hand and pinch to grab it. Tap can still move the selected object to the reticle."
          : "XR hands are not available here, so movement falls back to selecting an object and moving it to the reticle."
        : xrHandsAvailable
          ? "Pinch near a primitive and move your hand vertically to resize it."
          : "Resize needs native XR hand input on this browser/device. Touch fallback can still select objects, but not resize them.";

  async function handleEnterAr() {
    if (!canEnterAr || !experienceRef.current) {
      return;
    }

    try {
      arStudio.beginEnteringAr();
      setPanelStatus("Starting immersive AR session...");
      await experienceRef.current.startSession(overlayRootRef.current ?? undefined);
      setPanelStatus("Immersive AR session active");
    } catch (caughtError) {
      const message =
        caughtError instanceof Error
          ? caughtError.message
          : "AR session could not start.";
      arStudio.setArError(message);
      setPanelStatus(message);
    }
  }

  async function handleExitAr() {
    try {
      await experienceRef.current?.endSession();
      setPanelStatus("Immersive AR session ended");
    } catch (caughtError) {
      const message =
        caughtError instanceof Error
          ? caughtError.message
          : "AR session could not be ended cleanly.";
      arStudio.setArError(message);
      setPanelStatus(message);
    }
  }

  return (
    <section className={`ar-panel-root ${arStudio.sessionActive ? "is-live" : ""}`}>
      <div
        className={`ar-runtime-layer ${arStudio.sessionActive ? "is-live" : "is-idle"}`}
      >
        <div ref={hostRef} className="ar-runtime-host" />
      </div>

      <section
        className={`panel-shell ar-panel-shell ${arStudio.sessionActive ? "is-hidden" : ""}`}
      >
        <div className="panel-header">
          <div>
            <p className="eyebrow">AR Mode</p>
            <h2>WebXR placement only</h2>
          </div>
          <span className="status-pill">{phaseLabel}</span>
        </div>

        <div className="ar-support-copy">
          <p className="ar-phase-copy">{phaseInstructions}</p>
          <p>
            {canEnterAr
              ? "AR mode is dedicated to real-world placement with WebXR hit testing. It does not run MediaPipe hand tracking."
              : "Real AR is not available here. Use Hand Draw Mode for camera-based creation instead."}
          </p>
          <p className="muted-copy">
            Import objects from Hand Draw Mode first if you want to place them in AR later.
          </p>
          <p className="muted-copy">Runtime: {panelStatus}</p>
        </div>

        <div className="toolbar-status ar-preflight-status">
          <span className="status-pill">
            {arSetupPhase === "in_session"
              ? "AR Status: Session Active"
              : arSetupPhase === "entering"
                ? "AR Status: Requesting Session"
                : arSetupPhase === "failed"
                  ? "AR Status: Failed"
                  : arSetupPhase === "pre_entry_ready"
                    ? "AR Status: Ready To Enter"
                    : arSetupPhase === "preparing_runtime"
                      ? "AR Status: Preparing Runtime"
                      : "AR Status: Unavailable"}
          </span>
          <span className="status-pill">
            {canEnterAr ? "Immersive AR Supported" : "Fallback Only"}
          </span>
          <span className="status-pill">
            {formatFeatureSupport(arStudio.hitTestSupport)}
          </span>
          <span className="status-pill">
            Imported: {arStudio.importedObjectChips.length}
          </span>
        </div>

        <div className="button-row ar-entry-row">
          <button type="button" onClick={handleEnterAr} disabled={!canStartAr}>
            {arStudio.entering
              ? "Entering AR..."
              : runtimeReady
                ? "Enter Real AR"
                : "Preparing AR..."}
          </button>
        </div>

        <div className="control-group">
          <span className="group-label">Primitive Type</span>
          <div className="segmented-row">
            {AR_PRIMITIVE_OPTIONS.map((primitive) => (
              <button
                key={primitive}
                type="button"
                className={
                  arStudio.selectedPrimitive === primitive &&
                  arStudio.selectedImportedObjectId === null
                    ? "is-active"
                    : undefined
                }
                onClick={() => arStudio.setArPrimitive(primitive)}
              >
                {formatPrimitiveLabel(primitive)}
              </button>
            ))}
          </div>
        </div>

        {arStudio.importedObjectChips.length > 0 ? (
          <div className="control-group">
            <span className="group-label">Imported From Hand Draw Mode</span>
            <div className="segmented-row">
              {arStudio.importedObjectChips.map((object) => (
                <button
                  key={object.id}
                  type="button"
                  className={
                    arStudio.selectedImportedObjectId === object.id
                      ? "is-active"
                      : undefined
                  }
                  onClick={() => arStudio.selectImportedObject(object.id)}
                >
                  {object.label}
                </button>
              ))}
            </div>
            <div className="button-row">
              <button type="button" onClick={() => arStudio.selectImportedObject(null)}>
                Use Primitive Palette
              </button>
              <button type="button" onClick={arStudio.clearImportedObjects}>
                Clear Imported Tray
              </button>
            </div>
          </div>
        ) : null}

        <div className="ar-instructions">
          <p>
            Point the phone at a floor, table, or wall until the reticle appears, then tap the view or use the place button.
          </p>
          <p className="muted-copy">
            {importedSelection
              ? `Selected import: ${importedSelection.label}. Enter AR to place this imported studio object in the real world.`
              : "No imported studio object selected. AR will place the currently selected primitive."}
          </p>
          {trackingModeNote ? <p className="muted-copy">{trackingModeNote}</p> : null}
        </div>
      </section>

      <div
        ref={overlayRootRef}
        className={`ar-live-overlay ${arStudio.sessionActive ? "is-live" : ""}`}
      >
        {arStudio.sessionActive ? (
          <>
            <div className="ar-live-topbar">
              <div className="toolbar-status">
                <span className="status-pill">AR Active</span>
                <span className="status-pill">
                  Tool: {formatToolLabel(arStudio.interactionTool)}
                </span>
                <span className="status-pill">{passthroughLabel}</span>
                <span className="status-pill">
                  {reticleLabel}
                </span>
                <span className="status-pill">
                  XR Hands: {formatSupportLabel(arStudio.handInputSupport)}
                </span>
              </div>
              <div className="button-row ar-live-button-row">
                <button type="button" onClick={handleExitAr}>
                  Exit AR
                </button>
              </div>
            </div>

            <div className="ar-live-bottom">
              <div className="ar-live-card">
                <div className="toolbar-status">
                  <span className="status-pill">{formatToolLabel(arStudio.interactionTool)}</span>
                  <span className="status-pill">
                    Hand: {formatHandStateLabel(arStudio.handInteractionState)}
                  </span>
                  {arStudio.referenceSpaceMode ? (
                    <span className="status-pill">
                      Space: {arStudio.referenceSpaceMode}
                    </span>
                  ) : null}
                  <span className="status-pill">
                    Anchors: {formatSupportLabel(arStudio.anchorsSupport)}
                  </span>
                </div>

                <p className="ar-live-note ar-live-summary">{interactionSummary}</p>
                <p className="ar-live-note">
                  {importedSelection
                    ? `Ready to place imported object: ${importedSelection.label}.`
                    : `Ready primitive: ${formatPrimitiveLabel(arStudio.selectedPrimitive)}.`}
                  {" "}
                  {selectedObjectChip
                    ? `Selected: ${selectedObjectChip.label}.`
                    : "No AR object selected yet."}
                </p>

                <div className="control-group">
                  <span className="group-label">Interaction Tool</span>
                  <div className="segmented-row ar-live-segments">
                    {AR_TOOL_OPTIONS.map((tool) => {
                      const disabled = tool === "resize" && !xrHandsAvailable;

                      return (
                        <button
                          key={tool}
                          type="button"
                          className={
                            arStudio.interactionTool === tool ? "is-active" : undefined
                          }
                          disabled={disabled}
                          onClick={() => arStudio.setInteractionTool(tool)}
                        >
                          {formatToolLabel(tool)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="button-row ar-live-button-row">
                  <button
                    type="button"
                    onClick={() => arStudio.placeAtReticle()}
                    disabled={
                      arStudio.interactionTool !== "place" || !arStudio.reticleVisible
                    }
                  >
                    {arStudio.selectedImportedObjectId ? "Place Imported" : "Place"}
                  </button>
                  <button
                    type="button"
                    onClick={() => arStudio.moveSelectedToReticle()}
                    disabled={
                      arStudio.interactionTool !== "move" ||
                      !arStudio.selectedObjectId ||
                      !arStudio.reticleVisible
                    }
                  >
                    Move To Reticle
                  </button>
                  <button
                    type="button"
                    onClick={arStudio.clearArSelection}
                    disabled={!arStudio.selectedObjectId}
                  >
                    Clear Selection
                  </button>
                  <button
                    type="button"
                    onClick={arStudio.clearArObjects}
                    disabled={!canClearAll}
                  >
                    Clear AR Objects
                  </button>
                </div>

                <p className="ar-live-note">
                  {arStudio.handStatus}
                </p>

                {trackingModeNote ? (
                  <p className="ar-live-note muted-copy">{trackingModeNote}</p>
                ) : null}

                <details className="ar-live-details">
                  <summary>Palette & objects</summary>
                  <div className="control-group">
                    <span className="group-label">Primitive Type</span>
                    <div className="segmented-row ar-live-segments">
                      {AR_PRIMITIVE_OPTIONS.map((primitive) => (
                        <button
                          key={primitive}
                          type="button"
                          className={
                            arStudio.selectedPrimitive === primitive &&
                            arStudio.selectedImportedObjectId === null
                              ? "is-active"
                              : undefined
                          }
                          onClick={() => arStudio.setArPrimitive(primitive)}
                        >
                          {formatPrimitiveLabel(primitive)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {arStudio.importedObjectChips.length > 0 ? (
                    <div className="control-group">
                      <span className="group-label">Imported Studio Objects</span>
                      <div className="segmented-row ar-live-segments">
                        {arStudio.importedObjectChips.map((object) => (
                          <button
                            key={object.id}
                            type="button"
                            className={
                              arStudio.selectedImportedObjectId === object.id
                                ? "is-active"
                                : undefined
                            }
                            onClick={() => arStudio.selectImportedObject(object.id)}
                          >
                            {object.label}
                          </button>
                        ))}
                      </div>
                      <div className="button-row ar-live-button-row">
                        <button
                          type="button"
                          onClick={() => arStudio.selectImportedObject(null)}
                        >
                          Use Primitive Palette
                        </button>
                        <button type="button" onClick={arStudio.clearImportedObjects}>
                          Clear Imported Tray
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {arStudio.arObjectChips.length > 0 ? (
                    <div className="control-group">
                      <span className="group-label">Placed AR Objects</span>
                      <div className="segmented-row ar-live-segments">
                        {arStudio.arObjectChips.map((object) => (
                          <button
                            key={object.id}
                            type="button"
                            className={
                              arStudio.selectedObjectId === object.id
                                ? "is-active"
                                : undefined
                            }
                            onClick={() => arStudio.selectArObject(object.id)}
                          >
                            {object.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="button-row ar-live-button-row">
                    <button
                      type="button"
                      onClick={arStudio.clearArSelection}
                      disabled={!arStudio.selectedObjectId}
                    >
                      Clear Selection
                    </button>
                    <button
                      type="button"
                      onClick={arStudio.clearArObjects}
                      disabled={!canClearAll}
                    >
                      Clear AR Objects
                    </button>
                  </div>
                </details>

                <details className="ar-live-details">
                  <summary>Diagnostics</summary>
                  <div className="control-group">
                    <span className="group-label">Interaction</span>
                    <div className="toolbar-status">
                      <span className="status-pill">
                        Hand support: {formatSupportLabel(arStudio.handInputSupport)}
                      </span>
                      <span className="status-pill">
                        Hand state: {formatHandStateLabel(arStudio.handInteractionState)}
                      </span>
                      <span className="status-pill">
                        Pinch: {arStudio.handPinchActive ? "active" : "idle"}
                      </span>
                    </div>
                  </div>

                  {runtimeDebug ? (
                    <div className="control-group">
                      <span className="group-label">Runtime Debug</span>
                      <div className="stats-grid diagnostics-grid">
                        <article className="stat-card">
                          <span>Session Exists</span>
                          <strong>{runtimeDebug.sessionActive ? "Yes" : "No"}</strong>
                        </article>
                        <article className="stat-card">
                          <span>XR Presenting</span>
                          <strong>{runtimeDebug.rendererPresenting ? "Yes" : "No"}</strong>
                        </article>
                        <article className="stat-card">
                          <span>Base Layer</span>
                          <strong>{runtimeDebug.baseLayerActive ? "Active" : "Missing"}</strong>
                        </article>
                        <article className="stat-card">
                          <span>Anchor Bindings</span>
                          <strong>{runtimeDebug.anchorsActive}</strong>
                        </article>
                        <article className="stat-card">
                          <span>Clear Alpha</span>
                          <strong>{runtimeDebug.clearAlpha.toFixed(2)}</strong>
                        </article>
                        <article className="stat-card">
                          <span>Scene Background</span>
                          <strong>{runtimeDebug.sceneBackgroundNull ? "null" : "set"}</strong>
                        </article>
                        <article className="stat-card">
                          <span>DOM Canvas</span>
                          <strong>{runtimeDebug.domCanvasHidden ? "Hidden" : "Visible"}</strong>
                        </article>
                        <article className="stat-card">
                          <span>Canvas Opacity</span>
                          <strong>{runtimeDebug.canvasOpacity}</strong>
                        </article>
                        <article className="stat-card">
                          <span>Canvas Background</span>
                          <strong>{runtimeDebug.canvasBackground || "transparent"}</strong>
                        </article>
                        <article className="stat-card">
                          <span>Host Background</span>
                          <strong>{runtimeDebug.hostBackground || "transparent"}</strong>
                        </article>
                        <article className="stat-card">
                          <span>Overlay Background</span>
                          <strong>{overlayBackground || "transparent"}</strong>
                        </article>
                      </div>
                    </div>
                  ) : null}
                </details>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
