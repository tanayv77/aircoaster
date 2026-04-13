import { OBJECT_COLORS, PATH_PROCESSING } from "./constants";
import {
  addPoint3D,
  averagePoint3D,
  clamp,
  distance2D,
  distance3D,
  lerp,
  polylineLength,
  subtractPoint3D,
} from "./math";
import type {
  CapturePoint,
  CreationMode,
  InProgressPlacement,
  InProgressStroke,
  PrimitivePreview,
  PrimitiveSceneObject,
  PrimitiveShape,
  SceneObject,
  ScenePoint,
  ScenePreview,
  SceneSettings,
  ShapePrimitive,
  StrokeMetrics,
} from "../types/aircoaster";

function interpolatePoint(
  start: CapturePoint,
  end: CapturePoint,
  alpha: number,
): CapturePoint {
  return {
    t: lerp(start.t, end.t, alpha),
    x: lerp(start.x, end.x, alpha),
    y: lerp(start.y, end.y, alpha),
    z: lerp(start.z, end.z, alpha),
  };
}

function removeNearbyPoints(
  points: CapturePoint[],
  minimumDistance: number,
) {
  if (points.length <= 2) {
    return points.slice();
  }

  const filtered = [points[0]];

  for (let index = 1; index < points.length - 1; index += 1) {
    if (
      distance3D(filtered[filtered.length - 1], points[index]) >=
      minimumDistance
    ) {
      filtered.push(points[index]);
    }
  }

  filtered.push(points[points.length - 1]);
  return filtered;
}

function applyChaikin(points: CapturePoint[], passes: number) {
  let current = points.slice();

  for (let pass = 0; pass < passes; pass += 1) {
    if (current.length < 2) {
      return current;
    }

    const next = [current[0]];

    for (let index = 0; index < current.length - 1; index += 1) {
      const start = current[index];
      const end = current[index + 1];

      next.push(interpolatePoint(start, end, 0.25));
      next.push(interpolatePoint(start, end, 0.75));
    }

    next.push(current[current.length - 1]);
    current = next;
  }

  return current;
}

function resamplePolyline(points: CapturePoint[], spacing: number) {
  if (points.length < 2) {
    return points.slice();
  }

  const resampled = [points[0]];
  let previousPoint = points[0];
  let distanceUntilNextPoint = spacing;

  for (let index = 1; index < points.length; index += 1) {
    const currentPoint = points[index];
    let segmentDistance = distance3D(previousPoint, currentPoint);

    while (segmentDistance >= distanceUntilNextPoint && segmentDistance > 0) {
      const alpha = distanceUntilNextPoint / segmentDistance;
      const interpolated = interpolatePoint(previousPoint, currentPoint, alpha);

      resampled.push(interpolated);
      previousPoint = interpolated;
      segmentDistance = distance3D(previousPoint, currentPoint);
      distanceUntilNextPoint = spacing;
    }

    distanceUntilNextPoint = Math.max(0, distanceUntilNextPoint - segmentDistance);
    previousPoint = currentPoint;
  }

  const finalPoint = points[points.length - 1];

  if (
    distance3D(resampled[resampled.length - 1], finalPoint) >
    spacing * 0.5
  ) {
    resampled.push(finalPoint);
  }

  return resampled;
}

function mapCaptureToScene(points: CapturePoint[], depthSpan: number) {
  let travel = 0;

  const totalTravel = points.reduce((sum, point, index) => {
    if (index === 0) {
      return 0;
    }

    return sum + distance2D(points[index - 1], point);
  }, 0);

  return points.map((point, index) => {
    if (index > 0) {
      travel += distance2D(points[index - 1], point);
    }

    const progress =
      totalTravel > 0
        ? travel / totalTravel
        : index / Math.max(points.length - 1, 1);

    const centeredX = (point.x - 0.5) * 8.2;
    const centeredY = (0.5 - point.y) * 5.6;
    const depthLift = clamp(-point.z * 8, -1.55, 1.55);
    const scenicLift = Math.sin(progress * Math.PI) * 0.26;

    return {
      x: centeredX + Math.sin(progress * Math.PI * 4) * 0.08,
      y: centeredY + scenicLift,
      z: progress * depthSpan - depthSpan / 2 + depthLift,
    } satisfies ScenePoint;
  });
}

