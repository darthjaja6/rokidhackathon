import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  SKILL_PALETTE_SLOTS,
  canonicalSkillColorStyle,
  getCanonicalSkillSlot,
} from '../../data/pdiSkillPalette.ts';
import type { PdiDomainCategory } from '../../data/pdiTypes.ts';
import type { PdiConsolidationGraph } from './PdiSankeyDiagram.tsx';

interface PdiDistillationStage3DProps {
  graph: PdiConsolidationGraph;
  selectedCanonicalId: string;
  onSelectCanonical: (canonicalId: string) => void;
  onHoverReadout?: (text: string | null) => void;
}

interface ResolvedStageTokens {
  ground: THREE.Color;
  groundAlt: THREE.Color;
  ink: THREE.Color;
  inkSoft: THREE.Color;
  hairline: THREE.Color;
  accent: THREE.Color;
  skills: THREE.Color[];
}

function resolveStageTokens(): ResolvedStageTokens {
  const styles = window.getComputedStyle(document.documentElement);
  const readColor = (varName: string): THREE.Color => {
    const raw = styles.getPropertyValue(varName).trim();
    if (!raw) {
      throw new Error(`Missing CSS custom property ${varName} in tokens.css`);
    }
    return new THREE.Color(raw);
  };

  const skills: THREE.Color[] = [];
  for (let i = 0; i < SKILL_PALETTE_SLOTS; i += 1) {
    skills.push(readColor(`--skill-${i}`));
  }

  return {
    ground: readColor('--ground'),
    groundAlt: readColor('--ground-alt'),
    ink: readColor('--ink'),
    inkSoft: readColor('--ink-soft'),
    hairline: readColor('--hairline'),
    accent: readColor('--accent'),
    skills,
  };
}

function createChamferedRectShape(halfW: number, halfD: number, chamfer: number): THREE.Shape {
  const c = Math.min(chamfer, halfW * 0.45, halfD * 0.45);
  const s = new THREE.Shape();
  s.moveTo(-halfW + c, -halfD);
  s.lineTo(halfW - c, -halfD);
  s.lineTo(halfW, -halfD + c);
  s.lineTo(halfW, halfD - c);
  s.lineTo(halfW - c, halfD);
  s.lineTo(-halfW + c, halfD);
  s.lineTo(-halfW, halfD - c);
  s.lineTo(-halfW, -halfD + c);
  s.closePath();
  return s;
}

function createHexShape(radius: number): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const x = Math.cos(a) * radius;
    const y = Math.sin(a) * radius;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      obj.dispose();
    }
    if (
      obj instanceof THREE.Mesh ||
      obj instanceof THREE.LineSegments ||
      obj instanceof THREE.Line ||
      obj instanceof THREE.InstancedMesh
    ) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) m.dispose();
      } else {
        obj.material.dispose();
      }
    }
  });
}

interface PickableEntry {
  object: THREE.Object3D;
  kind: 'raw' | 'canonical' | 'conduit' | 'domain';
  canonicalId: string;
  label: string;
  anchor: [number, number, number];
  domain?: PdiDomainCategory;
}

interface PulseDescriptor {
  curve: THREE.CatmullRomCurve3;
  canonicalId: string;
  phaseOffset: number;
  baseSpeed: number;
  activeCount: number;
  stage: 'in' | 'out';
}

interface StageDynamicRefs {
  rawEntries: Array<{
    rawId: string;
    canonicalId: string;
    scopedCount: number;
    mat: THREE.MeshStandardMaterial;
    edgeMat: THREE.LineBasicMaterial;
    baseColor: THREE.Color;
    anchor: [number, number, number];
  }>;
  coreEntries: Array<{
    canonicalId: string;
    scopedDemos: number;
    isMerged: boolean;
    mat: THREE.MeshStandardMaterial;
    edgeMat: THREE.LineBasicMaterial;
    collarMat: THREE.MeshStandardMaterial | null;
    baseColor: THREE.Color;
    pos: [number, number, number];
    anchor: [number, number, number];
  }>;
  inConduits: Array<{
    canonicalId: string;
    scopedCount: number;
    mat: THREE.MeshStandardMaterial;
    baseColor: THREE.Color;
  }>;
  outConduits: Array<{
    canonicalId: string;
    domain: PdiDomainCategory;
    scopedSlices: number;
    mat: THREE.MeshStandardMaterial;
    baseColor: THREE.Color;
  }>;
  domainEntries: Array<{
    domain: PdiDomainCategory;
    scopedSlices: number;
    topCanonicalId: string;
    capMat: THREE.MeshStandardMaterial;
    edgeMat: THREE.LineBasicMaterial;
    anchor: [number, number, number];
  }>;
  pulses: PulseDescriptor[];
  pulseMesh: THREE.InstancedMesh | null;
  haloGroup: THREE.Group | null;
}

interface HoverPinState {
  key: string;
  canonicalId: string;
  text: string;
  anchor: [number, number, number];
}

const UNIT_X = new THREE.Vector3(1, 0, 0);

function computeOverviewPose(aspect: number): {
  pos: [number, number, number];
  target: [number, number, number];
} {
  const k = Math.max(1.0, 1.56 / Math.max(aspect, 0.62));
  return {
    pos: [0.5, 14.8 * k, 24.4 * k],
    target: [-0.8, 1.55, 0.0],
  };
}

