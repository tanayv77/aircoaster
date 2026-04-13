import type { CapturePoint, ScenePoint } from "../types/aircoaster";

type Point3 = CapturePoint | ScenePoint;

export function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export function lerp(start: number, end: number, alpha: number) {
  return start + (end - start) * alpha;
}

export function distance2D(start: Point3, end: Point3) {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;

  return Math.hypot(deltaX, deltaY);
}

export function distance3D(start: Point3, end: Point3) {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  const deltaZ = end.z - start.z;

  return Math.hypot(deltaX, deltaY, deltaZ);
}

export function polylineLength(points: ScenePoint[]) {
  let total = 0;

  for (let index = 1; index < points.length; index += 1) {
    total += distance3D(points[index - 1], points[index]);
  }

  return total;
}

export function isFinitePoint(
  point: { x: number; y: number; z: number } | null | undefined,
): point is { x: number; y: number; z: number } {
  if (!point) {
    return false;
  }

  return (
    Number.isFinite(point.x) &&
    Number.isFinite(point.y) &&
    Number.isFinite(point.z)
  );
}

export function pickEveryNth<T>(items: T[], step: number) {
  if (step <= 1) {
    return items.slice();
  }

  const picked: T[] = [];

  for (let index = 0; index < items.length; index += step) {
    picked.push(items[index]);
  }

  if (items.length > 0 && picked[picked.length - 1] !== items[items.length - 1]) {
    picked.push(items[items.length - 1]);
  }

  return picked;
}

export function addPoint3D(first: Point3, second: Point3): ScenePoint {
  return {
    x: first.x + second.x,
    y: first.y + second.y,
    z: first.z + second.z,
  };
}

export function subtractPoint3D(first: Point3, second: Point3): ScenePoint {
  return {
    x: first.x - second.x,
    y: first.y - second.y,
    z: first.z - second.z,
  };
}

export function scalePoint3D(point: Point3, scalar: number): ScenePoint {
  return {
    x: point.x * scalar,
    y: point.y * scalar,
    z: point.z * scalar,
  };
}

export function averagePoint3D(points: Point3[]) {
  if (points.length === 0) {
    return {
      x: 0,
      y: 0,
      z: 0,
    } satisfies ScenePoint;
  }

  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;

  for (const point of points) {
    sumX += point.x;
    sumY += point.y;
    sumZ += point.z;
  }

  return {
    x: sumX / points.length,
    y: sumY / points.length,
    z: sumZ / points.length,
  } satisfies ScenePoint;
}

export function dotPoint3D(first: Point3, second: Point3) {
  return first.x * second.x + first.y * second.y + first.z * second.z;
}

export function normalizePoint3D(point: Point3) {
  const length = Math.hypot(point.x, point.y, point.z);

  if (length === 0) {
    return {
      x: 0,
      y: 0,
      z: 0,
    } satisfies ScenePoint;
  }

  return {
    x: point.x / length,
    y: point.y / length,
    z: point.z / length,
  } satisfies ScenePoint;
}

export function intersectRayWithPlane(
  rayOrigin: Point3,
  rayDirection: Point3,
  planePoint: Point3,
  planeNormal: Point3,
) {
  const denominator = dotPoint3D(rayDirection, planeNormal);

  if (Math.abs(denominator) < 1e-5) {
    return null;
  }

  const t =
    dotPoint3D(subtractPoint3D(planePoint, rayOrigin), planeNormal) / denominator;

  if (t <= 0) {
    return null;
  }

  return addPoint3D(rayOrigin, scalePoint3D(rayDirection, t));
}