function normalizePoints(points: ScenePoint[]) {
  const center = averagePoint3D(points);

  return {
    localPoints: points.map((point) => subtractPoint3D(point, center)),
    position: center,
  };
}

function finalizeCapturePath(
  points: CapturePoint[],
  sceneSettings: SceneSettings,
) {
  const metrics = getStrokeMetrics(points);

  if (
    metrics.pointCount < sceneSettings.minStrokePoints ||
    metrics.length < sceneSettings.minStrokeLength
  ) {
    return null;
  }

  const simplified = removeNearbyPoints(points, sceneSettings.minPointDistance);
  const smoothed = applyChaikin(
    simplified,
    PATH_PROCESSING.commitChaikinPasses,
  );
  const resampled = resamplePolyline(
    smoothed,
    PATH_PROCESSING.resampleSpacing,
  );

  if (resampled.length < sceneSettings.minStrokePoints) {
    return null;
  }

  const scenePoints = mapCaptureToScene(
    resampled,
    PATH_PROCESSING.sceneDepthSpan,
  );
  const finalMetrics = {
    length: polylineLength(scenePoints),
    pointCount: scenePoints.length,
  } satisfies StrokeMetrics;

  if (
    finalMetrics.pointCount < sceneSettings.minStrokePoints ||
    finalMetrics.length < sceneSettings.minStrokeLength
  ) {
    return null;
  }

  return scenePoints;
}

function getObjectColor(objectIndex: number) {
  return OBJECT_COLORS[objectIndex % OBJECT_COLORS.length];
}

function getShapeLabel(shape: ShapePrimitive) {
  if (shape === "anchors") {
    return "Anchors";
  }

  if (shape === "sphere") {
    return "Sphere";
  }

  if (shape === "box") {
    return "Box";
  }

  if (shape === "cylinder") {
    return "Cylinder";
  }

  return "Tube Path";
}

function buildPrimitiveSceneObject(
  placement: InProgressPlacement,
  sceneSettings: SceneSettings,
  objectIndex: number,
): PrimitiveSceneObject {
  return {
    color: getObjectColor(objectIndex),
    createdAt: Date.now(),
    id: crypto.randomUUID(),
    kind: "primitive",
    label: `${getShapeLabel(placement.primitive)} ${objectIndex + 1}`,
    primitive: placement.primitive,
    size: sceneSettings.primitiveSize,
    transform: {
      position: placement.position,
    },
  };
}

export function getStrokeMetrics(points: CapturePoint[]): StrokeMetrics {
  let length = 0;

  for (let index = 1; index < points.length; index += 1) {
    length += distance3D(points[index - 1], points[index]);
  }

  return {
    length,
    pointCount: points.length,
  };
}

export function buildPreviewPath(points: CapturePoint[]) {
  if (points.length === 0) {
    return [] as ScenePoint[];
  }

  const softened =
    points.length > 2
      ? applyChaikin(points, PATH_PROCESSING.previewChaikinPasses)
      : points.slice();

  return mapCaptureToScene(softened, PATH_PROCESSING.scenePreviewDepthSpan);
}

export function mapCaptureToCursorWorld(point: CapturePoint) {
  return {
    x: (point.x - 0.5) * 8.4,
    y: (0.5 - point.y) * 5.8,
    z: clamp(-point.z * 10, -4.5, 4.5),
  } satisfies ScenePoint;
}

export function createDraftStroke(
  mode: CreationMode,
  primitive: ShapePrimitive,
  firstPoint: CapturePoint,
  timestamp: number,
): InProgressStroke {
  return {
    createdAt: timestamp,
    filteredPoints: [firstPoint],
    id: `draft-${timestamp.toFixed(0)}`,
    mode,
    previewPoints: buildPreviewPath([firstPoint]),
    primitive,
    rawPoints: [firstPoint],
    totalLength: 0,
  };
}

