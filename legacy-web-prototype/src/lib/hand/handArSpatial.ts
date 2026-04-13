import { clamp, lerp } from "../math";
import { HAND_AR_CAMERA_FOV } from "../constants";
import type { ScenePoint } from "../../types/aircoaster";
import type {
  HandArCameraPose,
  HandArCursor,
  QuaternionValue,
} from "../../types/spatial";

function multiplyQuaternions(
  left: QuaternionValue,
  right: QuaternionValue,
): QuaternionValue {
  return {
    w:
      left.w * right.w -
      left.x * right.x -
      left.y * right.y -
      left.z * right.z,
    x:
      left.w * right.x +
      left.x * right.w +
      left.y * right.z -
      left.z * right.y,
    y:
      left.w * right.y -
      left.x * right.z +
      left.y * right.w +
      left.z * right.x,
    z:
      left.w * right.z +
      left.x * right.y -
      left.y * right.x +
      left.z * right.w,
  };
}

function normalizeQuaternion(quaternion: QuaternionValue): QuaternionValue {
  const length = Math.hypot(
    quaternion.w,
    quaternion.x,
    quaternion.y,
    quaternion.z,
  );

  if (length === 0) {
    return {
      w: 1,
      x: 0,
      y: 0,
      z: 0,
    };
  }

  return {
    w: quaternion.w / length,
    x: quaternion.x / length,
    y: quaternion.y / length,
    z: quaternion.z / length,
  };
}

export function conjugateQuaternion(quaternion: QuaternionValue): QuaternionValue {
  return {
    w: quaternion.w,
    x: -quaternion.x,
    y: -quaternion.y,
    z: -quaternion.z,
  };
}

function rotatePointByQuaternion(
  point: ScenePoint,
  quaternion: QuaternionValue,
): ScenePoint {
  const pointQuaternion = {
    w: 0,
    x: point.x,
    y: point.y,
    z: point.z,
  };
  const rotated = multiplyQuaternions(
    multiplyQuaternions(quaternion, pointQuaternion),
    conjugateQuaternion(quaternion),
  );

  return {
    x: rotated.x,
    y: rotated.y,
    z: rotated.z,
  };
}

function quaternionFromAxisAngle(
  axis: ScenePoint,
  angleRadians: number,
): QuaternionValue {
  const halfAngle = angleRadians * 0.5;
  const sinHalfAngle = Math.sin(halfAngle);

  return {
    w: Math.cos(halfAngle),
    x: axis.x * sinHalfAngle,
    y: axis.y * sinHalfAngle,
    z: axis.z * sinHalfAngle,
  };
}

function quaternionFromEulerYXZ(
  xRadians: number,
  yRadians: number,
  zRadians: number,
): QuaternionValue {
  const halfX = xRadians * 0.5;
  const halfY = yRadians * 0.5;
  const halfZ = zRadians * 0.5;

  const sx = Math.sin(halfX);
  const cx = Math.cos(halfX);
  const sy = Math.sin(halfY);
  const cy = Math.cos(halfY);
  const sz = Math.sin(halfZ);
  const cz = Math.cos(halfZ);

  return normalizeQuaternion({
    w: cx * cy * cz + sx * sy * sz,
    x: sx * cy * cz + cx * sy * sz,
    y: cx * sy * cz - sx * cy * sz,
    z: cx * cy * sz - sx * sy * cz,
  });
}

export function quaternionFromDeviceOrientation(payload: {
  alpha: number;
  beta: number;
  gamma: number;
  screenOrientationDegrees: number;
}) {
  const alphaRadians = (payload.alpha * Math.PI) / 180;
  const betaRadians = (payload.beta * Math.PI) / 180;
  const gammaRadians = (payload.gamma * Math.PI) / 180;
  const screenRadians = (payload.screenOrientationDegrees * Math.PI) / 180;

  const deviceQuaternion = quaternionFromEulerYXZ(
    betaRadians,
    alphaRadians,
    -gammaRadians,
  );
  const cameraAdjustment = {
    w: Math.SQRT1_2,
    x: -Math.SQRT1_2,
    y: 0,
    z: 0,
  } satisfies QuaternionValue;
  const screenAdjustment = quaternionFromAxisAngle(
    { x: 0, y: 0, z: 1 },
    -screenRadians,
  );

  return normalizeQuaternion(
    multiplyQuaternions(
      multiplyQuaternions(deviceQuaternion, cameraAdjustment),
      screenAdjustment,
    ),
  );
}

