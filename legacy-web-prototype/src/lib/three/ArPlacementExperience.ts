import * as THREE from "three";
import type {
  ArHandInteractionState,
  ArEnvironmentBlendMode,
  ArInteractionTool,
  ArPlacedObject,
  ArPlacementPrimitive,
  ArPose,
  ArReferenceSpaceMode,
  ArRuntimeDebug,
  ArStrokeObject,
  FeatureSupport,
} from "../../types/spatial";

interface ArPlacementCallbacks {
  onAnchorsSupportChange: (value: FeatureSupport) => void;
  onCommitObjectPose: (objectId: string, pose: ArPose) => void;
  onCommitObjectSize: (objectId: string, size: number) => void;
  onFallbackMoveRequest: () => string | null;
  onFallbackPlaceRequest: () => string | null;
  onHandStateChange: (payload: {
    cursorVisible: boolean;
    interactionState: ArHandInteractionState;
    pinchActive: boolean;
    status: string;
    support: FeatureSupport;
  }) => void;
  onHitTestSupportChange: (value: FeatureSupport) => void;
  onReferenceSpaceResolved: (
    mode: ArReferenceSpaceMode,
    limitedTracking: boolean,
  ) => void;
  onRuntimeDebugChange: (debug: ArRuntimeDebug) => void;
  onReticlePoseChange: (pose: ArPose | null) => void;
  onSelectObjectRequest: (objectId: string | null) => void;
  onSessionEnded: () => void;
  onSessionStarted: (payload: {
    domOverlayActive: boolean;
    environmentBlendMode: ArEnvironmentBlendMode;
  }) => void;
}

function disposeMaterial(material: THREE.Material | THREE.Material[]) {
  if (Array.isArray(material)) {
    for (const item of material) {
      item.dispose();
    }
    return;
  }

  material.dispose();
}

function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    if (
      "geometry" in child &&
      child.geometry instanceof THREE.BufferGeometry &&
      child.geometry.userData.shared !== true
    ) {
      child.geometry.dispose();
    }

    if ("material" in child && child.material) {
      disposeMaterial(child.material as THREE.Material | THREE.Material[]);
    }
  });
}

function quaternionFromPose(pose: XRPose) {
  return {
    w: pose.transform.orientation.w,
    x: pose.transform.orientation.x,
    y: pose.transform.orientation.y,
    z: pose.transform.orientation.z,
  };
}

function positionFromPose(pose: XRPose) {
  return {
    x: pose.transform.position.x,
    y: pose.transform.position.y,
    z: pose.transform.position.z,
  };
}

async function requestReferenceSpaceWithFallback(session: XRSession) {
  const attempts: ArReferenceSpaceMode[] = ["local-floor", "local", "viewer"];
  const failures: string[] = [];

  for (const referenceSpaceMode of attempts) {
    try {
      const referenceSpace = await session.requestReferenceSpace(referenceSpaceMode);
      console.info(
        `[AirCoaster AR] Reference space succeeded: ${referenceSpaceMode}`,
      );
      return {
        failures,
        referenceSpace,
        referenceSpaceMode,
      };
    } catch (caughtError) {
      const message =
        caughtError instanceof Error ? caughtError.message : String(caughtError);
      console.warn(
        `[AirCoaster AR] Reference space failed: ${referenceSpaceMode}`,
        caughtError,
      );
      failures.push(`${referenceSpaceMode}: ${message}`);
    }
  }

  throw new Error(
    `No supported reference space was available. Tried ${attempts.join(", ")}. ${failures.join(" | ")}`,
  );
}

function setObjectPose(root: THREE.Object3D, object: ArPlacedObject) {
  root.position.set(
    object.pose.position.x,
    object.pose.position.y,
    object.pose.position.z,
  );
  root.quaternion.set(
    object.pose.quaternion.x,
    object.pose.quaternion.y,
    object.pose.quaternion.z,
    object.pose.quaternion.w,
  );
}

function setPlacedObjectTransform(
  root: THREE.Object3D,
  object: ArPlacedObject,
  sharedCylinderGeometry: THREE.CylinderGeometry,
) {
  setObjectPose(root, object);

  if (object.primitive === "cylinder") {
    const isCylinderMesh =
      root instanceof THREE.Mesh && root.geometry === sharedCylinderGeometry;

    if (isCylinderMesh) {
      root.scale.set(object.size * 0.85, object.size * 1.5, object.size * 0.85);
      return;
    }
  }

  root.scale.setScalar(object.size);
}

export class ArPlacementExperience {
  private anchorBindings = new Map<string, XRAnchor>();
  private anchorsSupported = false;
  private readonly callbacks: ArPlacementCallbacks;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly canvas: HTMLCanvasElement;
  private readonly gl:
    | WebGLRenderingContext
    | WebGL2RenderingContext;
  private readonly host: HTMLElement;
  private readonly handCursor: THREE.Mesh;
  private readonly primitiveRoots = new Map<string, THREE.Object3D>();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly reticle: THREE.Group;
  private readonly scene: THREE.Scene;
  private readonly sharedBoxGeometry = new THREE.BoxGeometry(1, 1, 1);
  private readonly sharedCylinderGeometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
  private readonly sharedSphereGeometry = new THREE.SphereGeometry(0.5, 24, 24);
  private readonly strokeRoots = new Map<string, THREE.Object3D>();
  private readonly tempQuaternion = new THREE.Quaternion();
  private readonly tempVector = new THREE.Vector3();
  private readonly tempVectorB = new THREE.Vector3();
  private readonly tempVectorC = new THREE.Vector3();

