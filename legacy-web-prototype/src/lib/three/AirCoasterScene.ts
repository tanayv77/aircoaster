import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TRACK_GROUND_Y } from "../constants";
import type {
  AnchorSceneObject,
  PrimitivePreview,
  PrimitiveSceneObject,
  SceneObject,
  ScenePoint,
  ScenePreview,
  StrokeSceneObject,
  TrackSceneObject,
} from "../../types/aircoaster";

type FrenetFrames = ReturnType<THREE.CatmullRomCurve3["computeFrenetFrames"]>;

interface TrackRuntime {
  cart: THREE.Group;
  curve: THREE.CatmullRomCurve3;
  frames: FrenetFrames;
  length: number;
  progress: number;
  speed: number;
}

interface SceneEntry {
  object: SceneObject;
  root: THREE.Object3D;
  trackRuntime?: TrackRuntime;
}

function toVector(point: ScenePoint) {
  return new THREE.Vector3(point.x, point.y, point.z);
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

export class AirCoasterScene {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly clock = new THREE.Clock();
  private readonly controls: OrbitControls;
  private readonly host: HTMLElement;
  private readonly objectEntries = new Map<string, SceneEntry>();
  private readonly onObjectPicked?: (objectId: string | null) => void;
  private readonly pointerDown = new THREE.Vector2();
  private readonly raycaster = new THREE.Raycaster();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly sharedBoxGeometry = new THREE.BoxGeometry(1, 1, 1);
  private readonly sharedCylinderGeometry = new THREE.CylinderGeometry(
    0.5,
    0.5,
    1,
    24,
  );
  private readonly sharedSphereGeometry = new THREE.SphereGeometry(0.5, 24, 24);

  private activeTrackId: string | null = null;
  private animationFrameId = 0;
  private followCamera = false;
  private previewObject: THREE.Object3D | null = null;
  private selectedObjectId: string | null = null;
  private selectionHelper: THREE.BoxHelper | null = null;

  constructor(host: HTMLElement, onObjectPicked?: (objectId: string | null) => void) {
    this.host = host;
    this.onObjectPicked = onObjectPicked;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#030814");
    this.scene.fog = new THREE.Fog("#030814", 16, 38);

    this.camera = new THREE.PerspectiveCamera(46, 1, 0.1, 120);
    this.camera.position.set(0, 5.8, 13.4);

    this.renderer = new THREE.WebGLRenderer({
      alpha: false,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.host.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxDistance = 26;
    this.controls.minDistance = 3.2;
    this.controls.target.set(0, 1.3, 0);

    this.addSceneChrome();
    this.resize();
    this.attachPointerPicking();
    this.animate();
    this.sharedBoxGeometry.userData.shared = true;
    this.sharedCylinderGeometry.userData.shared = true;
    this.sharedSphereGeometry.userData.shared = true;
  }

  private addSceneChrome() {
    const hemisphereLight = new THREE.HemisphereLight("#a8e8ff", "#03070f", 1.22);
    this.scene.add(hemisphereLight);

    const keyLight = new THREE.DirectionalLight("#fff0dc", 2.4);
    keyLight.position.set(8, 11, 6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 30;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight("#66d8ff", 1.05);
    fillLight.position.set(-8, 5, -7);
    this.scene.add(fillLight);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(22, 96),
      new THREE.MeshStandardMaterial({
        color: "#071322",
        metalness: 0.05,
        roughness: 0.94,
        side: THREE.DoubleSide,
      }),
    );
    floor.position.y = TRACK_GROUND_Y;
    floor.receiveShadow = true;
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    const grid = new THREE.GridHelper(34, 34, "#2e5672", "#10253a");
    grid.position.y = TRACK_GROUND_Y + 0.01;
    this.scene.add(grid);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(8.4, 0.05, 16, 160),
      new THREE.MeshBasicMaterial({
        color: "#15334d",
        opacity: 0.3,
        transparent: true,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = TRACK_GROUND_Y + 0.02;
    this.scene.add(ring);

    const starGeometry = new THREE.BufferGeometry();
    const starPositions: number[] = [];

    for (let index = 0; index < 260; index += 1) {
      starPositions.push(
        THREE.MathUtils.randFloatSpread(30),
        THREE.MathUtils.randFloat(1.2, 16),
        THREE.MathUtils.randFloatSpread(30),
      );
    }

    starGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(starPositions, 3),
    );

    const stars = new THREE.Points(
      starGeometry,
      new THREE.PointsMaterial({
        color: "#6de5ff",
        opacity: 0.42,
        size: 0.08,
        transparent: true,
      }),
    );
    this.scene.add(stars);
  }

  private attachPointerPicking() {
    const element = this.renderer.domElement;

    element.addEventListener("pointerdown", this.handlePointerDown);
    element.addEventListener("pointerup", this.handlePointerUp);
  }

  private readonly handlePointerDown = (event: PointerEvent) => {
    this.pointerDown.set(event.clientX, event.clientY);
  };

  private readonly handlePointerUp = (event: PointerEvent) => {
    if (!this.onObjectPicked) {
      return;
    }

    const dragDistance = Math.hypot(
      event.clientX - this.pointerDown.x,
      event.clientY - this.pointerDown.y,
    );

    if (dragDistance > 6) {
      return;
    }

    const rect = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );

    this.raycaster.setFromCamera(pointer, this.camera);
    const intersections = this.raycaster.intersectObjects(this.scene.children, true);

    for (const hit of intersections) {
      const objectId =
        typeof hit.object.userData.objectId === "string"
          ? (hit.object.userData.objectId as string)
          : null;

      if (objectId) {
        this.onObjectPicked(objectId);
        return;
      }
    }

    this.onObjectPicked(null);
  };

  private applyObjectTransform(root: THREE.Object3D, object: SceneObject) {
    root.position.set(
      object.transform.position.x,
      object.transform.position.y,
      object.transform.position.z,
    );
  }

  private markPickable(root: THREE.Object3D, objectId: string) {
    root.traverse((child) => {
      child.userData.objectId = objectId;
    });
  }

  private createCart(color: string) {
    const cart = new THREE.Group();

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.22, 0.72),
      new THREE.MeshStandardMaterial({
        color,
        metalness: 0.22,
        roughness: 0.24,
      }),
    );
    body.castShadow = true;
    body.position.y = 0.16;
    cart.add(body);

    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.18, 0.34),
      new THREE.MeshStandardMaterial({
        color: "#fff4ca",
        emissive: "#ffbb66",
        emissiveIntensity: 0.28,
        metalness: 0.08,
        roughness: 0.44,
      }),
    );
    cabin.castShadow = true;
    cabin.position.set(0, 0.35, 0);
    cart.add(cabin);

    const nose = new THREE.Mesh(
      new THREE.ConeGeometry(0.2, 0.26, 12),
      new THREE.MeshStandardMaterial({
        color: "#ffd86e",
        metalness: 0.12,
        roughness: 0.36,
      }),
    );
    nose.castShadow = true;
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 0.18, 0.42);
    cart.add(nose);

    return cart;
  }

  private buildStrokeObject(object: StrokeSceneObject): SceneEntry {
    const vectors = object.points.map(toVector);
    const curve = new THREE.CatmullRomCurve3(vectors, false, "centripetal");
    const geometry = new THREE.TubeGeometry(
      curve,
      Math.max(60, object.points.length * 8),
      object.radius,
      object.style === "ribbon" ? 6 : 12,
      false,
    );
    const material = new THREE.MeshStandardMaterial({
      color: object.color,
      emissive: object.color,
      emissiveIntensity: object.style === "ribbon" ? 0.24 : 0.44,
      metalness: 0.18,
      opacity: object.style === "ribbon" ? 0.88 : 1,
      roughness: 0.24,
      transparent: object.style === "ribbon",
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.applyObjectTransform(mesh, object);
    this.markPickable(mesh, object.id);

    return {
      object,
      root: mesh,
    };
  }

  private buildAnchorObject(object: AnchorSceneObject): SceneEntry {
    const geometry =
      object.markerShape === "sphere"
        ? this.sharedSphereGeometry
        : this.sharedBoxGeometry;
    const material = new THREE.MeshStandardMaterial({
      color: object.color,
      emissive: object.color,
      emissiveIntensity: 0.22,
      metalness: 0.16,
      roughness: 0.34,
    });
    const instancedMesh = new THREE.InstancedMesh(
      geometry,
      material,
      object.points.length,
    );
    const matrixHelper = new THREE.Object3D();

    object.points.forEach((point, index) => {
      matrixHelper.position.set(point.x, point.y, point.z);
      matrixHelper.scale.setScalar(object.size);
      matrixHelper.updateMatrix();
      instancedMesh.setMatrixAt(index, matrixHelper.matrix);
    });

    instancedMesh.castShadow = true;
    instancedMesh.receiveShadow = true;
    this.applyObjectTransform(instancedMesh, object);
    this.markPickable(instancedMesh, object.id);

    return {
      object,
      root: instancedMesh,
    };
  }

  private buildPrimitiveObject(object: PrimitiveSceneObject): SceneEntry {
    let geometry: THREE.BufferGeometry;

    if (object.primitive === "box") {
      geometry = this.sharedBoxGeometry;
    } else if (object.primitive === "cylinder") {
      geometry = this.sharedCylinderGeometry;
    } else {
      geometry = this.sharedSphereGeometry;
    }

    const material = new THREE.MeshStandardMaterial({
      color: object.color,
      emissive: object.color,
      emissiveIntensity: 0.2,
      metalness: 0.14,
      roughness: 0.32,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    if (object.primitive === "cylinder") {
      mesh.scale.set(object.size * 0.8, object.size * 1.3, object.size * 0.8);
    } else {
      mesh.scale.setScalar(object.size);
    }

    this.applyObjectTransform(mesh, object);
    this.markPickable(mesh, object.id);

    return {
      object,
      root: mesh,
    };
  }

  private buildTrackObject(object: TrackSceneObject): SceneEntry {
    const group = new THREE.Group();
    const vectors = object.points.map(toVector);
    const curve = new THREE.CatmullRomCurve3(vectors, false, "centripetal");
    const segmentCount = Math.max(180, object.points.length * 10);
    const frames = curve.computeFrenetFrames(segmentCount, false);
    const centerPoints = curve.getSpacedPoints(segmentCount);
    const railLift = 0.04;

    const leftRailPoints = centerPoints.map((point, index) =>
      point
        .clone()
        .add(frames.binormals[index].clone().multiplyScalar(object.railOffset))
        .add(frames.normals[index].clone().multiplyScalar(railLift)),
    );
    const rightRailPoints = centerPoints.map((point, index) =>
      point
        .clone()
        .add(frames.binormals[index].clone().multiplyScalar(-object.railOffset))
        .add(frames.normals[index].clone().multiplyScalar(railLift)),
    );

    const leftRail = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(leftRailPoints, false, "centripetal"),
        segmentCount,
        0.05,
        14,
        false,
      ),
      new THREE.MeshStandardMaterial({
        color: "#c7e6ff",
        emissive: object.color,
        emissiveIntensity: 0.45,
        metalness: 0.82,
        roughness: 0.24,
      }),
    );
    const rightRail = leftRail.clone();
    rightRail.geometry = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(rightRailPoints, false, "centripetal"),
      segmentCount,
      0.05,
      14,
      false,
    );
    rightRail.material = (
      leftRail.material as THREE.MeshStandardMaterial
    ).clone();

    leftRail.castShadow = true;
    rightRail.castShadow = true;
    group.add(leftRail, rightRail);

    const tieGeometry = new THREE.BoxGeometry(object.railOffset * 2.5, 0.05, 0.16);
    const tieMaterial = new THREE.MeshStandardMaterial({
      color: "#39445c",
      roughness: 0.82,
    });
    const supportGeometry = new THREE.CylinderGeometry(0.03, 0.05, 1, 8);
    const supportMaterial = new THREE.MeshStandardMaterial({
      color: "#263246",
      metalness: 0.1,
      roughness: 0.78,
    });

    for (let index = 0; index < centerPoints.length; index += 8) {
      const center = centerPoints[index];
      const tangent = frames.tangents[index].clone().normalize();
      const normal = frames.normals[index].clone().normalize();
      const binormal = frames.binormals[index].clone().normalize();

      const tie = new THREE.Mesh(tieGeometry, tieMaterial);
      tie.castShadow = true;
      tie.position.copy(center).add(normal.clone().multiplyScalar(-0.02));
      const basis = new THREE.Matrix4().makeBasis(binormal, normal, tangent);
      tie.quaternion.setFromRotationMatrix(basis);
      group.add(tie);

      if (index % 16 === 0) {
        const supportTop = center
          .clone()
          .add(normal.clone().multiplyScalar(-0.08));
        const supportBottom = new THREE.Vector3(
          supportTop.x,
          TRACK_GROUND_Y,
          supportTop.z,
        );
        const beam = new THREE.Mesh(supportGeometry, supportMaterial);
        const direction = supportTop.clone().sub(supportBottom);
        beam.castShadow = true;
        beam.position.copy(supportTop.clone().add(supportBottom).multiplyScalar(0.5));
        beam.scale.setY(direction.length());
        beam.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          direction.normalize(),
        );
        group.add(beam);
      }
    }

    const cart = this.createCart(object.color);
    cart.visible = false;
    group.add(cart);
    this.applyObjectTransform(group, object);
    this.markPickable(group, object.id);

    return {
      object,
      root: group,
      trackRuntime: {
        cart,
        curve,
        frames,
        length: Math.max(curve.getLength(), 0.001),
        progress: 0,
        speed: object.speed,
      },
    };
  }

  private buildSceneEntry(object: SceneObject): SceneEntry {
    if (object.kind === "anchors") {
      return this.buildAnchorObject(object);
    }

    if (object.kind === "primitive") {
      return this.buildPrimitiveObject(object);
    }

    if (object.kind === "track") {
      return this.buildTrackObject(object);
    }

    return this.buildStrokeObject(object);
  }

  private canUpdateInPlace(previousObject: SceneObject, nextObject: SceneObject) {
    if (
      previousObject.id !== nextObject.id ||
      previousObject.kind !== nextObject.kind ||
      previousObject.color !== nextObject.color
    ) {
      return false;
    }

    if (previousObject.kind === "primitive" && nextObject.kind === "primitive") {
      return (
        previousObject.primitive === nextObject.primitive &&
        previousObject.size === nextObject.size
      );
    }

    if (previousObject.kind === "anchors" && nextObject.kind === "anchors") {
      return (
        previousObject.points === nextObject.points &&
        previousObject.size === nextObject.size &&
        previousObject.markerShape === nextObject.markerShape
      );
    }

    if (previousObject.kind === "track" && nextObject.kind === "track") {
      return (
        previousObject.points === nextObject.points &&
        previousObject.railOffset === nextObject.railOffset
      );
    }

    if (previousObject.kind === "stroke" && nextObject.kind === "stroke") {
      return (
        previousObject.points === nextObject.points &&
        previousObject.radius === nextObject.radius &&
        previousObject.style === nextObject.style
      );
    }

    return false;
  }

  private updateEntryInPlace(entry: SceneEntry, object: SceneObject) {
    entry.object = object;
    this.applyObjectTransform(entry.root, object);

    if (entry.trackRuntime && object.kind === "track") {
      entry.trackRuntime.speed = object.speed;
    }
  }

  private removeEntry(entry: SceneEntry) {
    this.scene.remove(entry.root);
    disposeObject(entry.root);
  }

  private buildPreviewObject(preview: ScenePreview) {
    if (!preview) {
      return null;
    }

    if (preview.kind === "primitive") {
      return this.buildPreviewPrimitive(preview);
    }

    if (preview.points.length === 1) {
      const dot = new THREE.Mesh(
        this.sharedSphereGeometry,
        new THREE.MeshStandardMaterial({
          color: preview.color,
          emissive: preview.color,
          emissiveIntensity: 0.4,
          opacity: 0.8,
          transparent: true,
        }),
      );
      dot.scale.setScalar(0.18);
      dot.position.set(preview.points[0].x, preview.points[0].y, preview.points[0].z);
      return dot;
    }

    const curve = new THREE.CatmullRomCurve3(preview.points.map(toVector), false, "centripetal");
    const mesh = new THREE.Mesh(
      new THREE.TubeGeometry(
        curve,
        Math.max(32, preview.points.length * 6),
        0.045,
        10,
        false,
      ),
      new THREE.MeshStandardMaterial({
        color: preview.color,
        emissive: preview.color,
        emissiveIntensity: 0.55,
        opacity: 0.4,
        transparent: true,
      }),
    );
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  }

  private buildPreviewPrimitive(preview: PrimitivePreview) {
    let geometry: THREE.BufferGeometry;

    if (preview.primitive === "box") {
      geometry = this.sharedBoxGeometry;
    } else if (preview.primitive === "cylinder") {
      geometry = this.sharedCylinderGeometry;
    } else {
      geometry = this.sharedSphereGeometry;
    }

    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color: preview.color,
        emissive: preview.color,
        emissiveIntensity: 0.3,
        opacity: 0.35,
        transparent: true,
      }),
    );

    if (preview.primitive === "cylinder") {
      mesh.scale.set(preview.size * 0.8, preview.size * 1.3, preview.size * 0.8);
    } else {
      mesh.scale.setScalar(preview.size);
    }

    mesh.position.set(preview.position.x, preview.position.y, preview.position.z);
    return mesh;
  }

  private updateSelectionHelper() {
    if (this.selectionHelper) {
      this.scene.remove(this.selectionHelper);
      this.selectionHelper.geometry.dispose();
      disposeMaterial(this.selectionHelper.material);
      this.selectionHelper = null;
    }

    if (!this.selectedObjectId) {
      return;
    }

    const entry = this.objectEntries.get(this.selectedObjectId);

    if (!entry) {
      return;
    }

    const helper = new THREE.BoxHelper(entry.root, 0x8df4ff);
    helper.material.transparent = true;
    helper.material.opacity = 0.8;
    this.selectionHelper = helper;
    this.scene.add(helper);
  }

  private updateTrackRuntime(entry: SceneEntry, delta: number) {
    if (!entry.trackRuntime) {
      return false;
    }

    const runtime = entry.trackRuntime;
    runtime.progress += (delta * runtime.speed) / runtime.length;

    if (runtime.progress > 0.999) {
      runtime.progress = 0;
    }

    const point = runtime.curve.getPointAt(runtime.progress);
    const frameIndex = Math.min(
      runtime.frames.tangents.length - 1,
      Math.round(runtime.progress * (runtime.frames.tangents.length - 1)),
    );
    const tangent = runtime.frames.tangents[frameIndex].clone().normalize();
    const normal = runtime.frames.normals[frameIndex].clone().normalize();
    const binormal = runtime.frames.binormals[frameIndex].clone().normalize();
    const lift = normal.clone().multiplyScalar(0.18);
    const basis = new THREE.Matrix4().makeBasis(binormal, normal, tangent);

    runtime.cart.visible = true;
    runtime.cart.position.copy(point).add(lift);
    runtime.cart.quaternion.setFromRotationMatrix(basis);

    if (this.followCamera && entry.object.id === this.activeTrackId) {
      const cameraPosition = entry.root.localToWorld(
        point
          .clone()
          .add(normal.clone().multiplyScalar(0.3))
          .add(tangent.clone().multiplyScalar(-0.18)),
      );
      const lookTarget = entry.root.localToWorld(
        point
          .clone()
          .add(tangent.clone().multiplyScalar(1.4))
          .add(normal.clone().multiplyScalar(0.24)),
      );

      this.camera.position.lerp(cameraPosition, 0.22);
      this.camera.lookAt(lookTarget);
      return true;
    }

    return false;
  }

  private animate = () => {
    const delta = this.clock.getDelta();
    let cameraWasDrivenByTrack = false;

    for (const entry of this.objectEntries.values()) {
      if (entry.trackRuntime) {
        cameraWasDrivenByTrack =
          this.updateTrackRuntime(entry, delta) || cameraWasDrivenByTrack;
      }
    }

    if (this.selectionHelper && this.selectedObjectId) {
      const selectedEntry = this.objectEntries.get(this.selectedObjectId);
      if (selectedEntry) {
        this.selectionHelper.setFromObject(selectedEntry.root);
      }
    }

    if (!cameraWasDrivenByTrack) {
      this.controls.update();
    }

    this.renderer.render(this.scene, this.camera);
    this.animationFrameId = window.requestAnimationFrame(this.animate);
  };

  resize() {
    const width = this.host.clientWidth || 1;
    const height = this.host.clientHeight || 1;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  syncObjects(objects: SceneObject[]) {
    const nextIds = new Set(objects.map((object) => object.id));

    for (const [id, entry] of this.objectEntries.entries()) {
      if (!nextIds.has(id)) {
        this.removeEntry(entry);
        this.objectEntries.delete(id);
      }
    }

    for (const object of objects) {
      const existingEntry = this.objectEntries.get(object.id);

      if (!existingEntry) {
        const entry = this.buildSceneEntry(object);
        this.objectEntries.set(object.id, entry);
        this.scene.add(entry.root);
        continue;
      }

      if (existingEntry.object === object) {
        continue;
      }

      if (this.canUpdateInPlace(existingEntry.object, object)) {
        this.updateEntryInPlace(existingEntry, object);
        continue;
      }

      this.removeEntry(existingEntry);
      const replacementEntry = this.buildSceneEntry(object);
      this.objectEntries.set(object.id, replacementEntry);
      this.scene.add(replacementEntry.root);
    }

    if (
      this.selectedObjectId &&
      !objects.some((object) => object.id === this.selectedObjectId)
    ) {
      this.selectedObjectId = null;
    }

    this.updateSelectionHelper();
  }

  setPreview(preview: ScenePreview) {
    if (this.previewObject) {
      this.scene.remove(this.previewObject);
      disposeObject(this.previewObject);
      this.previewObject = null;
    }

    const nextPreview = this.buildPreviewObject(preview);

    if (!nextPreview) {
      return;
    }

    this.previewObject = nextPreview;
    this.scene.add(nextPreview);
  }

  setActiveTrack(trackId: string | null) {
    this.activeTrackId = trackId;
  }

  setFollowCamera(enabled: boolean) {
    this.followCamera = enabled;
    this.controls.enabled = !enabled;

    if (!enabled) {
      this.camera.position.set(0, 5.8, 13.4);
      this.controls.target.set(0, 1.3, 0);
    }
  }

  setSelectedObject(objectId: string | null) {
    this.selectedObjectId = objectId;
    this.updateSelectionHelper();
  }

  replayTrack(trackId: string | null) {
    if (trackId) {
      const entry = this.objectEntries.get(trackId);

      if (entry?.trackRuntime) {
        entry.trackRuntime.progress = 0;
      }
      return;
    }

    for (const entry of this.objectEntries.values()) {
      if (entry.trackRuntime) {
        entry.trackRuntime.progress = 0;
      }
    }
  }

  dispose() {
    window.cancelAnimationFrame(this.animationFrameId);
    this.controls.dispose();
    this.renderer.domElement.removeEventListener("pointerdown", this.handlePointerDown);
    this.renderer.domElement.removeEventListener("pointerup", this.handlePointerUp);

    if (this.previewObject) {
      disposeObject(this.previewObject);
    }

    if (this.selectionHelper) {
      this.scene.remove(this.selectionHelper);
      this.selectionHelper.geometry.dispose();
      disposeMaterial(this.selectionHelper.material);
    }

    for (const entry of this.objectEntries.values()) {
      this.removeEntry(entry);
    }

    this.objectEntries.clear();
    this.sharedBoxGeometry.dispose();
    this.sharedCylinderGeometry.dispose();
    this.sharedSphereGeometry.dispose();
    this.renderer.dispose();
    this.host.removeChild(this.renderer.domElement);
  }
}
