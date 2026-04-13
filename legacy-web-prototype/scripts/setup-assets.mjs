import { createWriteStream } from "node:fs";
import {
  access,
  copyFile,
  mkdir,
  readdir,
  stat,
} from "node:fs/promises";
import https from "node:https";
import path from "node:path";
import { pipeline } from "node:stream/promises";

const rootDirectory = process.cwd();
const wasmSourceDirectory = path.join(
  rootDirectory,
  "node_modules",
  "@mediapipe",
  "tasks-vision",
  "wasm",
);
const wasmTargetDirectory = path.join(
  rootDirectory,
  "public",
  "mediapipe",
  "wasm",
);
const modelTargetPath = path.join(
  rootDirectory,
  "public",
  "models",
  "hand_landmarker.task",
);
const modelUrl =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

async function exists(targetPath) {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function copyDirectory(sourceDirectory, targetDirectory) {
  await mkdir(targetDirectory, { recursive: true });
  const entries = await readdir(sourceDirectory, { withFileTypes: true });

  for (const entry of entries) {
    const sourcePath = path.join(sourceDirectory, entry.name);
    const targetPath = path.join(targetDirectory, entry.name);

    if (entry.isDirectory()) {
      await copyDirectory(sourcePath, targetPath);
      continue;
    }

    await copyFile(sourcePath, targetPath);
  }
}

function downloadFile(url, targetPath) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, (response) => {
      if (
        response.statusCode &&
        response.statusCode >= 300 &&
        response.statusCode < 400 &&
        response.headers.location
      ) {
        response.resume();
        downloadFile(response.headers.location, targetPath)
          .then(resolve)
          .catch(reject);
        return;
      }

      if (response.statusCode !== 200) {
        reject(
          new Error(
            `Failed to download model. HTTP status: ${response.statusCode}`,
          ),
        );
        response.resume();
        return;
      }

      const fileStream = createWriteStream(targetPath);
      pipeline(response, fileStream).then(resolve).catch(reject);
    });

    request.on("error", reject);
  });
}

async function main() {
  const hasWasmSource = await exists(wasmSourceDirectory);

  if (!hasWasmSource) {
    throw new Error(
      "MediaPipe wasm assets were not found. Run `npm install` before `npm run setup:assets`.",
    );
  }

  await mkdir(path.dirname(modelTargetPath), { recursive: true });
  await copyDirectory(wasmSourceDirectory, wasmTargetDirectory);

  const hasModel = await exists(modelTargetPath);

  if (!hasModel) {
    await downloadFile(modelUrl, modelTargetPath);
  }

  const wasmStat = await stat(wasmTargetDirectory);
  const modelStat = await stat(modelTargetPath);

  console.log("AirCoaster assets are ready.");
  console.log(`Copied local MediaPipe wasm to: ${wasmTargetDirectory}`);
  console.log(`Downloaded hand model to: ${modelTargetPath}`);
  console.log(
    `Asset check: wasm directory mtime=${wasmStat.mtime.toISOString()}, model bytes=${modelStat.size}`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
