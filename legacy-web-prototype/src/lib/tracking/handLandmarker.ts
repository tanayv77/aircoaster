import type { HandLandmarker } from "@mediapipe/tasks-vision";

interface LoadHandLandmarkerOptions {
  numHands?: number;
}

function createAssetUrl(relativePath: string) {
  const baseUrl = new URL(import.meta.env.BASE_URL, window.location.origin);
  return new URL(relativePath, baseUrl).toString();
}

export async function loadHandLandmarker(
  options: LoadHandLandmarkerOptions = {},
) {
  const { numHands = 1 } = options;
  const visionModule = await import("@mediapipe/tasks-vision");
  const vision = await visionModule.FilesetResolver.forVisionTasks(
    createAssetUrl("mediapipe/wasm"),
  );

  return visionModule.HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: createAssetUrl("models/hand_landmarker.task"),
    },
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.55,
    minTrackingConfidence: 0.55,
    numHands,
    runningMode: "VIDEO",
  }) as Promise<HandLandmarker>;
}
