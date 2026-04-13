# Android Module Notes

This folder contains the primary AirCoaster implementation: the native Android AR prototype.

For the full project overview and portfolio-facing summary, start with the root [README](../README.md).

## Open In Android Studio

1. Open the `android/` folder in Android Studio.
2. Let the Gradle sync run.
3. Connect an ARCore-supported Android phone.
4. Run the `app` configuration.

## Requirements

- Android 9 / API 28 or newer
- ARCore-supported Android phone
- Google Play Services for AR installed on the device
- rear camera permission

## Gradle Wrapper Recovery

This repository includes:

- `gradlew`
- `gradlew.bat`
- `gradle/wrapper/gradle-wrapper.properties`

This repository currently does **not** include `gradle-wrapper.jar`.

If a clean clone cannot run `./gradlew` yet, repair the wrapper locally:

```bash
cd android
gradle wrapper --gradle-version 8.7
```

If `gradle` is not installed on your machine, install Gradle locally first or use Android Studio to manage Gradle, then rerun the command above.

Success means:

- `android/gradle/wrapper/gradle-wrapper.jar` exists locally
- `./gradlew tasks` works
- Android Studio sync can use the wrapper normally

## First Device Run

1. Grant camera permission.
2. Allow ARCore installation or update if prompted.
3. Confirm the AR camera feed appears.
4. Confirm the runtime HUD reports AR tracking.
5. Confirm hand tracking moves from searching to ready when your hand is visible.
6. Use pinch-hold to place an object on a detected surface.
7. Move the phone and confirm the placed object stays anchored.
8. Switch to move mode and verify re-anchoring after release.
9. Switch to resize mode and verify scale changes without losing anchor stability.

## Notes

- This module is a serious prototype, not a production app.
- Hand interaction is still the weakest and most device-sensitive part of the system.
- If hand tracking fails, ARCore may still run in degraded mode, but interaction quality will drop.
- The old browser work now lives in [`../legacy-web-prototype/`](../legacy-web-prototype/) as historical context only.
