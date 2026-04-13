import type { SceneObject } from "../../types/aircoaster";
import type { ArImportedObject } from "../../types/spatial";

function trackRadiusFromRailOffset(railOffset: number) {
  return Math.max(railOffset * 0.18, 0.022);
}

export function buildArImportFromSceneObject(
  object: SceneObject,
): ArImportedObject | null {
  if (object.kind === "primitive") {
    return {
      color: object.color,
      id: crypto.randomUUID(),
      kind: "primitive",
      label: object.label,
      primitive: object.primitive,
      size: object.size,
      sourceKind: object.kind,
    };
  }

  if (object.kind === "stroke") {
    return {
      color: object.color,
      id: crypto.randomUUID(),
      kind: "stroke",
      label: object.label,
      points: object.points,
      radius: object.radius,
      sourceKind: object.kind,
    };
  }

  if (object.kind === "track") {
    return {
      color: object.color,
      id: crypto.randomUUID(),
      kind: "stroke",
      label: `${object.label} Path`,
      points: object.points,
      radius: trackRadiusFromRailOffset(object.railOffset),
      sourceKind: object.kind,
    };
  }

  return null;
}

export function buildArImportsFromSceneObjects(objects: SceneObject[]) {
  const importedObjects = objects
    .map((object) => buildArImportFromSceneObject(object))
    .filter((object): object is ArImportedObject => object !== null);

  return {
    importedObjects,
    skippedCount: objects.length - importedObjects.length,
  };
}