  private activeManipulationObjectId: string | null = null;
  private activeResizeBaseSize = 0;
  private activeResizeStartY = 0;
  private handCursorVisible = false;
  private handInputSupport: FeatureSupport = "unknown";
  private handPinchActive = false;
  private handPinchCandidateSince = 0;
  private handStateKey = "";
  private interactionTool: ArInteractionTool = "place";
  private hitTestSource: XRHitTestSource | null = null;
  private lastActionAt = 0;
  private lastHitTestResult: XRHitTestResult | null = null;
  private lastReticlePose: ArPose | null = null;
  private lastReticleVisible = false;
  private placementPreview: THREE.Object3D | null = null;
  private previewEnabled = true;
  private referenceSpace: XRReferenceSpace | null = null;
  private selectedObjectId: string | null = null;
  private selectedPrimitive: ArPlacementPrimitive = "sphere";
  private selectionHelper: THREE.BoxHelper | null = null;
  private session: XRSession | null = null;
  private smoothedReticlePosition = new THREE.Vector3();
  private smoothedReticleQuaternion = new THREE.Quaternion();
  private runtimeDebugFrameCount = 0;
  private targetObjectId: string | null = null;

  constructor(host: HTMLElement, callbacks: ArPlacementCallbacks) {
    this.host = host;
    this.callbacks = callbacks;
    this.scene = new THREE.Scene();
    this.scene.background = null;
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.01, 30);
    this.canvas = document.createElement("canvas");
    const gl =
      this.canvas.getContext("webgl2", {
        alpha: true,
        antialias: true,
        xrCompatible: true,
      }) ??
      this.canvas.getContext("webgl", {
        alpha: true,
        antialias: true,
        xrCompatible: true,
      });

    if (!gl) {
      throw new Error("WebGL is unavailable, so immersive AR cannot start.");
    }

    this.gl = gl;
    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      canvas: this.canvas,
      context: this.gl,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    this.renderer.xr.enabled = true;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(host.clientWidth || 1, host.clientHeight || 1, false);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setClearAlpha(0);
    this.renderer.autoClear = false;
    this.renderer.domElement.style.background = "transparent";
    this.renderer.domElement.style.position = "absolute";
    this.renderer.domElement.style.inset = "0";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.host.appendChild(this.renderer.domElement);

    const hemisphereLight = new THREE.HemisphereLight("#ffffff", "#223044", 1.15);
    const keyLight = new THREE.DirectionalLight("#ffffff", 1.4);
    keyLight.position.set(2, 5, 2);
    this.scene.add(hemisphereLight, keyLight);

