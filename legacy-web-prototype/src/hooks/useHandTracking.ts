import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { HandLandmarker } from "@mediapipe/tasks-vision";
import { DEFAULT_TRACKING_SNAPSHOT } from "../lib/constants";
import { loadHandLandmarker } from "../lib/tracking/handLandmarker";
import {
  computeAdaptiveAlpha,
  computeMotionSpeed,
  getTrackingPreset,
  isOutlierFrame,
  smoothCapturePoint,
  smoothScalarValue,
} from "../lib/tracking/filtering";
import type {
  CapturePoint,
  LandmarkPoint,
  TrackingFrame,
  TrackingPresetName,
  TrackingSnapshot,
} from "../types/aircoaster";

interface UseHandTrackingOptions {
  enabled?: boolean;
  onFrame: (frame: TrackingFrame) => void;
  presetName: TrackingPresetName;
  videoRef: RefObject<HTMLVideoElement | null>;
}

interface TrackingFilterRuntime {
  lastPublishedAt: number;
  lastRawPoint: CapturePoint | null;
  lastSeenAt: number | null;
  lastStatus: string;
  lostSince: number | null;
  smoothedPinch: number | null;
  smoothedPoint: CapturePoint | null;
  stabilizationUntil: number;
}

async function waitForVideoFrame(video: HTMLVideoElement) {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
    return;
  }

  await new Promise<void>((resolve) => {
    const handleLoadedData = () => {
      video.removeEventListener("loadeddata", handleLoadedData);
      resolve();
    };

    video.addEventListener("loadeddata", handleLoadedData);
  });
}

function toCapturePoint(
  point: LandmarkPoint,
  timestamp: number,
): CapturePoint {
  return {
    t: timestamp,
    x: point.x,
    y: point.y,
    z: point.z,
  };
}

function getErrorMessage(caughtError: unknown) {
  if (
    caughtError instanceof DOMException &&
    (caughtError.name === "NotAllowedError" ||
      caughtError.name === "SecurityError")
  ) {
    return {
      error: "Camera access was denied. Allow webcam access to use hand tracking.",
      permissionState: "denied" as const,
      status: "Camera permission denied",
    };
  }

  if (caughtError instanceof DOMException && caughtError.name === "NotFoundError") {
    return {
      error: "No camera was found on this device.",
      permissionState: "denied" as const,
      status: "No camera detected",
    };
  }

  return {
    error:
      caughtError instanceof Error
        ? caughtError.message
        : "Unable to start hand tracking.",
    permissionState: "unknown" as const,
    status: "Hand tracking could not start",
  };
}

function shouldPublishSnapshot(
  runtime: TrackingFilterRuntime,
  nextSnapshot: TrackingSnapshot,
) {
  const now = nextSnapshot.frameTimestamp ?? 0;
  const statusChanged = runtime.lastStatus !== nextSnapshot.status;
  return statusChanged || now - runtime.lastPublishedAt >= 50;
}

