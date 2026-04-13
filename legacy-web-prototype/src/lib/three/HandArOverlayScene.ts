import * as THREE from "three";
import type {
  ArPlacementPrimitive,
  HandArCameraPose,
  HandArObject,
} from "../../types/spatial";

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

export class HandArOverlayScene {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly host: HTMLElement;
  private readonly objectRoots = new Map<string, THREE.Object3D>();
  private previewRoot: THREE.Object3D;
  private readonly primaryCursor: THREE.Mesh;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly secondaryCursor: THREE.Mesh;
  private selectionHelper: THREE.BoxHelper | null = null;
  private readonly sharedBoxGeometry = new THREE.BoxGeometry(1, 1, 1);
  private readonly sharedCylinderGeometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
  private readonly sharedSphereGeometry = new THREE.SphereGeometry(0.5, 24, 24);

  private animationFrameId = 0;
  private selectedObjectId: string | null = null;

  constructor(host: HTMLElement) {
    this.host = host;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 24);
    this.camera.position.set(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.domElement.style.position = "absolute";
    this.renderer.domElement.style.inset = "0";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.renderer.domElement.style.pointerEvents = "none";
    this.host.appendChild(this.renderer.domElement);

    this.sharedBoxGeometry.userData.shared = true;
    this.sharedCylinderGeometry.userData.shared = true;
    this.sharedSphereGeometry.userData.shared = true;

    this.scene.add(new THREE.AmbientLight("#ffffff", 1.3));
    const keyLight = new THREE.DirectionalLight("#ffffff", 1.45);
    keyLight.position.set(1.6, 1.8, 1.2);
    this.scene.add(keyLight);

    this.previewRoot = this.buildPrimitive("sphere", "#63f4ff");
    this.previewRoot.visible = false;
    this.previewRoot.traverse((child) => {
      if ("material" in child && child.material) {
        const material = child.material as THREE.MeshStandardMaterial;
        material.transparent = true;
        material.opacity = 0.28;
      }
    });
    this.scene.add(this.previewRoot);

    this.primaryCursor = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 18, 18),
      new THREE.MeshBasicMaterial({
        color: "#ffd86e",
        transparent: true,
        opacity: 0.95,
      }),
    );
    this.primaryCursor.visible = false;
    this.scene.add(this.primaryCursor);

    this.secondaryCursor = new THREE.Mesh(
      new THREE.SphereGeometry(0.04, 16, 16),
      new THREE.MeshBasicMaterial({
        color: "#7dffb2",
        transparent: true,
        opacity: 0.88,
      }),
    );
    this.secondaryCursor.visible = false;
    this.scene.add(this.secondaryCursor);

    this.resize();
    this.animate();
  }

  private buildAnchor(color: string) {
    const group = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.26, 0.04, 10, 28),
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.16,
        metalness: 0.12,
        roughness: 0.36,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    group.add(ring);

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.055, 0.4, 18),
      new THREE.MeshStandardMaterial({
        color: "#f7f8ff",
        metalness: 0.14,
        roughness: 0.28,
      }),
    );
    pole.position.y = 0.2;
    group.add(pole);

    return group;
  }

  private buildPrimitive(primitive: ArPlacementPrimitive, color: string) {
    if (primitive === "anchor") {
      return this.buildAnchor(color);
    }

    const geometry =
      primitive === "box"
        ? this.sharedBoxGeometry
        : primitive === "cylinder"
          ? this.sharedCylinderGeometry
          : this.sharedSphereGeometry;

    return new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.14,
        metalness: 0.08,
        roughness: 0.3,
      }),
    );
  }

  private applyObjectTransform(root: THREE.Object3D, object: HandArObject) {
    root.position.set(
      object.worldPosition.x,
      object.worldPosition.y,
      object.worldPosition.z,
    );
    root.rotation.y = object.rotation;

    if (root instanceof THREE.Mesh && root.geometry === this.sharedCylinderGeometry) {
      root.scale.set(object.size * 0.85, object.size * 1.5, object.size * 0.85);
      return;
    }

    root.scale.setScalar(object.size);
  }

  private syncSelectionHelper() {
    const selectedRoot =
      (this.selectedObjectId && this.objectRoots.get(this.selectedObjectId)) || null;

    if (!selectedRoot) {
      if (this.selectionHelper) {
        this.scene.remove(this.selectionHelper);
        this.selectionHelper.geometry.dispose();
        disposeMaterial(this.selectionHelper.material);
        this.selectionHelper = null;
      }
      return;
    }

    if (!this.selectionHelper) {
      this.selectionHelper = new THREE.BoxHelper(selectedRoot, 0x8df4ff);
      this.scene.add(this.selectionHelper);
    }

    this.selectionHelper.visible = true;
    this.selectionHelper.setFromObject(selectedRoot);
  }

  private animate = () => {
    this.animationFrameId = window.requestAnimationFrame(this.animate);
    this.syncSelectionHelper();
    this.renderer.render(this.scene, this.camera);
  };

  resize() {
    const width = this.host.clientWidth || 1;
    const height = this.host.clientHeight || 1;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  syncObjects(objects: HandArObject[]) {
    const nextIds = new Set(objects.map((object) => object.id));

    for (const [id, root] of this.objectRoots.entries()) {
      if (!nextIds.has(id)) {
        this.scene.remove(root);
        disposeObject(root);
        this.objectRoots.delete(id);
      }
    }

    for (const object of objects) {
      const existingRoot = this.objectRoots.get(object.id);

      if (!existingRoot) {
        const root = this.buildPrimitive(object.primitive, object.color);
        this.applyObjectTransform(root, object);
        this.objectRoots.set(object.id, root);
        this.scene.add(root);
        continue;
      }

      this.applyObjectTransform(existingRoot, object);
    }
  }

  setCursor(payload: {
    cameraPose: HandArCameraPose;
    previewEnabled: boolean;
    primitive: ArPlacementPrimitive;
    primaryWorldPoint: HandArObject["worldPosition"] | null;
    secondaryWorldPoint: HandArObject["worldPosition"] | null;
  }) {
    const {
      cameraPose,
      previewEnabled,
      primitive,
      primaryWorldPoint,
      secondaryWorldPoint,
    } = payload;

    this.camera.position.set(
      cameraPose.position.x,
      cameraPose.position.y,
      cameraPose.position.z,
    );
    this.camera.quaternion.set(
      cameraPose.quaternion.x,
      cameraPose.quaternion.y,
      cameraPose.quaternion.z,
      cameraPose.quaternion.w,
    );

    if (primaryWorldPoint) {
      this.primaryCursor.visible = true;
      this.primaryCursor.position.set(
        primaryWorldPoint.x,
        primaryWorldPoint.y,
        primaryWorldPoint.z,
      );
    } else {
      this.primaryCursor.visible = false;
    }

    if (secondaryWorldPoint) {
      this.secondaryCursor.visible = true;
      this.secondaryCursor.position.set(
        secondaryWorldPoint.x,
        secondaryWorldPoint.y,
        secondaryWorldPoint.z,
      );
    } else {
      this.secondaryCursor.visible = false;
    }

    if (previewEnabled && primaryWorldPoint) {
      if (
        (primitive === "anchor" && this.previewRoot.type !== "Group") ||
        (primitive !== "anchor" &&
          this.previewRoot instanceof THREE.Mesh &&
          primitive === "box" &&
          this.previewRoot.geometry !== this.sharedBoxGeometry) ||
        (primitive !== "anchor" &&
          this.previewRoot instanceof THREE.Mesh &&
          primitive === "cylinder" &&
          this.previewRoot.geometry !== this.sharedCylinderGeometry) ||
        (primitive !== "anchor" &&
          this.previewRoot instanceof THREE.Mesh &&
          primitive === "sphere" &&
          this.previewRoot.geometry !== this.sharedSphereGeometry)
      ) {
        this.scene.remove(this.previewRoot);
        disposeObject(this.previewRoot);
        const nextPreview = this.buildPrimitive(primitive, "#63f4ff");
        nextPreview.traverse((child) => {
          if ("material" in child && child.material) {
            const material = child.material as THREE.MeshStandardMaterial;
            material.transparent = true;
            material.opacity = 0.28;
          }
        });
        this.previewRoot = nextPreview;
        this.scene.add(this.previewRoot);
      }

      this.previewRoot.visible = true;
      this.previewRoot.position.set(
        primaryWorldPoint.x,
        primaryWorldPoint.y,
        primaryWorldPoint.z,
      );
      this.previewRoot.rotation.y = performance.now() * 0.0005;
      this.previewRoot.scale.setScalar(0.18);
    } else {
      this.previewRoot.visible = false;
    }
  }

  setSelectedObject(objectId: string | null) {
    this.selectedObjectId = objectId;
    this.syncSelectionHelper();
  }

  dispose() {
    window.cancelAnimationFrame(this.animationFrameId);

    for (const root of this.objectRoots.values()) {
      this.scene.remove(root);
      disposeObject(root);
    }

    this.objectRoots.clear();
    disposeObject(this.previewRoot);
    if (this.selectionHelper) {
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