export function PdiDistillationStage3D({
  graph,
  selectedCanonicalId,
  onSelectCanonical,
  onHoverReadout,
}: PdiDistillationStage3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const pinElsRef = useRef<Map<string, HTMLElement>>(new Map());
  const hoverPinElRef = useRef<HTMLDivElement | null>(null);

  const [autoOrbit, setAutoOrbit] = useState<boolean>(false);
  const [focusMode, setFocusMode] = useState<boolean>(false);
  const [hoverPin, setHoverPin] = useState<HoverPinState | null>(null);

  const selectedCidRef = useRef<string>(selectedCanonicalId);
  const focusModeRef = useRef<boolean>(focusMode);
  const autoOrbitRef = useRef<boolean>(autoOrbit);
  const hoverCidRef = useRef<string | null>(null);
  const hoverAnchorRef = useRef<[number, number, number] | null>(null);
  const callbacksRef = useRef({ onSelectCanonical, onHoverReadout, graph });

  useEffect(() => {
    selectedCidRef.current = selectedCanonicalId;
  }, [selectedCanonicalId]);

  useEffect(() => {
    focusModeRef.current = focusMode;
  }, [focusMode]);

  useEffect(() => {
    autoOrbitRef.current = autoOrbit;
  }, [autoOrbit]);

  useEffect(() => {
    callbacksRef.current = { onSelectCanonical, onHoverReadout, graph };
  }, [onSelectCanonical, onHoverReadout, graph]);

  // Compute deterministic 3D world coordinates for HUD pins & meshes
  const spatialLayout = useMemo(() => {
    const rawTotal = Math.max(1, graph.rawNodes.length);
    const stepPositions: number[] = [];
    let accStep = 0;
    for (let i = 0; i < graph.rawNodes.length; i += 1) {
      if (i > 0) {
        const sameGroup = graph.rawNodes[i].canonicalId === graph.rawNodes[i - 1].canonicalId;
        accStep += sameGroup ? 1.0 : 1.68;
      }
      stepPositions.push(accStep);
    }
    const maxStep = Math.max(1, accStep);

    const rawCoords = graph.rawNodes.map((r, i) => {
      const u = rawTotal === 1 ? 0 : (stepPositions[i] / maxStep) * 2 - 1;
      const theta = u * 1.02;
      const x = -13.6 + (1 - Math.cos(theta)) * 3.3;
      const z = Math.sin(theta) * 14.8;
      const baseY = 2.05 + Math.cos(theta * 0.72) * 0.75;
      const h = 0.44 + Math.sqrt(Math.max(r.scopedCount, 0.35)) * 0.145;
      return {
        node: r,
        x,
        baseY,
        z,
        h,
        portY: baseY + h * 0.5,
        anchor: [x, baseY + h + 0.34, z] as [number, number, number],
      };
    });
    const rawCoordMap = new Map(rawCoords.map((rc) => [rc.node.id, rc]));

    const canTotal = Math.max(1, graph.canonicalNodes.length);
    const prelimCanZ = graph.canonicalNodes.map((c, j) => {
      const v = canTotal === 1 ? 0 : (j / (canTotal - 1)) * 2 - 1;
      const linearZ = v * 11.4;
      const raws = c.rawNodes
        .map((rn) => rawCoordMap.get(rn.id)?.z)
        .filter((val): val is number => val !== undefined);
      const meanRawZ =
        raws.length > 0 ? raws.reduce((a, b) => a + b, 0) / raws.length : linearZ;
      return linearZ * 0.64 + meanRawZ * 0.36;
    });

    // Enforce clean minimum separation along Z (>= 1.06) so zero central cores or collars collide
    for (let j = 1; j < prelimCanZ.length; j += 1) {
      if (prelimCanZ[j] - prelimCanZ[j - 1] < 1.06) {
        prelimCanZ[j] = prelimCanZ[j - 1] + 1.06;
      }
    }
    const zMidShift =
      prelimCanZ.length > 0
        ? (prelimCanZ[0] + prelimCanZ[prelimCanZ.length - 1]) * 0.5
        : 0;

    const coreCoords = graph.canonicalNodes.map((c, j) => {
      const z = prelimCanZ[j] - zMidShift;
      const x = c.isMerged ? -0.95 : -0.15;
      const baseY = 0.08;
      const h = 0.64 + Math.sqrt(Math.max(c.scopedDemos, 0.45)) * 0.16;
      return {
        node: c,
        x,
        baseY,
        z,
        h,
        portY: baseY + h * 0.58,
        anchor: [x, baseY + h + 0.48, z] as [number, number, number],
      };
    });

    const maxDomSlices = Math.max(1, ...graph.domainNodes.map((d) => d.scopedSlices));
    const domTotal = Math.max(1, graph.domainNodes.length);
    const domainCoords = graph.domainNodes.map((d, k) => {
      const v = domTotal === 1 ? 0 : (k / (domTotal - 1)) * 2 - 1;
      const phi = v * 0.66;
      const x = 10.3 - (1 - Math.cos(phi)) * 1.9;
      const z = Math.sin(phi) * 11.8;
      const h = 1.25 + (d.scopedSlices / maxDomSlices) * 1.95;
      const baseY = 0.08;
      return {
        node: d,
        x,
        baseY,
        z,
        h,
        portY: baseY + h * 0.55,
        anchor: [x, baseY + h + 0.44, z] as [number, number, number],
      };
    });

    return { rawCoords, coreCoords, domainCoords };
  }, [graph]);

  const activePins = useMemo(() => {
    const pins: Array<{
      id: string;
      kind: 'core' | 'raw' | 'domain';
      canonicalId: string;
      title: string;
      badge?: string;
      meta: string;
      linked?: boolean;
      anchor: [number, number, number];
      domain?: PdiDomainCategory;
    }> = [];

    const activeCore = spatialLayout.coreCoords.find(
      (c) => c.node.canonicalId === selectedCanonicalId
    );
    if (activeCore) {
      pins.push({
        id: `core-${activeCore.node.canonicalId}`,
        kind: 'core',
        canonicalId: activeCore.node.canonicalId,
        title: activeCore.node.canonicalId,
        badge: activeCore.node.isMerged
          ? `${activeCore.node.mergeCount}→1 MERGE`
          : '1:1 ATOMIC',
        meta: `×${activeCore.node.scopedDemos}`,
        anchor: activeCore.anchor,
      });

      const activeRawSet = new Set(activeCore.node.rawNodes.map((r) => r.id));
      for (const rc of spatialLayout.rawCoords) {
        if (activeRawSet.has(rc.node.id)) {
          pins.push({
            id: `raw-${rc.node.id}`,
            kind: 'raw',
            canonicalId: activeCore.node.canonicalId,
            title: rc.node.id,
            meta: `×${rc.node.scopedCount}`,
            anchor: rc.anchor,
          });
        }
      }
    }

    const activeDomainSlices = new Map<PdiDomainCategory, number>();
    for (const e of graph.domainEdges) {
      if (e.canonicalId === selectedCanonicalId && e.scopedSlices > 0) {
        activeDomainSlices.set(e.domain, e.scopedSlices);
      }
    }

    for (const dc of spatialLayout.domainCoords) {
      const contrib = activeDomainSlices.get(dc.node.domain) ?? 0;
      if (contrib > 0) {
        pins.push({
          id: `dom-${dc.node.domain}`,
          kind: 'domain',
          canonicalId: selectedCanonicalId,
          title: dc.node.domain,
          meta: `×${contrib}/${dc.node.scopedSlices}`,
          linked: true,
          anchor: dc.anchor,
          domain: dc.node.domain,
        });
      }
    }

    return pins;
  }, [spatialLayout, selectedCanonicalId, graph.domainEdges]);

  const activePinsRef = useRef(activePins);
  useEffect(() => {
    activePinsRef.current = activePins;
  }, [activePins]);

  const engineRef = useRef<{
    tokens: ResolvedStageTokens;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    stageGroup: THREE.Group;
    pickables: PickableEntry[];
    dynamic: StageDynamicRefs;
    glide: {
      active: boolean;
      startMs: number;
      durationMs: number;
      fromPos: THREE.Vector3;
      toPos: THREE.Vector3;
      fromTarget: THREE.Vector3;
      toTarget: THREE.Vector3;
    };
  } | null>(null);

  function triggerGlide(toPos: [number, number, number], toTarget: [number, number, number]) {
    const eng = engineRef.current;
    if (!eng) return;
    eng.glide = {
      active: true,
      startMs: performance.now(),
      durationMs: 440,
      fromPos: eng.camera.position.clone(),
      toPos: new THREE.Vector3(...toPos),
      fromTarget: eng.controls.target.clone(),
      toTarget: new THREE.Vector3(...toTarget),
    };
  }

  function applySelectionMaterials() {
    const eng = engineRef.current;
    if (!eng) return;
    const { tokens, dynamic } = eng;
    const focusCid = hoverCidRef.current ?? selectedCidRef.current;
    const selectedCid = selectedCidRef.current;

    const linkedDomains = new Set<PdiDomainCategory>();
    for (const oc of dynamic.outConduits) {
      if (oc.canonicalId === focusCid && oc.scopedSlices > 0) {
        linkedDomains.add(oc.domain);
      }
    }

    for (const r of dynamic.rawEntries) {
      const isFocused = r.canonicalId === focusCid;
      const isEmpty = r.scopedCount === 0;
      r.mat.opacity = isFocused ? 1.0 : isEmpty ? 0.2 : 0.45;
      r.mat.emissive.copy(r.baseColor);
      r.mat.emissiveIntensity = isFocused ? 0.52 : 0.08;
      r.edgeMat.color.copy(r.canonicalId === selectedCid ? tokens.accent : r.baseColor);
      r.edgeMat.opacity = isFocused ? 0.95 : 0.28;
    }

    for (const c of dynamic.coreEntries) {
      const isSelected = c.canonicalId === selectedCid;
      const isFocused = c.canonicalId === focusCid;
      const isEmpty = c.scopedDemos === 0;
      c.mat.opacity = isFocused || isSelected ? 1.0 : isEmpty ? 0.24 : 0.62;
      c.mat.emissive.copy(c.baseColor);
      c.mat.emissiveIntensity = isSelected ? 0.62 : isFocused ? 0.45 : 0.12;
      c.edgeMat.color.copy(isSelected ? tokens.accent : c.baseColor);
      c.edgeMat.opacity = isSelected ? 1.0 : isFocused ? 0.88 : 0.35;
      if (c.collarMat) {
        c.collarMat.color.copy(isSelected ? tokens.accent : c.baseColor);
        c.collarMat.emissive.copy(isSelected ? tokens.accent : c.baseColor);
        c.collarMat.emissiveIntensity = isSelected ? 0.55 : 0.16;
      }

      if (isSelected && dynamic.haloGroup) {
        dynamic.haloGroup.position.set(c.pos[0], 0.06, c.pos[2]);
        dynamic.haloGroup.visible = true;
      }
    }

    for (const ic of dynamic.inConduits) {
      const isFocused = ic.canonicalId === focusCid;
      const isEmpty = ic.scopedCount === 0;
      ic.mat.opacity = isFocused ? 0.86 : isEmpty ? 0.05 : 0.17;
      ic.mat.emissive.copy(ic.baseColor);
      ic.mat.emissiveIntensity = isFocused ? 0.56 : 0.06;
    }

    for (const oc of dynamic.outConduits) {
      const isFocused = oc.canonicalId === focusCid && oc.scopedSlices > 0;
      const isEmpty = oc.scopedSlices === 0;
      oc.mat.opacity = isFocused ? 0.78 : isEmpty ? 0.03 : 0.1;
      oc.mat.emissive.copy(oc.baseColor);
      oc.mat.emissiveIntensity = isFocused ? 0.48 : 0.04;
    }

    const focusSlot = getCanonicalSkillSlot(focusCid);
    const focusColor = tokens.skills[focusSlot] ?? tokens.accent;

    for (const d of dynamic.domainEntries) {
      const isLinked = linkedDomains.has(d.domain);
      d.capMat.color.copy(isLinked ? focusColor : tokens.hairline);
      d.capMat.emissive.copy(isLinked ? focusColor : tokens.groundAlt);
      d.capMat.emissiveIntensity = isLinked ? 0.52 : 0.05;
      d.edgeMat.color.copy(isLinked ? focusColor : tokens.hairline);
      d.edgeMat.opacity = isLinked ? 0.9 : 0.42;
    }

    if (dynamic.pulseMesh) {
      const cTmp = new THREE.Color();
      dynamic.pulses.forEach((p, idx) => {
        const isFocused = p.canonicalId === focusCid;
        const slotColor = tokens.skills[getCanonicalSkillSlot(p.canonicalId)] ?? tokens.accent;
        if (isFocused) {
          cTmp.copy(tokens.accent).lerp(slotColor, 0.28);
        } else {
          cTmp.copy(slotColor);
        }
        dynamic.pulseMesh!.setColorAt(idx, cTmp);
      });
      if (dynamic.pulseMesh.instanceColor) {
        dynamic.pulseMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  // 1. Mount Three.js WebGLRenderer, RoomEnvironment + PMREMGenerator IBL, ACESFilmic, OrbitControls, ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    const canvasHost = canvasHostRef.current;
    if (!container || !canvasHost) return;

    const tokens = resolveStageTokens();
    const scene = new THREE.Scene();
    scene.background = tokens.ground.clone();
    scene.fog = new THREE.FogExp2(tokens.ground.getHex(), 0.014);

    const initW = Math.max(container.clientWidth, 300);
    const initH = Math.max(container.clientHeight, 300);
    const initAspect = initW / initH;
    const initPose = computeOverviewPose(initAspect);

    const camera = new THREE.PerspectiveCamera(38, initAspect, 0.1, 140);
    camera.position.set(...initPose.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    canvasHost.appendChild(renderer.domElement);

    // RoomEnvironment + PMREMGenerator IBL
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 1.12;
    roomEnv.dispose();

    // Studio 3-point + fill lighting
    const hemiLight = new THREE.HemisphereLight(tokens.ink, tokens.groundAlt, 0.62);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(tokens.ink, 2.2);
    keyLight.position.set(9, 21, 14);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -17;
    keyLight.shadow.camera.right = 17;
    keyLight.shadow.camera.top = 16;
    keyLight.shadow.camera.bottom = -16;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 58;
    keyLight.shadow.normalBias = 0.022;
    keyLight.shadow.bias = -0.0002;
    keyLight.shadow.intensity = 0.7;
    keyLight.shadow.camera.updateProjectionMatrix();
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(tokens.inkSoft, 0.92);
    rimLight.position.set(-15, 12, -11);
    scene.add(rimLight);

    const accentFill = new THREE.DirectionalLight(tokens.accent, 0.22);
    accentFill.position.set(-5, 8, 15);
    scene.add(accentFill);

    // Chassis Deck & Precision Datum Grid
    const chassisGroup = new THREE.Group();
    const floorMat = new THREE.MeshStandardMaterial({
      color: tokens.ground.clone().lerp(tokens.groundAlt, 0.55),
      metalness: 0.35,
      roughness: 0.78,
    });
    const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(46, 36), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = true;
    chassisGroup.add(floorMesh);

    const subGridColor = tokens.ground.clone().lerp(tokens.hairline, 0.44);
    const gridHelper = new THREE.GridHelper(44, 44, tokens.hairline, subGridColor);
    gridHelper.position.y = 0.02;
    chassisGroup.add(gridHelper);
    scene.add(chassisGroup);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.minPolarAngle = Math.PI * 0.08;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.minDistance = 6.5;
    controls.maxDistance = 42;
    controls.target.set(...initPose.target);
    controls.update();

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    engineRef.current = {
      tokens,
      scene,
      camera,
      renderer,
      controls,
      stageGroup,
      pickables: [],
      dynamic: {
        rawEntries: [],
        coreEntries: [],
        inConduits: [],
        outConduits: [],
        domainEntries: [],
        pulses: [],
        pulseMesh: null,
        haloGroup: null,
      },
      glide: {
        active: false,
        startMs: 0,
        durationMs: 440,
        fromPos: camera.position.clone(),
        toPos: camera.position.clone(),
        fromTarget: controls.target.clone(),
        toTarget: controls.target.clone(),
      },
    };

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    function hitTest(clientX: number, clientY: number): PickableEntry | null {
      const eng = engineRef.current;
      if (!eng || !container) return null;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, eng.camera);

      let best: PickableEntry | null = null;
      let bestDist = Infinity;
      for (const item of eng.pickables) {
        const hits = raycaster.intersectObject(item.object, true);
        if (hits.length > 0 && hits[0].distance < bestDist) {
          bestDist = hits[0].distance;
          best = item;
        }
      }
      return best;
    }

    function onPointerDown(e: PointerEvent) {
      downX = e.clientX;
      downY = e.clientY;
      if (engineRef.current) {
        engineRef.current.glide.active = false;
      }
    }

    function onPointerMove(e: PointerEvent) {
      const hit = hitTest(e.clientX, e.clientY);
      renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
      const nextCid = hit ? hit.canonicalId : null;
      if (hoverCidRef.current !== nextCid) {
        hoverCidRef.current = nextCid;
        applySelectionMaterials();
      }
      if (hit) {
        hoverAnchorRef.current = hit.anchor;
        setHoverPin((prev) =>
          prev?.key === hit.label
            ? prev
            : {
                key: hit.label,
                canonicalId: hit.canonicalId,
                text: hit.label,
                anchor: hit.anchor,
              }
        );
        callbacksRef.current.onHoverReadout?.(hit.label);
      } else {
        hoverAnchorRef.current = null;
        setHoverPin(null);
        callbacksRef.current.onHoverReadout?.(null);
      }
    }

    function onPointerLeave() {
      renderer.domElement.style.cursor = 'grab';
      if (hoverCidRef.current !== null) {
        hoverCidRef.current = null;
        applySelectionMaterials();
      }
      hoverAnchorRef.current = null;
      setHoverPin(null);
      callbacksRef.current.onHoverReadout?.(null);
    }

    function onPointerUp(e: PointerEvent) {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const hit = hitTest(e.clientX, e.clientY);
      if (!hit) return;

      if (hit.kind === 'domain' && hit.domain) {
        const curGraph = callbacksRef.current.graph;
        const candidates = curGraph.domainEdges
          .filter((ed) => ed.domain === hit.domain && ed.scopedSlices > 0)
          .sort((a, b) => b.scopedSlices - a.scopedSlices);
        if (candidates.length > 0) {
          const curIdx = candidates.findIndex((c) => c.canonicalId === selectedCidRef.current);
          const nextIdx = curIdx >= 0 ? (curIdx + 1) % candidates.length : 0;
          callbacksRef.current.onSelectCanonical(candidates[nextIdx].canonicalId);
          return;
        }
      }
      callbacksRef.current.onSelectCanonical(hit.canonicalId);
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const resizeObs = new ResizeObserver(() => {
      if (!container) return;
      const nw = Math.max(container.clientWidth, 260);
      const nh = Math.max(container.clientHeight, 260);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh, false);
    });
    resizeObs.observe(container);

    let rafId = 0;
    const projVec = new THREE.Vector3();
    const pulsePos = new THREE.Vector3();
    const pulseTan = new THREE.Vector3();
    const pulseQuat = new THREE.Quaternion();
    const pulseScale = new THREE.Vector3();
    const pulseMat4 = new THREE.Matrix4();
    const t0 = performance.now();

    function computeScreenAnchor(
      anchor: [number, number, number],
      cw: number,
      ch: number,
      yOffsetPx: number
    ): { sx: number; sy: number } | null {
      projVec.set(anchor[0], anchor[1], anchor[2]);
      projVec.project(camera);
      const visible =
        projVec.z < 1 &&
        projVec.x > -1.03 &&
        projVec.x < 1.03 &&
        projVec.y > -1.03 &&
        projVec.y < 1.03;
      if (!visible) return null;
      const sx = Math.max(76, Math.min(cw - 76, (projVec.x * 0.5 + 0.5) * cw));
      const sy = Math.max(54, Math.min(ch - 44, (-projVec.y * 0.5 + 0.5) * ch + yOffsetPx));
      return { sx, sy };
    }

    function animate() {
      rafId = window.requestAnimationFrame(animate);
      const eng = engineRef.current;
      if (!eng || !container) return;

      const now = performance.now();
      const elapsedS = (now - t0) * 0.001;

      if (eng.glide.active) {
        const u = Math.min(1, (now - eng.glide.startMs) / eng.glide.durationMs);
        const ease = 1 - Math.pow(1 - u, 3);
        eng.camera.position.lerpVectors(eng.glide.fromPos, eng.glide.toPos, ease);
        eng.controls.target.lerpVectors(eng.glide.fromTarget, eng.glide.toTarget, ease);
        if (u >= 1) eng.glide.active = false;
      }

      eng.controls.autoRotate = autoOrbitRef.current && !eng.glide.active;
      eng.controls.autoRotateSpeed = 0.55;
      eng.controls.update();

      // Update Instanced Glowing Energy Pulses along 3D Spline Conduits
      const focusCid = hoverCidRef.current ?? selectedCidRef.current;
      const { pulseMesh, pulses, haloGroup } = eng.dynamic;
      if (pulseMesh && pulses.length > 0) {
        for (let i = 0; i < pulses.length; i += 1) {
          const p = pulses[i];
          if (p.activeCount <= 0) {
            pulseMat4.makeScale(0, 0, 0);
            pulseMesh.setMatrixAt(i, pulseMat4);
            continue;
          }
          const isFocused = p.canonicalId === focusCid;
          const speed = p.baseSpeed * (isFocused ? 1.65 : 0.68);
          const u = (p.phaseOffset + elapsedS * speed) % 1;
          p.curve.getPointAt(u, pulsePos);
          p.curve.getTangentAt(u, pulseTan);
          pulseQuat.setFromUnitVectors(UNIT_X, pulseTan);
          const s = isFocused ? 1.55 : 0.55;
          pulseScale.set(s * 1.9, s * 0.85, s * 0.85);
          pulseMat4.compose(pulsePos, pulseQuat, pulseScale);
          pulseMesh.setMatrixAt(i, pulseMat4);
        }
        pulseMesh.instanceMatrix.needsUpdate = true;
      }

      if (haloGroup && haloGroup.visible) {
        haloGroup.rotation.y = elapsedS * 0.65;
      }

      renderer.render(scene, camera);

      const cw = container.clientWidth;
      const ch = container.clientHeight;
      const minPinGap = 25;
      const minTopY = 58;
      const maxBotY = Math.max(minTopY + 40, ch - 44);

      const laneBuckets: Record<
        'raw' | 'core' | 'domain',
        Array<{ el: HTMLElement; sx: number; sy: number }>
      > = {
        raw: [],
        core: [],
        domain: [],
      };

      for (const pin of activePinsRef.current) {
        const el = pinElsRef.current.get(pin.id) ?? null;
        if (!el) continue;
        const pt = computeScreenAnchor(pin.anchor, cw, ch, 0);
        if (!pt) {
          el.style.display = 'none';
          continue;
        }
        laneBuckets[pin.kind].push({ el, sx: pt.sx, sy: pt.sy });
      }

      // Two-pass vertical de-overlap per spatial stage column so HUD pins never pile up
      for (const lane of ['raw', 'core', 'domain'] as const) {
        const items = laneBuckets[lane];
        if (items.length === 0) continue;
        items.sort((a, b) => a.sy - b.sy);

        for (let i = 1; i < items.length; i += 1) {
          if (items[i].sy - items[i - 1].sy < minPinGap) {
            items[i].sy = items[i - 1].sy + minPinGap;
          }
        }
        if (items[items.length - 1].sy > maxBotY) {
          items[items.length - 1].sy = maxBotY;
          for (let i = items.length - 2; i >= 0; i -= 1) {
            if (items[i + 1].sy - items[i].sy < minPinGap) {
              items[i].sy = Math.max(minTopY, items[i + 1].sy - minPinGap);
            }
          }
        }

        for (const item of items) {
          item.el.style.display = 'inline-flex';
          item.el.style.transform = `translate3d(${item.sx.toFixed(1)}px, ${item.sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        }
      }

      if (hoverAnchorRef.current && hoverPinElRef.current) {
        const hPt = computeScreenAnchor(hoverAnchorRef.current, cw, ch, -12);
        if (hPt) {
          hoverPinElRef.current.style.display = 'inline-flex';
          hoverPinElRef.current.style.transform = `translate3d(${hPt.sx.toFixed(1)}px, ${hPt.sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        } else {
          hoverPinElRef.current.style.display = 'none';
        }
      } else if (hoverPinElRef.current) {
        hoverPinElRef.current.style.display = 'none';
      }
    }

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);

      disposeObjectTree(stageGroup);
      disposeObjectTree(chassisGroup);
      keyLight.shadow.dispose();
      envRT.dispose();
      pmrem.dispose();
      controls.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      engineRef.current = null;
    };
  }, []);

  // 2. Build / Rebuild 3D Prisms, Beveled Cores, Domain Pillars, Spline Conduits & Instanced Pulses on Graph Change
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    const { tokens, stageGroup } = eng;
    disposeObjectTree(stageGroup);
    stageGroup.clear();

    const pickables: PickableEntry[] = [];
    const dynamic: StageDynamicRefs = {
      rawEntries: [],
      coreEntries: [],
      inConduits: [],
      outConduits: [],
      domainEntries: [],
      pulses: [],
      pulseMesh: null,
      haloGroup: null,
    };

    const coreCoordMap = new Map(
      spatialLayout.coreCoords.map((cc) => [cc.node.canonicalId, cc])
    );
    const domCoordMap = new Map(spatialLayout.domainCoords.map((dc) => [dc.node.domain, dc]));

    // Elevated Outer Left Arc Datum Rail
    if (spatialLayout.rawCoords.length > 1) {
      const arcPts = spatialLayout.rawCoords.map(
        (rc) => new THREE.Vector3(rc.x, rc.baseY - 0.08, rc.z)
      );
      const arcCurve = new THREE.CatmullRomCurve3(arcPts);
      const railGeo = new THREE.TubeGeometry(arcCurve, 64, 0.03, 6, false);
      const railMat = new THREE.MeshStandardMaterial({
        color: tokens.hairline,
        metalness: 0.6,
        roughness: 0.4,
      });
      stageGroup.add(new THREE.Mesh(railGeo, railMat));
    }

    // Build 39 Raw Streaming Skill Prisms on Elevated Outer Arc
    for (const rc of spatialLayout.rawCoords) {
      const slot = getCanonicalSkillSlot(rc.node.canonicalId);
      const baseColor = (tokens.skills[slot] ?? tokens.accent).clone();

      const holder = new THREE.Group();
      holder.position.set(rc.x, 0, rc.z);

      // Slim vertical support stem from deck to elevated arc
      const stemGeo = new THREE.CylinderGeometry(0.025, 0.035, rc.baseY, 6);
      const stemMat = new THREE.MeshStandardMaterial({
        color: tokens.groundAlt,
        metalness: 0.5,
        roughness: 0.6,
      });
      const stemMesh = new THREE.Mesh(stemGeo, stemMat);
      stemMesh.position.y = rc.baseY * 0.5;
      holder.add(stemMesh);

      // Hexagonal Prism (diameter 0.27 < 0.44 min arc spacing -> zero mesh overlap)
      const prismGeo = new THREE.CylinderGeometry(0.11, 0.135, rc.h, 6);
      const prismMat = new THREE.MeshStandardMaterial({
        color: baseColor,
        emissive: baseColor.clone(),
        emissiveIntensity: 0.1,
        metalness: 0.42,
        roughness: 0.26,
        transparent: true,
        opacity: 0.85,
      });
      const prismMesh = new THREE.Mesh(prismGeo, prismMat);
      prismMesh.position.y = rc.baseY + rc.h * 0.5;
      prismMesh.castShadow = true;
      prismMesh.receiveShadow = true;
      holder.add(prismMesh);

      const edgeGeo = new THREE.EdgesGeometry(prismGeo);
      const edgeMat = new THREE.LineBasicMaterial({
        color: baseColor.clone(),
        transparent: true,
        opacity: 0.5,
      });
      const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
      edgeLines.position.copy(prismMesh.position);
      holder.add(edgeLines);

      stageGroup.add(holder);

      dynamic.rawEntries.push({
        rawId: rc.node.id,
        canonicalId: rc.node.canonicalId,
        scopedCount: rc.node.scopedCount,
        mat: prismMat,
        edgeMat,
        baseColor,
        anchor: rc.anchor,
      });

      pickables.push({
        object: prismMesh,
        kind: 'raw',
        canonicalId: rc.node.canonicalId,
        label: `RAW: ${rc.node.id} (×${rc.node.scopedCount}) ──▶ ${rc.node.canonicalId}`,
        anchor: rc.anchor,
      });
    }

    // Build 22 Central Beveled Canonical Skill Cores
    for (const cc of spatialLayout.coreCoords) {
      const slot = getCanonicalSkillSlot(cc.node.canonicalId);
      const baseColor = (tokens.skills[slot] ?? tokens.accent).clone();
      const halfSize = cc.node.isMerged ? 0.31 : 0.25;
      const shape = createChamferedRectShape(halfSize, halfSize, 0.085);

      const coreGeo = new THREE.ExtrudeGeometry(shape, {
        depth: cc.h,
        bevelEnabled: true,
        bevelThickness: 0.055,
        bevelSize: 0.05,
        bevelSegments: 3,
      });
      coreGeo.rotateX(-Math.PI / 2);

      const coreMat = new THREE.MeshStandardMaterial({
        color: baseColor,
        emissive: baseColor.clone(),
        emissiveIntensity: 0.18,
        metalness: 0.48,
        roughness: 0.22,
        transparent: true,
        opacity: 0.95,
      });

      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      coreMesh.position.set(cc.x, cc.baseY, cc.z);
      coreMesh.castShadow = true;
      coreMesh.receiveShadow = true;
      stageGroup.add(coreMesh);

      const edgeGeo = new THREE.EdgesGeometry(coreGeo, 24);
      const edgeMat = new THREE.LineBasicMaterial({
        color: baseColor.clone(),
        transparent: true,
        opacity: 0.65,
      });
      const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
      edgeLines.position.copy(coreMesh.position);
      stageGroup.add(edgeLines);

      let collarMat: THREE.MeshStandardMaterial | null = null;
      if (cc.node.isMerged) {
        const collarGeo = new THREE.TorusGeometry(halfSize + 0.1, 0.022, 10, 28);
        collarGeo.rotateX(Math.PI / 2);
        collarMat = new THREE.MeshStandardMaterial({
          color: baseColor.clone(),
          emissive: baseColor.clone(),
          emissiveIntensity: 0.25,
          metalness: 0.65,
          roughness: 0.2,
        });
        const collarMesh = new THREE.Mesh(collarGeo, collarMat);
        collarMesh.position.set(cc.x, cc.portY, cc.z);
        stageGroup.add(collarMesh);
      }

      dynamic.coreEntries.push({
        canonicalId: cc.node.canonicalId,
        scopedDemos: cc.node.scopedDemos,
        isMerged: cc.node.isMerged,
        mat: coreMat,
        edgeMat,
        collarMat,
        baseColor,
        pos: [cc.x, cc.baseY, cc.z],
        anchor: cc.anchor,
      });

      pickables.push({
        object: coreMesh,
        kind: 'canonical',
        canonicalId: cc.node.canonicalId,
        label: `CORE: ${cc.node.canonicalId} (${cc.node.isMerged ? `${cc.node.mergeCount}→1 MERGE` : '1:1 ATOMIC'} · ×${cc.node.scopedDemos} demos)`,
        anchor: cc.anchor,
      });
    }

    // Selection Halo Frame beneath Active Canonical Core
    const haloGroup = new THREE.Group();
    const haloGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.18, 0.04, 1.18));
    const haloMat = new THREE.LineBasicMaterial({ color: tokens.accent.clone() });
    haloGroup.add(new THREE.LineSegments(haloGeo, haloMat));
    stageGroup.add(haloGroup);
    dynamic.haloGroup = haloGroup;

    // Build 6 Right-Hand Physical Scene Domain Pillars
    for (const dc of spatialLayout.domainCoords) {
      const hexShape = createHexShape(0.54);
      const pillarGeo = new THREE.ExtrudeGeometry(hexShape, {
        depth: dc.h,
        bevelEnabled: true,
        bevelThickness: 0.07,
        bevelSize: 0.06,
        bevelSegments: 2,
      });
      pillarGeo.rotateX(-Math.PI / 2);

      const pillarMat = new THREE.MeshStandardMaterial({
        color: tokens.groundAlt.clone().lerp(tokens.hairline, 0.35),
        metalness: 0.56,
        roughness: 0.32,
      });
      const pillarMesh = new THREE.Mesh(pillarGeo, pillarMat);
      pillarMesh.position.set(dc.x, dc.baseY, dc.z);
      pillarMesh.castShadow = true;
      pillarMesh.receiveShadow = true;
      stageGroup.add(pillarMesh);

      const edgeGeo = new THREE.EdgesGeometry(pillarGeo, 20);
      const edgeMat = new THREE.LineBasicMaterial({
        color: tokens.hairline.clone(),
        transparent: true,
        opacity: 0.6,
      });
      const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
      edgeLines.position.copy(pillarMesh.position);
      stageGroup.add(edgeLines);

      const capGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.08, 6);
      const capMat = new THREE.MeshStandardMaterial({
        color: tokens.hairline.clone(),
        emissive: tokens.groundAlt.clone(),
        emissiveIntensity: 0.1,
        metalness: 0.5,
        roughness: 0.25,
      });
      const capMesh = new THREE.Mesh(capGeo, capMat);
      capMesh.position.set(dc.x, dc.baseY + dc.h + 0.08, dc.z);
      stageGroup.add(capMesh);

      dynamic.domainEntries.push({
        domain: dc.node.domain,
        scopedSlices: dc.node.scopedSlices,
        topCanonicalId: dc.node.topCanonicalId,
        capMat,
        edgeMat,
        anchor: dc.anchor,
      });

      pickables.push({
        object: pillarMesh,
        kind: 'domain',
        canonicalId: dc.node.topCanonicalId,
        domain: dc.node.domain,
        label: `DOMAIN: ${dc.node.domain} (${dc.node.scopedSlices} slices · ${dc.node.scopedClips} clips)`,
        anchor: dc.anchor,
      });
    }

    // Build 39 Stage 1 -> Stage 2 CatmullRomCurve3 TubeGeometry Conduits
    for (const rc of spatialLayout.rawCoords) {
      const cc = coreCoordMap.get(rc.node.canonicalId);
      if (!cc) continue;
      const slot = getCanonicalSkillSlot(cc.node.canonicalId);
      const baseColor = (tokens.skills[slot] ?? tokens.accent).clone();

      const p0 = new THREE.Vector3(rc.x + 0.13, rc.portY, rc.z);
      const p1 = new THREE.Vector3(
        rc.x + 3.6,
        rc.portY + 0.36,
        rc.z * 0.85 + cc.z * 0.15
      );
      const p2 = new THREE.Vector3(
        cc.x - 3.0,
        cc.portY + 0.42,
        rc.z * 0.16 + cc.z * 0.84
      );
      const p3 = new THREE.Vector3(cc.x - 0.3, cc.portY, cc.z);

      const curve = new THREE.CatmullRomCurve3([p0, p1, p2, p3]);
      const radius = 0.028 + Math.min(0.052, Math.sqrt(Math.max(rc.node.scopedCount, 0.3)) * 0.0055);
      const tubeGeo = new THREE.TubeGeometry(curve, 30, radius, 8, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: baseColor,
        emissive: baseColor.clone(),
        emissiveIntensity: 0.15,
        metalness: 0.3,
        roughness: 0.25,
        transparent: true,
        opacity: 0.3,
      });
      const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
      stageGroup.add(tubeMesh);

      dynamic.inConduits.push({
        canonicalId: cc.node.canonicalId,
        scopedCount: rc.node.scopedCount,
        mat: tubeMat,
        baseColor,
      });

      const midPt = curve.getPointAt(0.5);
      pickables.push({
        object: tubeMesh,
        kind: 'conduit',
        canonicalId: cc.node.canonicalId,
        label: `CONDUIT: ${rc.node.id} (×${rc.node.scopedCount}) ──▶ ${cc.node.canonicalId}`,
        anchor: [midPt.x, midPt.y + 0.25, midPt.z],
      });

      dynamic.pulses.push(
        {
          curve,
          canonicalId: cc.node.canonicalId,
          phaseOffset: (dynamic.pulses.length * 0.37) % 1,
          baseSpeed: 0.28,
          activeCount: rc.node.scopedCount,
          stage: 'in',
        },
        {
          curve,
          canonicalId: cc.node.canonicalId,
          phaseOffset: (dynamic.pulses.length * 0.37 + 0.5) % 1,
          baseSpeed: 0.28,
          activeCount: rc.node.scopedCount,
          stage: 'in',
        }
      );
    }

    // Build Stage 2 -> Stage 3 CatmullRomCurve3 TubeGeometry Conduits
    graph.domainEdges.forEach((edge, eIdx) => {
      const cc = coreCoordMap.get(edge.canonicalId);
      const dc = domCoordMap.get(edge.domain);
      if (!cc || !dc) return;

      const slot = getCanonicalSkillSlot(cc.node.canonicalId);
      const baseColor = (tokens.skills[slot] ?? tokens.accent).clone();
      const archLift = 0.25 + (eIdx % 4) * 0.14;

      const q0 = new THREE.Vector3(cc.x + 0.34, cc.portY, cc.z);
      const q1 = new THREE.Vector3(
        cc.x + 3.4,
        cc.portY + archLift,
        cc.z * 0.78 + dc.z * 0.22
      );
      const q2 = new THREE.Vector3(
        dc.x - 3.2,
        dc.portY + archLift,
        cc.z * 0.22 + dc.z * 0.78
      );
      const q3 = new THREE.Vector3(dc.x - 0.5, dc.portY, dc.z);

      const curve = new THREE.CatmullRomCurve3([q0, q1, q2, q3]);
      const radius = 0.022 + Math.min(0.048, Math.sqrt(Math.max(edge.scopedSlices, 0.2)) * 0.005);
      const tubeGeo = new THREE.TubeGeometry(curve, 26, radius, 7, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: baseColor,
        emissive: baseColor.clone(),
        emissiveIntensity: 0.1,
        metalness: 0.3,
        roughness: 0.3,
        transparent: true,
        opacity: 0.15,
      });
      const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
      stageGroup.add(tubeMesh);

      dynamic.outConduits.push({
        canonicalId: edge.canonicalId,
        domain: edge.domain,
        scopedSlices: edge.scopedSlices,
        mat: tubeMat,
        baseColor,
      });

      dynamic.pulses.push({
        curve,
        canonicalId: edge.canonicalId,
        phaseOffset: (eIdx * 0.29) % 1,
        baseSpeed: 0.24,
        activeCount: edge.scopedSlices,
        stage: 'out',
      });
    });

    // Build Single InstancedMesh for All Animated Glowing Energy Pulses
    if (dynamic.pulses.length > 0) {
      const pulseGeo = new THREE.OctahedronGeometry(0.085, 1);
      const pulseMat = new THREE.MeshBasicMaterial({
        color: tokens.ink.clone(),
        toneMapped: false,
      });
      const instMesh = new THREE.InstancedMesh(pulseGeo, pulseMat, dynamic.pulses.length);
      instMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      instMesh.raycast = () => {};
      stageGroup.add(instMesh);
      dynamic.pulseMesh = instMesh;
    }

    eng.pickables = pickables;
    eng.dynamic = dynamic;
    applySelectionMaterials();
  }, [spatialLayout, graph.domainEdges]);

  // 3. Synchronize Material Highlighting & Optional Camera Focus When selectedCanonicalId Changes
  useEffect(() => {
    applySelectionMaterials();
    if (focusModeRef.current) {
      const targetCore = spatialLayout.coreCoords.find(
        (c) => c.node.canonicalId === selectedCanonicalId
      );
      if (targetCore) {
        triggerGlide(
          [targetCore.x + 2.2, 6.8, targetCore.z + 10.6],
          [targetCore.x - 2.2, 1.8, targetCore.z]
        );
      }
    }
  }, [selectedCanonicalId, spatialLayout.coreCoords]);

  function handleViewOverview() {
    setFocusMode(false);
    const container = containerRef.current;
    const aspect = container
      ? Math.max(container.clientWidth, 300) / Math.max(container.clientHeight, 300)
      : 1.7;
    const pose = computeOverviewPose(aspect);
    triggerGlide(pose.pos, pose.target);
  }

  function handleViewFocusActive() {
    setFocusMode(true);
    const targetCore = spatialLayout.coreCoords.find(
      (c) => c.node.canonicalId === selectedCanonicalId
    );
    if (targetCore) {
      triggerGlide(
        [targetCore.x + 2.2, 6.8, targetCore.z + 10.6],
        [targetCore.x - 2.2, 1.8, targetCore.z]
      );
    }
  }

  return (
    <div ref={containerRef} className="pdi-stage3d-wrap">
      <div ref={canvasHostRef} className="pdi-stage3d-canvas-host" />

      {/* Top HUD Bar: Spatial Legend & Camera Controls */}
      <div className="pdi-stage3d-hud-top">
        <div className="pdi-stage3d-legend">
          <span className="pdi-stage3d-legend-item">
            <i className="pdi-skill-dot" style={canonicalSkillColorStyle(selectedCanonicalId)} />
            <span>OUTER ARC: {graph.rawNodes.length} RAW PRISMS</span>
          </span>
          <span>──▶</span>
          <span className="pdi-stage3d-legend-item">
            <span>CENTER: {graph.canonicalNodes.length} BEVELED CORES</span>
          </span>
          <span>──▶</span>
          <span className="pdi-stage3d-legend-item">
            <span>RIGHT: {graph.domainNodes.length} DOMAIN PILLARS</span>
          </span>
        </div>

        <div className="pdi-stage3d-controls">
          <button
            type="button"
            className={`pdi-stage3d-ctrl-btn ${!focusMode ? 'is-on' : ''}`}
            onClick={handleViewOverview}
          >
            OVERVIEW
          </button>
          <button
            type="button"
            className={`pdi-stage3d-ctrl-btn ${focusMode ? 'is-on' : ''}`}
            onClick={handleViewFocusActive}
          >
            FOCUS ACTIVE
          </button>
          <button
            type="button"
            className={`pdi-stage3d-ctrl-btn ${autoOrbit ? 'is-on' : ''}`}
            onClick={() => setAutoOrbit((v) => !v)}
          >
            AUTO-ORBIT
          </button>
        </div>
      </div>

      {/* Projected Non-Cluttered HTML HUD Pins for Active Canonical Core, Merged Raw Sources & Domains */}
      <div className="pdi-stage3d-pins">
        {activePins.map((pin) => {
          const pinStyle = {
            '--pin-c': `var(--skill-${getCanonicalSkillSlot(pin.canonicalId)})`,
          } as CSSProperties;

          return (
            <button
              key={pin.id}
              type="button"
              ref={(el) => {
                if (el) pinElsRef.current.set(pin.id, el);
                else pinElsRef.current.delete(pin.id);
              }}
              className={`pdi-stage3d-pin is-${pin.kind} ${pin.linked ? 'is-linked' : ''}`}
              style={pinStyle}
              onClick={() => onSelectCanonical(pin.canonicalId)}
            >
              <i className="pdi-skill-dot" style={canonicalSkillColorStyle(pin.canonicalId)} />
              <span>{pin.title}</span>
              {pin.badge && <span className="pdi-stage3d-pin-badge">{pin.badge}</span>}
              <span className="mono-label soft">{pin.meta}</span>
            </button>
          );
        })}

        <div
          ref={hoverPinElRef}
          className="pdi-stage3d-pin is-hover"
        >
          {hoverPin ? hoverPin.text : ''}
        </div>
      </div>

      {/* Bottom Interaction Hint */}
      <div className="pdi-stage3d-hud-foot">
        <span className="pdi-stage3d-hint">
          CLICK ANY PRISM, CONDUIT, CORE OR PILLAR TO SELECT · DRAG TO ORBIT · SCROLL TO ZOOM
        </span>
      </div>
    </div>
  );
}