export function appendStrokePoint(
  draft: InProgressStroke,
  nextPoint: CapturePoint,
) {
  const nextFilteredPoints = [...draft.filteredPoints, nextPoint];

  return {
    ...draft,
    filteredPoints: nextFilteredPoints,
    previewPoints: buildPreviewPath(nextFilteredPoints),
    rawPoints: [...draft.rawPoints, nextPoint],
    totalLength: getStrokeMetrics(nextFilteredPoints).length,
  };
}

export function createPlacementPreview(
  primitive: PrimitiveShape,
  point: CapturePoint,
  timestamp: number,
): InProgressPlacement {
  return {
    createdAt: timestamp,
    id: `placement-${timestamp.toFixed(0)}`,
    position: mapCaptureToCursorWorld(point),
    primitive,
  };
}

export function updatePlacementPreview(
  placement: InProgressPlacement,
  point: CapturePoint,
): InProgressPlacement {
  return {
    ...placement,
    position: mapCaptureToCursorWorld(point),
  };
}

export function createScenePreview(
  draftStroke: InProgressStroke | null,
  placement: InProgressPlacement | null,
  sceneSettings: SceneSettings,
  objectIndex: number,
): ScenePreview {
  if (placement) {
    return {
      color: getObjectColor(objectIndex),
      kind: "primitive",
      position: placement.position,
      primitive: placement.primitive,
      size: sceneSettings.primitiveSize,
    } satisfies PrimitivePreview;
  }

  if (!draftStroke || draftStroke.previewPoints.length === 0) {
    return null;
  }

  return {
    color: getObjectColor(objectIndex),
    kind: "path",
    points: draftStroke.previewPoints,
  };
}

export function buildSceneObjectFromDraft(
  draft: InProgressStroke,
  sceneSettings: SceneSettings,
  objectIndex: number,
): SceneObject | null {
  const absolutePoints = finalizeCapturePath(
    draft.filteredPoints,
    sceneSettings,
  );

  if (!absolutePoints) {
    return null;
  }

  const normalized = normalizePoints(absolutePoints);
  const baseObject = {
    color: getObjectColor(objectIndex),
    createdAt: Date.now(),
    id: crypto.randomUUID(),
    transform: {
      position: normalized.position,
    },
  };

  if (draft.mode === "track") {
    return {
      ...baseObject,
      kind: "track",
      label: `Track ${objectIndex + 1}`,
      points: normalized.localPoints,
      railOffset: 0.34,
      speed: sceneSettings.trackSpeed,
    };
  }

  if (draft.mode === "shape" && draft.primitive === "anchors") {
    return {
      ...baseObject,
      kind: "anchors",
      label: `Anchors ${objectIndex + 1}`,
      markerShape: "sphere",
      points: normalized.localPoints,
      size: sceneSettings.markerSize,
    };
  }

  return {
    ...baseObject,
    kind: "stroke",
    label:
      draft.mode === "draw"
        ? `Stroke ${objectIndex + 1}`
        : `Tube Path ${objectIndex + 1}`,
    points: normalized.localPoints,
    radius:
      draft.mode === "draw"
        ? sceneSettings.strokeRadius
        : sceneSettings.strokeRadius * 1.15,
    style: draft.mode === "draw" ? "tube" : "ribbon",
  };
}

export function buildSceneObjectFromPlacement(
  placement: InProgressPlacement,
  sceneSettings: SceneSettings,
  objectIndex: number,
) {
  return buildPrimitiveSceneObject(placement, sceneSettings, objectIndex);
}

export function translateSceneObject(
  object: SceneObject,
  delta: ScenePoint,
): SceneObject {
  return {
    ...object,
    transform: {
      position: addPoint3D(object.transform.position, delta),
    },
  };
}
