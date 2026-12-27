import {
  interpolateTransform,
  type CombatSnapshot,
  type CombatWeaponType,
  type RuntimeEventBus,
} from "@mashed/core";
import {
  PRIMARY_VEHICLE_ID,
  type PhysicsDebugLines,
  type PhysicsSceneObject,
  type PhysicsTransformHistory,
} from "@mashed/physics";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import {
  buildRenderWareTextures,
  buildRenderWareTrack,
  type BlockFormat,
  type RenderWareTrackTextureDictionary,
  type RenderWareTrackWorld,
} from "./renderware-track.js";
import {
  buildRenderWareModel,
  fittedVehicleCollisionHull,
  fitVehicleModelRoot,
  selectIntactVehicleAtomicIndices,
  type RenderWareModel,
} from "./renderware-model.js";
import { fitSharedCamera } from "./camera-fit.js";

export type {
  BlockFormat,
  BlockTexture,
  RenderWareTrackTextureDictionary,
  RenderWareTrackWorld,
} from "./renderware-track.js";
export type { RenderWareModel } from "./renderware-model.js";
export { fitSharedCamera, type CameraSubject, type SharedCameraFit } from "./camera-fit.js";

function disposeRenderableRoot(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) {
      return;
    }
    object.geometry.dispose();
    if (Array.isArray(object.material)) {
      object.material.forEach((material) => material.dispose());
    } else {
      object.material.dispose();
    }
  });
}

export interface RenderFrame {
  history: PhysicsTransformHistory;
  interpolationAlpha: number;
  frameDeltaSeconds: number;
  primaryVehicleActive?: boolean;
  combat?: CombatSnapshot;
  objects?: readonly PhysicsSceneObject[];
  debugLines?: PhysicsDebugLines;
  modeObjective?: ModeObjectiveRender;
}

export interface ModeObjectiveRender {
  kind: "flag" | "fugitive";
  position: readonly [number, number, number];
}

export interface RendererMetrics {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  sceneObjects: number;
  combatPickups: number;
  combatProjectiles: number;
  burstEffects: number;
  particles: number;
  drawingBufferWidth: number;
  drawingBufferHeight: number;
}

export type RendererGraphicsQuality = "performance" | "balanced" | "quality";

export interface TrackRenderSector {
  positions: Float32Array;
  normals?: Float32Array;
  colors?: Uint8Array;
  indices: Uint32Array;
}

export interface TrackRoutePoint {
  center: readonly [number, number, number];
}

export interface TrackRenderStats {
  triangles: number;
  materials: number;
  textures: number;
  missingTextureNames: readonly string[];
}

export interface CourseModelSource {
  name: string;
  model: RenderWareModel;
}

export interface CourseRenderStats {
  models: number;
  skippedLocalTemplates: number;
  atomics: number;
  triangles: number;
  missingTextureNames: readonly string[];
}

export interface VehicleRenderStats {
  atomics: number;
  triangles: number;
  textures: number;
  lengthMeters: number;
  modelScale: number;
  missingTextureNames: readonly string[];
}

interface BurstEffect {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  readonly velocities: Float32Array;
  remainingSeconds: number;
  readonly totalSeconds: number;
}

const ADDITIONAL_VEHICLE_PROXY_COLORS: Readonly<Record<string, number>> = Object.freeze({
  "vehicle-two": 0x3994d8,
  "vehicle-three": 0x58b86b,
  "vehicle-four": 0xe0a43b,
});

const COMBAT_COLORS: Readonly<Record<CombatWeaponType, number>> = Object.freeze({
  "machine-gun": 0xffcf4a,
  "guided-missile": 0xff654f,
  mortar: 0xff9f43,
  "rear-flame": 0xff6a22,
  oil: 0x242a32,
  "proximity-mine": 0x8d6be8,
  "drum-bomb": 0xc44735,
  shotgun: 0x77d9ff,
  flash: 0xffffff,
  rocket: 0xff654f,
  mine: 0x8d6be8,
});

function combatProjectileGeometry(weapon: CombatWeaponType): THREE.BufferGeometry {
  switch (weapon) {
    case "mine":
    case "proximity-mine":
    case "oil":
      return new THREE.CylinderGeometry(0.48, 0.58, 0.22, 12);
    case "rocket":
    case "guided-missile":
    case "mortar":
    case "drum-bomb":
      return new THREE.CapsuleGeometry(0.18, 0.65, 4, 8);
    case "rear-flame":
      return new THREE.SphereGeometry(0.58, 8, 6);
    case "shotgun":
      return new THREE.SphereGeometry(1.1, 8, 6);
    case "flash":
      return new THREE.SphereGeometry(1.7, 10, 8);
    case "machine-gun":
      return new THREE.SphereGeometry(0.13, 8, 6);
  }
}

