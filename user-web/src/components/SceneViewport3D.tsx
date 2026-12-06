import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { AlertTriangle, ArrowLeft, Crosshair, Lock, RotateCcw } from 'lucide-react';
import {
  applyStudioHdr,
  createCaptureBoundary,
  disposeInstance,
  loadCadModel,
  setupStudioLighting,
} from '../three/assetLibrary';
import type { BountyTask, SceneId, SceneSector, SceneStation } from '../types';

interface PinOverlay {
  id: string;
  code: string;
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
  selectedSceneId: SceneId | null;
  selectedStationId: string | null;
  onSelectScene: (sceneId: SceneId | null) => void;
  onSelectStation: (station: SceneStation) => void;
  onLockedNotice: (label: string) => void;
}

function computeCameraPose(
  aspect: number,
  scene: SceneSector | null,
  stationId: string | null
): { pos: [number, number, number]; target: [number, number, number] } {
  const k = Math.max(1.0, 1.46 / Math.max(aspect, 0.55));
  if (!scene) {
    return {
      pos: [0, 14.8 * k, 17.6 * k],
      target: [0, 0.4, 0.35],
    };
  }
  const st = stationId ? scene.stations.find((x) => x.id === stationId) ?? null : null;
  const sx = st ? st.localPos[0] * 0.18 : 0;
  const sz = st ? st.localPos[2] * 0.15 : 0;
  return {
    pos: [sx + 0.8 * k, 9.6 * k, sz + 11.8 * k],
    target: [sx, 0.55, sz + 0.25],
  };
}

