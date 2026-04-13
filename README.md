# AirCoaster

AirCoaster is a native Android augmented reality prototype for hand-driven object interaction.

The project explores a specific interaction problem: how to place, move, and resize simple 3D objects in rear-camera AR using hand tracking instead of a touchscreen-first workflow.

## Status

This repository is centered on the native Android implementation in [`android/`](./android).

The older browser work is still included in [`legacy-web-prototype/`](./legacy-web-prototype), but it is archival context only. It is not the main implementation and it is not the recommended path for evaluating the project.

## What Problem It Solves

The target interaction was never just "tap to place an AR object." The goal was:

- rear-camera AR
- stable world-anchored objects
- hand-based placement, movement, and resizing while AR is active

The browser path was useful for rapid interaction experiments, but it could not honestly provide reliable rear-camera AR, world anchoring, and concurrent hand tracking on the target hardware. That is why the project pivoted to native Android.

## Why Native Android

Native Android was chosen because it provides the right runtime stack for this problem:

- `ARCore` for world tracking, hit testing, plane detection, and local anchors
- `ARCore Shared Camera` so AR can stay active while CPU camera frames are still available for ML
- `Camera2` for rear-camera access inside the shared-camera flow
- `MediaPipe Hand Landmarker` for on-device hand landmarks and pinch detection

In short: the native stack can support real world-anchored AR and concurrent rear-camera hand tracking in a way the browser prototype could not do honestly on the target device.

## Current Interaction Model

The native prototype uses one-hand interaction as the main input path:

- `Place`
  - hold a tracked hand over a detected surface
  - pinch-hold to place the selected primitive
- `Move`
  - hover near an existing object
  - pinch-hold to select it
  - pinch-hold again to drag its preview
  - release to re-anchor it
- `Resize`
  - select an object
  - pinch-hold and move vertically to scale it

Supported primitives:

- sphere
- box
- cylinder
- anchor marker

## Tech Stack

- Kotlin
- ARCore
- ARCore Shared Camera
- Camera2
- MediaPipe Tasks Vision Hand Landmarker
- GLSurfaceView + custom OpenGL ES renderer
- ARCore local anchors

## High-Level Architecture

1. ARCore runs rear-camera tracking, hit testing, plane detection, and anchoring.
2. Shared Camera exposes CPU camera frames while AR remains active.
3. MediaPipe processes those rear-camera frames and emits hand landmarks.
4. The interaction controller filters and classifies hand state into usable interaction phases such as:
   - hand detected
   - hand stable
   - interaction ready
   - pinch candidate
   - pinch confirmed
5. The renderer draws the AR camera background, placement preview, selected object state, and anchored primitives.
6. Committed objects are stored on local ARCore anchors so they remain in world space after placement.

## Repository Structure

```text
.
|-- android/
|   |-- app/
|   |   `-- src/main/
|   |       |-- java/com/aircoaster/nativear/
|   |       |   |-- controller/
|   |       |   |-- interaction/
|   |       |   |-- model/
|   |       |   |-- renderer/
|   |       |   |-- state/
|   |       |   |-- tracking/
|   |       |   `-- util/
|   |       |-- assets/
|   |       `-- res/
|   `-- README.md
|-- legacy-web-prototype/
|   |-- src/
|   |-- public/
|   |-- scripts/
|   `-- package.json
|-- .gitignore
|-- LICENSE
`-- README.md
```

## Setup

### Native Android prototype

1. Open [`android/`](./android) in Android Studio.
2. Let Gradle sync using `google()` and `mavenCentral()`.
3. Run the `app` target on an ARCore-supported Android phone.
4. Grant camera permission.
5. Install or update Google Play Services for AR if prompted.

Android-specific setup, wrapper repair steps, and first-device-run notes are in [`android/README.md`](./android/README.md).

### Legacy browser prototype

The browser prototype is preserved only as historical context for the interaction exploration.

```bash
cd legacy-web-prototype
npm install
npm run setup:assets
npm run dev
```

## Device Requirements

For the native Android app:

- Android 9 / API 28 or newer
- ARCore-supported Android phone
- working rear camera
- Google Play Services for AR available on device

## Permissions

The native app requires:

- `Camera`

If camera permission is denied, the app cannot run ARCore shared camera or hand tracking. The current build surfaces that failure state in the runtime HUD and can be recovered by re-enabling camera permission from Android settings.

## Engineering Decisions

- `Native Android over WebXR`
  - chosen because the project needed real anchors plus rear-camera hand tracking in the same runtime
- `Shared Camera over fake overlay AR`
  - chosen to keep the project grounded in real ARCore world tracking
- `Minimal renderer over engine-heavy abstraction`
  - chosen to make the camera, anchoring, and gesture pipeline explicit
- `One-hand place/move/resize first`
  - chosen to make the interaction loop debuggable before attempting more ambitious gestures

## Current Limitations

This is a serious prototype, not a production-ready AR app.

Current limitations include:

- hand interaction quality is still device-sensitive and lighting-sensitive
- gesture tuning is still the weakest part of the system
- object realism is improved but still limited by a lightweight custom renderer
- no physics simulation
- no multi-user sync, backend, cloud anchors, or persistence layer
- no rotation gesture in the current interaction model
- no formal test suite yet
- the Gradle wrapper jar is not committed in this repository, so a clean clone may need local wrapper repair before CLI Gradle commands work

## What I Learned

The main lesson from this project was that "AR + hand tracking" is not one problem. It is a system integration problem across camera ownership, tracking stability, gesture intent, and world anchoring.

The browser prototype was valuable because it helped narrow the interaction goal. The native version exists because the real requirement demanded the right runtime foundation, not more workaround code.

## License

This repository is licensed under the MIT License. See [`LICENSE`](./LICENSE).

## Publication Notes

This repo was cleaned for public release:

- local SDK paths were removed
- generated Android, Gradle, and Node build artifacts were removed
- ignore rules were expanded for Android Studio, Gradle, Node, and local machine state
- the old browser prototype was moved into [`legacy-web-prototype/`](./legacy-web-prototype) so the repo root stays focused on the native Android project

If you are reviewing this repository as a portfolio project, the native Android app in [`android/`](./android) is the primary implementation.
