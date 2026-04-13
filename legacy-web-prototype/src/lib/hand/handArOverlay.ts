import { HAND_CONNECTIONS } from "../constants";
import type { HandArState } from "../../types/spatial";

interface DrawHandArOverlayOptions {
  context: CanvasRenderingContext2D;
  handAr: HandArState;
  height: number;
  width: number;
}

function drawHand(
  context: CanvasRenderingContext2D,
  hand: HandArState["tracking"]["hands"][number],
  width: number,
  height: number,
  color: string,
) {
  context.strokeStyle = color;
  context.lineWidth = 2;

  for (const [startIndex, endIndex] of HAND_CONNECTIONS) {
    const start = hand.landmarks[startIndex];
    const end = hand.landmarks[endIndex];

    if (!start || !end) {
      continue;
    }

    context.beginPath();
    context.moveTo(start.x * width, start.y * height);
    context.lineTo(end.x * width, end.y * height);
    context.stroke();
  }

  context.fillStyle = color;

  for (const point of hand.landmarks) {
    context.beginPath();
    context.arc(point.x * width, point.y * height, 3.5, 0, Math.PI * 2);
    context.fill();
  }
}

export function drawHandArOverlay({
  context,
  handAr,
  height,
  width,
}: DrawHandArOverlayOptions) {
  context.clearRect(0, 0, width, height);

  handAr.tracking.hands.forEach((hand, index) => {
    drawHand(
      context,
      hand,
      width,
      height,
      index === 0 ? "#63f4ff" : "#7dffb2",
    );
  });

  if (handAr.tracking.primaryCursor) {
    context.fillStyle = "#ffd86e";
    context.beginPath();
    context.arc(
      handAr.tracking.primaryCursor.x * width,
      handAr.tracking.primaryCursor.y * height,
      8,
      0,
      Math.PI * 2,
    );
    context.fill();
  }

  if (handAr.tracking.secondaryCursor) {
    context.fillStyle = "#7dffb2";
    context.beginPath();
    context.arc(
      handAr.tracking.secondaryCursor.x * width,
      handAr.tracking.secondaryCursor.y * height,
      6,
      0,
      Math.PI * 2,
    );
    context.fill();
  }

  context.fillStyle = "rgba(4, 10, 20, 0.68)";
  context.fillRect(16, 16, Math.min(width - 32, 312), 96);
  context.fillStyle = "#f4fbff";
  context.font = "600 15px ui-sans-serif, system-ui, sans-serif";
  context.fillText(`Hand AR: ${handAr.interactionState}`, 28, 42);
  context.font = "400 13px ui-sans-serif, system-ui, sans-serif";
  context.fillText(`Status: ${handAr.tracking.status}`, 28, 64);
  context.fillText(
    `Objects: ${handAr.objects.length}  Selected: ${handAr.selectedObjectId ?? "none"}`,
    28,
    84,
  );
  context.fillText(
    `Pose: ${handAr.tracking.poseTrackingSupport}  Hands: ${handAr.tracking.hands.length}`,
    28,
    104,
  );
}
