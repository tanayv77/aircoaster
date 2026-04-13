import { useEffect } from "react";
import type { ScenePoint } from "../types/aircoaster";

interface UseStudioShortcutsOptions {
  enabled: boolean;
  hasSelectedObject: boolean;
  movementStep: number;
  onNudgeSelected: (delta: ScenePoint) => void;
}

export function useStudioShortcuts({
  enabled,
  hasSelectedObject,
  movementStep,
  onNudgeSelected,
}: UseStudioShortcutsOptions) {
  useEffect(() => {
    if (!enabled || !hasSelectedObject) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;

      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      let delta: ScenePoint | null = null;

      if (event.key === "ArrowLeft" || event.key.toLowerCase() === "a") {
        delta = { x: -movementStep, y: 0, z: 0 };
      } else if (event.key === "ArrowRight" || event.key.toLowerCase() === "d") {
        delta = { x: movementStep, y: 0, z: 0 };
      } else if (event.key === "ArrowUp" || event.key.toLowerCase() === "w") {
        delta = { x: 0, y: movementStep, z: 0 };
      } else if (
        event.key === "ArrowDown" ||
        event.key.toLowerCase() === "s"
      ) {
        delta = { x: 0, y: -movementStep, z: 0 };
      } else if (event.key.toLowerCase() === "q") {
        delta = { x: 0, y: 0, z: -movementStep };
      } else if (event.key.toLowerCase() === "e") {
        delta = { x: 0, y: 0, z: movementStep };
      }

      if (!delta) {
        return;
      }

      event.preventDefault();
      onNudgeSelected(delta);
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [enabled, hasSelectedObject, movementStep, onNudgeSelected]);
}
