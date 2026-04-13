import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import type { HandLandmarker } from "@mediapipe/tasks-vision";
import { DEFAULT_HAND_AR_STATE, OBJECT_COLORS } from "../lib/constants";
import {
  adjustPseudoWorldDepth,
  cursorToPseudoWorld,
  projectPseudoWorldToScreen,
  quaternionFromDeviceOrientation,
  smoothQuaternion,
} from "../lib/hand/handArSpatial";
import { loadHandLandmarker } from "../lib/tracking/handLandmarker";
import {
  computeAdaptiveAlpha,
  computeMotionSpeed,
  getTrackingPreset,
  isOutlierFrame,
  smoothCapturePoint,
  smoothScalarValue,
} from "../lib/tracking/filtering";
import { clamp, lerp } from "../lib/math";
import type { CapturePoint, LandmarkPoint, TrackingPresetName } from "../types/aircoaster";
import type {
  ArPlacementPrimitive,
  FeatureSupport,
  HandArCameraPose,
  HandArCursor,
  HandArObject,
  HandArState,
  HandArTrackingSnapshot,
} from "../types/spatial";

interface UseHandArOptions {
  enabled: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
}

interface HandArRuntime {
  activeObjectId: string | null;
  cooldownUntil: number;
  lastPrimaryRaw: CapturePoint | null;
  lastPublishedAt: number;
  lastStatus: string;
  pinchCandidateSince: number | null;
  primaryPinch: number | null;
  scaleBaseDistance: number | null;
  scaleBaseSize: number | null;
  scaleObjectId: string | null;
  secondaryPinch: number | null;
  smoothedPrimary: CapturePoint | null;
  smoothedSecondary: CapturePoint | null;
  videoAspect: number;
  stabilizationUntil: number;
}

function waitForVideoFrame(video: HTMLVideoElement) {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    const handleLoaded = () => {
      video.removeEventListener("loadeddata", handleLoaded);
      resolve();
    };

    video.addEventListener("loadeddata", handleLoaded);
  });
}

function getRearCameraError(caughtError: unknown) {
  if (
    caughtError instanceof DOMException &&
    (caughtError.name === "NotAllowedError" || caughtError.name === "SecurityError")
  ) {
    return {
      error: "Rear camera access was denied. Allow camera permission to use Hand AR.",
      permissionState: "denied" as const,
      status: "Rear camera permission denied",
    };
  }

  if (caughtError instanceof DOMException && caughtError.name === "NotFoundError") {
    return {
      error: "No rear camera was found for Hand AR.",
      permissionState: "denied" as const,
      status: "Rear camera unavailable",
    };
  }

  return {
    error:
      caughtError instanceof Error
        ? caughtError.message
        : "Hand AR could not start the rear camera.",
    permissionState: "unknown" as const,
    status: "Rear camera failed to start",
  };
}

async function requestRearCameraStream() {
  const baseVideo = {
    height: { ideal: 720 },
    width: { ideal: 1280 },
  };

  const attempts: MediaStreamConstraints[] = [
    {
      audio: false,
      video: {
        ...baseVideo,
        facingMode: { exact: "environment" },
      },
    },
    {
      audio: false,
      video: {
        ...baseVideo,
        facingMode: { ideal: "environment" },
      },
    },
  ];

  let lastError: unknown = null;

  for (const constraints of attempts) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const videoTrack = stream.getVideoTracks()[0] ?? null;
      const settings = videoTrack?.getSettings?.() ?? {};
      const label = (videoTrack?.label ?? "").toLowerCase();
      const facingMode =
        typeof settings.facingMode === "string" ? settings.facingMode : "";
      const rearCameraConfirmed =
        facingMode === "environment" ||
        /rear|back|environment/.test(label);

      return {
        rearCameraConfirmed,
        stream,
      };
    } catch (caughtError) {
      lastError = caughtError;
    }
  }

  throw lastError ?? new Error("Rear camera request failed.");
}

function toCapturePoint(point: LandmarkPoint, timestamp: number): CapturePoint {
  return {
    t: timestamp,
    x: point.x,
    y: point.y,
    z: point.z,
  };
}