export function useHandTracking({
  enabled = true,
  onFrame,
  presetName,
  videoRef,
}: UseHandTrackingOptions) {
  const [snapshot, setSnapshot] =
    useState<TrackingSnapshot>(DEFAULT_TRACKING_SNAPSHOT);
  const onFrameRef = useRef(onFrame);
  const presetNameRef = useRef(presetName);

  useEffect(() => {
    onFrameRef.current = onFrame;
  }, [onFrame]);

  useEffect(() => {
    presetNameRef.current = presetName;
  }, [presetName]);

  useEffect(() => {
    let animationFrameId = 0;
    let cameraStream: MediaStream | null = null;
    let handLandmarker: HandLandmarker | null = null;
    let isMounted = true;
    let lastVideoTime = -1;

    const runtime: TrackingFilterRuntime = {
      lastPublishedAt: 0,
      lastRawPoint: null,
      lastSeenAt: null,
      lastStatus: DEFAULT_TRACKING_SNAPSHOT.status,
      lostSince: null,
      smoothedPinch: null,
      smoothedPoint: null,
      stabilizationUntil: 0,
    };

    async function startTracking() {
      if (!enabled) {
        setSnapshot({
          ...DEFAULT_TRACKING_SNAPSHOT,
          cameraReady: false,
          status: "Desktop hand tracking is paused while real AR is active.",
        });
        return;
      }

      try {
        const video = videoRef.current;

        if (!video) {
          return;
        }

        if (!navigator.mediaDevices?.getUserMedia) {
          setSnapshot({
            ...DEFAULT_TRACKING_SNAPSHOT,
            error: "This browser does not support webcam access APIs.",
            status: "Webcam unsupported",
          });
          return;
        }

        setSnapshot({
          ...DEFAULT_TRACKING_SNAPSHOT,
          permissionState: "prompting",
          status: "Waiting for camera permission...",
        });

        cameraStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: "user",
            height: { ideal: 720 },
            width: { ideal: 1280 },
          },
        });

        if (!isMounted) {
          return;
        }

        video.srcObject = cameraStream;
        await video.play();
        await waitForVideoFrame(video);

        setSnapshot((previousSnapshot) => ({
          ...previousSnapshot,
          cameraReady: true,
          permissionState: "granted",
          status: "Loading MediaPipe hand tracker...",
        }));

        handLandmarker = await loadHandLandmarker();

        if (!isMounted) {
          return;
        }

        setSnapshot((previousSnapshot) => ({
          ...previousSnapshot,
          status: "Camera ready. Raise one hand into view.",
        }));

        const tick = () => {
          const currentVideo = videoRef.current;

          if (!isMounted || !currentVideo || !handLandmarker) {
            return;
          }

          if (
            currentVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
            currentVideo.currentTime !== lastVideoTime
          ) {
            const timestamp = performance.now();
            const result = handLandmarker.detectForVideo(
              currentVideo,
              timestamp,
            );
            const preset = getTrackingPreset(presetNameRef.current);
            const confidence = result.handednesses[0]?.[0]?.score ?? null;
            const landmarks = (result.landmarks[0] ?? null) as
              | LandmarkPoint[]
              | null;

            lastVideoTime = currentVideo.currentTime;

            if (
              landmarks &&
              (confidence === null || confidence >= preset.minConfidence)
            ) {
              const rawPoint = toCapturePoint(landmarks[8], timestamp);
              const rawPinchDistance = Math.hypot(
                landmarks[8].x - landmarks[4].x,
                landmarks[8].y - landmarks[4].y,
              );
              const reacquired = runtime.lostSince !== null;

              if (isOutlierFrame(runtime.smoothedPoint, rawPoint, preset)) {
                const unstableFrame: TrackingFrame = {
                  confidence,
                  handDetected: true,
                  handedness:
                    result.handednesses[0]?.[0]?.categoryName ?? "Unknown",
                  landmarks: null,
                  pinchDistance: runtime.smoothedPinch,
                  position: runtime.smoothedPoint,
                  reacquired: false,
                  rejectedFrame: true,
                  stable: false,
                  timestamp,
                  trackingQuality: "unstable",
                };

                onFrameRef.current(unstableFrame);

                const nextSnapshot: TrackingSnapshot = {
                  cameraReady: true,
                  error: null,
                  frameTimestamp: timestamp,
                  handDetected: true,
                  handedness:
                    result.handednesses[0]?.[0]?.categoryName ?? "Unknown",
                  landmarks: null,
                  lastSeenAt: runtime.lastSeenAt,
                  permissionState: "granted",
                  pinchDistance: runtime.smoothedPinch,
                  position: runtime.smoothedPoint,
                  stable: false,
                  status: "Tracking unstable. Holding the last good pose.",
                  trackingConfidence: confidence,
                  trackingQuality: "unstable",
                };

                if (shouldPublishSnapshot(runtime, nextSnapshot)) {
                  runtime.lastPublishedAt = timestamp;
                  runtime.lastStatus = nextSnapshot.status;
                  setSnapshot(nextSnapshot);
                }

                animationFrameId = window.requestAnimationFrame(tick);
                return;
              }

              const motionSpeed = computeMotionSpeed(runtime.lastRawPoint, rawPoint);
              const alpha = computeAdaptiveAlpha(motionSpeed, preset);
              const smoothedPoint = smoothCapturePoint(
                runtime.smoothedPoint,
                rawPoint,
                alpha,
              );
              const smoothedPinch = smoothScalarValue(
                runtime.smoothedPinch,
                rawPinchDistance,
                alpha,
              );

              runtime.lastRawPoint = rawPoint;
              runtime.smoothedPoint = smoothedPoint;
              runtime.smoothedPinch = smoothedPinch;
              runtime.lastSeenAt = timestamp;

              if (reacquired) {
                runtime.stabilizationUntil =
                  timestamp + preset.reacquireStabilizationMs;
              }

              runtime.lostSince = null;

              const stable = timestamp >= runtime.stabilizationUntil;
              const frame: TrackingFrame = {
                confidence,
                handDetected: true,
                handedness:
                  result.handednesses[0]?.[0]?.categoryName ?? "Unknown",
                landmarks,
                pinchDistance: smoothedPinch,
                position: smoothedPoint,
                reacquired,
                rejectedFrame: false,
                stable,
                timestamp,
                trackingQuality: stable ? "good" : "stabilizing",
              };

              onFrameRef.current(frame);

              const nextSnapshot: TrackingSnapshot = {
                cameraReady: true,
                error: null,
                frameTimestamp: timestamp,
                handDetected: true,
                handedness: frame.handedness,
                landmarks,
                lastSeenAt: timestamp,
                permissionState: "granted",
                pinchDistance: smoothedPinch,
                position: smoothedPoint,
                stable,
                status: stable
                  ? "Ready"
                  : "Hand reacquired. Stabilizing before interaction resumes.",
                trackingConfidence: confidence,
                trackingQuality: stable ? "good" : "stabilizing",
              };

              if (shouldPublishSnapshot(runtime, nextSnapshot)) {
                runtime.lastPublishedAt = timestamp;
                runtime.lastStatus = nextSnapshot.status;
                setSnapshot(nextSnapshot);
              }
            } else {
              if (runtime.lostSince === null) {
                runtime.lostSince = timestamp;
              }

              const noHandFrame: TrackingFrame = {
                confidence,
                handDetected: false,
                handedness: null,
                landmarks: null,
                pinchDistance: null,
                position: null,
                reacquired: false,
                rejectedFrame: false,
                stable: false,
                timestamp,
                trackingQuality:
                  confidence !== null && confidence < preset.minConfidence
                    ? "unstable"
                    : "unavailable",
              };

              onFrameRef.current(noHandFrame);

              const nextSnapshot: TrackingSnapshot = {
                cameraReady: true,
                error: null,
                frameTimestamp: timestamp,
                handDetected: false,
                handedness: null,
                landmarks: null,
                lastSeenAt: runtime.lastSeenAt,
                permissionState: "granted",
                pinchDistance: null,
                position: null,
                stable: false,
                status:
                  confidence !== null && confidence < preset.minConfidence
                    ? "Tracking unstable. Re-center your hand."
                    : "No hand detected. Raise one hand into frame.",
                trackingConfidence: confidence,
                trackingQuality:
                  confidence !== null && confidence < preset.minConfidence
                    ? "unstable"
                    : "unavailable",
              };

              if (shouldPublishSnapshot(runtime, nextSnapshot)) {
                runtime.lastPublishedAt = timestamp;
                runtime.lastStatus = nextSnapshot.status;
                setSnapshot(nextSnapshot);
              }
            }
          }

          animationFrameId = window.requestAnimationFrame(tick);
        };

        tick();
      } catch (caughtError) {
        if (!isMounted) {
          return;
        }

        const nextState = getErrorMessage(caughtError);
        setSnapshot({
          ...DEFAULT_TRACKING_SNAPSHOT,
          error: nextState.error,
          permissionState: nextState.permissionState,
          status: nextState.status,
        });
      }
    }

    startTracking();

    return () => {
      isMounted = false;
      window.cancelAnimationFrame(animationFrameId);
      handLandmarker?.close();

      if (cameraStream) {
        for (const track of cameraStream.getTracks()) {
          track.stop();
        }
      }
    };
  }, [enabled, videoRef]);

  return snapshot;
}
