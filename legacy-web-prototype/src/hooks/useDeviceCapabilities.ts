import { useEffect, useState } from "react";
import type { DeviceCapabilities, DeviceType, LayoutMode, PointerInputKind } from "../types/spatial";

function detectDeviceType() {
  const userAgent = navigator.userAgent.toLowerCase();
  const touchPoints = navigator.maxTouchPoints ?? 0;
  const mobileMatch =
    /iphone|ipod|android.+mobile|windows phone|blackberry/.test(userAgent);
  const tabletMatch =
    /ipad|tablet|android(?!.*mobile)|kindle|silk/.test(userAgent);

  if (tabletMatch) {
    return "tablet" satisfies DeviceType;
  }

  if (mobileMatch || touchPoints > 1 && window.innerWidth < 900) {
    return "mobile" satisfies DeviceType;
  }

  return "desktop" satisfies DeviceType;
}

function detectPointerInput() {
  const touchInputAvailable =
    "ontouchstart" in window || (navigator.maxTouchPoints ?? 0) > 0;
  const coarsePointer =
    window.matchMedia?.("(pointer: coarse)").matches ?? false;

  if (touchInputAvailable && coarsePointer) {
    return "touch" satisfies PointerInputKind;
  }

  if (touchInputAvailable) {
    return "hybrid" satisfies PointerInputKind;
  }

  return "mouse" satisfies PointerInputKind;
}

function getLayoutMode(deviceType: DeviceType) {
  return deviceType === "desktop"
    ? ("desktop" satisfies LayoutMode)
    : ("mobile" satisfies LayoutMode);
}

function createInitialCapabilities(): DeviceCapabilities {
  const deviceType = typeof window === "undefined" ? "desktop" : detectDeviceType();
  const layoutMode = getLayoutMode(deviceType);
  const pointerInput =
    typeof window === "undefined" ? "mouse" : detectPointerInput();
  const touchInputAvailable = pointerInput !== "mouse";

  return {
    cameraApiAvailable: Boolean(navigator.mediaDevices?.getUserMedia),
    deviceType,
    hitTestSupport: "unknown",
    immersiveArSupported: false,
    isMobileLike: layoutMode === "mobile",
    layoutMode,
    pointerInput,
    recommendedSurface:
      layoutMode === "desktop" ? "desktop_studio" : "mobile_fallback",
    secureContext: window.isSecureContext,
    touchInputAvailable,
    webxrAvailable: "xr" in navigator,
  };
}

export function useDeviceCapabilities() {
  const [capabilities, setCapabilities] =
    useState<DeviceCapabilities>(createInitialCapabilities);

  useEffect(() => {
    let isMounted = true;

    async function detectCapabilities() {
      const baseCapabilities = createInitialCapabilities();

      if (!("xr" in navigator) || !window.isSecureContext) {
        if (!isMounted) {
          return;
        }

        setCapabilities({
          ...baseCapabilities,
          hitTestSupport: baseCapabilities.webxrAvailable
            ? "unsupported"
            : "unavailable",
          immersiveArSupported: false,
        });
        return;
      }

      try {
        const xrSystem = navigator.xr;

        if (!xrSystem) {
          throw new Error("WebXR is unavailable.");
        }

        const immersiveArSupported = await xrSystem.isSessionSupported(
          "immersive-ar",
        );

        if (!isMounted) {
          return;
        }

        setCapabilities({
          ...baseCapabilities,
          hitTestSupport: immersiveArSupported
            ? "session_required"
            : "unsupported",
          immersiveArSupported,
        });
      } catch {
        if (!isMounted) {
          return;
        }

        setCapabilities({
          ...baseCapabilities,
          hitTestSupport: "unsupported",
          immersiveArSupported: false,
        });
      }
    }

    detectCapabilities();

    const handleResize = () => {
      setCapabilities((previousCapabilities) => {
        const deviceType = detectDeviceType();
        const layoutMode = getLayoutMode(deviceType);
        const pointerInput = detectPointerInput();

        return {
          ...previousCapabilities,
          deviceType,
          isMobileLike: layoutMode === "mobile",
          layoutMode,
          pointerInput,
          recommendedSurface:
            layoutMode === "desktop" ? "desktop_studio" : "mobile_fallback",
          touchInputAvailable: pointerInput !== "mouse",
        };
      });
    };

    window.addEventListener("resize", handleResize);

    return () => {
      isMounted = false;
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  return capabilities;
}
