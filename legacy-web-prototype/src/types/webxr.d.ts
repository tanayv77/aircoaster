declare global {
  interface Navigator {
    xr?: XRSystem;
  }

  interface XRSystem {
    isSessionSupported(mode: XRSessionMode): Promise<boolean>;
    requestSession(mode: XRSessionMode, options?: XRSessionInit): Promise<XRSession>;
  }

  type XRSessionMode = "inline" | "immersive-vr" | "immersive-ar";
  type XRReferenceSpaceType =
    | "viewer"
    | "local"
    | "local-floor"
    | "bounded-floor"
    | "unbounded";
  type XRDOMOverlayType = "screen";

  interface XRSessionInit {
    domOverlay?: {
      root: Element;
    };
    optionalFeatures?: string[];
    requiredFeatures?: string[];
  }

  interface XRSession extends EventTarget {
    domOverlayState?: {
      type: XRDOMOverlayType;
    };
    enabledFeatures?: string[];
    environmentBlendMode?: "opaque" | "additive" | "alpha-blend";
    inputSources?: XRInputSource[];
    renderState?: {
      baseLayer?: XRWebGLLayer | null;
    };
    end(): Promise<void>;
    requestAnimationFrame(callback: XRFrameRequestCallback): number;
    requestHitTestSource(options: { space: XRSpace }): Promise<XRHitTestSource>;
    requestHitTestSourceForTransientInput?(
      options: XRTransientInputHitTestOptions,
    ): Promise<XRTransientInputHitTestSource>;
    requestReferenceSpace(type: XRReferenceSpaceType): Promise<XRReferenceSpace>;
  }

  interface XRSpace extends EventTarget {}

  interface XRReferenceSpace extends XRSpace {}

  interface XRFrame {
    createAnchor?(
      pose: XRRigidTransform,
      space: XRSpace,
    ): Promise<XRAnchor>;
    getHitTestResults(source: XRHitTestSource): XRHitTestResult[];
    getHitTestResultsForTransientInput?(
      source: XRTransientInputHitTestSource,
    ): XRTransientInputHitTestResult[];
    getJointPose(joint: XRJointSpace, baseSpace: XRSpace): XRJointPose | null;
    getPose(space: XRSpace, baseSpace: XRSpace): XRPose | null;
    getViewerPose(baseSpace: XRReferenceSpace): XRViewerPose | null;
    session: XRSession;
  }

  type XRFrameRequestCallback = (
    time: DOMHighResTimeStamp,
    frame: XRFrame,
  ) => void;

  interface XRPose {
    transform: XRRigidTransform;
  }

  interface XRJointPose extends XRPose {
    radius?: number;
  }

  interface XRViewerPose extends XRPose {
    views: XRView[];
  }

  interface XRRigidTransform {
    matrix: Float32Array;
    orientation: DOMPointReadOnly;
    position: DOMPointReadOnly;
  }

  interface XRView {
    camera?: XRCamera;
    projectionMatrix: Float32Array;
    transform: XRRigidTransform;
  }

  interface XRCamera {}

  interface XRWebGLLayer {}

  interface XRAnchor {
    anchorSpace: XRSpace;
    delete(): void;
  }

  interface XRHitTestSource {
    cancel(): void;
  }

  interface XRTransientInputHitTestOptions {
    profile: string;
  }

  interface XRTransientInputHitTestSource {
    cancel(): void;
  }

  interface XRHitTestResult {
    createAnchor?(): Promise<XRAnchor>;
    getPose(baseSpace: XRSpace): XRPose | null;
  }

  interface XRTransientInputHitTestResult {
    inputSource: XRInputSource;
    results: XRHitTestResult[];
  }

  interface XRInputSource {
    hand?: XRHand;
    handedness?: "none" | "left" | "right";
    profiles: string[];
    targetRayMode?: string;
  }

  type XRHandJoint =
    | "wrist"
    | "thumb-tip"
    | "index-finger-tip";

  interface XRJointSpace extends XRSpace {}

  interface XRHand {
    get(jointName: XRHandJoint): XRJointSpace | undefined;
  }
}

export {};
