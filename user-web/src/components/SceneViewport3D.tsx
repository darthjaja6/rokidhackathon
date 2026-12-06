import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ArrowLeft, Crosshair, Lock, RotateCcw } from 'lucide-react';
import {
  buildAssetModel,
  createCaptureBoundary,
  disposeObject3D,
} from '../three/assetLibrary';
import type { BountyTask, SceneId, SceneSector, SceneStation } from '../types';

interface PinOverlay {
  id: string;
  code: string;
  title: string;
  sub: string;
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

function addRoomPlinth(parent: THREE.Object3D, w: number, d: number, locked: boolean): void {
  const slabGeo = new THREE.BoxGeometry(w, 0.2, d);
  const slabMat = new THREE.MeshStandardMaterial({
    color: locked ? 0x090d14 : 0x0d121c,
    roughness: 0.55,
    metalness: 0.45,
    transparent: locked,
    opacity: locked ? 0.45 : 1,
  });
  const slab = new THREE.Mesh(slabGeo, slabMat);
  slab.position.y = -0.1;
  slab.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(slabGeo),
      new THREE.LineBasicMaterial({
        color: locked ? 0x263244 : 0x334155,
        transparent: true,
        opacity: locked ? 0.5 : 0.9,
      })
    )
  );
  parent.add(slab);

  const wallH = locked ? 0.9 : 1.35;
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x111826,
    roughness: 0.5,
    metalness: 0.5,
    transparent: true,
    opacity: locked ? 0.22 : 0.65,
  });
  const wallEdge = new THREE.LineBasicMaterial({
    color: locked ? 0x263244 : 0x2d3a50,
    transparent: true,
    opacity: locked ? 0.45 : 0.8,
  });

  const backGeo = new THREE.BoxGeometry(w, wallH, 0.08);
  const backWall = new THREE.Mesh(backGeo, wallMat);
  backWall.position.set(0, wallH / 2, -d / 2 + 0.04);
  backWall.add(new THREE.LineSegments(new THREE.EdgesGeometry(backGeo), wallEdge));
  parent.add(backWall);

  const sideGeo = new THREE.BoxGeometry(0.08, wallH, d * 0.65);
  const sideWall = new THREE.Mesh(sideGeo, wallMat);
  sideWall.position.set(-w / 2 + 0.04, wallH / 2, -d * 0.175);
  sideWall.add(new THREE.LineSegments(new THREE.EdgesGeometry(sideGeo), wallEdge));
  parent.add(sideWall);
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
  const [hoveredSectorId, setHoveredSectorId] = useState<string | null>(null);
  const [isPortrait, setIsPortrait] = useState<boolean>(false);

  const selectedScene = useMemo(
    () => sectors.find((s) => s.id === selectedSceneId) ?? null,
    [sectors, selectedSceneId]
  );

  const pins = useMemo<PinOverlay[]>(() => {
    if (!selectedScene) {
      return sectors.map((sec) => {
        const secBounties = bounties.filter((b) => b.sceneId === sec.id);
        const topPay = secBounties.reduce((m, b) => Math.max(m, b.payout), 0);
        return {
          id: sec.id,
          code: sec.code,
          title: sec.name,
          sub:
            sec.status === 'ACTIVE'
              ? `${secBounties.length} Bounties · Up to $${topPay.toFixed(2)}`
              : 'Coming Soon',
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
        title: st.name,
        sub:
          st.status === 'ACTIVE'
            ? `${stBounties.length} ${stBounties.length === 1 ? 'Quest' : 'Quests'} · $${topPay.toFixed(2)}`
            : 'Coming Soon',
        status: st.status,
        selected: selectedStationId === st.id,
        worldAnchor: [st.localPos[0], st.captureBox[1] + 0.35, st.localPos[2]],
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
    glide: {
      active: boolean;
      t: number;
      fromPos: THREE.Vector3;
      toPos: THREE.Vector3;
      fromTarget: THREE.Vector3;
      toTarget: THREE.Vector3;
    };
  } | null>(null);

  function triggerCameraGlide(toPos: [number, number, number], toTarget: [number, number, number]) {
    const eng = engineRef.current;
    if (!eng) return;
    eng.glide = {
      active: true,
      t: 0,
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
    scene.fog = new THREE.FogExp2(0x080a0f, 0.018);

    const w = Math.max(container.clientWidth, 320);
    const h = Math.max(container.clientHeight, 320);
    const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 120);
    camera.position.set(0, 17.2, 20.8);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.44;
    controls.minPolarAngle = Math.PI * 0.12;
    controls.minDistance = 5;
    controls.maxDistance = 36;
    controls.target.set(0, -1.1, 0.6);

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.85));
    const keyLight = new THREE.DirectionalLight(0xf8fafc, 1.9);
    keyLight.position.set(12, 22, 14);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x94a3b8, 0.9);
    rimLight.position.set(-14, 12, -10);
    scene.add(rimLight);

    const voltageLight = new THREE.PointLight(0xfcee09, 0.55, 22);
    voltageLight.position.set(0, 6, 2);
    scene.add(voltageLight);

    const grid = new THREE.GridHelper(52, 52, 0x232d3f, 0x131926);
    grid.position.y = -0.2;
    scene.add(grid);

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    engineRef.current = {
      scene,
      camera,
      controls,
      stageGroup,
      pickables: [],
      glide: {
        active: false,
        t: 0,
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
      for (const item of eng.pickables) {
        const hits = raycaster.intersectObject(item.root, true);
        if (hits.length > 0) return item;
      }
      return null;
    }

    function onPointerDown(e: PointerEvent) {
      downX = e.clientX;
      downY = e.clientY;
    }

    function onPointerMove(e: PointerEvent) {
      const hit = hitTest(e.clientX, e.clientY);
      renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
      if (!callbacksRef.current.inScene) {
        const nextHover = hit && hit.kind === 'sector' ? hit.id : null;
        setHoveredSectorId((prev) => (prev === nextHover ? prev : nextHover));
      }
    }

    function onPointerUp(e: PointerEvent) {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const hit = hitTest(e.clientX, e.clientY);
      if (!hit) return;
      const { sectors: curSectors, onSelectScene: selScene, onSelectStation: selSt, onLockedNotice: lockMsg } =
        callbacksRef.current;

      if (hit.kind === 'sector') {
        const sec = curSectors.find((s) => s.id === hit.id);
        if (!sec) return;
        if (sec.status === 'COMING_SOON') {
          lockMsg(`${sec.name} — Coming Soon`);
        } else {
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
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const resizeObs = new ResizeObserver(() => {
      if (!container) return;
      const nw = Math.max(container.clientWidth, 280);
      const nh = Math.max(container.clientHeight, 280);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      setIsPortrait(camera.aspect < 1.2);
    });
    resizeObs.observe(container);

    let rafId = 0;
    const projVec = new THREE.Vector3();

    function animate() {
      rafId = window.requestAnimationFrame(animate);
      const eng = engineRef.current;
      if (!eng) return;

      if (eng.glide.active) {
        eng.glide.t = Math.min(1, eng.glide.t + 0.055);
        const ease = 1 - Math.pow(1 - eng.glide.t, 3);
        eng.camera.position.lerpVectors(eng.glide.fromPos, eng.glide.toPos, ease);
        eng.controls.target.lerpVectors(eng.glide.fromTarget, eng.glide.toTarget, ease);
        if (eng.glide.t >= 1) eng.glide.active = false;
      }

      eng.controls.update();
      renderer.render(scene, camera);

      // Update projected pin DOM positions directly without React state churn
      const cw = renderer.domElement.clientWidth;
      const ch = renderer.domElement.clientHeight;
      for (const pin of pinsRef.current) {
        const el = pinElsRef.current.get(pin.id);
        if (!el) continue;
        projVec.set(pin.worldAnchor[0], pin.worldAnchor[1], pin.worldAnchor[2]);
        projVec.project(camera);
        const visible =
          projVec.z < 1 &&
          projVec.x > -1.05 &&
          projVec.x < 1.05 &&
          projVec.y > -1.05 &&
          projVec.y < 1.05;
        if (!visible) {
          el.style.display = 'none';
          continue;
        }
        const x = Math.max(82, Math.min(cw - 82, (projVec.x * 0.5 + 0.5) * cw));
        const y = Math.max(102, Math.min(ch - 26, (-projVec.y * 0.5 + 0.5) * ch));
        el.style.display = 'flex';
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
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      disposeObject3D(scene);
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

    disposeObject3D(eng.stageGroup);
    eng.stageGroup.clear();
    eng.pickables = [];

    if (!selectedScene) {
      for (const sec of sectors) {
        const island = new THREE.Group();
        island.position.set(sec.worldPos[0], 0, sec.worldPos[2]);
        const locked = sec.status === 'COMING_SOON';
        addRoomPlinth(island, 6.0, 4.8, locked);

        if (!locked) {
          for (const st of sec.stations) {
            const mini = buildAssetModel(st.assetKey, {
              locked: st.status === 'COMING_SOON',
              selected: false,
            });
            mini.scale.setScalar(0.45);
            mini.position.set(st.localPos[0] * 0.46, 0, st.localPos[2] * 0.46);
            island.add(mini);
          }
          const beacon = new THREE.Mesh(
            new THREE.BoxGeometry(0.14, 0.14, 0.14),
            new THREE.MeshBasicMaterial({ color: 0xfcee09 })
          );
          beacon.position.set(2.75, 0.14, 2.15);
          island.add(beacon);
        } else if (sec.previewAssetKey) {
          const ghost = buildAssetModel(sec.previewAssetKey, { locked: true });
          ghost.scale.setScalar(0.76);
          island.add(ghost);
        }

        eng.stageGroup.add(island);
        eng.pickables.push({ root: island, kind: 'sector', id: sec.id });
      }
    } else {
      const room = new THREE.Group();
      addRoomPlinth(room, 11.0, 8.0, false);
      eng.stageGroup.add(room);

      for (const st of selectedScene.stations) {
        const locked = st.status === 'COMING_SOON';
        const isSel = selectedStationId === st.id;
        const stGroup = new THREE.Group();
        stGroup.position.set(st.localPos[0], 0, st.localPos[2]);

        const model = buildAssetModel(st.assetKey, {
          locked,
          selected: isSel,
        });
        stGroup.add(model);

        const boundary = createCaptureBoundary(
          st.captureBox[0],
          st.captureBox[1],
          st.captureBox[2],
          { active: !locked, selected: isSel, locked }
        );
        stGroup.add(boundary);

        eng.stageGroup.add(stGroup);
        eng.pickables.push({ root: stGroup, kind: 'station', id: st.id });
      }
    }
  }, [sectors, selectedScene, selectedStationId]);

  useEffect(() => {
    const k = isPortrait ? 1.5 : 1.0;
    if (!selectedScene) {
      triggerCameraGlide([0, 17.2 * k, 20.8 * k], [0, -1.1, 0.6]);
    } else {
      triggerCameraGlide([1.0 * k, 10.2 * k, 12.8 * k], [0, -0.65, 0.85]);
    }
  }, [selectedScene, isPortrait]);

  useEffect(() => {
    if (!selectedScene || !selectedStationId) return;
    const st = selectedScene.stations.find((x) => x.id === selectedStationId);
    if (!st) return;
    const k = isPortrait ? 1.5 : 1.0;
    triggerCameraGlide(
      [st.localPos[0] * 0.18 + 0.9 * k, 10.0 * k, st.localPos[2] * 0.18 + 12.4 * k],
      [st.localPos[0] * 0.2, -0.6, st.localPos[2] * 0.2 + 0.75]
    );
  }, [selectedScene, selectedStationId, isPortrait]);

  function handleResetCamera() {
    const k = isPortrait ? 1.5 : 1.0;
    if (!selectedScene) {
      triggerCameraGlide([0, 17.2 * k, 20.8 * k], [0, -1.1, 0.6]);
    } else {
      triggerCameraGlide([1.0 * k, 10.2 * k, 12.8 * k], [0, -0.65, 0.85]);
    }
  }

  return (
    <div className="viewport-3d-frame">
      <div className="vp-topbar">
        <div className="vp-breadcrumb">
          {selectedScene ? (
            <>
              <button
                type="button"
                id="vp-back-sectors-btn"
                className="vp-back-btn"
                onClick={() => onSelectScene(null)}
              >
                <ArrowLeft size={14} />
                <span>ALL SECTORS</span>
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
              3D SPATIAL SECTOR MATRIX · CLICK ANY SCENE TO EXPAND
            </span>
          )}
        </div>

        <div className="vp-controls">
          <span className="vp-hint-label">DRAG TO ORBIT · SCROLL TO ZOOM</span>
          <button
            type="button"
            id="vp-reset-cam-btn"
            className="vp-ctrl-btn"
            onClick={handleResetCamera}
            title="Reset 3D camera angle"
          >
            <RotateCcw size={13} />
            <span>RESET CAM</span>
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
          onClick={() => onSelectScene(null)}
        >
          OVERVIEW ({sectors.length})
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
                  onSelectScene(sec.id);
                }
              }}
            >
              {locked && <Lock size={11} />}
              <span>{sec.name}</span>
              {locked && <em className="soon-mini">SOON</em>}
            </button>
          );
        })}
      </div>

      <div ref={mountRef} className="vp-canvas-host" />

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
                {locked ? <Lock size={10} /> : <Crosshair size={10} />}
                <span>{pin.code}</span>
              </span>
              <strong className="vp-pin-title">{pin.title}</strong>
              <span className="vp-pin-sub">{pin.sub}</span>
            </button>
          );
        })}
      </div>

      <div className="vp-reticle-bl" aria-hidden="true">
        109° GLASSES POV CALIBRATED · METRIC SCALE 1:1
      </div>
    </div>
  );
}