export class RuntimeRenderer {
  readonly #events: RuntimeEventBus;
  readonly #renderer: THREE.WebGLRenderer;
  readonly #scene = new THREE.Scene();
  readonly #camera = new THREE.PerspectiveCamera(48, 1, 0.05, 500);
  readonly #controls: OrbitControls;
  readonly #vehicle: THREE.Group;
  readonly #vehicleProxy = new THREE.Group();
  readonly #demoRoot = new THREE.Group();
  readonly #sceneObjects = new Map<string, THREE.Object3D>();
  readonly #trackObjectModels = new Map<string, { model: RenderWareModel; center: readonly [number, number, number] }>();
  readonly #combatPickups = new Map<string, THREE.Object3D>();
  readonly #combatProjectiles = new Map<number, THREE.Object3D>();
  readonly #modeObjective = new THREE.Group();
  readonly #burstEffects: BurstEffect[] = [];
  readonly #cameraTarget = new THREE.Vector3(-4, 0.8, -5);
  readonly #debugGeometry = new THREE.BufferGeometry();
  readonly #debugMaterial = new THREE.LineBasicMaterial({ vertexColors: true });
  readonly #debugLines: THREE.LineSegments;
  readonly #unsubscribe: () => void;
  readonly #baseBackground = new THREE.Color(0x091018);
  readonly #flashColor = new THREE.Color(0xff7a42);
  #flashRemainingSeconds = 0;
  #debugCameraEnabled = false;
  #trackRoot: THREE.Group | undefined;
  #trackTextures: THREE.Texture[] = [];
  #trackTextureMap: ReadonlyMap<string, THREE.Texture> = new Map();
  #courseRoot: THREE.Group | undefined;
  readonly #vehicleModelRoots = new Map<string, THREE.Group>();
  readonly #vehicleTextureSets = new Map<string, THREE.Texture[]>();
  #trackRoute: THREE.LineLoop | undefined;

