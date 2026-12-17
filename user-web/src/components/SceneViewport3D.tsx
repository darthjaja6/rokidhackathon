import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Lock,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import {
  applyStudioHdr,
  createCaptureBoundary,
  disposeInstance,
  loadCadModel,
  readDesignTokens,
  setupStudioLighting,
} from '../three/assetLibrary';
import { isTaskMatchedByProps, splitHudStep } from '../data/mockData';
import type {
  BountyTask,
  CapturedSceneSetup,
  SceneId,
  SceneSector,
  SceneStation,
} from '../types';

interface PinOverlay {
  id: string;
  metric: string;
  title: string;
  status: 'ACTIVE' | 'COMING_SOON';
  selected: boolean;
  worldAnchor: [number, number, number];
  kind: 'sector' | 'station';
}

interface SceneViewport3DProps {
  sectors: SceneSector[];
  bounties: BountyTask[];
  sceneSetups: Partial<Record<SceneId, CapturedSceneSetup>>;
  onUpdateSceneSetups: (
    updater: (
      prev: Partial<Record<SceneId, CapturedSceneSetup>>
    ) => Partial<Record<SceneId, CapturedSceneSetup>>
  ) => void;
  activeTaskId: string | null;
  isPreviewMode: boolean;
  isModalOpen: boolean;
  selectedSceneId: SceneId | null;
  selectedStationId: string | null;
  selectedTaskId: string | null;
  drawerOpen: boolean;
  onSetDrawerOpen: (open: boolean) => void;
  onSelectScene: (sceneId: SceneId | null) => void;
  onSelectStation: (stationId: string | null) => void;
  onSelectTask: (taskId: string | null) => void;
  onDispatchTask: (task: BountyTask) => void;
  onGoToStatus: () => void;
  onTapSound: () => void;
  onLockedNotice: (label: string) => void;
}

function computeCameraPose(
  aspect: number,
  scene: SceneSector | null,
  stationId: string | null,
  drawerVisible: boolean
): { pos: [number, number, number]; target: [number, number, number] } {
  if (!scene) {
    const k = Math.max(1.0, 1.62 / Math.max(aspect, 0.58));
    return {
      pos: [0, 14.2 * k, 17.8 * k],
      target: [0, 0.4, 0.3],
    };
  }
  const k = Math.max(1.0, 1.48 / Math.max(aspect, 0.58));
  const drawerOffset = drawerVisible && aspect > 1.15 ? 1.8 : 0;
  const portraitSheetOpen = drawerVisible && aspect <= 0.95;
  const targetYShift = portraitSheetOpen ? -3.1 : 0;
  const targetZShift = portraitSheetOpen ? 5.2 : 0;
  const st = stationId ? scene.stations.find((x) => x.id === stationId) ?? null : null;
  if (!st) {
    return {
      pos: [drawerOffset, 9.2 * k, 11.4 * k],
      target: [drawerOffset, 0.55 + targetYShift, 0.25 + targetZShift],
    };
  }
  const sx = st.localPos[0] * 0.24 + drawerOffset;
  const sz = st.localPos[2] * 0.18;
  return {
    pos: [sx + 0.6 * k, 8.9 * k, sz + 11.2 * k],
    target: [sx, 0.55 + targetYShift, sz + 0.2 + targetZShift],
  };
}