    this.reticle = this.createReticle();
    this.reticle.visible = false;
    this.scene.add(this.reticle);
    this.handCursor = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 18, 18),
      new THREE.MeshBasicMaterial({
        color: "#ffd86e",
        opacity: 0.94,
        transparent: true,
      }),
    );
    this.handCursor.visible = false;
    this.scene.add(this.handCursor);
    this.sharedBoxGeometry.userData.shared = true;
    this.sharedCylinderGeometry.userData.shared = true;
    this.sharedSphereGeometry.userData.shared = true;
    this.setPlacementPrimitive(this.selectedPrimitive);
    this.renderer.setAnimationLoop(this.render);
    this.emitRuntimeDebug();
  }

  private emitRuntimeDebug() {
    const canvasStyle = window.getComputedStyle(this.renderer.domElement);
    const hostStyle = window.getComputedStyle(this.host);
    const bodyStyle = window.getComputedStyle(document.body);
    const rootStyle = window.getComputedStyle(document.documentElement);
    const xrManager = this.renderer.xr as unknown as {
      getBaseLayer?: () => XRWebGLLayer | null | undefined;
      isPresenting?: boolean;
    };

    const debug: ArRuntimeDebug = {
      anchorsActive: this.anchorBindings.size,
      baseLayerActive:
        Boolean(xrManager.getBaseLayer?.()) ||
        Boolean(this.session?.renderState?.baseLayer),
      bodyBackground: bodyStyle.backgroundColor,
      canvasBackground: canvasStyle.backgroundColor,
      canvasDisplay: canvasStyle.display,
      canvasOpacity: canvasStyle.opacity,
      canvasVisibility: canvasStyle.visibility,
      clearAlpha: this.renderer.getClearAlpha(),
      domCanvasHidden:
        canvasStyle.opacity === "0" ||
        canvasStyle.visibility === "hidden" ||
        canvasStyle.display === "none",
      domOverlayActive: Boolean(this.session?.domOverlayState),
      environmentBlendMode: this.getEnvironmentBlendMode(this.session),
      hostBackground: hostStyle.backgroundColor,
      hostOpacity: hostStyle.opacity,
      rendererPresenting:
        xrManager.isPresenting ??
        (this.renderer.xr as unknown as { isPresenting?: boolean }).isPresenting ??
        false,
      rootBackground: rootStyle.backgroundColor,
      sceneBackgroundNull: this.scene.background === null,
      sessionActive: this.session !== null,
    };

    this.callbacks.onRuntimeDebugChange(debug);
  }

  private setDomCanvasPresentationHidden(hidden: boolean) {
    this.renderer.domElement.style.opacity = hidden ? "0" : "1";
    this.renderer.domElement.style.visibility = hidden ? "hidden" : "visible";
    this.renderer.domElement.style.pointerEvents = "none";
    this.host.style.opacity = hidden ? "0" : "1";
    this.host.style.background = "transparent";
  }

  private dispatchHandState(payload: {
    cursorVisible: boolean;
    interactionState: ArHandInteractionState;
    pinchActive: boolean;
    status: string;
    support: FeatureSupport;
  }) {
    const nextKey = JSON.stringify(payload);

    if (nextKey === this.handStateKey) {
      return;
    }

    this.handStateKey = nextKey;
    this.callbacks.onHandStateChange(payload);
  }

  private getObjectRoot(objectId: string) {
    return (
      this.primitiveRoots.get(objectId) ??
      this.strokeRoots.get(objectId) ??
      null
    );
  }

  private buildPoseFromObject(root: THREE.Object3D): ArPose {
    return {
      position: {
        x: root.position.x,
        y: root.position.y,
        z: root.position.z,
      },
      quaternion: {
        w: root.quaternion.w,
        x: root.quaternion.x,
        y: root.quaternion.y,
        z: root.quaternion.z,
      },
    };
  }

  private findNearestObjectToPoint(point: THREE.Vector3) {
    let closestId: string | null = null;
    let closestDistance = Number.POSITIVE_INFINITY;

    for (const [id, root] of this.primitiveRoots.entries()) {
      const distance = root.position.distanceTo(point);
      const radius =
        root instanceof THREE.Mesh ? Math.max(root.scale.length() * 0.18, 0.12) : 0.14;

      if (distance <= radius && distance < closestDistance) {
        closestId = id;
        closestDistance = distance;
      }
    }

    for (const [id, root] of this.strokeRoots.entries()) {
      const distance = root.position.distanceTo(point);

      if (distance <= 0.18 && distance < closestDistance) {
        closestId = id;
        closestDistance = distance;
      }
    }

    return closestId;
  }

  private selectNearestObjectToReticle() {
    if (!this.reticle.visible) {
      return null;
    }

    const targetId = this.findNearestObjectToPoint(this.reticle.position);

    if (targetId) {
      this.callbacks.onSelectObjectRequest(targetId);
    }

    return targetId;
  }

  private clearAnchorBinding(objectId: string) {
    const anchor = this.anchorBindings.get(objectId);

    if (anchor) {
      anchor.delete();
      this.anchorBindings.delete(objectId);
      this.emitRuntimeDebug();
    }
  }

  private bindAnchorToCurrentHit(objectId: string) {
    if (!this.anchorsSupported || !this.lastHitTestResult?.createAnchor) {
      return;
    }

    this.lastHitTestResult
      .createAnchor()
      ?.then((anchor) => {
        this.clearAnchorBinding(objectId);
        this.anchorBindings.set(objectId, anchor);
        this.emitRuntimeDebug();
      })
      .catch((caughtError) => {
        console.warn("[AirCoaster AR] Failed to create anchor.", caughtError);
      });
  }

  private syncAnchors(frame?: XRFrame) {
    if (!frame || !this.referenceSpace || this.anchorBindings.size === 0) {
      return;
    }

    for (const [objectId, anchor] of this.anchorBindings.entries()) {
      const root = this.getObjectRoot(objectId);

      if (!root) {
        continue;
      }

      const pose = frame.getPose(anchor.anchorSpace, this.referenceSpace);

      if (!pose) {
        continue;
      }

      root.position.set(
        pose.transform.position.x,
        pose.transform.position.y,
        pose.transform.position.z,
      );
      root.quaternion.set(
        pose.transform.orientation.x,
        pose.transform.orientation.y,
        pose.transform.orientation.z,
        pose.transform.orientation.w,
      );
    }
  }

  private createReticle() {
    const group = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.07, 0.09, 32),
      new THREE.MeshBasicMaterial({
        color: "#63f4ff",
        opacity: 0.95,
        side: THREE.DoubleSide,
        transparent: true,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    group.add(ring);

    const dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.012, 24),
      new THREE.MeshBasicMaterial({
        color: "#f7f4dd",
        side: THREE.DoubleSide,
      }),
    );
    dot.rotation.x = -Math.PI / 2;
    dot.position.y = 0.001;
    group.add(dot);

    return group;
  }

  private createAnchorObject(color: string) {
    const group = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.08, 0.012, 10, 28),
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.22,
        metalness: 0.12,
        roughness: 0.35,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    group.add(ring);

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.015, 0.16, 12),
      new THREE.MeshStandardMaterial({
        color: "#f6f6ff",
        metalness: 0.18,
        roughness: 0.3,
      }),
    );
    pole.position.y = 0.08;
    group.add(pole);

    return group;
  }

  private createPrimitiveMesh(primitive: ArPlacementPrimitive, color: string) {
    if (primitive === "anchor") {
      return this.createAnchorObject(color);
    }

    const geometry =
      primitive === "box"
        ? this.sharedBoxGeometry
        : primitive === "cylinder"
          ? this.sharedCylinderGeometry
          : this.sharedSphereGeometry;
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.16,
        metalness: 0.12,
        roughness: 0.34,
      }),
    );
    return mesh;
  }

  private buildPlacedObject(object: ArPlacedObject) {
    const root = this.createPrimitiveMesh(object.primitive, object.color);
    setPlacedObjectTransform(root, object, this.sharedCylinderGeometry);
    return root;
  }

  private buildStrokeObject(stroke: ArStrokeObject) {
    const root = new THREE.Group();
    root.position.set(
      stroke.transform.position.x,
      stroke.transform.position.y,
      stroke.transform.position.z,
    );

    const points = stroke.points.map(
      (point) => new THREE.Vector3(point.x, point.y, point.z),
    );
    const curve = new THREE.CatmullRomCurve3(points, false, "catmullrom", 0.22);
    const geometry = new THREE.TubeGeometry(
      curve,
      Math.max((points.length - 1) * 10, 28),
      stroke.radius,
      12,
      false,
    );
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color: stroke.color,
        emissive: stroke.color,
        emissiveIntensity: 0.18,
        metalness: 0.06,
        roughness: 0.4,
        transparent: true,
        opacity: 0.94,
      }),
    );
    root.add(mesh);
    return root;
  }

  private getEnvironmentBlendMode(session: XRSession | null) {
    if (!session) {
      return "unknown" satisfies ArEnvironmentBlendMode;
    }

    const xrManager = this.renderer.xr as unknown as {
      getEnvironmentBlendMode?: () => ArEnvironmentBlendMode | undefined;
    };

    return (
      xrManager.getEnvironmentBlendMode?.() ??
      session.environmentBlendMode ??
      "unknown"
    );
  }

  private getSelectedRoot() {
    if (!this.selectedObjectId) {
      return null;
    }

    return (
      this.primitiveRoots.get(this.selectedObjectId) ??
      this.strokeRoots.get(this.selectedObjectId) ??
      null
    );
  }

  private updateSelectionHelper() {
    if (this.selectionHelper) {
      this.scene.remove(this.selectionHelper);
      this.selectionHelper.geometry.dispose();
      disposeMaterial(this.selectionHelper.material);
      this.selectionHelper = null;
    }

    const root = this.getSelectedRoot();

    if (!root) {
      return;
    }

    const helper = new THREE.BoxHelper(root, 0x8df4ff);
    helper.material.transparent = true;
    helper.material.opacity = 0.85;
    this.selectionHelper = helper;
    this.scene.add(helper);
  }

  private refreshPlacementPreview() {
    if (this.placementPreview) {
      this.scene.remove(this.placementPreview);
      disposeObject(this.placementPreview);
      this.placementPreview = null;
    }

    const preview =
      this.selectedPrimitive === "anchor"
        ? this.createAnchorObject("#63f4ff")
        : this.createPrimitiveMesh(this.selectedPrimitive, "#63f4ff");

    preview.visible = false;
    preview.traverse((child) => {
      if ("material" in child && child.material) {
        const material = child.material as THREE.MeshStandardMaterial;
        material.transparent = true;
        material.opacity = 0.35;
      }
    });

    if (this.selectedPrimitive === "cylinder") {
      preview.scale.set(0.12, 0.2, 0.12);
    } else if (this.selectedPrimitive !== "anchor") {
      preview.scale.setScalar(0.12);
    }

    this.placementPreview = preview;
    this.scene.add(preview);
  }

  private async setupHitTests(session: XRSession) {
    const viewerSpace = await session.requestReferenceSpace("viewer");
    const requestHitTestSource = session.requestHitTestSource;

    if (!requestHitTestSource) {
      throw new Error("Hit test source creation is unavailable.");
    }

    const hitTestSource = await requestHitTestSource.call(session, {
      space: viewerSpace,
    });

    if (!hitTestSource) {
      throw new Error("Hit test source creation is unavailable.");
    }

    this.hitTestSource = hitTestSource;
  }

  async startSession(overlayRoot?: HTMLElement) {
    if (!navigator.xr) {
      throw new Error("WebXR is unavailable in this browser.");
    }

    if (!window.isSecureContext) {
      throw new Error("Real AR requires a secure context (HTTPS or localhost).");
    }

    let session: XRSession;

    try {
      const optionalFeatures = overlayRoot
        ? ["dom-overlay", "local-floor", "anchors", "hand-tracking"]
        : ["local-floor", "anchors", "hand-tracking"];
      session = await navigator.xr.requestSession("immersive-ar", {
        domOverlay: overlayRoot ? { root: overlayRoot } : undefined,
        optionalFeatures,
        requiredFeatures: ["hit-test"],
      });
    } catch (caughtError) {
      if (
        caughtError instanceof DOMException &&
        (caughtError.name === "NotAllowedError" ||
          caughtError.name === "SecurityError")
      ) {
        throw new Error(
          "The browser blocked AR access. Allow the permission prompt and try again.",
        );
      }

      if (
        caughtError instanceof DOMException &&
        caughtError.name === "NotSupportedError"
      ) {
        throw new Error(
          "This browser reported immersive AR support, but it could not actually start an AR session.",
        );
      }

      throw new Error(
        caughtError instanceof Error
          ? `AR session failed to start: ${caughtError.message}`
          : "AR session failed to start.",
      );
    }

    this.session = session;
    this.session.addEventListener("end", this.handleSessionEnd);
    this.session.addEventListener("select", this.handleSessionSelect);

    try {
      const resolvedReferenceSpace = await requestReferenceSpaceWithFallback(
        session,
      );

      this.referenceSpace = resolvedReferenceSpace.referenceSpace;
      this.callbacks.onReferenceSpaceResolved(
        resolvedReferenceSpace.referenceSpaceMode,
        resolvedReferenceSpace.referenceSpaceMode !== "local-floor",
      );

      await this.setupHitTests(session);
      this.callbacks.onHitTestSupportChange("supported");
    } catch (caughtError) {
      this.callbacks.onHitTestSupportChange("unsupported");
      await session.end();
      throw new Error(
        caughtError instanceof Error
          ? caughtError.message
          : "Real AR started, but hit testing is unavailable on this device.",
      );
    }

    try {
      if ("makeXRCompatible" in this.gl) {
        await this.gl.makeXRCompatible();
      }

      const xrManager = this.renderer.xr as unknown as {
        getBaseLayer?: () => XRWebGLLayer | null | undefined;
        isPresenting?: boolean;
        setReferenceSpace?: (referenceSpace: XRReferenceSpace) => void;
      };

      if (this.referenceSpace && typeof xrManager.setReferenceSpace === "function") {
        xrManager.setReferenceSpace(this.referenceSpace);
      }

      await this.renderer.xr.setSession(session);

      const baseLayerActive =
        Boolean(xrManager.getBaseLayer?.()) ||
        Boolean(session.renderState?.baseLayer);
      const rendererPresenting = xrManager.isPresenting === true;

      if (!rendererPresenting || !baseLayerActive) {
        console.error("[AirCoaster AR] XR failed to present", {
          baseLayerActive,
          rendererPresenting,
          session,
        });
        await session.end();
        throw new Error(
          "Failed to enter immersive AR. The XR session started, but the renderer never began XR presentation.",
        );
      }
    } catch (caughtError) {
      await session.end();
      throw new Error(
        caughtError instanceof Error
          ? `The AR session started, but the renderer could not attach to it: ${caughtError.message}`
          : "The AR session started, but the renderer could not attach to it.",
      );
    }

    const environmentBlendMode = this.getEnvironmentBlendMode(session);
    const enabledFeatures = session.enabledFeatures ?? [];
    this.anchorsSupported = enabledFeatures.includes("anchors");
    this.handInputSupport = enabledFeatures.includes("hand-tracking")
      ? "session_required"
      : "unsupported";
    this.callbacks.onAnchorsSupportChange(
      this.anchorsSupported ? "session_required" : "unsupported",
    );
    this.dispatchHandState({
      cursorVisible: false,
      interactionState: "fallback",
      pinchActive: false,
      status: enabledFeatures.includes("hand-tracking")
        ? "Native XR hand input is enabled. Raise your XR-tracked hand to interact."
        : "Native XR hand input is unavailable on this device/browser. Touch remains the fallback interaction.",
      support: this.handInputSupport,
    });

    if (environmentBlendMode === "opaque") {
      await session.end();
      throw new Error(
        "This browser/device started immersive-ar without real camera passthrough (environmentBlendMode='opaque'). Real-world AR view is unavailable here.",
      );
    }

    this.setDomCanvasPresentationHidden(true);
    this.emitRuntimeDebug();

    this.callbacks.onSessionStarted({
      domOverlayActive: Boolean(session.domOverlayState),
      environmentBlendMode,
    });
  }

  async endSession() {
    if (!this.session) {
      return;
    }

    await this.session.end();
  }

  private readonly handleSessionEnd = () => {
    this.hitTestSource?.cancel();
    this.hitTestSource = null;
    this.referenceSpace = null;
    this.session?.removeEventListener("end", this.handleSessionEnd);
    this.session?.removeEventListener("select", this.handleSessionSelect);
    this.session = null;
    this.runtimeDebugFrameCount = 0;
    this.activeManipulationObjectId = null;
    this.activeResizeBaseSize = 0;
    this.activeResizeStartY = 0;
    this.targetObjectId = null;
    this.handPinchActive = false;
    this.handPinchCandidateSince = 0;
    this.setDomCanvasPresentationHidden(false);
    this.handCursor.visible = false;
    this.reticle.visible = false;
    this.lastReticleVisible = false;
    this.lastReticlePose = null;

    if (this.placementPreview) {
      this.placementPreview.visible = false;
    }

    this.callbacks.onReticlePoseChange(null);
    this.callbacks.onAnchorsSupportChange("unknown");
    this.dispatchHandState({
      cursorVisible: false,
      interactionState: "idle",
      pinchActive: false,
      status: "XR hand input inactive.",
      support: "unknown",
    });
    this.emitRuntimeDebug();
    this.callbacks.onSessionEnded();
  };

  private readonly handleSessionSelect = () => {
    if (this.interactionTool === "move") {
      if (!this.selectedObjectId) {
        const selectedId = this.selectNearestObjectToReticle();

        if (selectedId) {
          return;
        }
      }

      const movedObjectId = this.callbacks.onFallbackMoveRequest();

      if (movedObjectId) {
        this.bindAnchorToCurrentHit(movedObjectId);
      }
      return;
    }

    if (this.interactionTool === "resize") {
      if (!this.selectedObjectId) {
        this.selectNearestObjectToReticle();
      }
      return;
    }

    if (this.interactionTool !== "place" || !this.reticle.visible) {
      return;
    }

    const placedObjectId = this.callbacks.onFallbackPlaceRequest();

    if (placedObjectId) {
      this.bindAnchorToCurrentHit(placedObjectId);
    }
  };

  private updateReticle(frame?: XRFrame) {
    if (!frame || !this.referenceSpace || !this.hitTestSource) {
      if (this.lastReticleVisible) {
        this.reticle.visible = false;
        this.lastReticleVisible = false;
        this.lastReticlePose = null;
        this.callbacks.onReticlePoseChange(null);
      }
      return;
    }

    const hitTestResults = frame.getHitTestResults(this.hitTestSource);

    if (hitTestResults.length === 0) {
      this.lastHitTestResult = null;
      if (this.lastReticleVisible) {
        this.reticle.visible = false;
        this.lastReticleVisible = false;
        this.lastReticlePose = null;
        this.callbacks.onReticlePoseChange(null);
      }
      return;
    }

    this.lastHitTestResult = hitTestResults[0];
    const hitPose = this.lastHitTestResult.getPose(this.referenceSpace);

    if (!hitPose) {
      return;
    }

    if (
      this.anchorsSupported &&
      typeof this.lastHitTestResult.createAnchor === "function"
    ) {
      this.callbacks.onAnchorsSupportChange("supported");
    }

    const rawPosition = positionFromPose(hitPose);
    const rawQuaternion = quaternionFromPose(hitPose);

    if (!this.lastReticleVisible) {
      this.smoothedReticlePosition.set(
        rawPosition.x,
        rawPosition.y,
        rawPosition.z,
      );
      this.smoothedReticleQuaternion.set(
        rawQuaternion.x,
        rawQuaternion.y,
        rawQuaternion.z,
        rawQuaternion.w,
      );
    } else {
      this.smoothedReticlePosition.lerp(
        this.tempVector.set(rawPosition.x, rawPosition.y, rawPosition.z),
        0.28,
      );
      this.smoothedReticleQuaternion.slerp(
        this.tempQuaternion.set(
          rawQuaternion.x,
          rawQuaternion.y,
          rawQuaternion.z,
          rawQuaternion.w,
        ),
        0.24,
      );
    }

    this.lastReticlePose = {
      position: {
        x: this.smoothedReticlePosition.x,
        y: this.smoothedReticlePosition.y,
        z: this.smoothedReticlePosition.z,
      },
      quaternion: {
        x: this.smoothedReticleQuaternion.x,
        y: this.smoothedReticleQuaternion.y,
        z: this.smoothedReticleQuaternion.z,
        w: this.smoothedReticleQuaternion.w,
      },
    };
    this.reticle.visible = true;
    this.reticle.position.copy(this.smoothedReticlePosition);
    this.reticle.quaternion.set(
      this.smoothedReticleQuaternion.x,
      this.smoothedReticleQuaternion.y,
      this.smoothedReticleQuaternion.z,
      this.smoothedReticleQuaternion.w,
    );
    this.lastReticleVisible = true;
    this.callbacks.onReticlePoseChange(this.lastReticlePose);

    if (this.placementPreview) {
      this.placementPreview.visible = this.previewEnabled;
      this.placementPreview.position.copy(this.reticle.position);
      this.placementPreview.quaternion.copy(this.reticle.quaternion);
    }
  }

  private processHandInput(frame?: XRFrame, time = performance.now()) {
    if (!this.session || !frame || !this.referenceSpace) {
      this.handCursor.visible = false;
      return;
    }

    const handSource =
      Array.from(this.session.inputSources ?? []).find(
        (inputSource: XRInputSource) => inputSource.hand,
      ) ?? null;

    if (!handSource?.hand || !frame.getJointPose) {
      this.handCursor.visible = false;
      this.handCursorVisible = false;
      this.targetObjectId = null;
      this.activeManipulationObjectId = null;
      this.dispatchHandState({
        cursorVisible: false,
        interactionState: "fallback",
        pinchActive: false,
        status:
          this.handInputSupport === "session_required"
            ? "Native XR hand input is enabled, but no tracked hand is active."
            : "Native XR hand input is unavailable on this device/browser. Touch remains the fallback interaction.",
        support: this.handInputSupport,
      });
      return;
    }

    const indexJoint = handSource.hand.get("index-finger-tip");
    const thumbJoint = handSource.hand.get("thumb-tip");

    if (!indexJoint || !thumbJoint) {
      return;
    }

    const indexPose = frame.getJointPose(indexJoint, this.referenceSpace);
    const thumbPose = frame.getJointPose(thumbJoint, this.referenceSpace);

    if (!indexPose || !thumbPose) {
      this.handCursor.visible = false;
      this.handCursorVisible = false;
      this.activeManipulationObjectId = null;
      return;
    }

    this.handInputSupport = "supported";

    const indexPosition = this.tempVector.set(
      indexPose.transform.position.x,
      indexPose.transform.position.y,
      indexPose.transform.position.z,
    );
    const thumbPosition = this.tempVectorB.set(
      thumbPose.transform.position.x,
      thumbPose.transform.position.y,
      thumbPose.transform.position.z,
    );
    const cursorPosition = this.tempVectorC
      .copy(indexPosition)
      .add(thumbPosition)
      .multiplyScalar(0.5);

    if (!this.handCursorVisible) {
      this.handCursor.position.copy(cursorPosition);
    } else {
      this.handCursor.position.lerp(cursorPosition, 0.38);
    }

    this.handCursor.visible = true;
    this.handCursorVisible = true;

    const pinchDistance = indexPosition.distanceTo(thumbPosition);
    const nextPinchActive =
      pinchDistance <= 0.026
        ? true
        : pinchDistance >= 0.038
          ? false
          : this.handPinchActive;

    if (nextPinchActive && !this.handPinchActive) {
      this.handPinchCandidateSince = time;
    }

    this.handPinchActive = nextPinchActive;
    this.targetObjectId = this.findNearestObjectToPoint(this.handCursor.position);

    const selectedRoot =
      (this.selectedObjectId && this.getObjectRoot(this.selectedObjectId)) || null;
    const activeRoot =
      (this.activeManipulationObjectId &&
        this.getObjectRoot(this.activeManipulationObjectId)) ||
      null;

    if (this.interactionTool === "place") {
      if (
        this.handPinchActive &&
        this.reticle.visible &&
        time - this.handPinchCandidateSince >= 140 &&
        time - this.lastActionAt >= 520
      ) {
        const placedObjectId = this.callbacks.onFallbackPlaceRequest();

        if (placedObjectId) {
          this.bindAnchorToCurrentHit(placedObjectId);
          this.lastActionAt = time;
          this.handPinchCandidateSince = time + 10_000;
        }
      }

      this.dispatchHandState({
        cursorVisible: true,
        interactionState: this.handPinchActive ? "placing" : "targeting",
        pinchActive: this.handPinchActive,
        status: this.reticle.visible
          ? "XR hand tracked. Pinch to place at the reticle."
          : "XR hand tracked. Move the phone slowly to detect a surface before placing.",
        support: "supported",
      });
      return;
    }

    if (this.interactionTool === "move") {
      if (
        !this.activeManipulationObjectId &&
        this.handPinchActive &&
        time - this.handPinchCandidateSince >= 120
      ) {
        const objectId = this.selectedObjectId ?? this.targetObjectId;

        if (objectId) {
          this.activeManipulationObjectId = objectId;
          this.clearAnchorBinding(objectId);
          this.callbacks.onSelectObjectRequest(objectId);
        }
      }

      if (this.activeManipulationObjectId && activeRoot) {
        activeRoot.position.lerp(this.handCursor.position, 0.42);
      }

      if (!this.handPinchActive && this.activeManipulationObjectId && activeRoot) {
        this.callbacks.onCommitObjectPose(
          this.activeManipulationObjectId,
          this.buildPoseFromObject(activeRoot),
        );
        this.activeManipulationObjectId = null;
      }

      this.dispatchHandState({
        cursorVisible: true,
        interactionState: this.activeManipulationObjectId
          ? "moving"
          : this.targetObjectId || selectedRoot
            ? "targeting"
            : "selected",
        pinchActive: this.handPinchActive,
        status: this.activeManipulationObjectId
          ? "Moving the selected object with XR hand input."
          : this.targetObjectId || selectedRoot
            ? "XR hand tracked. Pinch near an object to move it."
            : "XR hand tracked. Select an object or hover closer to one to move it.",
        support: "supported",
      });
      return;
    }

    if (this.interactionTool === "resize") {
      const primitiveRoot =
        (this.selectedObjectId && this.primitiveRoots.get(this.selectedObjectId)) ||
        (this.targetObjectId && this.primitiveRoots.get(this.targetObjectId)) ||
        null;
      const resizeObjectId =
        this.selectedObjectId ??
        (primitiveRoot && this.targetObjectId ? this.targetObjectId : null);

      if (
        !this.activeManipulationObjectId &&
        this.handPinchActive &&
        primitiveRoot &&
        resizeObjectId &&
        time - this.handPinchCandidateSince >= 120
      ) {
        this.activeManipulationObjectId = resizeObjectId;
        this.activeResizeBaseSize = primitiveRoot.scale.x;
        this.activeResizeStartY = this.handCursor.position.y;
        this.callbacks.onSelectObjectRequest(resizeObjectId);
      }

      if (this.activeManipulationObjectId) {
        const root = this.getObjectRoot(this.activeManipulationObjectId);

        if (root) {
          const delta = (this.handCursor.position.y - this.activeResizeStartY) * 1.8;
          const nextSize = THREE.MathUtils.clamp(
            this.activeResizeBaseSize + delta,
            0.08,
            1.9,
          );

          if (root instanceof THREE.Mesh && root.geometry === this.sharedCylinderGeometry) {
            root.scale.set(nextSize * 0.85, nextSize * 1.5, nextSize * 0.85);
          } else {
            root.scale.setScalar(nextSize);
          }

          if (!this.handPinchActive) {
            this.callbacks.onCommitObjectSize(this.activeManipulationObjectId, nextSize);
            this.activeManipulationObjectId = null;
          }
        }
      }

      this.dispatchHandState({
        cursorVisible: true,
        interactionState: this.activeManipulationObjectId ? "resizing" : "targeting",
        pinchActive: this.handPinchActive,
        status: this.activeManipulationObjectId
          ? "Resizing the selected primitive with XR hand input."
          : "XR hand tracked. Pinch near a primitive and move vertically to resize it.",
        support: "supported",
      });
    }
  }

  private readonly render = (_time?: number, frame?: XRFrame) => {
    const xrFrame = frame ?? this.renderer.xr.getFrame() ?? undefined;
    this.updateReticle(xrFrame);
    this.syncAnchors(xrFrame);
    this.processHandInput(xrFrame, _time ?? performance.now());

    if (this.session && this.runtimeDebugFrameCount < 2) {
      this.runtimeDebugFrameCount += 1;
      this.emitRuntimeDebug();
    }

    if (this.selectionHelper) {
      const root = this.getSelectedRoot();

      if (root) {
        this.selectionHelper.setFromObject(root);
      }
    }

    this.renderer.render(this.scene, this.camera);
  };

  resize() {
    const width = this.host.clientWidth || 1;
    const height = this.host.clientHeight || 1;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  syncObjects(objects: ArPlacedObject[]) {
    const nextIds = new Set(objects.map((object) => object.id));

    for (const [id, root] of this.primitiveRoots.entries()) {
      if (!nextIds.has(id)) {
        this.clearAnchorBinding(id);
        this.scene.remove(root);
        disposeObject(root);
        this.primitiveRoots.delete(id);
      }
    }

    for (const object of objects) {
      const existingRoot = this.primitiveRoots.get(object.id);

      if (!existingRoot) {
        const root = this.buildPlacedObject(object);
        this.primitiveRoots.set(object.id, root);
        this.scene.add(root);
        continue;
      }

      setPlacedObjectTransform(existingRoot, object, this.sharedCylinderGeometry);
    }

    if (
      this.selectedObjectId &&
      !objects.some((object) => object.id === this.selectedObjectId) &&
      !this.strokeRoots.has(this.selectedObjectId)
    ) {
      this.selectedObjectId = null;
    }

    this.updateSelectionHelper();
  }

  syncStrokeState(strokes: ArStrokeObject[]) {
    const nextIds = new Set(strokes.map((stroke) => stroke.id));

    for (const [id, root] of this.strokeRoots.entries()) {
      if (!nextIds.has(id)) {
        this.clearAnchorBinding(id);
        this.scene.remove(root);
        disposeObject(root);
        this.strokeRoots.delete(id);
      }
    }

    for (const stroke of strokes) {
      const existingRoot = this.strokeRoots.get(stroke.id);

      if (!existingRoot) {
        const root = this.buildStrokeObject(stroke);
        this.strokeRoots.set(stroke.id, root);
        this.scene.add(root);
        continue;
      }

      existingRoot.position.set(
        stroke.transform.position.x,
        stroke.transform.position.y,
        stroke.transform.position.z,
      );
    }

    if (
      this.selectedObjectId &&
      !strokes.some((stroke) => stroke.id === this.selectedObjectId) &&
      !this.primitiveRoots.has(this.selectedObjectId)
    ) {
      this.selectedObjectId = null;
    }

    this.updateSelectionHelper();
  }

  setPlacementPrimitive(primitive: ArPlacementPrimitive) {
    this.selectedPrimitive = primitive;
    this.refreshPlacementPreview();
  }

  setInteractionTool(tool: ArInteractionTool) {
    this.interactionTool = tool;
    this.activeManipulationObjectId = null;
    this.activeResizeBaseSize = 0;
    this.activeResizeStartY = 0;
    this.targetObjectId = null;
    this.handPinchActive = false;
    this.handPinchCandidateSince = 0;
  }

  setPreviewEnabled(enabled: boolean) {
    this.previewEnabled = enabled;

    if (this.placementPreview) {
      this.placementPreview.visible = enabled && this.lastReticleVisible;
    }
  }

  setSelectedObject(objectId: string | null) {
    this.selectedObjectId = objectId;
    this.updateSelectionHelper();
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.hitTestSource?.cancel();
    for (const anchor of this.anchorBindings.values()) {
      anchor.delete();
    }
    this.anchorBindings.clear();

    for (const root of this.primitiveRoots.values()) {
      this.scene.remove(root);
      disposeObject(root);
    }

    for (const root of this.strokeRoots.values()) {
      this.scene.remove(root);
      disposeObject(root);
    }

    this.primitiveRoots.clear();
    this.strokeRoots.clear();

    if (this.placementPreview) {
      this.scene.remove(this.placementPreview);
      disposeObject(this.placementPreview);
    }

    if (this.selectionHelper) {
      this.scene.remove(this.selectionHelper);
      this.selectionHelper.geometry.dispose();
      disposeMaterial(this.selectionHelper.material);
    }

    this.sharedBoxGeometry.dispose();
    this.sharedCylinderGeometry.dispose();
    this.sharedSphereGeometry.dispose();
    this.renderer.dispose();

    if (this.host.contains(this.renderer.domElement)) {
      this.host.removeChild(this.renderer.domElement);
    }
  }
}
