import * as THREE from 'three';
import type { AssetModelKey, AvailabilityStatus, SceneId, SceneSector } from '../types';

export interface AssetBuildOptions {
  locked?: boolean;
  selected?: boolean;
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

interface Palette {
  body: THREE.MeshStandardMaterial;
  panel: THREE.MeshStandardMaterial;
  alloy: THREE.MeshStandardMaterial;
  accent: THREE.MeshBasicMaterial;
  edge: THREE.LineBasicMaterial;
  edgeBright: THREE.LineBasicMaterial;
}

function makePalette(opts: AssetBuildOptions): Palette {
  const locked = Boolean(opts.locked);
  const selected = Boolean(opts.selected);

  if (locked) {
    return {
      body: new THREE.MeshStandardMaterial({
        color: 0x0b1019,
        roughness: 0.7,
        metalness: 0.3,
        transparent: true,
        opacity: 0.36,
      }),
      panel: new THREE.MeshStandardMaterial({
        color: 0x111827,
        roughness: 0.6,
        metalness: 0.35,
        transparent: true,
        opacity: 0.32,
      }),
      alloy: new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.5,
        metalness: 0.4,
        transparent: true,
        opacity: 0.38,
      }),
      accent: new THREE.MeshBasicMaterial({
        color: 0x475569,
        transparent: true,
        opacity: 0.5,
      }),
      edge: new THREE.LineBasicMaterial({
        color: 0x334155,
        transparent: true,
        opacity: 0.55,
      }),
      edgeBright: new THREE.LineBasicMaterial({
        color: 0x475569,
        transparent: true,
        opacity: 0.7,
      }),
    };
  }

  return {
    body: new THREE.MeshStandardMaterial({
      color: selected ? 0x151d2c : 0x0f1521,
      roughness: 0.38,
      metalness: 0.68,
    }),
    panel: new THREE.MeshStandardMaterial({
      color: selected ? 0x1e293d : 0x172030,
      roughness: 0.32,
      metalness: 0.72,
    }),
    alloy: new THREE.MeshStandardMaterial({
      color: selected ? 0x94a3b8 : 0x64748b,
      roughness: 0.25,
      metalness: 0.85,
    }),
    accent: new THREE.MeshBasicMaterial({
      color: 0xfcee09,
    }),
    edge: new THREE.LineBasicMaterial({
      color: selected ? 0xfcee09 : 0x3b4a63,
      transparent: true,
      opacity: selected ? 0.95 : 0.72,
    }),
    edgeBright: new THREE.LineBasicMaterial({
      color: selected ? 0xfcee09 : 0xf1f5f9,
      transparent: true,
      opacity: selected ? 1 : 0.85,
    }),
  };
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  edgeMat?: THREE.LineBasicMaterial
): THREE.Mesh {
  const geom = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(x, y, z);
  if (edgeMat) {
    const edges = new THREE.EdgesGeometry(geom, 24);
    mesh.add(new THREE.LineSegments(edges, edgeMat));
  }
  parent.add(mesh);
  return mesh;
}

function addCyl(
  parent: THREE.Object3D,
  rt: number,
  rb: number,
  h: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  edgeMat?: THREE.LineBasicMaterial
): THREE.Mesh {
  const geom = new THREE.CylinderGeometry(rt, rb, h, segs);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(x, y, z);
  if (edgeMat) {
    const edges = new THREE.EdgesGeometry(geom, 32);
    mesh.add(new THREE.LineSegments(edges, edgeMat));
  }
  parent.add(mesh);
  return mesh;
}

export function createCaptureBoundary(
  w: number,
  h: number,
  d: number,
  opts: { active: boolean; selected: boolean; locked: boolean }
): THREE.Group {
  const g = new THREE.Group();
  const color = opts.locked ? 0x334155 : opts.selected ? 0xfcee09 : opts.active ? 0x94a3b8 : 0x475569;
  const opacity = opts.locked ? 0.35 : opts.selected ? 1.0 : 0.62;

  const padGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.02, d));
  const padLine = new THREE.LineSegments(
    padGeo,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity })
  );
  padLine.position.y = 0.02;
  g.add(padLine);

  if (opts.selected && !opts.locked) {
    const glowPad = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({
        color: 0xfcee09,
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
      })
    );
    glowPad.rotation.x = -Math.PI / 2;
    glowPad.position.y = 0.015;
    g.add(glowPad);
  }

  const arm = Math.min(w, h, d) * 0.16;
  const verts: number[] = [];
  const hw = w / 2;
  const hd = d / 2;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (const y0 of [0.04, h]) {
        const sy = y0 === 0.04 ? 1 : -1;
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
  g.add(
    new THREE.LineSegments(
      bGeo,
      new THREE.LineBasicMaterial({ color, transparent: true, opacity })
    )
  );

  return g;
}

