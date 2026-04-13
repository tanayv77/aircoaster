import { useEffect } from "react";
import type { RefObject } from "react";
import { drawTrackingOverlay } from "../lib/hand/landmarkDrawing";
import type {
  CreationMode,
  GestureState,
  InProgressStroke,
  SceneObject,
  TrackingSnapshot,
} from "../types/aircoaster";

interface WebcamPanelProps {
  gestureState: GestureState;
  inProgressStroke: InProgressStroke | null;
  overlayRef: RefObject<HTMLCanvasElement | null>;
  pinchEndThreshold: number;
  pinchStartThreshold: number;
  selectedMode: CreationMode;
  selectedObject: SceneObject | null;
  trackingState: TrackingSnapshot;
  videoRef: RefObject<HTMLVideoElement | null>;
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

export function WebcamPanel({
  gestureState,
  inProgressStroke,
  overlayRef,
  pinchEndThreshold,
  pinchStartThreshold,
  selectedMode,
  selectedObject,
  trackingState,
  videoRef,
}: WebcamPanelProps) {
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

    drawTrackingOverlay({
      context,
      gestureState,
      height,
      inProgressStroke,
      pinchEndThreshold,
      pinchStartThreshold,
      trackingState,
      width,
    });
  }, [
    gestureState,
    inProgressStroke,
    overlayRef,
    pinchEndThreshold,
    pinchStartThreshold,
    trackingState,
    videoRef,
  ]);

  return (
    <section className="panel-shell">
      <div className="panel-header">
        <div>
          <p className="eyebrow">Tracking</p>
          <h2>Webcam + gesture diagnostics</h2>
        </div>
        <span className={`status-pill ${trackingState.error ? "is-error" : ""}`}>
          {trackingState.error ?? trackingState.status}
        </span>
      </div>

      <div className="media-stage">
        <video
          ref={videoRef}
          autoPlay
          className="media-video mirrored"
          muted
          playsInline
        />
        <canvas ref={overlayRef} className="overlay-canvas mirrored" />
      </div>

      <div className="stats-grid diagnostics-grid">
        <article className="stat-card">
          <span>Mode</span>
          <strong>{formatModeLabel(selectedMode)}</strong>
        </article>
        <article className="stat-card">
          <span>Tracking</span>
          <strong>{trackingState.handDetected ? "Hand Live" : "Searching"}</strong>
        </article>
        <article className="stat-card">
          <span>Gesture</span>
          <strong>{gestureState.phase}</strong>
        </article>
        <article className="stat-card">
          <span>Gesture Detail</span>
          <strong>{gestureState.summary}</strong>
        </article>
        <article className="stat-card">
          <span>Pinch Distance</span>
          <strong>{trackingState.pinchDistance?.toFixed(3) ?? "--"}</strong>
        </article>
        <article className="stat-card">
          <span>Confidence</span>
          <strong>{trackingState.trackingConfidence?.toFixed(2) ?? "--"}</strong>
        </article>
        <article className="stat-card">
          <span>Tracking Quality</span>
          <strong>{formatTrackingQuality(trackingState.trackingQuality)}</strong>
        </article>
        <article className="stat-card">
          <span>Selected</span>
          <strong>{selectedObject?.label ?? "None"}</strong>
        </article>
        <article className="stat-card">
          <span>Draft Points</span>
          <strong>{inProgressStroke?.filteredPoints.length ?? 0}</strong>
        </article>
      </div>
    </section>
  );
}
