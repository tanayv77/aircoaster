import { HAND_CONNECTIONS } from "../constants";
import type {
  GestureState,
  InProgressStroke,
  LandmarkPoint,
  TrackingSnapshot,
} from "../../types/aircoaster";

interface DrawTrackingOverlayOptions {
  context: CanvasRenderingContext2D;
  gestureState: GestureState;
  height: number;
  inProgressStroke: InProgressStroke | null;
  pinchEndThreshold: number;
  pinchStartThreshold: number;
  trackingState: TrackingSnapshot;
  width: number;
}

function drawTrail(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  inProgressStroke: InProgressStroke | null,
  showWarningTone: boolean,
) {
  if (!inProgressStroke || inProgressStroke.filteredPoints.length < 2) {
    return;
  }

  context.beginPath();
  context.moveTo(
    inProgressStroke.filteredPoints[0].x * width,
    inProgressStroke.filteredPoints[0].y * height,
  );

  for (let index = 1; index < inProgressStroke.filteredPoints.length; index += 1) {
    context.lineTo(
      inProgressStroke.filteredPoints[index].x * width,
      inProgressStroke.filteredPoints[index].y * height,
    );
  }

  context.strokeStyle = showWarningTone
    ? "rgba(255, 195, 85, 0.22)"
    : "rgba(94, 246, 255, 0.22)";
  context.lineWidth = 18;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.stroke();

  context.strokeStyle = showWarningTone ? "#ffc355" : "#5ef6ff";
  context.lineWidth = 4;
  context.stroke();
}

function drawLandmarks(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  landmarks: LandmarkPoint[],
  isPinched: boolean,
) {
  context.strokeStyle = isPinched ? "#5ef6ff" : "#7da8ff";
  context.lineWidth = 3;
  context.lineCap = "round";
  context.lineJoin = "round";

  for (const [startIndex, endIndex] of HAND_CONNECTIONS) {
    const start = landmarks[startIndex];
    const end = landmarks[endIndex];

    context.beginPath();
    context.moveTo(start.x * width, start.y * height);
    context.lineTo(end.x * width, end.y * height);
    context.stroke();
  }

  for (let index = 0; index < landmarks.length; index += 1) {
    const point = landmarks[index];
    const radius = index === 4 || index === 8 ? 7 : 4;

    context.beginPath();
    context.arc(point.x * width, point.y * height, radius, 0, Math.PI * 2);
    context.fillStyle = index === 4 || index === 8 ? "#f9aeff" : "#f5f8ff";
    context.fill();
  }

  const thumbTip = landmarks[4];
  const indexTip = landmarks[8];
  const pinchMidpointX = (thumbTip.x + indexTip.x) * 0.5 * width;
  const pinchMidpointY = (thumbTip.y + indexTip.y) * 0.5 * height;

  context.beginPath();
  context.moveTo(thumbTip.x * width, thumbTip.y * height);
  context.lineTo(indexTip.x * width, indexTip.y * height);
  context.strokeStyle = isPinched ? "#fbe76d" : "#ff94f5";
  context.lineWidth = 4;
  context.stroke();

  context.beginPath();
  context.arc(pinchMidpointX, pinchMidpointY, isPinched ? 10 : 7, 0, Math.PI * 2);
  context.strokeStyle = isPinched
    ? "rgba(251, 231, 109, 0.95)"
    : "rgba(255, 148, 245, 0.8)";
  context.lineWidth = 2;
  context.stroke();
}

function drawBadge(
  context: CanvasRenderingContext2D,
  label: string,
  tone: "neutral" | "warning",
  top: number,
) {
  context.save();
  context.font = "600 14px Bahnschrift, Segoe UI, sans-serif";
  const metrics = context.measureText(label);
  const badgeWidth = metrics.width + 24;
  context.fillStyle =
    tone === "warning" ? "rgba(255, 195, 85, 0.22)" : "rgba(7, 17, 34, 0.72)";
  context.strokeStyle =
    tone === "warning" ? "rgba(255, 195, 85, 0.45)" : "rgba(99, 244, 255, 0.2)";
  context.lineWidth = 1;
  context.beginPath();
  if (typeof context.roundRect === "function") {
    context.roundRect(18, top, badgeWidth, 30, 14);
  } else {
    context.rect(18, top, badgeWidth, 30);
  }
  context.fill();
  context.stroke();
  context.fillStyle = "#f4f8ff";
  context.fillText(label, 30, top + 20);
  context.restore();
}

function drawCursor(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  trackingState: TrackingSnapshot,
) {
  if (!trackingState.position) {
    return;
  }

  const x = trackingState.position.x * width;
  const y = trackingState.position.y * height;

  context.beginPath();
  context.arc(x, y, trackingState.stable ? 8 : 10, 0, Math.PI * 2);
  context.strokeStyle = trackingState.stable ? "#63f4ff" : "#ffc355";
  context.lineWidth = 2;
  context.stroke();

  context.beginPath();
  context.moveTo(x - 14, y);
  context.lineTo(x + 14, y);
  context.moveTo(x, y - 14);
  context.lineTo(x, y + 14);
  context.strokeStyle = "rgba(244, 248, 255, 0.9)";
  context.lineWidth = 1.5;
  context.stroke();
}

export function drawTrackingOverlay({
  context,
  gestureState,
  height,
  inProgressStroke,
  pinchEndThreshold,
  pinchStartThreshold,
  trackingState,
  width,
}: DrawTrackingOverlayOptions) {
  context.clearRect(0, 0, width, height);

  const showWarningTone =
    gestureState.trackingLossSince !== null ||
    trackingState.trackingQuality === "stabilizing" ||
    trackingState.trackingQuality === "unstable";

  drawTrail(context, width, height, inProgressStroke, showWarningTone);

  if (trackingState.landmarks) {
    const isPinched =
      trackingState.pinchDistance !== null &&
      trackingState.pinchDistance <= pinchEndThreshold;

    drawLandmarks(
      context,
      width,
      height,
      trackingState.landmarks,
      isPinched,
    );
  }

  drawCursor(context, width, height, trackingState);

  const topBadge = trackingState.handDetected
    ? `Pinch ${trackingState.pinchDistance?.toFixed(3) ?? "--"} | Start ${pinchStartThreshold.toFixed(3)} | End ${pinchEndThreshold.toFixed(3)}`
    : trackingState.status;

  drawBadge(
    context,
    topBadge,
    showWarningTone ? "warning" : "neutral",
    18,
  );

  drawBadge(
    context,
    `${gestureState.phase} | ${gestureState.summary}`,
    showWarningTone ? "warning" : "neutral",
    56,
  );
}