export function SceneViewport3D({
  sectors,
  bounties,
  selectedSceneId,
  selectedStationId,
  onSelectScene,
  onSelectStation,
  onLockedNotice,
}: SceneViewport3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const pinElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const buildSeqRef = useRef<number>(0);
  const selectedStationIdRef = useRef<string | null>(selectedStationId);
  const stationBoundariesRef = useRef<
    Map<string, { holder: THREE.Group; box: [number, number, number]; locked: boolean }>
  >(new Map());

  const [hoveredSectorId, setHoveredSectorId] = useState<string | null>(null);
  const [aspect, setAspect] = useState<number>(1.5);
  const [isLoadingModels, setIsLoadingModels] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const selectedScene = useMemo(
    () => sectors.find((s) => s.id === selectedSceneId) ?? null,
    [sectors, selectedSceneId]
  );

  useEffect(() => {
    selectedStationIdRef.current = selectedStationId;
  }, [selectedStationId]);

  const pins = useMemo<PinOverlay[]>(() => {
    if (!selectedScene) {
      return sectors.map((sec) => {
        const secBounties = bounties.filter((b) => b.sceneId === sec.id);
        const topPay = secBounties.reduce((m, b) => Math.max(m, b.payout), 0);
        return {
          id: sec.id,
          code: sec.code,
          metric:
            sec.status === 'ACTIVE'
              ? `${secBounties.length} QST · $${topPay.toFixed(2)}`
              : 'SOON',
          title: sec.name,
          status: sec.status,
          selected: hoveredSectorId === sec.id,
          worldAnchor: [sec.worldPos[0], 2.25, sec.worldPos[2]],
          kind: 'sector',
        };
      });
    }

    return selectedScene.stations.map((st) => {
      const stBounties = bounties.filter((b) => b.stationId === st.id);
      const topPay = stBounties.reduce((m, b) => Math.max(m, b.payout), 0);
      return {
        id: st.id,
        code: st.code,
        metric: st.status === 'ACTIVE' ? `$${topPay.toFixed(2)}` : 'SOON',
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

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080a0f);
    scene.fog = new THREE.FogExp2(0x080a0f, 0.014);

    const w = Math.max(container.clientWidth, 260);
    const h = Math.max(container.clientHeight, 260);
    const initAspect = w / h;
    setAspect(initAspect);

    const initPose = computeCameraPose(initAspect, null, null);
    const camera = new THREE.PerspectiveCamera(38, initAspect, 0.1, 120);
    camera.position.set(...initPose.pos);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    container.appendChild(renderer.domElement);

    const disposeLighting = setupStudioLighting(renderer, scene, { shadowExtent: 16 });

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.45;
    controls.minPolarAngle = Math.PI * 0.1;
    controls.minDistance = 4.2;
    controls.maxDistance = 40;
    controls.target.set(...initPose.target);
    controls.update();

    const grid = new THREE.GridHelper(52, 52, 0x232d3f, 0x111723);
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
      if (!hit) return;
      const {
        sectors: curSectors,
        onSelectScene: selScene,
        onSelectStation: selSt,
        onLockedNotice: lockMsg,
      } = callbacksRef.current;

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
              selSt(st);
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
      renderer.setSize(nw, nh);
      setAspect((prev) => (Math.abs(prev - nextAspect) > 0.02 ? nextAspect : prev));
    });
    resizeObs.observe(container);

    let rafId = 0;
    const projVec = new THREE.Vector3();

    function animate() {
      rafId = window.requestAnimationFrame(animate);
      const eng = engineRef.current;
      if (!eng) return;

      if (eng.glide.active) {
        const u = Math.min(1, (performance.now() - eng.glide.startMs) / eng.glide.durationMs);
        const ease = 1 - Math.pow(1 - u, 3);
        eng.camera.position.lerpVectors(eng.glide.fromPos, eng.glide.toPos, ease);
        eng.controls.target.lerpVectors(eng.glide.fromTarget, eng.glide.toTarget, ease);
        if (u >= 1) eng.glide.active = false;
      }

      eng.controls.update();
      renderer.render(scene, camera);

      const cw = renderer.domElement.clientWidth;
      const ch = renderer.domElement.clientHeight;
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
        const halfW = Math.max(52, el.offsetWidth * 0.5 + 8);
        const x = Math.max(halfW, Math.min(cw - halfW, (projVec.x * 0.5 + 0.5) * cw));
        const y = Math.max(50, Math.min(ch - 16, (-projVec.y * 0.5 + 0.5) * ch));
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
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
                new THREE.MeshBasicMaterial({ color: 0xfcee09 })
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
    const pose = computeCameraPose(aspect, selectedScene, selectedStationId);
    triggerCameraGlide(pose.pos, pose.target);
  }, [aspect, selectedScene, selectedStationId]);

  function handleResetCamera() {
    const pose = computeCameraPose(aspect, selectedScene, null);
    triggerCameraGlide(pose.pos, pose.target);
  }

  return (
    <div className="viewport-3d-frame">
      <div className="vp-header-stack">
        <div className="vp-topbar">
          <div className="vp-breadcrumb">
            {selectedScene ? (
              <>
                <button
                  type="button"
                  id="vp-back-sectors-btn"
                  className="vp-back-btn"
                  onClick={() => {
                    setHoveredSectorId(null);
                    onSelectScene(null);
                  }}
                >
                  <ArrowLeft size={13} />
                  <span>SECTORS</span>
                </button>
                <span className="vp-sep">/</span>
                <span className="vp-active-crumb">
                  <i className="mark-sq sm" />
                  {selectedScene.code} · {selectedScene.name}
                </span>
              </>
            ) : (
              <span className="vp-active-crumb">
                <i className="mark-sq sm" />
                6 SPATIAL SECTORS · CLICK SCENE TO EXPAND
              </span>
            )}
          </div>

          <div className="vp-controls">
            <span className="vp-hint-label">ORBIT · ZOOM</span>
            <button
              type="button"
              id="vp-reset-cam-btn"
              className="vp-ctrl-btn"
              onClick={handleResetCamera}
              title="Reset 3D camera angle"
            >
              <RotateCcw size={13} />
              <span>RESET</span>
            </button>
          </div>
        </div>

        <div className="vp-sector-strip" role="tablist" aria-label="3D Scenes">
          <button
            type="button"
            role="tab"
            aria-selected={selectedSceneId === null}
            id="sector-pill-all"
            className={`vp-sector-pill ${selectedSceneId === null ? 'is-on' : ''}`}
            onClick={() => {
              setHoveredSectorId(null);
              onSelectScene(null);
            }}
          >
            <span>ALL ({sectors.length})</span>
          </button>
          {sectors.map((sec) => {
            const locked = sec.status === 'COMING_SOON';
            const on = selectedSceneId === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                role="tab"
                aria-selected={on}
                id={`sector-pill-${sec.id}`}
                className={`vp-sector-pill ${on ? 'is-on' : ''} ${locked ? 'is-locked' : ''}`}
                onClick={() => {
                  if (locked) {
                    onLockedNotice(`${sec.name} — Coming Soon`);
                  } else {
                    setHoveredSectorId(null);
                    onSelectScene(sec.id);
                  }
                }}
              >
                {locked && <Lock size={10} />}
                <span className="vp-pill-text">{sec.shortName}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="vp-canvas-stage">
        <div ref={mountRef} className="vp-canvas-host" />

        {isLoadingModels && (
          <div className="vp-loading-badge" role="status">
            <i className="mark-sq sm" />
            <span>STREAMING SOLID CAD MESHES…</span>
          </div>
        )}

        {loadError && (
          <div className="vp-error-banner" role="alert">
            <AlertTriangle size={15} />
            <span>3D ASSET STREAM ERROR: {loadError}</span>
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
                        onSelectStation(st);
                      }
                    }
                  }}
                >
                  <span className="vp-pin-top">
                    <span className="vp-pin-code">
                      {locked ? <Lock size={10} /> : <Crosshair size={10} />}
                      <span>{pin.code}</span>
                    </span>
                    <span className="vp-pin-metric">{pin.metric}</span>
                  </span>
                  <strong className="vp-pin-title">{pin.title}</strong>
                </button>
              );
            })}
          </div>
        )}

        <div className="vp-reticle-bl" aria-hidden="true">
          109° GLASSES POV CALIBRATED · BLENDER CAD 1:1 METRIC
        </div>
      </div>
    </div>
  );
}
