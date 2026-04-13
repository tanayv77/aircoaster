import { useEffect, useRef, useState } from "react";
import { ArPanel } from "./components/ArPanel";
import { CapabilityPanel } from "./components/CapabilityPanel";
import { ControlPanel } from "./components/ControlPanel";
import { ExperienceModePanel } from "./components/ExperienceModePanel";
import { HandArPanel } from "./components/HandArPanel";
import { ScenePanel } from "./components/ScenePanel";
import { WebcamPanel } from "./components/WebcamPanel";
import { useArPlacement } from "./hooks/useArPlacement";
import { useAirCoaster } from "./hooks/useAirCoaster";
import { useDeviceCapabilities } from "./hooks/useDeviceCapabilities";
import { useHandTracking } from "./hooks/useHandTracking";
import { useStudioShortcuts } from "./hooks/useStudioShortcuts";
import { buildArImportsFromSceneObjects } from "./lib/ar/transfer";
import type { ExperienceMode } from "./types/spatial";

function App() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const capabilities = useDeviceCapabilities();
  const arStudio = useArPlacement();
  const studio = useAirCoaster();
  const [experienceMode, setExperienceMode] = useState<ExperienceMode>(
    capabilities.immersiveArSupported
      ? "ar"
      : capabilities.isMobileLike && capabilities.cameraApiAvailable
        ? "hand_ar"
        : "hand_draw",
  );
  const handArAvailable = capabilities.cameraApiAvailable && capabilities.isMobileLike;
  const currentSurface = arStudio.sessionActive
    ? "immersive_ar"
    : experienceMode === "hand_ar"
      ? "camera_overlay_ar"
      : experienceMode === "hand_draw"
      ? capabilities.recommendedSurface
      : capabilities.isMobileLike
        ? "mobile_fallback"
        : "desktop_studio";
  const mergedCapabilities = {
    ...capabilities,
    hitTestSupport:
      arStudio.hitTestSupport !== "unknown"
        ? arStudio.hitTestSupport
        : capabilities.hitTestSupport,
  };

  useEffect(() => {
    if (!capabilities.immersiveArSupported && experienceMode === "ar") {
      setExperienceMode(handArAvailable ? "hand_ar" : "hand_draw");
    }
  }, [capabilities.immersiveArSupported, experienceMode, handArAvailable]);

  useEffect(() => {
    if (!handArAvailable && experienceMode === "hand_ar") {
      setExperienceMode("hand_draw");
    }
  }, [experienceMode, handArAvailable]);

  useEffect(() => {
    document.body.classList.toggle("is-ar-live", arStudio.sessionActive);
    document.documentElement.classList.toggle("is-ar-live", arStudio.sessionActive);

    return () => {
      document.body.classList.remove("is-ar-live");
      document.documentElement.classList.remove("is-ar-live");
    };
  }, [arStudio.sessionActive]);

  useStudioShortcuts({
    enabled:
      experienceMode === "hand_draw" &&
      currentSurface !== "immersive_ar" &&
      capabilities.layoutMode === "desktop",
    hasSelectedObject: studio.selectedObject !== null,
    movementStep: studio.sceneSettings.movementStep,
    onNudgeSelected: studio.nudgeSelectedObject,
  });
  const studioPanelsVisible =
    currentSurface !== "immersive_ar" && experienceMode === "hand_draw";

  const trackingState = useHandTracking({
    enabled: studioPanelsVisible && !arStudio.sessionActive,
    onFrame: studio.handleTrackingFrame,
    presetName: studio.sceneSettings.smoothingPreset,
    videoRef,
  });

  function transferStudioObjectsToAr(objects: typeof studio.committedObjects) {
    const { importedObjects, skippedCount } = buildArImportsFromSceneObjects(objects);

    if (importedObjects.length === 0) {
      const message =
        skippedCount > 0
          ? "No supported studio objects were available to send to AR. Anchors are not transferable yet."
          : "There was nothing to send to AR.";
      return message;
    }

    const message =
      skippedCount > 0
        ? `Sent ${importedObjects.length} object${importedObjects.length === 1 ? "" : "s"} to the AR tray. Skipped ${skippedCount} unsupported anchor set${skippedCount === 1 ? "" : "s"}.`
        : `Sent ${importedObjects.length} object${importedObjects.length === 1 ? "" : "s"} to the AR tray.`;

    arStudio.importStudioObjects(importedObjects, message);
    return message;
  }

  function handleTransferSelectedToAr() {
    if (!studio.selectedObject) {
      return;
    }

    transferStudioObjectsToAr([studio.selectedObject]);
  }

  function handleTransferAllToAr() {
    transferStudioObjectsToAr(studio.committedObjects);
  }

  const studioControls = (
    <>
      <ControlPanel
        activeTrackId={studio.activeTrackId}
        arExportCount={arStudio.importedObjects.length}
        committedCount={studio.committedObjects.length}
        gestureState={studio.gestureState}
        onClearAll={studio.clearAllCommittedObjects}
        onClearDraft={studio.clearInProgressStroke}
        onClearSelected={studio.clearSelectedObject}
        onDeleteSelected={studio.deleteSelectedObject}
        onLoadScene={studio.loadScene}
        onNudgeSelected={studio.nudgeSelectedObject}
        onReplayTrack={studio.replayActiveTrack}
        onSaveScene={studio.saveScene}
        onSetMode={studio.setSelectedMode}
        onSetShape={studio.setSelectedShape}
        onToggleFollowCamera={studio.toggleFollowCamera}
        onTransferAllToAr={handleTransferAllToAr}
        onTransferSelectedToAr={handleTransferSelectedToAr}
        onUndoLast={studio.undoLastCommittedObject}
        onUpdateSettings={studio.updateSceneSettings}
        sceneSettings={studio.sceneSettings}
        selectedMode={studio.selectedMode}
        selectedObject={studio.selectedObject}
        selectedShape={studio.selectedShape}
        statusMessage={studio.statusMessage}
        trackingState={trackingState}
      />

      <main className="workspace-grid">
        <WebcamPanel
          gestureState={studio.gestureState}
          inProgressStroke={studio.inProgressStroke}
          overlayRef={overlayRef}
          pinchEndThreshold={studio.sceneSettings.pinchEndThreshold}
          pinchStartThreshold={studio.sceneSettings.pinchStartThreshold}
          selectedMode={studio.selectedMode}
          selectedObject={studio.selectedObject}
          trackingState={trackingState}
          videoRef={videoRef}
        />

        <ScenePanel
          activeTrackId={studio.activeTrackId}
          committedObjects={studio.committedObjects}
          followCamera={studio.sceneSettings.followCamera}
          onSelectObject={studio.setSelectedObject}
          preview={studio.scenePreview}
          replayToken={studio.replayToken}
          selectedMode={studio.selectedMode}
          selectedObjectId={studio.selectedObjectId}
        />
      </main>
    </>
  );

  return (
    <div className={`app-shell ${arStudio.sessionActive ? "is-ar-live" : ""}`}>
      {!arStudio.sessionActive ? (
        <>
          <ExperienceModePanel
            arAvailable={mergedCapabilities.immersiveArSupported}
            arImportCount={arStudio.importedObjects.length}
            handArAvailable={handArAvailable}
            mode={experienceMode}
            onSetMode={setExperienceMode}
          />

          <CapabilityPanel
            activeStudioMode={studio.selectedMode}
            capabilities={mergedCapabilities}
            currentSurface={currentSurface}
            experienceMode={experienceMode}
          />

          {experienceMode === "hand_draw" ? studioControls : null}
          {experienceMode === "hand_ar" ? <HandArPanel /> : null}
        </>
      ) : null}

      {experienceMode === "ar" || arStudio.sessionActive ? (
        <ArPanel arStudio={arStudio} capabilities={mergedCapabilities} />
      ) : null}
    </div>
  );
}

export default App;