  constructor(viewport: HTMLElement, events: RuntimeEventBus) {
    this.#events = events;
    this.#renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.#renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.#renderer.shadowMap.enabled = true;
    viewport.append(this.#renderer.domElement);

    this.#scene.background = this.#baseBackground.clone();
    this.#scene.fog = new THREE.FogExp2(0x091018, 0.025);
    this.#camera.position.set(-4, 5.2, -15.5);
    this.#controls = new OrbitControls(this.#camera, this.#renderer.domElement);
    this.#controls.target.set(0, 1, 0);
    this.#controls.enableDamping = true;
    this.#controls.enabled = false;

    const hemisphere = new THREE.HemisphereLight(0xb9ddff, 0x17202b, 2.2);
    this.#scene.add(hemisphere);
    const key = new THREE.DirectionalLight(0xffe7c2, 3.6);
    key.position.set(5, 10, 4);
    key.castShadow = true;
    this.#scene.add(key);
    this.#scene.add(this.#demoRoot);

    const objectiveMarker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.72, 0),
      new THREE.MeshStandardMaterial({
        color: 0x5bd19a,
        emissive: 0x5bd19a,
        emissiveIntensity: 0.5,
        roughness: 0.24,
      }),
    );
    objectiveMarker.castShadow = true;
    const objectiveRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.05, 0.07, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xcdf8df, transparent: true, opacity: 0.72 }),
    );
    objectiveRing.rotation.x = Math.PI / 2;
    this.#modeObjective.add(objectiveMarker, objectiveRing);
    this.#modeObjective.visible = false;
    this.#scene.add(this.#modeObjective);

    const surfaceColors = [0x9bc5e5, 0x293b40, 0xb99052, 0x574836];
    for (let index = 0; index < surfaceColors.length; index += 1) {
      const ground = new THREE.Mesh(
        new THREE.BoxGeometry(8, 0.4, 70),
        new THREE.MeshStandardMaterial({
          color: surfaceColors[index] ?? 0x293b40,
          roughness: index === 0 ? 0.24 : 0.86,
          metalness: index === 0 ? 0.18 : 0.03,
        }),
      );
      ground.position.set(-12 + index * 8, -0.2, 0);
      ground.receiveShadow = true;
      this.#demoRoot.add(ground);
    }
    const grid = new THREE.GridHelper(64, 64, 0x78909a, 0x263d43);
    grid.position.y = 0.008;
    this.#demoRoot.add(grid);
    const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x3b4d53, roughness: 0.7 });
    const wallSpecs: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
      [-16.25, 0.8, 0, 0.5, 2, 70],
      [16.25, 0.8, 0, 0.5, 2, 70],
      [0, 0.8, -35.25, 32, 2, 0.5],
      [0, 0.8, 35.25, 32, 2, 0.5],
    ];
    for (const [x, y, z, width, height, depth] of wallSpecs) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), wallMaterial);
      wall.position.set(x, y, z);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.#demoRoot.add(wall);
    }

    this.#vehicle = new THREE.Group();
    this.#vehicleProxy.name = "vehicle-proxy";
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: 0xff6a32,
      roughness: 0.34,
      metalness: 0.28,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.5, 2.68), bodyMaterial);
    body.castShadow = true;
    body.receiveShadow = true;
    this.#vehicleProxy.add(body);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.34, 0.84), bodyMaterial);
    nose.position.set(0, -0.03, 1.25);
    nose.castShadow = true;
    this.#vehicleProxy.add(nose);
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 0.38, 1.05),
      new THREE.MeshStandardMaterial({ color: 0x172a33, roughness: 0.2, metalness: 0.5 }),
    );
    cabin.position.set(0, 0.4, -0.18);
    cabin.castShadow = true;
    this.#vehicleProxy.add(cabin);
    const wheelGeometry = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 16);
    wheelGeometry.rotateZ(Math.PI / 2);
    const wheelMaterial = new THREE.MeshStandardMaterial({ color: 0x101417, roughness: 0.96 });
    for (const [x, y, z] of [
      [-0.89, -0.16, 0.94],
      [0.89, -0.16, 0.94],
      [-0.89, -0.16, -0.92],
      [0.89, -0.16, -0.92],
    ] as const) {
      const wheel = new THREE.Mesh(wheelGeometry, wheelMaterial);
      wheel.position.set(x, y, z);
      wheel.castShadow = true;
      this.#vehicleProxy.add(wheel);
    }
    this.#vehicle.add(this.#vehicleProxy);
    this.#scene.add(this.#vehicle);

    this.#debugLines = new THREE.LineSegments(this.#debugGeometry, this.#debugMaterial);
    this.#debugLines.frustumCulled = false;
    this.#debugLines.visible = false;
    this.#scene.add(this.#debugLines);

    this.#unsubscribe = events.subscribe((event) => {
      if (event.type === "renderer:flash") {
        this.#flashColor.setHex(event.color);
        this.#flashRemainingSeconds = Math.max(this.#flashRemainingSeconds, event.durationSeconds);
      } else if (event.type === "renderer:burst") {
        this.#spawnBurst(event.position, event.color, event.count, event.durationSeconds);
      }
    });
    this.resize(viewport.clientWidth, viewport.clientHeight);
  }

  get blockFormat(): BlockFormat | undefined {
    const extensions = this.#renderer.extensions;
    if (extensions.has("EXT_texture_compression_bptc")) return "bc7";
    if (extensions.has("WEBGL_compressed_texture_astc")) return "astc";
    if (extensions.has("WEBGL_compressed_texture_etc")) return "etc2";
    return undefined;
  }

  get metrics(): RendererMetrics {
    return {
      drawCalls: this.#renderer.info.render.calls,
      triangles: this.#renderer.info.render.triangles,
      geometries: this.#renderer.info.memory.geometries,
      textures: this.#renderer.info.memory.textures,
      sceneObjects: this.#sceneObjects.size,
      combatPickups: this.#combatPickups.size,
      combatProjectiles: this.#combatProjectiles.size,
      burstEffects: this.#burstEffects.length,
      particles: this.#burstEffects.reduce((total, effect) => (
        total + effect.points.geometry.getAttribute("position").count
      ), 0),
      drawingBufferWidth: this.#renderer.domElement.width,
      drawingBufferHeight: this.#renderer.domElement.height,
    };
  }

  setTrackGeometry(sectors: readonly TrackRenderSector[]): number {
    this.clearTrackGeometry();
    const root = new THREE.Group();
    root.name = "loaded-track";
    let triangleCount = 0;
    for (const [index, sector] of sectors.entries()) {
      if (sector.positions.length === 0 || sector.indices.length === 0) {
        continue;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(sector.positions, 3));
      geometry.setIndex(new THREE.BufferAttribute(sector.indices, 1));
      if (sector.normals) {
        geometry.setAttribute("normal", new THREE.BufferAttribute(sector.normals, 3));
      } else {
        geometry.computeVertexNormals();
      }
      if (sector.colors) {
        const colors = new Float32Array((sector.colors.length / 4) * 3);
        for (let source = 0, destination = 0; source < sector.colors.length; source += 4, destination += 3) {
          colors[destination] = sector.colors[source]! / 255;
          colors[destination + 1] = sector.colors[source + 1]! / 255;
          colors[destination + 2] = sector.colors[source + 2]! / 255;
        }
        geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      }
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
          color: sector.colors ? 0xffffff : 0x78909a,
          vertexColors: sector.colors !== undefined,
          roughness: 0.88,
          metalness: 0.02,
          side: THREE.DoubleSide,
        }),
      );
      mesh.name = `track-sector-${index}`;
      mesh.receiveShadow = true;
      root.add(mesh);
      triangleCount += sector.indices.length / 3;
    }
    this.#trackRoot = root;
    this.#scene.add(root);
    this.#demoRoot.visible = false;
    if (this.#scene.fog instanceof THREE.FogExp2) {
      this.#scene.fog.density = 0.008;
    }
    return triangleCount;
  }

  setTrackWorld(
    world: RenderWareTrackWorld,
    dictionary?: RenderWareTrackTextureDictionary,
  ): TrackRenderStats {
    this.clearTrackGeometry();
    const track = buildRenderWareTrack(world, dictionary);
    this.#trackRoot = track.root;
    this.#trackTextures = track.textures;
    this.#trackTextureMap = track.textureMap;
    this.#scene.add(track.root);
    this.#demoRoot.visible = false;
    if (this.#scene.fog instanceof THREE.FogExp2) {
      this.#scene.fog.density = 0.008;
    }
    return {
      triangles: track.triangleCount,
      materials: track.materialCount,
      textures: track.textureCount,
      missingTextureNames: track.missingTextureNames,
    };
  }

  setCourseModels(sources: readonly CourseModelSource[]): CourseRenderStats {
    this.clearCourseModels();
    const root = new THREE.Group();
    root.name = "loaded-course-models";
    let models = 0;
    let skippedLocalTemplates = 0;
    let atomics = 0;
    let triangles = 0;
    const missingTextureNames = new Set<string>();
    for (const source of sources) {
      const built = buildRenderWareModel(source.model, this.#trackTextureMap);
      built.root.name = source.name;
      if (built.placement === "local-template") {
        disposeRenderableRoot(built.root);
        skippedLocalTemplates += 1;
        continue;
      }
      root.add(built.root);
      models += 1;
      atomics += built.atomics;
      triangles += built.triangles;
      built.missingTextureNames.forEach((name) => missingTextureNames.add(name));
    }
    this.#courseRoot = root;
    this.#scene.add(root);
    return {
      models,
      skippedLocalTemplates,
      atomics,
      triangles,
      missingTextureNames: [...missingTextureNames],
    };
  }

  setTrackObjectModels(sources: ReadonlyArray<{ id: string; model: RenderWareModel; center: readonly [number, number, number] }>): void {
    for (const id of new Set([...this.#trackObjectModels.keys(), ...sources.map((source) => source.id)])) {
      const object = this.#sceneObjects.get(id);
      if (object) {
        object.removeFromParent();
        disposeRenderableRoot(object);
        this.#sceneObjects.delete(id);
      }
    }
    this.#trackObjectModels.clear();
    for (const source of sources) this.#trackObjectModels.set(source.id, source);
  }

  clearCourseModels(): void {
    if (!this.#courseRoot) {
      return;
    }
    this.#scene.remove(this.#courseRoot);
    disposeRenderableRoot(this.#courseRoot);
    this.#courseRoot = undefined;
  }

  setVehicleModel(
    model: RenderWareModel,
    dictionary?: RenderWareTrackTextureDictionary,
  ): VehicleRenderStats {
    return this.setVehicleModelFor(PRIMARY_VEHICLE_ID, model, dictionary);
  }

  setVehicleModelFor(
    vehicleId: string,
    model: RenderWareModel,
    dictionary?: RenderWareTrackTextureDictionary,
  ): VehicleRenderStats {
    if (vehicleId.length === 0) {
      throw new Error("Vehicle render id cannot be empty");
    }
    this.clearVehicleModelFor(vehicleId);
    const textureSet = buildRenderWareTextures(dictionary);
    const atomicIndices = selectIntactVehicleAtomicIndices(model);
    const built = buildRenderWareModel(model, textureSet.byName, { atomicIndices });
    const fit = fitVehicleModelRoot(built.root);
    const collisionHull = fittedVehicleCollisionHull(model, built.root);
    built.root.name = `loaded-vehicle-model-${vehicleId}`;
    this.#vehicleModelRoots.set(vehicleId, built.root);
    this.#vehicleTextureSets.set(vehicleId, textureSet.owned);
    if (vehicleId === PRIMARY_VEHICLE_ID) {
      this.#vehicle.add(built.root);
      this.#vehicleProxy.visible = false;
    } else {
      this.#removeSceneObject(vehicleId);
      built.root.visible = false;
      this.#sceneObjects.set(vehicleId, built.root);
      this.#scene.add(built.root);
    }
    this.#events.emit({
      type: "vehicle:collision-hull-fitted",
      vehicleId,
      ...(collisionHull ? { points: collisionHull } : {}),
    });
    return {
      atomics: built.atomics,
      triangles: built.triangles,
      textures: textureSet.owned.length,
      lengthMeters: fit.size[2],
      modelScale: fit.scale,
      missingTextureNames: built.missingTextureNames,
    };
  }

  clearVehicleModel(): void {
    this.clearVehicleModelFor(PRIMARY_VEHICLE_ID);
  }

  clearVehicleModelFor(vehicleId: string): void {
    const root = this.#vehicleModelRoots.get(vehicleId);
    if (root) {
      root.removeFromParent();
      disposeRenderableRoot(root);
      this.#vehicleModelRoots.delete(vehicleId);
      this.#events.emit({ type: "vehicle:collision-hull-fitted", vehicleId });
    }
    this.#vehicleTextureSets.get(vehicleId)?.forEach((texture) => texture.dispose());
    this.#vehicleTextureSets.delete(vehicleId);
    if (vehicleId === PRIMARY_VEHICLE_ID) {
      this.#vehicleProxy.visible = true;
    } else if (this.#sceneObjects.get(vehicleId) === root) {
      this.#sceneObjects.delete(vehicleId);
    }
  }

  clearVehicleModels(): void {
    for (const vehicleId of [...this.#vehicleModelRoots.keys()]) {
      this.clearVehicleModelFor(vehicleId);
    }
  }

  setTrackRoute(points: readonly TrackRoutePoint[]): void {
    if (this.#trackRoute) {
      this.#scene.remove(this.#trackRoute);
      this.#trackRoute.geometry.dispose();
      (this.#trackRoute.material as THREE.Material).dispose();
      this.#trackRoute = undefined;
    }
    if (points.length < 2) {
      return;
    }
    const positions = new Float32Array(points.length * 3);
    points.forEach((point, index) => {
      positions.set([point.center[0], point.center[1] + 0.12, point.center[2]], index * 3);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({ color: 0xff8a4c, transparent: true, opacity: 0.72 });
    this.#trackRoute = new THREE.LineLoop(geometry, material);
    this.#trackRoute.name = "track-route";
    this.#trackRoute.frustumCulled = false;
    this.#scene.add(this.#trackRoute);
    this.#demoRoot.visible = false;
  }

  clearTrackGeometry(): void {
    this.clearCourseModels();
    if (this.#trackRoot) {
      this.#scene.remove(this.#trackRoot);
      disposeRenderableRoot(this.#trackRoot);
      this.#trackRoot = undefined;
    }
    for (const texture of this.#trackTextures) {
      texture.dispose();
    }
    this.#trackTextures = [];
    this.#trackTextureMap = new Map();
    this.#demoRoot.visible = true;
    if (this.#scene.fog instanceof THREE.FogExp2) {
      this.#scene.fog.density = 0.025;
    }
  }

  setDebugCamera(enabled: boolean): void {
    this.#debugCameraEnabled = enabled;
    this.#controls.enabled = enabled;
    if (enabled) {
      this.#controls.target.copy(this.#cameraTarget);
      this.#controls.update();
    }
  }

  setGraphicsQuality(quality: RendererGraphicsQuality): void {
    const pixelRatioCap = quality === "performance" ? 1 : quality === "balanced" ? 1.5 : 2;
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatioCap));
    this.#renderer.shadowMap.enabled = quality !== "performance";
  }

  resize(width: number, height: number): void {
    const safeWidth = Math.max(1, width);
    const safeHeight = Math.max(1, height);
    this.#renderer.setSize(safeWidth, safeHeight, false);
    this.#camera.aspect = safeWidth / safeHeight;
    this.#camera.updateProjectionMatrix();
  }

  render(frame: RenderFrame): void {
    const transform = interpolateTransform(
      frame.history.previous,
      frame.history.current,
      frame.interpolationAlpha,
    );
    this.#vehicle.position.fromArray(transform.position);
    this.#vehicle.quaternion.fromArray(transform.rotation);
    const primaryVehicleActive = frame.primaryVehicleActive ?? true;
    this.#vehicle.visible = primaryVehicleActive;
    this.#syncSceneObjects(frame.objects ?? [], frame.interpolationAlpha);
    this.#syncCombat(frame.combat, frame.interpolationAlpha);
    this.#modeObjective.visible = frame.modeObjective !== undefined;
    if (frame.modeObjective) {
      this.#modeObjective.position.fromArray(frame.modeObjective.position);
      this.#modeObjective.rotation.y += frame.frameDeltaSeconds * 1.4;
      const material = (this.#modeObjective.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
      const color = frame.modeObjective.kind === "fugitive" ? 0xffcf4a : 0x5bd19a;
      material.color.setHex(color);
      material.emissive.setHex(color);
    }

    if (this.#debugCameraEnabled) {
      this.#controls.update();
    } else {
      const activeObjectTransforms = (frame.objects ?? [])
        .filter((object) => object.kind === "vehicle" && object.active)
        .map((object) => interpolateTransform(
          object.history.previous,
          object.history.current,
          frame.interpolationAlpha,
        ));
      const cameraSubjects = primaryVehicleActive
        ? [transform, ...activeObjectTransforms]
        : activeObjectTransforms;
      if (cameraSubjects.length > 0) {
        const fit = fitSharedCamera(cameraSubjects);
        const cameraCenter = new THREE.Vector3(...fit.center);
        const heading = primaryVehicleActive ? transform : cameraSubjects[0]!;
        const headingQuaternion = new THREE.Quaternion(...heading.rotation);
        const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(headingQuaternion);
        forward.y = 0;
        if (forward.lengthSq() < 0.001) {
          forward.set(0, 0, 1);
        } else {
          forward.normalize();
        }
        const desired = cameraCenter.clone().addScaledVector(forward, -fit.trailMeters);
        desired.y += fit.heightMeters;
        const desiredTarget = cameraCenter.clone().addScaledVector(forward, fit.lookAheadMeters);
        desiredTarget.y += 0.45;
        const followAlpha = 1 - Math.exp(-5.2 * Math.min(frame.frameDeltaSeconds, 0.1));
        if (this.#camera.position.distanceToSquared(desired) > 400) {
          this.#camera.position.copy(desired);
          this.#cameraTarget.copy(desiredTarget);
        } else {
          this.#camera.position.lerp(desired, followAlpha);
          this.#cameraTarget.lerp(desiredTarget, followAlpha);
        }
        this.#camera.lookAt(this.#cameraTarget);
      }
    }

    this.#updateDebugLines(frame.debugLines);
    this.#updateBurstEffects(frame.frameDeltaSeconds);
    this.#flashRemainingSeconds = Math.max(0, this.#flashRemainingSeconds - frame.frameDeltaSeconds);
    const flashMix = Math.min(0.22, this.#flashRemainingSeconds * 1.8);
    if (this.#scene.background instanceof THREE.Color) {
      this.#scene.background.copy(this.#baseBackground).lerp(this.#flashColor, flashMix);
    }
    this.#renderer.render(this.#scene, this.#camera);
  }

  #updateDebugLines(lines: PhysicsDebugLines | undefined): void {
    this.#debugLines.visible = lines !== undefined;
    if (!lines) {
      return;
    }
    const colors = new Float32Array((lines.colors.length / 4) * 3);
    for (let source = 0, destination = 0; source < lines.colors.length; source += 4, destination += 3) {
      colors[destination] = lines.colors[source] ?? 1;
      colors[destination + 1] = lines.colors[source + 1] ?? 1;
      colors[destination + 2] = lines.colors[source + 2] ?? 1;
    }
    this.#debugGeometry.setAttribute("position", new THREE.BufferAttribute(lines.vertices, 3));
    this.#debugGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.#debugGeometry.computeBoundingSphere();
  }

  #syncSceneObjects(objects: readonly PhysicsSceneObject[], interpolationAlpha: number): void {
    const present = new Set<string>();
    for (const object of objects) {
      present.add(object.id);
      let mesh = this.#sceneObjects.get(object.id);
      if (!mesh) {
        mesh = this.#createSceneObject(object);
        this.#sceneObjects.set(object.id, mesh);
        this.#scene.add(mesh);
      }
      mesh.visible = object.active;
      if (!object.active) {
        continue;
      }
      const transform = interpolateTransform(
        object.history.previous,
        object.history.current,
        interpolationAlpha,
      );
      mesh.position.fromArray(transform.position);
      mesh.quaternion.fromArray(transform.rotation);
    }
    for (const [id, mesh] of this.#sceneObjects) {
      if (!present.has(id)) {
        mesh.removeFromParent();
        disposeRenderableRoot(mesh);
        this.#sceneObjects.delete(id);
      }
    }
  }

  #createSceneObject(object: PhysicsSceneObject): THREE.Object3D {
    const source = this.#trackObjectModels.get(object.id);
    if (source) {
      const built = buildRenderWareModel(source.model, this.#trackTextureMap);
      built.root.position.set(-source.center[0], -source.center[1], -source.center[2]);
      const root = new THREE.Group();
      root.name = object.id;
      root.add(built.root);
      return root;
    }
    const extents = object.halfExtents;
    const geometry = object.kind === "barrel"
      ? new THREE.CylinderGeometry(extents?.[0] ?? 0.42, extents?.[0] ?? 0.42, (extents?.[1] ?? 0.55) * 2, 18)
      : object.kind === "vehicle"
        ? new THREE.BoxGeometry(1.72, 0.5, 3.02)
      : object.kind === "block"
        ? new THREE.BoxGeometry(1.6, 1.5, 1.6)
        : new THREE.BoxGeometry(1.1, 1.1, 1.1);
    const color = object.kind === "barrel"
      ? 0xd94b3d
      : object.kind === "vehicle"
        ? ADDITIONAL_VEHICLE_PROXY_COLORS[object.id] ?? 0x3994d8
        : object.kind === "block" ? 0x718087 : 0xe0a43b;
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: object.destructible ? 0.68 : 0.9,
      metalness: object.kind === "barrel" || object.kind === "vehicle" ? 0.28 : 0.05,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = object.id;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  #syncCombat(combat: CombatSnapshot | undefined, interpolationAlpha: number): void {
    const pickupIds = new Set<string>();
    for (const pickup of combat?.pickups ?? []) {
      pickupIds.add(pickup.id);
      let mesh = this.#combatPickups.get(pickup.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.62, 0),
          new THREE.MeshStandardMaterial({
            color: COMBAT_COLORS[pickup.weapon],
            emissive: COMBAT_COLORS[pickup.weapon],
            emissiveIntensity: 0.34,
            roughness: 0.28,
            metalness: 0.35,
          }),
        );
        mesh.name = pickup.id;
        mesh.castShadow = true;
        this.#combatPickups.set(pickup.id, mesh);
        this.#scene.add(mesh);
      }
      mesh.visible = pickup.active;
      mesh.position.fromArray(pickup.position);
      mesh.rotation.y += 0.018;
    }
    for (const [id, mesh] of this.#combatPickups) {
      if (!pickupIds.has(id)) {
        mesh.visible = false;
      }
    }

    const projectileIds = new Set<number>();
    for (const projectile of combat?.projectiles ?? []) {
      projectileIds.add(projectile.id);
      let mesh = this.#combatProjectiles.get(projectile.id);
      if (!mesh) {
        const geometry = combatProjectileGeometry(projectile.weapon);
        mesh = new THREE.Mesh(
          geometry,
          new THREE.MeshStandardMaterial({
            color: COMBAT_COLORS[projectile.weapon],
            emissive: COMBAT_COLORS[projectile.weapon],
            emissiveIntensity: 0.58,
            roughness: 0.3,
          }),
        );
        mesh.name = `projectile-${projectile.id}`;
        mesh.castShadow = true;
        this.#combatProjectiles.set(projectile.id, mesh);
        this.#scene.add(mesh);
      }
      mesh.position.set(
        projectile.previousPosition[0]
          + (projectile.position[0] - projectile.previousPosition[0]) * interpolationAlpha,
        projectile.previousPosition[1]
          + (projectile.position[1] - projectile.previousPosition[1]) * interpolationAlpha,
        projectile.previousPosition[2]
          + (projectile.position[2] - projectile.previousPosition[2]) * interpolationAlpha,
      );
    }
    for (const [id, mesh] of this.#combatProjectiles) {
      if (projectileIds.has(id)) {
        continue;
      }
      mesh.removeFromParent();
      disposeRenderableRoot(mesh);
      this.#combatProjectiles.delete(id);
    }
  }

  #spawnBurst(
    position: readonly [number, number, number],
    color: number,
    requestedCount: number,
    durationSeconds: number,
  ): void {
    if (
      position.some((component) => !Number.isFinite(component))
      || !Number.isFinite(requestedCount)
      || !Number.isFinite(durationSeconds)
      || durationSeconds <= 0
    ) {
      return;
    }
    const count = Math.min(64, Math.max(1, Math.round(requestedCount)));
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let index = 0; index < count; index += 1) {
      const offset = index * 3;
      positions[offset] = position[0];
      positions[offset + 1] = position[1];
      positions[offset + 2] = position[2];
      const angle = index * goldenAngle;
      const vertical = 0.25 + ((index * 7) % 11) / 10;
      const horizontal = Math.sqrt(Math.max(0, 1 - Math.min(0.92, vertical * 0.62) ** 2));
      const speed = 2.2 + (index % 5) * 0.55;
      velocities[offset] = Math.cos(angle) * horizontal * speed;
      velocities[offset + 1] = vertical * speed;
      velocities[offset + 2] = Math.sin(angle) * horizontal * speed;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color,
      size: 0.2,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    this.#scene.add(points);
    this.#burstEffects.push({
      points,
      velocities,
      remainingSeconds: durationSeconds,
      totalSeconds: durationSeconds,
    });
  }

  #updateBurstEffects(frameDeltaSeconds: number): void {
    const stepSeconds = Math.min(0.05, Math.max(0, frameDeltaSeconds));
    for (let index = this.#burstEffects.length - 1; index >= 0; index -= 1) {
      const effect = this.#burstEffects[index]!;
      effect.remainingSeconds -= stepSeconds;
      if (effect.remainingSeconds <= 0) {
        effect.points.removeFromParent();
        effect.points.geometry.dispose();
        effect.points.material.dispose();
        this.#burstEffects.splice(index, 1);
        continue;
      }
      const positions = effect.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let particle = 0; particle < positions.count; particle += 1) {
        const offset = particle * 3;
        effect.velocities[offset + 1] = (effect.velocities[offset + 1] ?? 0) - 5.5 * stepSeconds;
        positions.setXYZ(
          particle,
          positions.getX(particle) + (effect.velocities[offset] ?? 0) * stepSeconds,
          positions.getY(particle) + (effect.velocities[offset + 1] ?? 0) * stepSeconds,
          positions.getZ(particle) + (effect.velocities[offset + 2] ?? 0) * stepSeconds,
        );
      }
      positions.needsUpdate = true;
      effect.points.material.opacity = Math.min(1, effect.remainingSeconds / effect.totalSeconds * 1.4);
    }
  }

  #removeSceneObject(id: string): void {
    const object = this.#sceneObjects.get(id);
    if (!object) {
      return;
    }
    object.removeFromParent();
    disposeRenderableRoot(object);
    this.#sceneObjects.delete(id);
  }

  dispose(): void {
    this.#unsubscribe();
    this.#controls.dispose();
    this.clearTrackGeometry();
    this.clearVehicleModels();
    if (this.#trackRoute) {
      this.#scene.remove(this.#trackRoute);
      this.#trackRoute.geometry.dispose();
      (this.#trackRoute.material as THREE.Material).dispose();
      this.#trackRoute = undefined;
    }
    this.#vehicle.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) {
        return;
      }
      object.geometry.dispose();
      if (Array.isArray(object.material)) {
        object.material.forEach((material) => material.dispose());
      } else {
        object.material.dispose();
      }
    });
    for (const object of this.#sceneObjects.values()) {
      disposeRenderableRoot(object);
    }
    this.#sceneObjects.clear();
    for (const object of [...this.#combatPickups.values(), ...this.#combatProjectiles.values()]) {
      disposeRenderableRoot(object);
    }
    this.#combatPickups.clear();
    this.#combatProjectiles.clear();
    this.#modeObjective.removeFromParent();
    disposeRenderableRoot(this.#modeObjective);
    for (const effect of this.#burstEffects) {
      effect.points.geometry.dispose();
      effect.points.material.dispose();
    }
    this.#burstEffects.length = 0;
    this.#debugGeometry.dispose();
    this.#debugMaterial.dispose();
    this.#renderer.dispose();
    this.#renderer.domElement.remove();
  }
}