export function smoothQuaternion(
  previous: QuaternionValue,
  next: QuaternionValue,
  alpha: number,
) {
  const dot =
    previous.w * next.w +
    previous.x * next.x +
    previous.y * next.y +
    previous.z * next.z;
  const correctedNext = dot < 0
    ? {
        w: -next.w,
        x: -next.x,
        y: -next.y,
        z: -next.z,
      }
    : next;

  return normalizeQuaternion({
    w: lerp(previous.w, correctedNext.w, alpha),
    x: lerp(previous.x, correctedNext.x, alpha),
    y: lerp(previous.y, correctedNext.y, alpha),
    z: lerp(previous.z, correctedNext.z, alpha),
  });
}

function localPointFromCursor(cursor: HandArCursor, aspect: number): ScenePoint {
  const distance = cursor.depth;
  const fovRadians = (HAND_AR_CAMERA_FOV * Math.PI) / 180;
  const height = 2 * Math.tan(fovRadians * 0.5) * distance;
  const width = height * aspect;

  return {
    x: (cursor.x - 0.5) * width,
    y: -(cursor.y - 0.5) * height,
    z: -distance,
  };
}

export function cursorToPseudoWorld(
  cursor: HandArCursor,
  cameraPose: HandArCameraPose,
  aspect: number,
) {
  const localPoint = localPointFromCursor(cursor, aspect);
  const rotatedPoint = rotatePointByQuaternion(localPoint, cameraPose.quaternion);

  return {
    x: rotatedPoint.x + cameraPose.position.x,
    y: rotatedPoint.y + cameraPose.position.y,
    z: rotatedPoint.z + cameraPose.position.z,
  } satisfies ScenePoint;
}

export function projectPseudoWorldToScreen(
  worldPosition: ScenePoint,
  cameraPose: HandArCameraPose,
  aspect: number,
) {
  const relativePoint = {
    x: worldPosition.x - cameraPose.position.x,
    y: worldPosition.y - cameraPose.position.y,
    z: worldPosition.z - cameraPose.position.z,
  } satisfies ScenePoint;
  const cameraLocal = rotatePointByQuaternion(
    relativePoint,
    conjugateQuaternion(cameraPose.quaternion),
  );
  const depth = -cameraLocal.z;

  if (depth <= 0.02) {
    return {
      depth,
      visible: false,
      x: 0.5,
      y: 0.5,
    };
  }

  const fovRadians = (HAND_AR_CAMERA_FOV * Math.PI) / 180;
  const height = 2 * Math.tan(fovRadians * 0.5) * depth;
  const width = height * aspect;
  const x = 0.5 + cameraLocal.x / width;
  const y = 0.5 - cameraLocal.y / height;

  return {
    depth,
    visible: x >= -0.2 && x <= 1.2 && y >= -0.2 && y <= 1.2,
    x,
    y,
  };
}

export function adjustPseudoWorldDepth(
  worldPosition: ScenePoint,
  cameraPose: HandArCameraPose,
  delta: number,
) {
  const relativePoint = {
    x: worldPosition.x - cameraPose.position.x,
    y: worldPosition.y - cameraPose.position.y,
    z: worldPosition.z - cameraPose.position.z,
  } satisfies ScenePoint;
  const cameraLocal = rotatePointByQuaternion(
    relativePoint,
    conjugateQuaternion(cameraPose.quaternion),
  );
  const currentDepth = Math.max(0.12, -cameraLocal.z);
  const nextDepth = clamp(currentDepth + delta, 0.55, 4.8);
  const scale = nextDepth / currentDepth;
  const nextLocal = {
    x: cameraLocal.x * scale,
    y: cameraLocal.y * scale,
    z: -nextDepth,
  } satisfies ScenePoint;
  const nextWorld = rotatePointByQuaternion(nextLocal, cameraPose.quaternion);

  return {
    x: nextWorld.x + cameraPose.position.x,
    y: nextWorld.y + cameraPose.position.y,
    z: nextWorld.z + cameraPose.position.z,
  } satisfies ScenePoint;
}
