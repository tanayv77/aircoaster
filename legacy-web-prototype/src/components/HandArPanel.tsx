import { useEffect, useRef, useState } from "react";
import { AR_PRIMITIVE_OPTIONS } from "../lib/constants";
import { drawHandArOverlay } from "../lib/hand/handArOverlay";
import { useHandAr } from "../hooks/useHandAr";
import type {
  ArPlacementPrimitive,
  HandArCameraPose,
} from "../types/spatial";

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

export function HandArPanel() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const sceneHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<{
    dispose: () => void;
    resize: () => void;
    setCursor: (payload: {
      cameraPose: HandArCameraPose;
      previewEnabled: boolean;
      primitive: ArPlacementPrimitive;
      primaryWorldPoint: ReturnType<typeof useHandAr>["tracking"]["primaryWorldPoint"];
      secondaryWorldPoint: ReturnType<typeof useHandAr>["tracking"]["secondaryWorldPoint"];
    }) => void;
    setSelectedObject: (objectId: string | null) => void;
    syncObjects: (objects: ReturnType<typeof useHandAr>["objects"]) => void;
  } | null>(null);
  const [sceneStatus, setSceneStatus] = useState("Loading Hand AR overlay...");
  const handAr = useHandAr({
    enabled: true,
    videoRef,
  });

  useEffect(() => {
    let isMounted = true;
    let resizeObserver: ResizeObserver | null = null;

    async function loadScene() {
      if (!sceneHostRef.current) {
        return;
      }

      const { HandArOverlayScene } = await import("../lib/three/HandArOverlayScene");

      if (!isMounted || !sceneHostRef.current) {
        return;
      }

      const scene = new HandArOverlayScene(sceneHostRef.current);
      resizeObserver = new ResizeObserver(() => {
        scene.resize();
      });
      resizeObserver.observe(sceneHostRef.current);
      scene.syncObjects(handAr.objects);
      scene.setSelectedObject(handAr.selectedObjectId);
      scene.setCursor({
        cameraPose: handAr.tracking.cameraPose,
        previewEnabled:
          handAr.interactionState !== "moving" &&
          handAr.interactionState !== "scaling",
        primitive: handAr.selectedPrimitive,
        primaryWorldPoint: handAr.tracking.primaryWorldPoint,
        secondaryWorldPoint: handAr.tracking.secondaryWorldPoint,
      });
      sceneRef.current = scene;
      setSceneStatus("Hand AR overlay ready");
    }

    loadScene().catch(() => {
      setSceneStatus("Hand AR overlay failed to load");
    });

    return () => {
      isMounted = false;
      resizeObserver?.disconnect();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.syncObjects(handAr.objects);
  }, [handAr.objects]);

  useEffect(() => {
    sceneRef.current?.setSelectedObject(handAr.selectedObjectId);
  }, [handAr.selectedObjectId]);

  useEffect(() => {
    sceneRef.current?.setCursor({
      cameraPose: handAr.tracking.cameraPose,
      previewEnabled:
        handAr.interactionState !== "moving" &&
        handAr.interactionState !== "scaling",
      primitive: handAr.selectedPrimitive,
      primaryWorldPoint: handAr.tracking.primaryWorldPoint,
      secondaryWorldPoint: handAr.tracking.secondaryWorldPoint,
    });
  }, [
    handAr.interactionState,
    handAr.selectedPrimitive,
    handAr.tracking.cameraPose,
    handAr.tracking.primaryWorldPoint,
    handAr.tracking.secondaryWorldPoint,
  ]);

  useEffect(() => {
    const canvas = overlayRef.current;
    const video = videoRef.current;

    if (!canvas || !video) {
      return;
    }

    const width = video.videoWidth || 960;
    const height = video.videoHeight || 720;

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const context = canvas.getContext("2d");

    if (!context) {
      return;
    }

    drawHandArOverlay({
      context,
      handAr,
      height,
      width,
    });
  }, [handAr]);

  return (
    <section className="panel-shell hand-ar-shell">
      <div className="panel-header">
        <div>
          <p className="eyebrow">Hand AR</p>
          <h2>Rear camera + MediaPipe overlay</h2>
        </div>
        <span className={`status-pill ${handAr.tracking.error ? "is-error" : ""}`}>
          {handAr.tracking.error ?? handAr.tracking.status}
        </span>
      </div>

      <p className="muted-copy">
        This is the experimental gesture-driven mode. It uses the rear camera as a live video background and renders Three.js objects over it. It now keeps objects in a pseudo-world coordinate space driven by a virtual camera, which reduces obvious screen-locking during phone rotation, but it is still not true world-anchored AR.
      </p>

      <div className="hand-ar-stage">
        <video
          ref={videoRef}
          autoPlay
          className="hand-ar-video"
          muted
          playsInline
        />
        <div ref={sceneHostRef} className="hand-ar-scene" />
        <canvas ref={overlayRef} className="hand-ar-overlay" />
      </div>

      <div className="toolbar-status">
        <span className="status-pill">
          Camera: {handAr.tracking.rearCameraConfirmed ? "Rear confirmed" : "Rear requested"}
        </span>
        <span className="status-pill">
          Hands: {handAr.tracking.hands.length}
        </span>
        <span className="status-pill">
          Interaction: {handAr.interactionState}
        </span>
        <span className="status-pill">
          Pseudo-anchor: {handAr.tracking.poseTrackingSupport}
        </span>
        <span className="status-pill">
          Overlay: {sceneStatus}
        </span>
      </div>

      <p className="muted-copy">{handAr.tracking.poseTrackingStatus}</p>

      {handAr.tracking.poseTrackingSupport === "session_required" ? (
        <div className="button-row">
          <button type="button" onClick={handAr.requestPoseTrackingPermission}>
            Enable Motion Stabilization
          </button>
        </div>
      ) : null}

      <div className="control-group">
        <span className="group-label">Primitive</span>
        <div className="segmented-row">
          {AR_PRIMITIVE_OPTIONS.map((primitive) => (
            <button
              key={primitive}
              type="button"
              className={handAr.selectedPrimitive === primitive ? "is-active" : undefined}
              onClick={() => handAr.setSelectedPrimitive(primitive)}
            >
              {formatPrimitiveLabel(primitive)}
            </button>
          ))}
        </div>
      </div>

      <div className="control-group">
        <span className="group-label">Smoothing Preset</span>
        <div className="segmented-row">
          {(["stable", "balanced", "responsive"] as const).map((preset) => (
            <button
              key={preset}
              type="button"
              className={handAr.trackingPreset === preset ? "is-active" : undefined}
              onClick={() => handAr.setTrackingPreset(preset)}
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      <div className="button-row">
        <button
          type="button"
          onClick={handAr.clearSelection}
          disabled={!handAr.selectedObjectId}
        >
          Clear Selection
        </button>
        <button
          type="button"
          onClick={handAr.undoLastObject}
          disabled={handAr.objects.length === 0}
        >
          Undo Last
        </button>
        <button
          type="button"
          onClick={handAr.clearAllObjects}
          disabled={handAr.objects.length === 0}
        >
          Clear All
        </button>
      </div>

      <div className="button-row">
        <button
          type="button"
          onClick={() => handAr.nudgeSelectedDepth(-0.18)}
          disabled={!handAr.selectedObjectId}
        >
          Bring Closer
        </button>
        <button
          type="button"
          onClick={() => handAr.nudgeSelectedDepth(0.18)}
          disabled={!handAr.selectedObjectId}
        >
          Push Farther
        </button>
      </div>

      <div className="stats-grid diagnostics-grid">
        <article className="stat-card">
          <span>Status</span>
          <strong>{handAr.statusMessage}</strong>
        </article>
        <article className="stat-card">
          <span>Tracking Quality</span>
          <strong>{handAr.tracking.trackingQuality}</strong>
        </article>
        <article className="stat-card">
          <span>Selected</span>
          <strong>{handAr.selectedObject?.label ?? "None"}</strong>
        </article>
        <article className="stat-card">
          <span>Hovered</span>
          <strong>{handAr.hoveredObject?.label ?? "None"}</strong>
        </article>
        <article className="stat-card">
          <span>Objects</span>
          <strong>{handAr.objects.length}</strong>
        </article>
        <article className="stat-card">
          <span>Rear Camera</span>
          <strong>{handAr.tracking.rearCameraConfirmed ? "Confirmed" : "Requested"}</strong>
        </article>
        <article className="stat-card">
          <span>Pseudo-Anchor</span>
          <strong>{handAr.tracking.poseTrackingSupport}</strong>
        </article>
        <article className="stat-card">
          <span>Selected Depth</span>
          <strong>{handAr.selectedObject?.placementDepth.toFixed(2) ?? "--"}</strong>
        </article>
      </div>

      {handAr.objects.length > 0 ? (
        <details className="ar-live-details">
          <summary>Hand AR objects</summary>
          <div className="segmented-row">
            {handAr.objects.map((object) => (
              <button
                key={object.id}
                type="button"
                className={handAr.selectedObjectId === object.id ? "is-active" : undefined}
                onClick={() => handAr.selectObject(object.id)}
              >
                {object.label}
              </button>
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}