function cursorFromLandmarks(landmarks: LandmarkPoint[], timestamp: number) {
  const thumb = landmarks[4];
  const indexTip = landmarks[8];

  return toCapturePoint(
    {
      x: (thumb.x + indexTip.x) * 0.5,
      y: (thumb.y + indexTip.y) * 0.5,
      z: (thumb.z + indexTip.z) * 0.5,
    },
    timestamp,
  );
}

function pinchDistanceFromLandmarks(landmarks: LandmarkPoint[]) {
  return Math.hypot(
    landmarks[8].x - landmarks[4].x,
    landmarks[8].y - landmarks[4].y,
  );
}

function depthFromCursor(cursor: CapturePoint) {
  return clamp(1.15 + Math.max(-cursor.z, 0) * 4.2, 0.85, 3.1);
}

function normalizeCursor(cursor: CapturePoint): HandArCursor {
  return {
    depth: depthFromCursor(cursor),
    t: cursor.t,
    x: clamp(cursor.x, 0.04, 0.96),
    y: clamp(cursor.y, 0.05, 0.95),
    z: cursor.z,
  };
}

function screenDistance(a: HandArCursor, b: HandArCursor) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function findNearestObject(
  objects: HandArObject[],
  cursor: HandArCursor | null,
  cameraPose: HandArCameraPose,
  aspect: number,
) {
  if (!cursor) {
    return null;
  }

  let nearest: HandArObject | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;

  for (const object of objects) {
    const projected = projectPseudoWorldToScreen(
      object.worldPosition,
      cameraPose,
      aspect,
    );

    if (!projected.visible) {
      continue;
    }

    const distance =
      Math.hypot((projected.x - cursor.x) * 1.1, (projected.y - cursor.y) * 1.1) +
      Math.abs(projected.depth - cursor.depth) * 0.12;

    const hitRadius = Math.max(0.08, object.size * 0.18);

    if (distance <= hitRadius && distance < nearestDistance) {
      nearest = object;
      nearestDistance = distance;
    }
  }

  return nearest;
}

function createHandArObject(
  primitive: ArPlacementPrimitive,
  worldPosition: ReturnType<typeof cursorToPseudoWorld>,
  placementDepth: number,
  objectCount: number,
) {
  const objectId = crypto.randomUUID();
  const labelBase =
    primitive === "anchor"
      ? "Anchor"
      : primitive === "box"
        ? "Box"
        : primitive === "cylinder"
          ? "Cylinder"
          : "Sphere";

  const nextObject: HandArObject = {
    color: OBJECT_COLORS[objectCount % OBJECT_COLORS.length],
    createdAt: Date.now(),
    id: objectId,
    label: `${labelBase} ${objectCount + 1}`,
    placementDepth,
    primitive,
    rotation: 0,
    size: primitive === "anchor" ? 0.32 : 0.28,
    worldPosition,
  };

  return nextObject;
}

function updateObjectPosition(
  object: HandArObject,
  worldPosition: ReturnType<typeof cursorToPseudoWorld>,
  placementDepth: number,
) {
  return {
    ...object,
    placementDepth,
    worldPosition: {
      x: lerp(object.worldPosition.x, worldPosition.x, 0.38),
      y: lerp(object.worldPosition.y, worldPosition.y, 0.38),
      z: lerp(object.worldPosition.z, worldPosition.z, 0.38),
    },
  };
}

function shouldPublish(nextSnapshot: HandArTrackingSnapshot, runtime: HandArRuntime) {
  const now = nextSnapshot.frameTimestamp ?? 0;
  return (
    nextSnapshot.status !== runtime.lastStatus || now - runtime.lastPublishedAt >= 50
  );
}

function getViewportAspect(video: HTMLVideoElement) {
  return (video.clientWidth || video.videoWidth || 9) /
    Math.max(1, video.clientHeight || video.videoHeight || 16);
}

