import { TRACKING_PRESETS } from "../constants";
import { clamp, distance3D, lerp } from "../math";
import type {
  CapturePoint,
  TrackingPreset,
  TrackingPresetName,
} from "../../types/aircoaster";

export function getTrackingPreset(presetName: TrackingPresetName) {
  return TRACKING_PRESETS[presetName];
}

export function computeAdaptiveAlpha(
  speed: number,
  preset: TrackingPreset,
) {
  const normalizedSpeed = clamp(speed / 1.8, 0, 1);
  return lerp(
    preset.adaptiveSlowAlpha,
    preset.adaptiveFastAlpha,
    normalizedSpeed,
  );
}

export function computeMotionSpeed(
  previousPoint: CapturePoint | null,
  nextPoint: CapturePoint,
) {
  if (!previousPoint) {
    return 0;
  }

  const deltaMs = Math.max(1, nextPoint.t - previousPoint.t);
  return distance3D(previousPoint, nextPoint) / (deltaMs / 1000);
}

export function smoothCapturePoint(
  previousPoint: CapturePoint | null,
  nextPoint: CapturePoint,
  alpha: number,
): CapturePoint {
  if (!previousPoint) {
    return nextPoint;
  }

  return {
    t: nextPoint.t,
    x: lerp(previousPoint.x, nextPoint.x, alpha),
    y: lerp(previousPoint.y, nextPoint.y, alpha),
    z: lerp(previousPoint.z, nextPoint.z, alpha),
  };
}

export function smoothScalarValue(
  previousValue: number | null,
  nextValue: number,
  alpha: number,
) {
  if (previousValue === null) {
    return nextValue;
  }

  return lerp(previousValue, nextValue, alpha);
}

export function isOutlierFrame(
  previousPoint: CapturePoint | null,
  nextPoint: CapturePoint,
  preset: TrackingPreset,
) {
  if (!previousPoint) {
    return false;
  }

  const jumpDistance = distance3D(previousPoint, nextPoint);
  const deltaMs = Math.max(1, nextPoint.t - previousPoint.t);

  return jumpDistance > preset.maxJumpDistance && deltaMs < 140;
}

export function shouldPublishPoint(
  previousPublishedPoint: CapturePoint | null,
  nextPoint: CapturePoint,
  presetName: TrackingPresetName,
) {
  if (!previousPublishedPoint) {
    return true;
  }

  const preset = getTrackingPreset(presetName);
  const minDeltaMs = 1000 / preset.maxAcceptedPointRateHz;

  if (nextPoint.t - previousPublishedPoint.t < minDeltaMs) {
    return false;
  }

  return distance3D(previousPublishedPoint, nextPoint) >= preset.pointDistance;
}