export function SceneViewport3D({
  sectors,
  bounties,
  sceneSetups,
  onUpdateSceneSetups,
  activeTaskId,
  isPreviewMode,
  isModalOpen,
  selectedSceneId,
  selectedStationId,
  selectedTaskId,
  drawerOpen,
  onSetDrawerOpen,
  onSelectScene,
  onSelectStation,
  onSelectTask,
  onDispatchTask,
  onGoToStatus,
  onTapSound,
  onLockedNotice,
}: SceneViewport3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const hudTlRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const pinElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const buildSeqRef = useRef<number>(0);
  const selectedStationIdRef = useRef<string | null>(selectedStationId);
  const drawerVisibleRef = useRef<boolean>(false);
  const stationBoundariesRef = useRef<
    Map<string, { holder: THREE.Group; box: [number, number, number]; locked: boolean }>
  >(new Map());

  const [hoveredSectorId, setHoveredSectorId] = useState<string | null>(null);

  const [aspect, setAspect] = useState<number>(1.7);
  const [isLoadingModels, setIsLoadingModels] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const activeSectors = useMemo(
    () => sectors.filter((s) => s.status === 'ACTIVE'),
    [sectors]
  );

  const selectedScene = useMemo(
    () => sectors.find((s) => s.id === selectedSceneId) ?? null,
    [sectors, selectedSceneId]
  );

  const selectedStation = useMemo<SceneStation | null>(() => {
    if (!selectedScene || !selectedStationId) return null;
    return selectedScene.stations.find((st) => st.id === selectedStationId) ?? null;
  }, [selectedScene, selectedStationId]);

  const drawerVisible = Boolean(selectedScene && drawerOpen);

  useEffect(() => {
    selectedStationIdRef.current = selectedStationId;
    drawerVisibleRef.current = drawerVisible;
  }, [selectedStationId, drawerVisible]);

  const sceneTasks = useMemo(() => {
    if (!selectedScene) return [];
    return bounties
      .filter((b) => b.sceneId === selectedScene.id)
      .sort((a, b) => b.payout - a.payout);
  }, [bounties, selectedScene]);

  const allSceneProps = useMemo(() => {
    const seen = new Set<string>();
    for (const task of sceneTasks) {
      for (const p of task.requiredProps) seen.add(p);
    }
    return Array.from(seen);
  }, [sceneTasks]);

  const currentSetup = selectedScene ? sceneSetups[selectedScene.id] ?? null : null;

  const { matchedTasks, unmatchedTasks } = useMemo(() => {
    if (!currentSetup) {
      return { matchedTasks: [] as BountyTask[], unmatchedTasks: sceneTasks };
    }
    const matched: BountyTask[] = [];
    const unmatched: BountyTask[] = [];
    for (const t of sceneTasks) {
      if (isTaskMatchedByProps(t, currentSetup.props)) matched.push(t);
      else unmatched.push(t);
    }
    return { matchedTasks: matched, unmatchedTasks: unmatched };
  }, [sceneTasks, currentSetup]);

  const stationBounties = useMemo(() => {
    if (!selectedStation) return [];
    return sceneTasks.filter((b) => b.stationId === selectedStation.id);
  }, [sceneTasks, selectedStation]);

  useEffect(() => {
    if (!selectedScene || isModalOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (selectedStationIdRef.current) {
        onSelectStation(null);
      } else {
        onSelectScene(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedScene, isModalOpen, onSelectScene, onSelectStation]);

  const pins = useMemo<PinOverlay[]>(() => {
    if (!selectedScene) {
      return sectors.map((sec) => {
        const secBounties = bounties.filter((b) => b.sceneId === sec.id);
        const topPay = secBounties.reduce((m, b) => Math.max(m, b.payout), 0);
        return {
          id: sec.id,
          metric:
            sec.status === 'ACTIVE'
              ? `${secBounties.length} TASKS · UP TO $${topPay.toFixed(2)}`
              : 'COMING SOON',
          title: sec.name,
          status: sec.status,
          selected: hoveredSectorId === sec.id || Boolean(sec.featuredDemo && !hoveredSectorId),
          worldAnchor: [sec.worldPos[0], 2.3, sec.worldPos[2]],
          kind: 'sector',
        };
      });
    }

    return selectedScene.stations.map((st) => {
      const stBounties = bounties.filter((b) => b.stationId === st.id);
      const topPay = stBounties.reduce((m, b) => Math.max(m, b.payout), 0);
      const metric =
        st.status !== 'ACTIVE'
          ? 'SOON'
          : stBounties.length > 1
            ? `${stBounties.length} TASKS · $${topPay.toFixed(2)}`
            : `$${topPay.toFixed(2)}`;
      return {
        id: st.id,
        metric,
        title: st.name,
        status: st.status,
        selected: selectedStationId === st.id,
        worldAnchor: [st.localPos[0], st.captureBox[1] + 0.42, st.localPos[2]],
        kind: 'station',
      };
    });
  }, [sectors, bounties, selectedScene, selectedStationId, hoveredSectorId]);

  const pinsRef = useRef<PinOverlay[]>(pins);
  const callbacksRef = useRef({
    onSelectScene,
    onSelectStation,
    onLockedNotice,
    sectors,
    inScene: Boolean(selectedScene),
  });

  useEffect(() => {
    pinsRef.current = pins;
  }, [pins]);

  useEffect(() => {
    callbacksRef.current = {
      onSelectScene,
      onSelectStation,
      onLockedNotice,
      sectors,
      inScene: Boolean(selectedScene),
    };
  }, [onSelectScene, onSelectStation, onLockedNotice, sectors, selectedScene]);

  const engineRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    stageGroup: THREE.Group;
    pickables: Array<{ root: THREE.Object3D; kind: 'sector' | 'station'; id: string }>;
    hasPositionedOnce: boolean;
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

  function triggerCameraGlide(toPos: [number, number, number], toTarget: [number, number, number]) {
    const eng = engineRef.current;
    if (!eng) return;
    if (!eng.hasPositionedOnce) {
      eng.hasPositionedOnce = true;
      eng.camera.position.set(...toPos);
      eng.controls.target.set(...toTarget);
      eng.controls.update();
      eng.glide.active = false;
      return;
    }
    eng.glide = {
      active: true,
      startMs: performance.now(),
      durationMs: 420,
      fromPos: eng.camera.position.clone(),
      toPos: new THREE.Vector3(...toPos),
      fromTarget: eng.controls.target.clone(),
      toTarget: new THREE.Vector3(...toTarget),
    };
  }

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const tokens = readDesignTokens();
    const scene = new THREE.Scene();
    scene.background = tokens.ground.clone();
    scene.fog = new THREE.FogExp2(tokens.ground.getHex(), 0.013);

    const w = Math.max(container.clientWidth, 260);
    const h = Math.max(container.clientHeight, 260);
    const initAspect = w / h;
    setAspect(initAspect);

    const initPose = computeCameraPose(initAspect, null, null, false);
    const camera = new THREE.PerspectiveCamera(38, initAspect, 0.1, 130);
    camera.position.set(...initPose.pos);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    container.appendChild(renderer.domElement);

    const disposeLighting = setupStudioLighting(renderer, scene, { shadowExtent: 19 });

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.45;
    controls.minPolarAngle = Math.PI * 0.1;
    controls.minDistance = 4.2;
    controls.maxDistance = 44;
    controls.target.set(...initPose.target);
    controls.update();

    const subGridColor = tokens.ground.clone().lerp(tokens.hairline, 0.42);
    const grid = new THREE.GridHelper(60, 60, tokens.hairline, subGridColor);
    grid.position.y = -0.24;
    scene.add(grid);

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    engineRef.current = {
      scene,
      camera,
      controls,
      stageGroup,
      pickables: [],
      hasPositionedOnce: false,
      glide: {
        active: false,
        startMs: 0,
        durationMs: 420,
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

    function hitTest(clientX: number, clientY: number) {
      const eng = engineRef.current;
      if (!eng || !container) return null;
      const rect = container.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, eng.camera);
      let bestItem: { root: THREE.Object3D; kind: 'sector' | 'station'; id: string } | null = null;
      let bestDist = Infinity;
      for (const item of eng.pickables) {
        const hits = raycaster.intersectObject(item.root, true);
        if (hits.length > 0 && hits[0].distance < bestDist) {
          bestDist = hits[0].distance;
          bestItem = item;
        }
      }
      return bestItem;
    }

    function onPointerDown(e: PointerEvent) {
      downX = e.clientX;
      downY = e.clientY;
      if (engineRef.current) engineRef.current.glide.active = false;
    }

    function onPointerMove(e: PointerEvent) {
      const hit = hitTest(e.clientX, e.clientY);
      renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
      if (!callbacksRef.current.inScene) {
        const nextHover = hit && hit.kind === 'sector' ? hit.id : null;
        setHoveredSectorId((prev) => (prev === nextHover ? prev : nextHover));
      }
    }

    function onPointerLeave() {
      renderer.domElement.style.cursor = 'grab';
      setHoveredSectorId((prev) => (prev === null ? prev : null));
    }

    function onPointerUp(e: PointerEvent) {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const hit = hitTest(e.clientX, e.clientY);
      const {
        sectors: curSectors,
        onSelectScene: selScene,
        onSelectStation: selSt,
        onLockedNotice: lockMsg,
        inScene,
      } = callbacksRef.current;

      if (!hit) {
        if (inScene && selectedStationIdRef.current) {
          selSt(null);
        }
        return;
      }

      if (hit.kind === 'sector') {
        const sec = curSectors.find((s) => s.id === hit.id);
        if (!sec) return;
        if (sec.status === 'COMING_SOON') {
          lockMsg(`${sec.name} — Coming Soon`);
        } else {
          setHoveredSectorId(null);
          selScene(sec.id);
        }
      } else {
        for (const sec of curSectors) {
          const st = sec.stations.find((x) => x.id === hit.id);
          if (st) {
            if (st.status === 'COMING_SOON') {
              lockMsg(`${st.name} — Coming Soon`);
            } else {
              selSt(st.id);
            }
            break;
          }
        }
      }
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const resizeObs = new ResizeObserver(() => {
      if (!container) return;
      const nw = Math.max(container.clientWidth, 260);
      const nh = Math.max(container.clientHeight, 260);
      const nextAspect = nw / nh;
      camera.aspect = nextAspect;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh, false);
      setAspect((prev) => (Math.abs(prev - nextAspect) > 0.02 ? nextAspect : prev));
    });
    resizeObs.observe(container);

    let rafId = 0;
    const projVec = new THREE.Vector3();

    function animate() {
      rafId = window.requestAnimationFrame(animate);
      const eng = engineRef.current;
      if (!eng || !container) return;

      if (eng.glide.active) {
        const u = Math.min(1, (performance.now() - eng.glide.startMs) / eng.glide.durationMs);
        const ease = 1 - Math.pow(1 - u, 3);
        eng.camera.position.lerpVectors(eng.glide.fromPos, eng.glide.toPos, ease);
        eng.controls.target.lerpVectors(eng.glide.fromTarget, eng.glide.toTarget, ease);
        if (u >= 1) eng.glide.active = false;
      }

      eng.controls.update();
      renderer.render(scene, camera);

      const cw = container.clientWidth;
      const ch = container.clientHeight;
      const cRect = container.getBoundingClientRect();
      let drawerBox: { left: number; right: number; top: number; bottom: number } | null = null;
      if (drawerVisibleRef.current && drawerRef.current) {
        const dRect = drawerRef.current.getBoundingClientRect();
        drawerBox = {
          left: dRect.left - cRect.left - 8,
          right: dRect.right - cRect.left + 8,
          top: dRect.top - cRect.top - 8,
          bottom: dRect.bottom - cRect.top + 8,
        };
      }
      let hudBox: { left: number; right: number; top: number; bottom: number } | null = null;
      if (hudTlRef.current) {
        const hRect = hudTlRef.current.getBoundingClientRect();
        hudBox = {
          left: hRect.left - cRect.left - 6,
          right: hRect.right - cRect.left + 6,
          top: hRect.top - cRect.top - 6,
          bottom: hRect.bottom - cRect.top + 8,
        };
      }

      for (const pin of pinsRef.current) {
        const el = pinElsRef.current.get(pin.id);
        if (!el) continue;
        projVec.set(pin.worldAnchor[0], pin.worldAnchor[1], pin.worldAnchor[2]);
        projVec.project(camera);
        const visible =
          projVec.z < 1 &&
          projVec.x > -1.04 &&
          projVec.x < 1.04 &&
          projVec.y > -1.04 &&
          projVec.y < 1.04;
        if (!visible) {
          el.style.display = 'none';
          continue;
        }
        el.style.display = 'flex';
        const pinW = el.offsetWidth;
        const pinH = el.offsetHeight;
        const halfW = Math.max(56, pinW * 0.5 + 10);
        const x = Math.max(halfW, Math.min(cw - halfW, (projVec.x * 0.5 + 0.5) * cw));
        const y = Math.max(64, Math.min(ch - 20, (-projVec.y * 0.5 + 0.5) * ch));

        const overlapsDrawer =
          drawerBox !== null &&
          x + pinW * 0.5 > drawerBox.left &&
          x - pinW * 0.5 < drawerBox.right &&
          y > drawerBox.top &&
          y - pinH < drawerBox.bottom;

        const overlapsHud =
          hudBox !== null &&
          x + pinW * 0.5 > hudBox.left &&
          x - pinW * 0.5 < hudBox.right &&
          y > hudBox.top &&
          y - pinH < hudBox.bottom;

        if (overlapsDrawer || overlapsHud) {
          el.style.visibility = 'hidden';
        } else {
          el.style.visibility = 'visible';
          el.style.left = `${x}px`;
          el.style.top = `${y}px`;
        }
      }
    }
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      disposeLighting();
      disposeInstance(stageGroup);
      grid.geometry.dispose();
      if (Array.isArray(grid.material)) grid.material.forEach((m) => m.dispose());
      else grid.material.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const activeSceneRef = eng.scene;

    const seq = ++buildSeqRef.current;
    stationBoundariesRef.current.clear();
    disposeInstance(eng.stageGroup);
    eng.stageGroup.clear();
    eng.pickables = [];

    async function populateStage() {
      setIsLoadingModels(true);
      setLoadError(null);
      const tokens = readDesignTokens();
      await applyStudioHdr(activeSceneRef);
      const nextRoot = new THREE.Group();
      const nextPickables: Array<{ root: THREE.Object3D; kind: 'sector' | 'station'; id: string }> =
        [];
      const nextBoundaries = new Map<
        string,
        { holder: THREE.Group; box: [number, number, number]; locked: boolean }
      >();

      if (!selectedScene) {
        await Promise.all(
          sectors.map(async (sec) => {
            const locked = sec.status === 'COMING_SOON';
            const island = new THREE.Group();
            island.position.set(sec.worldPos[0], 0, sec.worldPos[2]);

            const shell = await loadCadModel('room_island', { locked, castShadow: true });
            island.add(shell);

            if (!locked) {
              await Promise.all(
                sec.stations.map(async (st) => {
                  const mini = await loadCadModel(st.assetKey, {
                    locked: st.status === 'COMING_SOON',
                    castShadow: true,
                  });
                  mini.scale.setScalar(0.45);
                  mini.position.set(st.localPos[0] * 0.45, 0.015, st.localPos[2] * 0.45);
                  island.add(mini);
                })
              );

              const beacon = new THREE.Mesh(
                new THREE.BoxGeometry(0.16, 0.08, 0.16),
                new THREE.MeshBasicMaterial({ color: tokens.accent })
              );
              beacon.position.set(2.74, 0.06, 2.14);
              island.add(beacon);
            } else if (sec.previewAssetKey) {
              const ghost = await loadCadModel(sec.previewAssetKey, {
                locked: true,
                castShadow: false,
              });
              ghost.scale.setScalar(0.76);
              ghost.position.y = 0.015;
              island.add(ghost);
            }

            nextRoot.add(island);
            nextPickables.push({ root: island, kind: 'sector', id: sec.id });
          })
        );
      } else {
        const roomShell = await loadCadModel('room_expanded', { locked: false, castShadow: true });
        nextRoot.add(roomShell);

        const curStationId = selectedStationIdRef.current;
        await Promise.all(
          selectedScene.stations.map(async (st) => {
            const locked = st.status === 'COMING_SOON';
            const stGroup = new THREE.Group();
            stGroup.position.set(st.localPos[0], 0.015, st.localPos[2]);

            const model = await loadCadModel(st.assetKey, {
              locked,
              castShadow: true,
            });
            stGroup.add(model);

            const boundaryHolder = new THREE.Group();
            boundaryHolder.add(
              createCaptureBoundary(st.captureBox[0], st.captureBox[1], st.captureBox[2], {
                active: !locked,
                selected: curStationId === st.id,
                locked,
              })
            );
            stGroup.add(boundaryHolder);
            nextBoundaries.set(st.id, {
              holder: boundaryHolder,
              box: st.captureBox,
              locked,
            });

            nextRoot.add(stGroup);
            nextPickables.push({ root: model, kind: 'station', id: st.id });
          })
        );
      }

      if (seq !== buildSeqRef.current || !engineRef.current) {
        disposeInstance(nextRoot);
        return;
      }

      stationBoundariesRef.current = nextBoundaries;
      engineRef.current.stageGroup.add(nextRoot);
      engineRef.current.pickables = nextPickables;
      setIsLoadingModels(false);
    }

    populateStage().catch((err) => {
      if (seq === buildSeqRef.current) {
        setIsLoadingModels(false);
        setLoadError(err instanceof Error ? err.message : 'Failed to load 3D CAD assets');
      }
    });
  }, [sectors, selectedScene, reloadNonce]);

  useEffect(() => {
    if (!selectedScene) return;
    for (const [stId, entry] of stationBoundariesRef.current.entries()) {
      disposeInstance(entry.holder);
      entry.holder.clear();
      entry.holder.add(
        createCaptureBoundary(entry.box[0], entry.box[1], entry.box[2], {
          active: !entry.locked,
          selected: selectedStationId === stId,
          locked: entry.locked,
        })
      );
    }
  }, [selectedScene, selectedStationId]);

  useEffect(() => {
    const pose = computeCameraPose(aspect, selectedScene, selectedStationId, drawerVisible);
    triggerCameraGlide(pose.pos, pose.target);
  }, [aspect, selectedScene, selectedStationId, drawerVisible]);

  function handleResetCamera() {
    onTapSound();
    const pose = computeCameraPose(aspect, selectedScene, selectedStationId, drawerVisible);
    triggerCameraGlide(pose.pos, pose.target);
  }

  function applyDemoPreset(scene: SceneSector, presetIndex = 0) {
    const preset = scene.setupPresets?.[presetIndex];
    if (!preset) return;
    onTapSound();
    onSetDrawerOpen(true);
    onUpdateSceneSetups((prev) => ({
      ...prev,
      [scene.id]: {
        presetId: preset.id,
        photoUrl: preset.photoUrl,
        props: [...preset.detectedProps],
      },
    }));
  }

  function handleUploadedPhoto(scene: SceneSector, file: File) {
    onTapSound();
    const defaultProps = scene.setupPresets?.[0]?.detectedProps ?? allSceneProps.slice(0, 4);
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      URL.revokeObjectURL(objectUrl);
      if (!ctx) {
        onLockedNotice('Could not process uploaded photo');
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const compactJpeg = canvas.toDataURL('image/jpeg', 0.82);
      onSetDrawerOpen(true);
      onUpdateSceneSetups((prev) => ({
        ...prev,
        [scene.id]: {
          presetId: null,
          photoUrl: compactJpeg,
          props: [...defaultProps],
        },
      }));
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      onLockedNotice('Could not decode image — please choose a valid JPEG, PNG, or WebP photo');
    };
    img.src = objectUrl;
  }

  function toggleSetupProp(sceneId: SceneId, propName: string) {
    onTapSound();
    onUpdateSceneSetups((prev) => {
      const cur = prev[sceneId];
      if (!cur) return prev;
      const exists = cur.props.includes(propName);
      const nextProps = exists
        ? cur.props.filter((p) => p !== propName)
        : [...cur.props, propName];
      return {
        ...prev,
        [sceneId]: { ...cur, presetId: null, props: nextProps },
      };
    });
  }

  function clearSceneSetup(sceneId: SceneId) {
    onTapSound();
    onUpdateSceneSetups((prev) => {
      const next = { ...prev };
      delete next[sceneId];
      return next;
    });
  }

  function handlePickTaskFromList(task: BountyTask) {
    onSelectTask(task.id);
    onSelectStation(task.stationId);
  }

  const currentTask =
    stationBounties.find((t) => t.id === selectedTaskId) ?? stationBounties[0] ?? null;
  const isCurrentClaimed = currentTask ? currentTask.id === activeTaskId : false;

  return (
    <section className="stage-3d-full" aria-label="3D Spatial Bounties">
      <div ref={mountRef} className="vp-canvas-host" />

      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file || !selectedScene) return;
          e.target.value = '';
          handleUploadedPhoto(selectedScene, file);
        }}
      />

      <div ref={hudTlRef} className="stage-hud-tl">
        {selectedScene ? (
          <div className="stage-nav-bar">
            <button
              type="button"
              id="vp-back-sectors-btn"
              className="stage-back-btn"
              onClick={() => {
                setHoveredSectorId(null);
                onSelectScene(null);
              }}
            >
              <ArrowLeft size={14} />
              <span>ALL SCENES</span>
            </button>

            <div className="stage-scene-pills" role="tablist" aria-label="Active 3D Scenes">
              {activeSectors.map((sec) => {
                const isOn = sec.id === selectedScene.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    role="tab"
                    aria-selected={isOn}
                    id={`scene-switch-${sec.id}`}
                    className={`stage-scene-pill ${isOn ? 'is-on' : ''}`}
                    onClick={() => {
                      if (!isOn) onSelectScene(sec.id);
                    }}
                  >
                    {sec.name}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="stage-hud-chip">
            <i className="mark-sq sm" />
            <span>SELECT A 3D SCENE TO ENTER</span>
          </div>
        )}
      </div>

      {selectedScene && !drawerVisible && (
        <button
          type="button"
          id="reopen-scene-drawer-btn"
          className="stage-reopen-btn"
          onClick={() => {
            onTapSound();
            onSetDrawerOpen(true);
          }}
        >
          <Camera size={14} />
          <span>SETUP &amp; TASKS ({sceneTasks.length})</span>
        </button>
      )}

      <button
        type="button"
        id="vp-reset-cam-btn"
        className="stage-reset-btn"
        onClick={handleResetCamera}
        aria-label="Reset 3D camera"
        title="Reset 3D camera"
      >
        <RotateCcw size={15} />
      </button>

      {isLoadingModels && (
        <div className="vp-loading-badge" role="status">
          <i className="mark-sq sm" />
          <span>LOADING 3D SCENE…</span>
        </div>
      )}

      {loadError && (
        <div className="vp-error-banner" role="alert">
          <AlertTriangle size={15} />
          <span>3D SCENE LOAD FAILED: {loadError}</span>
          <button
            type="button"
            className="btn-outline-sharp sm"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            RETRY
          </button>
        </div>
      )}

      {!loadError && (
        <div className="vp-pins-layer">
          {pins.map((pin) => {
            const locked = pin.status === 'COMING_SOON';
            return (
              <button
                key={pin.id}
                ref={(el) => {
                  if (el) pinElsRef.current.set(pin.id, el);
                  else pinElsRef.current.delete(pin.id);
                }}
                type="button"
                id={`pin-3d-${pin.id}`}
                className={`vp-pin ${pin.selected ? 'is-selected' : ''} ${locked ? 'is-locked' : ''}`}
                onClick={() => {
                  if (pin.kind === 'sector') {
                    if (locked) {
                      onLockedNotice(`${pin.title} — Coming Soon`);
                    } else {
                      setHoveredSectorId(null);
                      onSelectScene(pin.id as SceneId);
                    }
                  } else if (selectedScene) {
                    const st = selectedScene.stations.find((s) => s.id === pin.id);
                    if (!st) return;
                    if (locked) {
                      onLockedNotice(`${st.name} — Coming Soon`);
                    } else {
                      onSelectStation(st.id);
                    }
                  }
                }}
              >
                <span className="vp-pin-metric">
                  {locked && <Lock size={10} />}
                  <span>{pin.metric}</span>
                </span>
                <strong className="vp-pin-title">{pin.title}</strong>
              </button>
            );
          })}
        </div>
      )}

      {selectedScene && drawerVisible && (
        <aside
          ref={drawerRef}
          className="station-detail-drawer"
          aria-label="Scene Setup & Task Guidance"
        >
          {!selectedStation || !currentTask ? (
            <>
              <div className="drawer-head">
                <div>
                  <span className="mono-label soft">
                    {sceneTasks.length} TASKS IN SCENE SUPERSET
                  </span>
                  <h2 className="drawer-station-name">{selectedScene.name}</h2>
                </div>
                <button
                  type="button"
                  id="close-scene-drawer-btn"
                  className="icon-sq-btn sm"
                  onClick={() => {
                    onTapSound();
                    onSetDrawerOpen(false);
                  }}
                  aria-label="Hide panel"
                >
                  <X size={15} />
                </button>
              </div>

              {!currentSetup ? (
                <div className="setup-scan-box">
                  <p className="setup-scan-copy">
                    Snap a photo of your counter to detect available items and get personalized task
                    recommendations.
                  </p>
                  <div className="setup-scan-btns">
                    <button
                      type="button"
                      id="snap-demo-photo-btn"
                      className="btn-voltage full"
                      onClick={() => applyDemoPreset(selectedScene, 0)}
                    >
                      <Camera size={15} />
                      <span>SNAP DEMO PHOTO</span>
                    </button>
                    <button
                      type="button"
                      id="upload-setup-photo-btn"
                      className="btn-outline-sharp full sm"
                      onClick={() => photoInputRef.current?.click()}
                    >
                      <Upload size={14} />
                      <span>UPLOAD YOUR PHOTO</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="setup-result-box">
                  {(selectedScene.setupPresets?.length ?? 0) > 1 && (
                    <div className="drawer-task-tabs">
                      {selectedScene.setupPresets!.map((pr, idx) => (
                        <button
                          key={pr.id}
                          type="button"
                          id={`preset-tab-${pr.id}`}
                          className={`drawer-task-tab ${currentSetup.presetId === pr.id ? 'is-on' : ''}`}
                          onClick={() => applyDemoPreset(selectedScene, idx)}
                        >
                          <span>{pr.label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="setup-photo-preview has-ticks">
                    <img src={currentSetup.photoUrl} alt="Captured scene setup" />
                    <div className="setup-photo-bar">
                      <button
                        type="button"
                        className="nd-cam-btn"
                        onClick={() => photoInputRef.current?.click()}
                      >
                        UPLOAD
                      </button>
                      <button
                        type="button"
                        id="clear-setup-photo-btn"
                        className="nd-cam-btn"
                        onClick={() => clearSceneSetup(selectedScene.id)}
                      >
                        RESET
                      </button>
                    </div>
                  </div>

                  <div className="setup-props-wrap">
                    <span className="mono-label soft">DETECTED ITEMS (TAP TO ADJUST)</span>
                    <div className="setup-prop-chips">
                      {allSceneProps.map((prop) => {
                        const active = currentSetup.props.includes(prop);
                        return (
                          <button
                            key={prop}
                            type="button"
                            className={`setup-prop-chip ${active ? 'is-on' : ''}`}
                            onClick={() => toggleSetupProp(selectedScene.id, prop)}
                          >
                            {active && <Check size={10} />}
                            <span>{prop}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {currentSetup ? (
                <div className="superset-group">
                  <div className="eyebrow-row">
                    <i className="mark-sq sm" />
                    <span className="mono-label">
                      RECOMMENDED FOR YOUR SETUP ({matchedTasks.length})
                    </span>
                  </div>

                  {matchedTasks.length > 0 ? (
                    <div className="superset-list">
                      {matchedTasks.map((task, idx) => (
                        <button
                          key={task.id}
                          type="button"
                          id={`rec-task-${task.id}`}
                          className={`superset-row is-matched ${idx === 0 ? 'is-top-match' : ''}`}
                          onClick={() => handlePickTaskFromList(task)}
                        >
                          <div className="superset-row-left">
                            <strong>{task.title}</strong>
                            <span className="mono-label soft">{task.duration} · READY TO DO</span>
                          </div>
                          <b className="superset-row-pay">${task.payout.toFixed(2)}</b>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="setup-scan-copy">
                      No tasks match the selected items. Tap items above or try another photo.
                    </p>
                  )}

                  {unmatchedTasks.length > 0 && (
                    <>
                      <span className="mono-label soft">
                        OTHER TASKS IN SCENE ({unmatchedTasks.length})
                      </span>
                      <div className="superset-list">
                        {unmatchedTasks.map((task) => {
                          const missing = task.requiredProps.filter(
                            (r) => !currentSetup.props.includes(r)
                          );
                          return (
                            <button
                              key={task.id}
                              type="button"
                              className="superset-row is-unmatched"
                              onClick={() => handlePickTaskFromList(task)}
                            >
                              <div className="superset-row-left">
                                <strong>{task.title}</strong>
                                <span className="mono-label soft">
                                  Missing: {missing.join(', ')}
                                </span>
                              </div>
                              <b className="superset-row-pay">${task.payout.toFixed(2)}</b>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="superset-group">
                  <span className="mono-label soft">SCENE TASK SUPERSET</span>
                  <div className="superset-list">
                    {sceneTasks.map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        id={`superset-task-${task.id}`}
                        className="superset-row"
                        onClick={() => handlePickTaskFromList(task)}
                      >
                        <div className="superset-row-left">
                          <strong>{task.title}</strong>
                          <span className="mono-label soft">{task.duration}</span>
                        </div>
                        <b className="superset-row-pay">${task.payout.toFixed(2)}</b>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="drawer-head">
                <div>
                  <button
                    type="button"
                    id="drawer-back-setup-btn"
                    className="drawer-back-link"
                    onClick={() => onSelectStation(null)}
                  >
                    ← {currentSetup ? 'RECOMMENDED TASKS' : 'SCENE SETUP & TASKS'}
                  </button>
                  <h2 className="drawer-station-name">{selectedStation.name}</h2>
                </div>
                <button
                  type="button"
                  id="close-station-drawer-btn"
                  className="icon-sq-btn sm"
                  onClick={() => {
                    onSetDrawerOpen(false);
                    onSelectStation(null);
                  }}
                  aria-label="Close workstation detail"
                >
                  <X size={15} />
                </button>
              </div>

              {stationBounties.length > 1 && (
                <div className="drawer-task-tabs" role="tablist" aria-label="Workstation Tasks">
                  {stationBounties.map((t, idx) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={currentTask.id === t.id}
                      id={`drawer-task-tab-${t.id}`}
                      className={`drawer-task-tab ${currentTask.id === t.id ? 'is-on' : ''}`}
                      onClick={() => {
                        onTapSound();
                        onSelectTask(t.id);
                      }}
                    >
                      <span>0{idx + 1} · {t.duration}</span>
                      <b>${t.payout.toFixed(2)}</b>
                    </button>
                  ))}
                </div>
              )}

              <div className="drawer-shot has-ticks">
                <img src={currentTask.thumbnail} alt={currentTask.title} />
                <span className="nd-cam-chip">{currentTask.duration}</span>
              </div>

              <div className="drawer-title-row">
                <h3 className="drawer-task-title">{currentTask.title}</h3>
                <b className="drawer-task-pay">${currentTask.payout.toFixed(2)}</b>
              </div>

              <div className="drawer-req-line">
                {currentTask.requiredProps.map((prop) => (
                  <span key={prop} className="mono-label soft">
                    {prop}
                  </span>
                ))}
              </div>

              <div className="drawer-steps">
                {currentTask.hudSteps.map((raw) => {
                  const { num, text } = splitHudStep(raw);
                  return (
                    <div key={raw} className="drawer-step-row">
                      <span className="nd-idx is-accent">{num}</span>
                      <span>{text}</span>
                    </div>
                  );
                })}
              </div>

              {isCurrentClaimed ? (
                <button
                  type="button"
                  id={`scene-active-btn-${currentTask.id}`}
                  className="btn-outline-sharp full"
                  onClick={onGoToStatus}
                >
                  <Check size={15} />
                  <span>ON GLASSES · UPLOAD &amp; EVALUATE</span>
                </button>
              ) : (
                <button
                  type="button"
                  id={`scene-claim-btn-${currentTask.id}`}
                  className="btn-voltage full"
                  disabled={currentTask.slotsLeft === 0}
                  onClick={() => onDispatchTask(currentTask)}
                >
                  <span>
                    {currentTask.slotsLeft === 0
                      ? 'SOLD OUT'
                      : isPreviewMode
                        ? 'SIGN IN & SEND TO GLASSES'
                        : 'SEND GUIDANCE TO GLASSES'}
                  </span>
                  {currentTask.slotsLeft > 0 && <ArrowRight size={16} />}
                </button>
              )}
            </>
          )}
        </aside>
      )}
    </section>
  );
}