export function useHandAr({ enabled, videoRef }: UseHandArOptions) {
  const [state, setState] = useState<HandArState>(DEFAULT_HAND_AR_STATE);
  const objectsRef = useRef(state.objects);
  const selectedObjectIdRef = useRef(state.selectedObjectId);
  const primitiveRef = useRef(state.selectedPrimitive);
  const presetRef = useRef(state.trackingPreset);
  const cameraPoseRef = useRef(DEFAULT_HAND_AR_STATE.tracking.cameraPose);
  const poseSupportRef = useRef<FeatureSupport>(
    DEFAULT_HAND_AR_STATE.tracking.poseTrackingSupport,
  );
  const poseStatusRef = useRef(DEFAULT_HAND_AR_STATE.tracking.poseTrackingStatus);
  const poseCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    objectsRef.current = state.objects;
    selectedObjectIdRef.current = state.selectedObjectId;
    primitiveRef.current = state.selectedPrimitive;
    presetRef.current = state.trackingPreset;
  }, [state.objects, state.selectedObjectId, state.selectedPrimitive, state.trackingPreset]);

  const updatePoseTrackingState = useCallback(
    (payload: {
      cameraPose?: HandArCameraPose;
      support?: FeatureSupport;
      status?: string;
    }) => {
      if (payload.cameraPose) {
        cameraPoseRef.current = payload.cameraPose;
      }

      if (payload.support) {
        poseSupportRef.current = payload.support;
      }

      if (payload.status) {
        poseStatusRef.current = payload.status;
      }

      setState((previousState) => ({
        ...previousState,
        tracking: {
          ...previousState.tracking,
          cameraPose: cameraPoseRef.current,
          poseTrackingStatus: poseStatusRef.current,
          poseTrackingSupport: poseSupportRef.current,
        },
      }));
    },
    [],
  );

  const attachPoseTracking = useCallback(() => {
    if (poseCleanupRef.current) {
      return true;
    }

    if (typeof window === "undefined" || typeof window.DeviceOrientationEvent === "undefined") {
      updatePoseTrackingState({
        status:
          "Device orientation is unavailable here, so Hand AR stays in static pseudo-camera mode.",
        support: "unsupported",
      });
      return false;
    }

    const handleOrientation = (event: DeviceOrientationEvent) => {
      if (
        event.alpha === null ||
        event.beta === null ||
        event.gamma === null
      ) {
        return;
      }

      const screenOrientationDegrees =
        window.screen.orientation?.angle ??
        (typeof (window as Window & { orientation?: number }).orientation === "number"
          ? (window as Window & { orientation?: number }).orientation
          : 0);
      const nextQuaternion = quaternionFromDeviceOrientation({
        alpha: event.alpha,
        beta: event.beta,
        gamma: event.gamma,
        screenOrientationDegrees,
      });
      const smoothedQuaternion = smoothQuaternion(
        cameraPoseRef.current.quaternion,
        nextQuaternion,
        0.18,
      );

      cameraPoseRef.current = {
        position: cameraPoseRef.current.position,
        quaternion: smoothedQuaternion,
      };
    };

    window.addEventListener("deviceorientation", handleOrientation, true);
    poseCleanupRef.current = () => {
      window.removeEventListener("deviceorientation", handleOrientation, true);
      poseCleanupRef.current = null;
    };
    updatePoseTrackingState({
      status:
        "Device orientation is stabilizing Hand AR objects. This reduces rotation-based sliding, but it is still not true world anchoring.",
      support: "supported",
    });

    return true;
  }, [updatePoseTrackingState]);

  const requestPoseTrackingPermission = useCallback(async () => {
    if (typeof window === "undefined" || typeof window.DeviceOrientationEvent === "undefined") {
      updatePoseTrackingState({
        status:
          "Device orientation is unavailable here, so Hand AR stays in static pseudo-camera mode.",
        support: "unsupported",
      });
      return;
    }

    const permissionRequester = (
      window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {
        requestPermission?: () => Promise<"denied" | "granted">;
      }
    ).requestPermission;

    if (typeof permissionRequester !== "function") {
      attachPoseTracking();
      return;
    }

    try {
      const permission = await permissionRequester();

      if (permission === "granted") {
        attachPoseTracking();
        return;
      }

      updatePoseTrackingState({
        status:
          "Device orientation permission was denied. Hand AR remains in static pseudo-camera mode.",
        support: "session_required",
      });
    } catch {
      updatePoseTrackingState({
        status:
          "Device orientation permission failed. Hand AR remains in static pseudo-camera mode.",
        support: "session_required",
      });
    }
  }, [attachPoseTracking, updatePoseTrackingState]);

  const setObjects = useCallback((updater: (objects: HandArObject[]) => HandArObject[]) => {
    setState((previousState) => {
      const nextObjects = updater(previousState.objects);
      objectsRef.current = nextObjects;
      return {
        ...previousState,
        objects: nextObjects,
      };
    });
  }, []);

  const setSelectedObjectId = useCallback((objectId: string | null) => {
    selectedObjectIdRef.current = objectId;
    setState((previousState) => ({
      ...previousState,
      selectedObjectId: objectId,
    }));
  }, []);

  const setTrackingPreset = useCallback((preset: TrackingPresetName) => {
    presetRef.current = preset;
    setState((previousState) => ({
      ...previousState,
      trackingPreset: preset,
      statusMessage: `Hand AR smoothing preset set to ${preset}.`,
    }));
  }, []);

  const setSelectedPrimitive = useCallback((primitive: ArPlacementPrimitive) => {
    primitiveRef.current = primitive;
    setState((previousState) => ({
      ...previousState,
      selectedPrimitive: primitive,
      statusMessage: `${primitive} selected for Hand AR placement.`,
    }));
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedObjectId(null);
    setState((previousState) => ({
      ...previousState,
      hoveredObjectId: null,
      interactionState: "tracking",
      statusMessage: "Hand AR selection cleared.",
    }));
  }, [setSelectedObjectId]);

  const nudgeSelectedDepth = useCallback(
    (delta: number) => {
      const selectedObjectId = selectedObjectIdRef.current;

      if (!selectedObjectId) {
        return;
      }

      setObjects((previousObjects) =>
        previousObjects.map((object) =>
          object.id === selectedObjectId
            ? {
                ...object,
                placementDepth: clamp(object.placementDepth + delta, 0.55, 4.8),
                worldPosition: adjustPseudoWorldDepth(
                  object.worldPosition,
                  cameraPoseRef.current,
                  delta,
                ),
              }
            : object,
        ),
      );
      setState((previousState) => ({
        ...previousState,
        statusMessage:
          delta > 0
            ? "Moved the selected Hand AR object farther away."
            : "Moved the selected Hand AR object closer.",
      }));
    },
    [setObjects],
  );

  const clearAllObjects = useCallback(() => {
    objectsRef.current = [];
    setSelectedObjectId(null);
    setState((previousState) => ({
      ...previousState,
      hoveredObjectId: null,
      interactionState: "tracking",
      objects: [],
      statusMessage: "Cleared all Hand AR objects.",
    }));
  }, [setSelectedObjectId]);

  const undoLastObject = useCallback(() => {
    setState((previousState) => {
      if (previousState.objects.length === 0) {
        return previousState;
      }

      const nextObjects = previousState.objects.slice(0, -1);
      const removedObjectId = previousState.objects[previousState.objects.length - 1]?.id;
      objectsRef.current = nextObjects;

      return {
        ...previousState,
        objects: nextObjects,
        selectedObjectId:
          previousState.selectedObjectId === removedObjectId
            ? null
            : previousState.selectedObjectId,
        statusMessage: "Removed the last Hand AR object.",
      };
    });
  }, []);

  useEffect(() => {
    if (!enabled) {
      poseCleanupRef.current?.();
      updatePoseTrackingState({
        cameraPose: DEFAULT_HAND_AR_STATE.tracking.cameraPose,
        status:
          "Hand AR is paused. Device orientation stabilization will resume when Hand AR is active again.",
        support: "unknown",
      });
      return;
    }

    if (typeof window === "undefined" || typeof window.DeviceOrientationEvent === "undefined") {
      updatePoseTrackingState({
        status:
          "Device orientation is unavailable here, so Hand AR stays in static pseudo-camera mode.",
        support: "unsupported",
      });
      return;
    }

    const permissionRequester = (
      window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {
        requestPermission?: () => Promise<"denied" | "granted">;
      }
    ).requestPermission;

    if (typeof permissionRequester === "function") {
      updatePoseTrackingState({
        status:
          "Tap Enable motion stabilization to reduce camera-relative sliding in Hand AR.",
        support: "session_required",
      });
      return () => {
        poseCleanupRef.current?.();
      };
    }

    attachPoseTracking();

    return () => {
      poseCleanupRef.current?.();
    };
  }, [attachPoseTracking, enabled, updatePoseTrackingState]);

  useEffect(() => {
    let animationFrameId = 0;
    let cameraStream: MediaStream | null = null;
    let handLandmarker: HandLandmarker | null = null;
    let isMounted = true;
    let lastVideoTime = -1;
    let rearCameraConfirmed = false;

    const runtime: HandArRuntime = {
      activeObjectId: null,
      cooldownUntil: 0,
      lastPrimaryRaw: null,
      lastPublishedAt: 0,
      lastStatus: DEFAULT_HAND_AR_STATE.tracking.status,
      pinchCandidateSince: null,
      primaryPinch: null,
      scaleBaseDistance: null,
      scaleBaseSize: null,
      scaleObjectId: null,
      secondaryPinch: null,
      smoothedPrimary: null,
      smoothedSecondary: null,
      videoAspect: 9 / 16,
      stabilizationUntil: 0,
    };

    async function startHandAr() {
      if (!enabled) {
        setState((previousState) => ({
          ...previousState,
          hoveredObjectId: null,
          interactionState: "idle",
          tracking: {
            ...previousState.tracking,
            cameraReady: false,
            error: null,
            hands: [],
            primaryWorldPoint: null,
            primaryCursor: null,
            poseTrackingStatus: poseStatusRef.current,
            poseTrackingSupport: poseSupportRef.current,
            secondaryCursor: null,
            secondaryWorldPoint: null,
            stable: false,
            status: "Hand AR is paused.",
            trackingConfidence: null,
            trackingQuality: "unavailable",
          },
        }));
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setState((previousState) => ({
          ...previousState,
          interactionState: "unavailable",
          tracking: {
            ...previousState.tracking,
            cameraReady: false,
            error: "This browser does not support camera APIs needed for Hand AR.",
            poseTrackingStatus: poseStatusRef.current,
            poseTrackingSupport: poseSupportRef.current,
            status: "Rear camera unsupported",
          },
        }));
        return;
      }

      try {
        const video = videoRef.current;

        if (!video) {
          return;
        }

        setState((previousState) => ({
          ...previousState,
          interactionState: "idle",
          tracking: {
            ...previousState.tracking,
            error: null,
            permissionState: "prompting",
            status: "Requesting rear camera access...",
          },
        }));

        const rearCamera = await requestRearCameraStream();

        if (!isMounted) {
          return;
        }

        rearCameraConfirmed = rearCamera.rearCameraConfirmed;
        cameraStream = rearCamera.stream;
        video.srcObject = cameraStream;
        await video.play();
        await waitForVideoFrame(video);
        runtime.videoAspect = getViewportAspect(video);

        setState((previousState) => ({
          ...previousState,
          tracking: {
            ...previousState.tracking,
            cameraReady: true,
            permissionState: "granted",
            poseTrackingStatus: poseStatusRef.current,
            poseTrackingSupport: poseSupportRef.current,
            rearCameraConfirmed: rearCamera.rearCameraConfirmed,
            status: rearCamera.rearCameraConfirmed
              ? "Rear camera ready. Loading MediaPipe hand tracker..."
              : "Rear camera requested. Browser did not confirm direction yet. Loading MediaPipe hand tracker...",
          },
        }));

        handLandmarker = await loadHandLandmarker({ numHands: 2 });

        if (!isMounted) {
          return;
        }

        setState((previousState) => ({
          ...previousState,
          interactionState: "tracking",
          statusMessage:
            "Pinch in empty space to place. Pinch near an object to move it. Use two pinched hands to scale the selected object. Motion stabilization reduces screen sliding when available.",
          tracking: {
            ...previousState.tracking,
            cameraPose: cameraPoseRef.current,
            poseTrackingStatus: poseStatusRef.current,
            poseTrackingSupport: poseSupportRef.current,
            status: "Rear camera ready. Raise one or two hands into view.",
          },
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
            const preset = getTrackingPreset(presetRef.current);
            runtime.videoAspect = getViewportAspect(currentVideo);
            const result = handLandmarker.detectForVideo(currentVideo, timestamp);
            const hands = (result.landmarks ?? [])
              .map((landmarks, index) => ({
                confidence: result.handednesses[index]?.[0]?.score ?? null,
                handedness: result.handednesses[index]?.[0]?.categoryName ?? null,
                landmarks: landmarks as LandmarkPoint[],
                pinchDistance: pinchDistanceFromLandmarks(landmarks as LandmarkPoint[]),
              }))
              .filter(
                (hand) => hand.confidence === null || hand.confidence >= preset.minConfidence,
              )
              .sort((left, right) => (right.confidence ?? 0) - (left.confidence ?? 0));

            lastVideoTime = currentVideo.currentTime;

            if (hands.length === 0) {
              const nextTracking: HandArTrackingSnapshot = {
                cameraReady: true,
                cameraPose: cameraPoseRef.current,
                error: null,
                frameTimestamp: timestamp,
                hands: [],
                permissionState: "granted",
                poseTrackingStatus: poseStatusRef.current,
                poseTrackingSupport: poseSupportRef.current,
                primaryCursor: null,
                primaryWorldPoint: null,
                rearCameraConfirmed,
                rearCameraRequested: true,
                secondaryCursor: null,
                secondaryWorldPoint: null,
                stable: false,
                status: "No hand detected. Raise one hand into the rear camera view.",
                trackingConfidence: null,
                trackingQuality: "unavailable",
              };

              if (shouldPublish(nextTracking, runtime)) {
                runtime.lastPublishedAt = timestamp;
                runtime.lastStatus = nextTracking.status;
                setState((previousState) => ({
                  ...previousState,
                  hoveredObjectId: null,
                  interactionState: "tracking",
                  tracking: nextTracking,
                }));
              }

              animationFrameId = window.requestAnimationFrame(tick);
              return;
            }

            const primaryRaw = cursorFromLandmarks(hands[0].landmarks, timestamp);
            const primaryOutlier = isOutlierFrame(
              runtime.smoothedPrimary,
              primaryRaw,
              preset,
            );

            let primaryCursor: HandArCursor | null = null;
            let secondaryCursor: HandArCursor | null = null;

            if (!primaryOutlier) {
              const primaryAlpha = computeAdaptiveAlpha(
                computeMotionSpeed(runtime.lastPrimaryRaw, primaryRaw),
                preset,
              );
              runtime.smoothedPrimary = smoothCapturePoint(
                runtime.smoothedPrimary,
                primaryRaw,
                primaryAlpha,
              );
              runtime.primaryPinch = smoothScalarValue(
                runtime.primaryPinch,
                hands[0].pinchDistance ?? 0,
                primaryAlpha,
              );
              runtime.lastPrimaryRaw = primaryRaw;
              primaryCursor = normalizeCursor(runtime.smoothedPrimary);
            }

            if (hands[1]) {
              const secondaryRaw = cursorFromLandmarks(hands[1].landmarks, timestamp);
              if (!isOutlierFrame(runtime.smoothedSecondary, secondaryRaw, preset)) {
                runtime.smoothedSecondary = smoothCapturePoint(
                  runtime.smoothedSecondary,
                  secondaryRaw,
                  computeAdaptiveAlpha(
                    computeMotionSpeed(runtime.smoothedSecondary, secondaryRaw),
                    preset,
                  ),
                );
                runtime.secondaryPinch = smoothScalarValue(
                  runtime.secondaryPinch,
                  hands[1].pinchDistance ?? 0,
                  0.34,
                );
                secondaryCursor = normalizeCursor(runtime.smoothedSecondary);
              }
            } else {
              runtime.smoothedSecondary = null;
              runtime.secondaryPinch = null;
            }

            const primaryWorldPoint = primaryCursor
              ? cursorToPseudoWorld(
                  primaryCursor,
                  cameraPoseRef.current,
                  runtime.videoAspect,
                )
              : null;
            const secondaryWorldPoint = secondaryCursor
              ? cursorToPseudoWorld(
                  secondaryCursor,
                  cameraPoseRef.current,
                  runtime.videoAspect,
                )
              : null;
            const stable = primaryCursor !== null;
            const hoveredObject = findNearestObject(
              objectsRef.current,
              primaryCursor,
              cameraPoseRef.current,
              runtime.videoAspect,
            );
            const primaryPinchActive =
              runtime.primaryPinch !== null
                ? runtime.primaryPinch <= 0.045
                  ? true
                  : runtime.primaryPinch >= 0.065
                    ? false
                    : runtime.activeObjectId !== null || runtime.pinchCandidateSince !== null
                : false;
            const twoHandScaleActive =
              secondaryCursor !== null &&
              selectedObjectIdRef.current !== null &&
              (runtime.primaryPinch ?? 1) <= 0.05 &&
              (runtime.secondaryPinch ?? 1) <= 0.05;

            let nextInteractionState: HandArState["interactionState"] = stable
              ? hoveredObject
                ? "targeting"
                : "tracking"
              : "unavailable";
            let nextStatusMessage =
              "Pinch in empty space to place. Pinch near an object to move it. This is camera-relative spatial overlay, not true world anchoring.";

            if (twoHandScaleActive && primaryCursor && secondaryCursor) {
              const selectedObject = objectsRef.current.find(
                (object) => object.id === selectedObjectIdRef.current,
              );

              if (selectedObject) {
                if (!runtime.scaleObjectId) {
                  runtime.scaleObjectId = selectedObject.id;
                  runtime.scaleBaseDistance = Math.max(
                    screenDistance(primaryCursor, secondaryCursor),
                    0.04,
                  );
                  runtime.scaleBaseSize = selectedObject.size;
                }

                if (runtime.scaleBaseDistance && runtime.scaleBaseSize) {
                  const scaleRatio =
                    screenDistance(primaryCursor, secondaryCursor) /
                    runtime.scaleBaseDistance;
                  const nextSize = clamp(
                    runtime.scaleBaseSize * scaleRatio,
                    0.12,
                    1.3,
                  );

                  setObjects((previousObjects) =>
                    previousObjects.map((object) =>
                      object.id === selectedObject.id
                        ? {
                            ...object,
                            size: nextSize,
                          }
                        : object,
                    ),
                  );

                  nextInteractionState = "scaling";
                  nextStatusMessage =
                    "Two-hand scale active. Move your hands apart or together to resize the selected object.";
                }
              }
            } else {
              runtime.scaleObjectId = null;
              runtime.scaleBaseDistance = null;
              runtime.scaleBaseSize = null;

              if (primaryPinchActive && primaryCursor && timestamp >= runtime.cooldownUntil) {
                if (runtime.pinchCandidateSince === null) {
                  runtime.pinchCandidateSince = timestamp;
                  nextInteractionState = "pinch_candidate";
                  nextStatusMessage = hoveredObject
                    ? "Pinch detected. Hold for a moment to grab the highlighted object."
                    : "Pinch detected. Hold for a moment to place a new object.";
                } else if (timestamp - runtime.pinchCandidateSince >= 125) {
                  if (!runtime.activeObjectId) {
                    const targetObject =
                      hoveredObject ??
                      objectsRef.current.find(
                        (object) => object.id === selectedObjectIdRef.current,
                      ) ??
                      null;

                    if (targetObject) {
                      runtime.activeObjectId = targetObject.id;
                      setSelectedObjectId(targetObject.id);
                    } else if (primaryWorldPoint) {
                      const nextObject = createHandArObject(
                        primitiveRef.current,
                        primaryWorldPoint,
                        primaryCursor.depth,
                        objectsRef.current.length,
                      );
                      runtime.activeObjectId = nextObject.id;
                      setObjects((previousObjects) => [...previousObjects, nextObject]);
                      setSelectedObjectId(nextObject.id);
                    }
                  }

                  if (runtime.activeObjectId && primaryWorldPoint && primaryCursor) {
                    setObjects((previousObjects) =>
                      previousObjects.map((object) =>
                        object.id === runtime.activeObjectId
                          ? updateObjectPosition(
                              object,
                              primaryWorldPoint,
                              primaryCursor.depth,
                            )
                          : object,
                      ),
                    );

                    nextInteractionState = hoveredObject ? "moving" : "placing";
                    nextStatusMessage = hoveredObject
                      ? "Moving the selected Hand AR object."
                      : "Placing and dragging a new Hand AR object.";
                  }
                }
              } else if (!primaryPinchActive && runtime.activeObjectId) {
                runtime.activeObjectId = null;
                runtime.pinchCandidateSince = null;
                runtime.cooldownUntil = timestamp + 180;
                nextInteractionState = "cooldown";
                nextStatusMessage = "Placement committed. Pinch again to place or move.";
              } else if (!primaryPinchActive) {
                runtime.pinchCandidateSince = null;
              }
            }

            const nextTracking: HandArTrackingSnapshot = {
              cameraPose: cameraPoseRef.current,
              cameraReady: true,
              error: null,
              frameTimestamp: timestamp,
              hands,
              permissionState: "granted",
              poseTrackingStatus: poseStatusRef.current,
              poseTrackingSupport: poseSupportRef.current,
              primaryCursor,
              primaryWorldPoint,
              rearCameraConfirmed,
              rearCameraRequested: true,
              secondaryCursor,
              secondaryWorldPoint,
              stable,
              status:
                nextInteractionState === "scaling"
                  ? "Two-hand scale active."
                  : nextInteractionState === "moving"
                    ? "Moving selected object."
                    : nextInteractionState === "placing"
                      ? "Placing object."
                      : stable
                        ? "Hand AR ready."
                        : "Tracking stabilizing.",
              trackingConfidence: hands[0]?.confidence ?? null,
              trackingQuality: stable ? "good" : "unstable",
            };

            if (shouldPublish(nextTracking, runtime)) {
              runtime.lastPublishedAt = timestamp;
              runtime.lastStatus = nextTracking.status;
              setState((previousState) => ({
                ...previousState,
                hoveredObjectId: hoveredObject?.id ?? null,
                interactionState: nextInteractionState,
                statusMessage: nextStatusMessage,
                tracking: nextTracking,
              }));
            }
          }

          animationFrameId = window.requestAnimationFrame(tick);
        };

        tick();
      } catch (caughtError) {
        if (!isMounted) {
          return;
        }

        const nextState = getRearCameraError(caughtError);
        setState((previousState) => ({
          ...previousState,
            interactionState: "unavailable",
            tracking: {
              ...previousState.tracking,
              cameraReady: false,
              cameraPose: cameraPoseRef.current,
              error: nextState.error,
              permissionState: nextState.permissionState,
              poseTrackingStatus: poseStatusRef.current,
              poseTrackingSupport: poseSupportRef.current,
              status: nextState.status,
            },
          }));
      }
    }

    startHandAr();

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
  }, [enabled, setObjects, setSelectedObjectId, videoRef]);

  const selectedObject = useMemo(
    () => state.objects.find((object) => object.id === state.selectedObjectId) ?? null,
    [state.objects, state.selectedObjectId],
  );
  const hoveredObject = useMemo(
    () => state.objects.find((object) => object.id === state.hoveredObjectId) ?? null,
    [state.hoveredObjectId, state.objects],
  );

  return {
    ...state,
    clearAllObjects,
    clearSelection,
    hoveredObject,
    nudgeSelectedDepth,
    requestPoseTrackingPermission,
    selectObject: setSelectedObjectId,
    selectedObject,
    setSelectedPrimitive,
    setTrackingPreset,
    undoLastObject,
  };
}
