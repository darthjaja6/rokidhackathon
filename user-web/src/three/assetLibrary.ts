import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type { AssetModelKey, AvailabilityStatus, SceneId, SceneSector } from '../types';

export type RoomShellKey = 'room_island' | 'room_expanded';
export type ModelFileKey = AssetModelKey | RoomShellKey;

export interface AssetBuildOptions {
  locked?: boolean;
  castShadow?: boolean;
}

export interface AssetCatalogEntry {
  key: AssetModelKey;
  stationId: string | null;
  code: string;
  name: string;
  sceneId: SceneId;
  category: 'Workstation' | 'Macro Sector';
  status: AvailabilityStatus;
  captureBox: [number, number, number];
  fovSpec: string;
  description: string;
}

export function deriveAssetCatalog(sectors: SceneSector[]): AssetCatalogEntry[] {
  const out: AssetCatalogEntry[] = [];
  for (const sec of sectors) {
    for (const st of sec.stations) {
      out.push({
        key: st.assetKey,
        stationId: st.id,
        code: st.code,
        name: st.name,
        sceneId: st.sceneId,
        category: 'Workstation',
        status: st.status,
        captureBox: st.captureBox,
        fovSpec: st.fovSpec,
        description: st.description,
      });
    }
    if (sec.previewAssetKey && sec.captureBox && sec.fovSpec) {
      out.push({
        key: sec.previewAssetKey,
        stationId: null,
        code: sec.code,
        name: sec.name,
        sceneId: sec.id,
        category: 'Macro Sector',
        status: sec.status,
        captureBox: sec.captureBox,
        fovSpec: sec.fovSpec,
        description: sec.summary,
      });
    }
  }
  return out;
}

const gltfLoader = new GLTFLoader();
const hdrLoader = new HDRLoader();
const modelCache = new Map<ModelFileKey, Promise<THREE.Group>>();
let cachedHdrPromise: Promise<THREE.DataTexture> | null = null;
const noopRaycast = () => {};

function markTemplateShared(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      node.geometry.userData.sharedTemplate = true;
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of mats) {
        if (m) m.userData.sharedTemplate = true;
      }
    }
  });
}

function fetchModelTemplate(key: ModelFileKey): Promise<THREE.Group> {
  const hit = modelCache.get(key);
  if (hit) return hit;

  const req = gltfLoader
    .loadAsync(`/models/${key}.glb`)
    .then((gltf) => {
      markTemplateShared(gltf.scene);
      return gltf.scene;
    })
    .catch((err) => {
      modelCache.delete(key);
      throw err;
    });
  modelCache.set(key, req);
  return req;
}

export async function loadCadModel(
  key: ModelFileKey,
  opts: AssetBuildOptions = {}
): Promise<THREE.Group> {
  const template = await fetchModelTemplate(key);
  const clone = template.clone(true);
  const locked = Boolean(opts.locked);
  const enableShadow = opts.castShadow !== false;

  clone.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.castShadow = enableShadow && !locked;
    node.receiveShadow = true;

    if (locked) {
      const srcMat = Array.isArray(node.material) ? node.material[0] : node.material;
      const baseColor =
        srcMat instanceof THREE.MeshStandardMaterial
          ? srcMat.color.clone().lerp(new THREE.Color(0x1e293b), 0.62)
          : new THREE.Color(0x1e293b);
      node.material = new THREE.MeshStandardMaterial({
        color: baseColor,
        metalness: 0.45,
        roughness: 0.48,
        transparent: true,
        opacity: 0.42,
      });
    }
  });

  return clone;
}

export function applyStudioHdr(scene: THREE.Scene): Promise<void> {
  if (!cachedHdrPromise) {
    cachedHdrPromise = hdrLoader
      .loadAsync('/models/studio_env.hdr')
      .then((tex) => {
        tex.mapping = THREE.EquirectangularReflectionMapping;
        return tex;
      })
      .catch((err) => {
        cachedHdrPromise = null;
        throw err;
      });
  }
  return cachedHdrPromise.then((hdrTex) => {
    scene.environment = hdrTex;
    scene.environmentIntensity = 1.08;
  });
}

export function setupStudioLighting(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  opts: { shadowExtent: number }
): () => void {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x0f172a, 0.65);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xf8fafc, 2.35);
  keyLight.position.set(11, 20, 13);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  const ext = opts.shadowExtent;
  keyLight.shadow.camera.left = -ext;
  keyLight.shadow.camera.right = ext;
  keyLight.shadow.camera.top = ext;
  keyLight.shadow.camera.bottom = -ext;
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 56;
  keyLight.shadow.normalBias = 0.022;
  keyLight.shadow.bias = -0.0002;
  keyLight.shadow.intensity = 0.72;
  keyLight.shadow.camera.updateProjectionMatrix();
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.95);
  rimLight.position.set(-13, 11, -11);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xfef08a, 0.28);
  fillLight.position.set(-4, 9, 14);
  scene.add(fillLight);

  return () => {
    keyLight.shadow.dispose();
  };
}

export function createCaptureBoundary(
  w: number,
  h: number,
  d: number,
  opts: { active: boolean; selected: boolean; locked: boolean }
): THREE.Group {
  const g = new THREE.Group();
  const color = opts.locked
    ? 0x334155
    : opts.selected
      ? 0xfcee09
      : opts.active
        ? 0x64748b
        : 0x475569;
  const opacity = opts.locked ? 0.3 : opts.selected ? 0.95 : 0.45;

  const padGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.015, d));
  const padLine = new THREE.LineSegments(
    padGeo,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity })
  );
  padLine.position.y = 0.024;
  padLine.raycast = noopRaycast;
  g.add(padLine);

  if (opts.selected && !opts.locked) {
    const glowPad = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({
        color: 0xfcee09,
        transparent: true,
        opacity: 0.07,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    glowPad.rotation.x = -Math.PI / 2;
    glowPad.position.y = 0.02;
    glowPad.raycast = noopRaycast;
    g.add(glowPad);
  }

  const arm = Math.min(w, h, d) * 0.12;
  const verts: number[] = [];
  const hw = w / 2;
  const hd = d / 2;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (const y0 of [0.035, h]) {
        const sy = y0 === 0.035 ? 1 : -1;
        const cx = sx * hw;
        const cz = sz * hd;
        verts.push(cx, y0, cz, cx - sx * arm, y0, cz);
        verts.push(cx, y0, cz, cx, y0 + sy * arm, cz);
        verts.push(cx, y0, cz, cx, y0, cz - sz * arm);
      }
    }
  }
  const bGeo = new THREE.BufferGeometry();
  bGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  const cornerLines = new THREE.LineSegments(
    bGeo,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity })
  );
  cornerLines.raycast = noopRaycast;
  g.add(cornerLines);

  return g;
}

export function disposeInstance(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      if (!obj.geometry.userData?.sharedTemplate) {
        obj.geometry.dispose();
      }
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) {
          if (m && !m.userData?.sharedTemplate) m.dispose();
        }
      } else if (obj.material && !obj.material.userData?.sharedTemplate) {
        obj.material.dispose();
      }
    }
  });
}