export function buildAssetModel(key: AssetModelKey, opts: AssetBuildOptions = {}): THREE.Group {
  const g = new THREE.Group();
  const p = makePalette(opts);

  switch (key) {
    case 'pos_counter': {
      addBox(g, 2.2, 0.92, 0.86, 0, 0.46, 0, p.body, p.edge);
      addBox(g, 0.72, 0.92, 0.68, -0.74, 0.46, 0.62, p.body, p.edge);
      addBox(g, 2.26, 0.06, 0.94, 0, 0.95, 0, p.panel, p.edgeBright);
      addBox(g, 0.14, 0.24, 0.14, 0.35, 1.1, -0.05, p.alloy, p.edge);
      const scr = addBox(g, 0.52, 0.34, 0.04, 0.35, 1.28, -0.02, p.panel, p.edgeBright);
      scr.rotation.x = -0.32;
      const custScr = addBox(g, 0.3, 0.2, 0.03, 0.35, 1.18, -0.22, p.panel, p.edge);
      custScr.rotation.x = 0.28;
      addBox(g, 0.16, 0.08, 0.18, -0.1, 1.02, 0.06, p.panel, p.edge);
      const gun = addBox(g, 0.1, 0.22, 0.18, -0.1, 1.16, 0.04, p.alloy, p.edgeBright);
      gun.rotation.x = 0.35;
      addBox(g, 0.05, 0.03, 0.05, -0.1, 1.05, 0.14, p.accent);
      addBox(g, 0.22, 0.16, 0.24, 0.82, 1.06, 0.05, p.panel, p.edge);
      addBox(g, 0.34, 0.2, 0.26, -0.58, 1.08, 0.04, p.panel, p.edgeBright);
      addBox(g, 0.28, 0.34, 0.2, -0.74, 1.15, 0.58, p.alloy, p.edge);
      break;
    }

    case 'espresso_bar': {
      addBox(g, 2.25, 0.92, 0.88, 0, 0.46, 0, p.body, p.edge);
      addBox(g, 2.3, 0.06, 0.94, 0, 0.95, 0, p.panel, p.edgeBright);
      addBox(g, 1.06, 0.48, 0.54, -0.28, 1.22, -0.1, p.panel, p.edgeBright);
      addBox(g, 0.98, 0.06, 0.46, -0.28, 1.49, -0.1, p.alloy, p.edge);
      for (const gx of [-0.52, -0.04]) {
        addCyl(g, 0.09, 0.09, 0.1, 16, gx, 1.18, 0.2, p.alloy, p.edge);
        const pf = addBox(g, 0.05, 0.05, 0.28, gx, 1.16, 0.34, p.body, p.edgeBright);
        pf.rotation.y = 0.15;
      }
      addBox(g, 0.08, 0.03, 0.02, -0.28, 1.38, 0.18, p.accent);
      addBox(g, 0.26, 0.38, 0.28, 0.52, 1.17, -0.08, p.panel, p.edge);
      addCyl(g, 0.15, 0.09, 0.26, 16, 0.52, 1.49, -0.08, p.alloy, p.edgeBright);
      addBox(g, 0.38, 0.02, 0.28, 0.52, 0.99, 0.24, p.body, p.edge);
      addCyl(g, 0.045, 0.055, 0.11, 14, 0.52, 1.05, 0.24, p.alloy, p.edgeBright);
      addCyl(g, 0.06, 0.045, 0.28, 14, -0.94, 1.12, 0.1, p.alloy, p.edge);
      break;
    }

    case 'dish_bay': {
      addBox(g, 1.42, 0.88, 0.84, 0.42, 0.44, -0.04, p.body, p.edge);
      addBox(g, 1.42, 0.28, 0.08, 0.42, 1.02, -0.42, p.panel, p.edge);
      addCyl(g, 0.025, 0.025, 0.38, 10, 0.2, 1.08, -0.34, p.alloy);
      addBox(g, 0.04, 0.04, 0.24, 0.2, 1.26, -0.24, p.alloy, p.edgeBright);
      addBox(g, 0.58, 0.12, 0.52, 0.78, 0.94, 0, p.panel, p.edgeBright);
      for (let i = 0; i < 5; i++) {
        const plate = addCyl(g, 0.16, 0.16, 0.02, 18, 0.58 + i * 0.09, 1.06, 0, p.alloy, p.edgeBright);
        plate.rotation.z = Math.PI / 2 - 0.14;
      }
      addBox(g, 0.06, 0.04, 0.06, 1.06, 0.95, 0.26, p.accent);
      addCyl(g, 0.06, 0.24, 0.74, 14, -0.78, 0.37, 0.12, p.panel, p.edge);
      addBox(g, 0.84, 0.05, 0.84, -0.78, 0.76, 0.12, p.body, p.edgeBright);
      addBox(g, 0.48, 0.16, 0.36, -0.76, 0.86, 0.12, p.panel, p.edge);
      break;
    }

    case 'hot_prep': {
      addBox(g, 2.2, 0.9, 0.86, 0, 0.45, 0, p.body, p.edge);
      addBox(g, 0.06, 0.64, 0.06, -0.95, 1.22, -0.24, p.alloy, p.edge);
      addBox(g, 0.06, 0.64, 0.06, 0.95, 1.22, -0.24, p.alloy, p.edge);
      addBox(g, 2.02, 0.06, 0.24, 0, 1.54, -0.14, p.panel, p.edgeBright);
      for (const lx of [-0.58, 0, 0.58]) {
        addCyl(g, 0.05, 0.14, 0.14, 12, lx, 1.44, -0.12, p.alloy, p.edge);
        addBox(g, 0.36, 0.08, 0.28, lx, 0.94, 0.08, p.panel, p.edge);
      }
      break;
    }

    case 'retail_gondola': {
      addBox(g, 2.1, 0.14, 0.86, 0, 0.07, 0, p.body, p.edge);
      addBox(g, 2.06, 1.76, 0.08, 0, 0.95, -0.34, p.body, p.edgeBright);
      for (const ux of [-0.98, 0, 0.98]) {
        addBox(g, 0.05, 1.78, 0.12, ux, 0.96, -0.3, p.alloy, p.edge);
      }
      for (const [idx, sy] of [0.54, 1.02, 1.48].entries()) {
        addBox(g, 2.02, 0.04, 0.58, 0, sy, -0.04, p.panel, p.edgeBright);
        for (let b = 0; b < 6; b++) {
          if (idx === 1 && b === 4) continue;
          addBox(g, 0.24, 0.28, 0.36, -0.78 + b * 0.31, sy + 0.16, -0.06, p.alloy, p.edge);
        }
      }
      addBox(g, 0.14, 0.05, 0.03, 0.44, 1.02, 0.26, p.accent);
      addBox(g, 0.56, 0.28, 0.42, 0.55, 0.14, 0.54, p.panel, p.edgeBright);
      break;
    }

    case 'retail_checkout': {
      addBox(g, 2.2, 0.9, 0.88, 0, 0.45, 0, p.body, p.edge);
      addBox(g, 2.24, 0.05, 0.92, 0, 0.925, 0, p.panel, p.edgeBright);
      addBox(g, 0.46, 0.02, 0.42, -0.22, 0.96, 0.04, p.alloy, p.edgeBright);
      addBox(g, 0.44, 0.24, 0.1, -0.22, 1.07, -0.22, p.panel, p.edge);
      addCyl(g, 0.025, 0.025, 0.26, 10, -0.78, 1.08, 0.22, p.alloy);
      addBox(g, 0.16, 0.04, 0.22, -0.78, 1.21, 0.22, p.panel, p.edge);
      addBox(g, 0.42, 0.44, 0.26, 0.56, 1.17, 0.06, p.body, p.edgeBright);
      addBox(g, 0.04, 0.14, 0.03, 0.64, 1.38, 0.2, p.accent);
      addBox(g, 0.28, 0.18, 0.22, 0.08, 1.04, 0.12, p.alloy, p.edge);
      break;
    }

    case 'apparel_table': {
      addBox(g, 1.44, 0.78, 0.92, -0.34, 0.39, 0.08, p.body, p.edge);
      addBox(g, 1.52, 0.06, 0.98, -0.34, 0.81, 0.08, p.panel, p.edgeBright);
      for (let s = 0; s < 3; s++) {
        addBox(g, 0.36, 0.06, 0.42, -0.78, 0.87 + s * 0.065, 0.08, p.alloy, p.edge);
      }
      addBox(g, 0.56, 0.04, 0.52, -0.02, 0.86, 0.1, p.panel, p.edgeBright);
      addBox(g, 0.06, 0.03, 0.06, 0.18, 0.89, 0.28, p.accent);
      addBox(g, 0.05, 1.48, 0.05, 0.66, 0.74, -0.28, p.alloy, p.edge);
      addBox(g, 0.05, 1.48, 0.05, 0.66, 0.74, 0.42, p.alloy, p.edge);
      addBox(g, 0.05, 0.05, 0.76, 0.66, 1.46, 0.07, p.alloy, p.edgeBright);
      for (const hz of [-0.14, 0.06, 0.26]) {
        addBox(g, 0.34, 0.68, 0.08, 0.66, 1.02, hz, p.body, p.edge);
      }
      break;
    }

    case 'beverage_cooler': {
      addBox(g, 1.68, 1.96, 0.84, 0, 0.98, 0, p.body, p.edgeBright);
      addBox(g, 1.62, 0.24, 0.86, 0, 1.84, 0.02, p.panel, p.edge);
      addBox(g, 0.76, 1.52, 0.04, -0.4, 0.86, 0.43, p.panel, p.edgeBright);
      addBox(g, 0.76, 1.52, 0.04, 0.4, 0.86, 0.43, p.panel, p.edgeBright);
      for (const sy of [0.42, 0.78, 1.14, 1.46]) {
        addBox(g, 1.5, 0.03, 0.68, 0, sy, 0, p.alloy, p.edge);
      }
      break;
    }

    case 'factory_assembly': {
      for (const lx of [-1.02, 1.02]) {
        for (const lz of [-0.42, 0.42]) {
          addBox(g, 0.08, 0.82, 0.08, lx, 0.41, lz, p.panel, p.edge);
        }
      }
      addBox(g, 2.24, 0.08, 1.04, 0, 0.86, 0, p.body, p.edgeBright);
      addBox(g, 0.06, 0.86, 0.06, -1.04, 1.33, -0.42, p.alloy, p.edge);
      addBox(g, 0.06, 0.86, 0.06, 1.04, 1.33, -0.42, p.alloy, p.edge);
      addBox(g, 2.18, 0.06, 0.08, 0, 1.74, -0.42, p.alloy, p.edgeBright);
      addCyl(g, 0.2, 0.24, 0.14, 18, -0.58, 0.97, -0.14, p.panel, p.edgeBright);
      addCyl(g, 0.14, 0.16, 0.22, 16, -0.58, 1.15, -0.14, p.alloy, p.edge);
      const upperArm = addBox(g, 0.12, 0.56, 0.12, -0.44, 1.44, -0.14, p.panel, p.edgeBright);
      upperArm.rotation.z = -0.46;
      const foreArm = addBox(g, 0.48, 0.1, 0.1, -0.12, 1.62, -0.04, p.alloy, p.edgeBright);
      foreArm.rotation.z = -0.22;
      addCyl(g, 0.04, 0.03, 0.2, 12, 0.1, 1.46, 0.02, p.body, p.edgeBright);
      addBox(g, 0.38, 0.16, 0.34, 0.14, 0.98, 0.08, p.alloy, p.edgeBright);
      addCyl(g, 0.11, 0.11, 0.14, 16, 0.14, 1.12, 0.08, p.body, p.edgeBright);
      addBox(g, 0.07, 0.04, 0.07, 0.14, 1.2, 0.08, p.accent);
      addBox(g, 0.38, 0.08, 0.28, 0.72, 0.94, 0.14, p.panel, p.edge);
      break;
    }

    case 'factory_conveyor': {
      for (const lx of [-1.05, 0, 1.05]) {
        for (const lz of [-0.36, 0.36]) {
          addBox(g, 0.07, 0.76, 0.07, lx, 0.38, lz, p.panel, p.edge);
        }
      }
      addBox(g, 2.46, 0.12, 0.08, 0, 0.8, -0.38, p.body, p.edgeBright);
      addBox(g, 2.46, 0.12, 0.08, 0, 0.8, 0.38, p.body, p.edgeBright);
      for (let r = 0; r < 11; r++) {
        const roller = addCyl(g, 0.042, 0.042, 0.68, 12, -1.05 + r * 0.21, 0.81, 0, p.alloy);
        roller.rotation.x = Math.PI / 2;
      }
      addBox(g, 0.08, 0.62, 0.88, -0.58, 1.16, 0, p.panel, p.edgeBright);
      addBox(g, 0.58, 0.24, 0.5, 0.18, 0.98, 0, p.body, p.edgeBright);
      addBox(g, 0.14, 0.05, 0.04, 0.18, 1.1, 0.26, p.accent);
      addCyl(g, 0.08, 0.08, 0.09, 14, 0.08, 0.94, -0.06, p.alloy, p.edge);
      addCyl(g, 0.08, 0.08, 0.09, 14, 0.28, 0.94, 0.08, p.alloy, p.edge);
      addBox(g, 0.48, 0.2, 0.44, 0.88, 0.96, 0, p.panel, p.edge);
      break;
    }

    case 'factory_rack': {
      addBox(g, 1.24, 0.1, 0.92, -0.18, 0.05, 0, p.body, p.edge);
      addBox(g, 1.16, 1.92, 0.84, -0.18, 1.06, 0, p.body, p.edgeBright);
      for (const sy of [0.38, 0.68, 0.98, 1.28, 1.58, 1.82]) {
        addBox(g, 1.04, 0.16, 0.76, -0.18, sy, 0.03, p.panel, p.edge);
      }
      addBox(g, 0.12, 0.04, 0.03, 0.24, 1.28, 0.43, p.accent);
      addBox(g, 0.54, 0.96, 0.64, 0.74, 0.48, 0.08, p.panel, p.edgeBright);
      for (const offset of [-0.08, 0.06, 0.18]) {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.32, 1.28 + offset * 0.6, 0.42),
          new THREE.Vector3(0.56, 1.12, 0.48 + offset * 0.4),
          new THREE.Vector3(0.72, 0.98, 0.18 + offset),
        ]);
        const tubeGeo = new THREE.TubeGeometry(curve, 16, 0.022, 8, false);
        g.add(new THREE.Mesh(tubeGeo, p.alloy));
      }
      break;
    }

    case 'factory_aoi': {
      addBox(g, 1.8, 0.84, 0.96, 0, 0.42, 0, p.body, p.edge);
      addBox(g, 1.64, 0.68, 0.08, 0, 1.18, -0.34, p.panel, p.edgeBright);
      addBox(g, 1.58, 0.08, 0.68, 0, 1.48, 0, p.alloy, p.edgeBright);
      addCyl(g, 0.08, 0.05, 0.28, 14, 0.12, 1.28, 0.06, p.alloy, p.edge);
      addBox(g, 0.64, 0.04, 0.46, 0.12, 0.87, 0.06, p.panel, p.edge);
      break;
    }

    case 'sector_home': {
      addBox(g, 2.2, 0.88, 1.0, -0.5, 0.44, 0.3, p.body, p.edgeBright);
      addBox(g, 1.1, 0.32, 0.7, -0.5, 1.68, 0.3, p.panel, p.edge);
      addBox(g, 0.82, 0.96, 0.78, 1.2, 0.48, -0.4, p.panel, p.edgeBright);
      addBox(g, 0.82, 0.96, 0.78, 2.1, 0.48, -0.4, p.panel, p.edgeBright);
      break;
    }

    case 'sector_warehouse': {
      for (const rz of [-1.1, 0.9]) {
        addBox(g, 3.4, 2.1, 0.82, -0.2, 1.05, rz, p.body, p.edgeBright);
        addBox(g, 3.3, 0.05, 0.8, -0.2, 0.75, rz, p.alloy, p.edge);
        addBox(g, 3.3, 0.05, 0.8, -0.2, 1.45, rz, p.alloy, p.edge);
      }
      addBox(g, 0.96, 0.26, 0.72, 1.8, 0.16, -0.1, p.panel, p.edgeBright);
      break;
    }

    case 'sector_wetlab': {
      addBox(g, 1.7, 1.88, 0.88, -0.7, 0.94, -0.2, p.body, p.edgeBright);
      addBox(g, 1.8, 0.86, 0.84, 1.2, 0.43, 0.2, p.panel, p.edge);
      addCyl(g, 0.22, 0.26, 0.28, 14, 1.1, 1.0, 0.2, p.alloy, p.edgeBright);
      break;
    }
  }

  return g;
}

export function disposeObject3D(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh | THREE.LineSegments;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => materials.add(m));
      } else {
        materials.add(mesh.material);
      }
    }
  });

  geometries.forEach((geo) => geo.dispose());
  materials.forEach((mat) => mat.dispose());
}
