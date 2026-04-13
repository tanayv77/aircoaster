import { useEffect, useRef, useState } from "react";
import type {
  CreationMode,
  SceneObject,
  ScenePreview,
} from "../types/aircoaster";

interface ScenePanelProps {
  activeTrackId: string | null;
  committedObjects: SceneObject[];
  followCamera: boolean;
  onSelectObject: (objectId: string | null) => void;
  preview: ScenePreview;
  replayToken: number;
  selectedMode: CreationMode;
  selectedObjectId: string | null;
}

export function ScenePanel({
  activeTrackId,
  committedObjects,
  followCamera,
  onSelectObject,
  preview,
  replayToken,
  selectedMode,
  selectedObjectId,
}: ScenePanelProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelectObject);
  const sceneRef = useRef<{
    dispose: () => void;
    replayTrack: (trackId: string | null) => void;
    resize: () => void;
    setActiveTrack: (trackId: string | null) => void;
    setFollowCamera: (enabled: boolean) => void;
    setPreview: (previewState: ScenePreview) => void;
    setSelectedObject: (objectId: string | null) => void;
    syncObjects: (objects: SceneObject[]) => void;
  } | null>(null);
  const [sceneStatus, setSceneStatus] = useState("Loading 3D scene...");

  useEffect(() => {
    onSelectRef.current = onSelectObject;
  }, [onSelectObject]);

  useEffect(() => {
    let isMounted = true;
    let resizeObserver: ResizeObserver | null = null;

    async function loadScene() {
      if (!hostRef.current) {
        return;
      }

      const { AirCoasterScene } = await import("../lib/three/AirCoasterScene");

      if (!isMounted || !hostRef.current) {
        return;
      }

      const scene = new AirCoasterScene(hostRef.current, (objectId) => {
        onSelectRef.current(objectId);
      });
      resizeObserver = new ResizeObserver(() => {
        scene.resize();
      });
      resizeObserver.observe(hostRef.current);
      scene.syncObjects(committedObjects);
      scene.setPreview(preview);
      scene.setActiveTrack(activeTrackId);
      scene.setFollowCamera(followCamera);
      scene.setSelectedObject(selectedObjectId);

      if (replayToken > 0) {
        scene.replayTrack(activeTrackId);
      }

      sceneRef.current = scene;
      setSceneStatus("3D scene ready");
    }

    loadScene().catch(() => {
      setSceneStatus("3D scene failed to load");
    });

    return () => {
      isMounted = false;
      resizeObserver?.disconnect();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.syncObjects(committedObjects);
  }, [committedObjects]);

  useEffect(() => {
    sceneRef.current?.setPreview(preview);
  }, [preview]);

  useEffect(() => {
    sceneRef.current?.setActiveTrack(activeTrackId);
  }, [activeTrackId]);

  useEffect(() => {
    sceneRef.current?.setFollowCamera(followCamera);
  }, [followCamera]);

  useEffect(() => {
    sceneRef.current?.setSelectedObject(selectedObjectId);
  }, [selectedObjectId]);

  useEffect(() => {
    if (replayToken > 0) {
      sceneRef.current?.replayTrack(activeTrackId);
    }
  }, [activeTrackId, replayToken]);

  return (
    <section className="panel-shell scene-shell">
      <div className="panel-header">
        <div>
          <p className="eyebrow">Scene</p>
          <h2>Persistent 3D creations</h2>
        </div>
        <span className="status-pill">{sceneStatus}</span>
      </div>

      <div className="scene-stage">
        <div ref={hostRef} className="scene-host" />
        {committedObjects.length === 0 && !preview ? (
          <div className="scene-hint">
            {selectedMode === "view"
              ? "View mode is active. Switch to another mode to create or manipulate objects."
              : "Pinch in the webcam panel to draw, place shapes, or create a track."}
          </div>
        ) : null}
      </div>
    </section>
  );
}
