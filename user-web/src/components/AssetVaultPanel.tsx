import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { AlertTriangle, ArrowUpRight, Box, Check, Lock } from 'lucide-react';
import {
  applyStudioHdr,
  createCaptureBoundary,
  deriveAssetCatalog,
  disposeInstance,
  loadCadModel,
  setupStudioLighting,
  type AssetCatalogEntry,
} from '../three/assetLibrary';
import type { BountyTask, SceneId, SceneSector } from '../types';

interface AssetVaultPanelProps {
  sectors: SceneSector[];
  bounties: BountyTask[];
  activeTaskId: string | null;
  onOpenInScene: (sceneId: SceneId, stationId: string | null) => void;
  onClaimTask: (task: BountyTask) => void;
  onGoToStatus: () => void;
  onTapSound: () => void;
}

type AssetFilter = 'all' | 'dining' | 'retail' | 'factory' | 'upcoming';

export function AssetVaultPanel({
  sectors,
  bounties,
  activeTaskId,
  onOpenInScene,
  onClaimTask,
  onGoToStatus,
  onTapSound,
}: AssetVaultPanelProps) {
  const catalog = useMemo(() => deriveAssetCatalog(sectors), [sectors]);
  const [filter, setFilter] = useState<AssetFilter>('all');
  const [selectedKey, setSelectedKey] = useState<string>(catalog[0].key);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const turntableRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const loadSeqRef = useRef<number>(0);

  const filteredAssets = useMemo(() => {
    if (filter === 'all') return catalog;
    if (filter === 'upcoming') {
      return catalog.filter((a) => a.status === 'COMING_SOON');
    }
    return catalog.filter((a) => a.sceneId === filter);
  }, [catalog, filter]);

  const selectedAsset: AssetCatalogEntry = useMemo(
    () => filteredAssets.find((a) => a.key === selectedKey) ?? filteredAssets[0],
    [filteredAssets, selectedKey]
  );

  const linkedBounties = useMemo(() => {
    if (!selectedAsset.stationId) return [];
    return bounties.filter((b) => b.stationId === selectedAsset.stationId);
  }, [bounties, selectedAsset]);

  const filterTabs = useMemo(() => {
    const countFor = (sc: SceneId) => catalog.filter((a) => a.sceneId === sc).length;
    const soonCount = catalog.filter((a) => a.status === 'COMING_SOON').length;
    return [
      ['all', `ALL ASSETS (${catalog.length})`],
      ['dining', `01 · DINING & COUNTER (${countFor('dining')})`],
      ['retail', `02 · RETAIL SHOP (${countFor('retail')})`],
      ['factory', `03 · SMART FACTORY (${countFor('factory')})`],
      ['upcoming', `COMING SOON (${soonCount})`],
    ] as const;
  }, [catalog]);

  const stageRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    const host = turntableRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080a0f);
    sceneRef.current = scene;

    const w = Math.max(host.clientWidth, 260);
    const h = Math.max(host.clientHeight, 260);
    const camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 60);
    camera.position.set(3.2, 2.35, 3.6);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    host.appendChild(renderer.domElement);

    const disposeLighting = setupStudioLighting(renderer, scene, { shadowExtent: 5 });

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.5;
    controls.target.set(0, 0.85, 0);
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.minDistance = 2.2;
    controls.maxDistance = 8.5;

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(2.15, 2.25, 0.08, 48),
      new THREE.MeshStandardMaterial({
        color: 0x1e2738,
        metalness: 0.35,
        roughness: 0.48,
      })
    );
    pedestal.position.y = -0.04;
    pedestal.receiveShadow = true;
    scene.add(pedestal);

    const grid = new THREE.GridHelper(10, 10, 0x232d3f, 0x131926);
    grid.position.y = -0.08;
    scene.add(grid);

    const holder = new THREE.Group();
    scene.add(holder);
    stageRef.current = holder;

    const resizeObs = new ResizeObserver(() => {
      const nw = Math.max(host.clientWidth, 240);
      const nh = Math.max(host.clientHeight, 240);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    resizeObs.observe(host);

    let raf = 0;
    function loop() {
      raf = window.requestAnimationFrame(loop);
      controls.update();
      renderer.render(scene, camera);
    }
    loop();

    return () => {
      window.cancelAnimationFrame(raf);
      resizeObs.disconnect();
      controls.dispose();
      disposeLighting();
      disposeInstance(holder);
      pedestal.geometry.dispose();
      pedestal.material.dispose();
      grid.geometry.dispose();
      if (Array.isArray(grid.material)) grid.material.forEach((m) => m.dispose());
      else grid.material.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
      stageRef.current = null;
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const holder = stageRef.current;
    const scene = sceneRef.current;
    if (!holder || !scene) return;
    const seq = ++loadSeqRef.current;
    disposeInstance(holder);
    holder.clear();

    const locked = selectedAsset.status === 'COMING_SOON';
    const isMacro = selectedAsset.category === 'Macro Sector';
    const scale = isMacro ? 0.62 : 1.0;

    Promise.all([
      applyStudioHdr(scene),
      loadCadModel(selectedAsset.key, {
        locked,
        castShadow: true,
      }),
    ])
      .then(([, mesh]) => {
        if (seq !== loadSeqRef.current || !stageRef.current) {
          disposeInstance(mesh);
          return;
        }
        setLoadError(null);
        if (isMacro) mesh.scale.setScalar(scale);
        stageRef.current.add(mesh);

        const [bw, bh, bd] = selectedAsset.captureBox;
        const box = createCaptureBoundary(bw * scale, bh * scale, bd * scale, {
          active: !locked,
          selected: !locked,
          locked,
        });
        stageRef.current.add(box);
      })
      .catch((err) => {
        if (seq === loadSeqRef.current) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load 3D CAD model');
        }
      });
  }, [selectedAsset, reloadNonce]);

  const footprintLabel = `${selectedAsset.captureBox.join('m × ')}m`;

  return (
    <div className="vault-layout">
      <div className="vault-showcase">
        <div className="vault-turntable-wrap">
          <div className="vault-turntable-tag">
            <i className="mark-sq sm" />
            <span>BLENDER CAD TURNTABLE · {selectedAsset.code}</span>
          </div>
          <div ref={turntableRef} className="vault-turntable-canvas" />
          {loadError && (
            <div className="vp-error-banner" role="alert">
              <AlertTriangle size={15} />
              <span>{loadError}</span>
              <button
                type="button"
                className="btn-outline-sharp sm"
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                RETRY
              </button>
            </div>
          )}
        </div>

        <div className="vault-spec-box">
          <div className="eyebrow-row" style={{ justifyContent: 'space-between' }}>
            <span className="mono-label soft">
              SCENE: {selectedAsset.sceneId.toUpperCase()} · {selectedAsset.category.toUpperCase()}
            </span>
            {selectedAsset.status === 'ACTIVE' ? (
              <span className="state-pill is-active">
                <i className="mark-sq sm" /> ACTIVE MODEL
              </span>
            ) : (
              <span className="state-pill is-soon">
                <Lock size={11} /> COMING SOON
              </span>
            )}
          </div>

          <h2 className="vault-asset-title">{selectedAsset.name}</h2>
          <p className="vault-asset-desc">{selectedAsset.description}</p>

          <div className="vault-kv-grid">
            <div className="vault-kv">
              <span className="mono-label soft">CAPTURE BOUNDARY</span>
              <strong>{footprintLabel}</strong>
            </div>
            <div className="vault-kv">
              <span className="mono-label soft">GLASSES CAMERA</span>
              <strong>{selectedAsset.fovSpec}</strong>
            </div>
          </div>

          {selectedAsset.status === 'ACTIVE' ? (
            <div className="vault-actions-area">
              {linkedBounties.map((b, idx) => {
                const isClaimed = b.id === activeTaskId;
                return (
                  <div key={b.id} className="vault-linked-bounty">
                    <div>
                      <span className="mono-label soft">MAPPED BOUNTY ({b.duration})</span>
                      <div className="vault-bounty-name">{b.title}</div>
                    </div>
                    <div className="vault-bounty-right">
                      <b className="vault-bounty-pay">${b.payout.toFixed(2)}</b>
                      {isClaimed ? (
                        <button
                          type="button"
                          id={`vault-active-${b.id}`}
                          className="btn-outline-sharp sm"
                          onClick={onGoToStatus}
                        >
                          <Check size={13} />
                          <span>ON GLASSES</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          id={`vault-claim-${b.id}`}
                          className={idx === 0 ? 'btn-voltage sm' : 'btn-outline-sharp sm'}
                          onClick={() => onClaimTask(b)}
                          disabled={b.slotsLeft === 0}
                        >
                          {b.slotsLeft === 0 ? 'FULL' : 'CLAIM'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                id="vault-open-in-3d-btn"
                className="btn-outline-sharp full"
                onClick={() => onOpenInScene(selectedAsset.sceneId, selectedAsset.stationId)}
              >
                <span>LOCATE IN 3D SCENE</span>
                <ArrowUpRight size={15} />
              </button>
            </div>
          ) : (
            <div className="vault-soon-banner">
              <Lock size={14} />
              <span>
                Solid CAD geometry staged in vault · Bounty capture batch opening next release.
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="filter-strip" role="tablist" aria-label="Filter 3D Asset Library">
        {filterTabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            id={`asset-filter-${key}`}
            className={`filter-tab ${filter === key ? 'is-on' : ''}`}
            onClick={() => {
              onTapSound();
              setFilter(key);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="vault-grid">
        {filteredAssets.map((item) => {
          const isSel = item.key === selectedAsset.key;
          const locked = item.status === 'COMING_SOON';
          return (
            <button
              key={item.key}
              type="button"
              id={`asset-card-${item.key}`}
              className={`vault-card ${isSel ? 'is-selected' : ''} ${locked ? 'is-locked' : ''}`}
              onClick={() => {
                onTapSound();
                setSelectedKey(item.key);
              }}
            >
              <div className="vault-card-top">
                <span className="mono-label soft vault-card-code">
                  <Box size={12} />
                  <span>
                    {item.code} · {item.sceneId.toUpperCase()}
                  </span>
                </span>
                {locked ? (
                  <span className="mono-tag-soon">SOON</span>
                ) : (
                  <span className="mono-tag-live">ACTIVE</span>
                )}
              </div>
              <strong className="vault-card-name">{item.name}</strong>
              <span className="vault-card-foot">{item.captureBox.join('m × ')}m</span>
            </button>
          );
        })}
      </div>

      <p className="vault-credit-note">
        CAD assemblies built in Blender 4.0 · Incorporates CC0 3D meshes &amp; studio HDRI via Poly
        Haven.
      </p>
    </div>
  );
}
