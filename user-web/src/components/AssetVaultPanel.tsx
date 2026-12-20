import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { AlertTriangle, ArrowUpRight, Check, Lock } from 'lucide-react';
import {
  applyStudioHdr,
  createCaptureBoundary,
  deriveAssetCatalog,
  disposeInstance,
  loadCadModel,
  readDesignTokens,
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

type AssetFilter = 'all' | 'home' | 'dining' | 'retail' | 'factory' | 'upcoming';

const FILTER_TABS: ReadonlyArray<readonly [AssetFilter, string]> = [
  ['all', 'All'],
  ['home', 'Kitchen'],
  ['dining', 'Dining'],
  ['retail', 'Retail'],
  ['factory', 'Factory'],
  ['upcoming', 'Soon'],
];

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
  const stageRef = useRef<THREE.Group | null>(null);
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
    return bounties
      .filter((b) => b.stationId === selectedAsset.stationId)
      .sort((a, b) => b.payout - a.payout);
  }, [bounties, selectedAsset]);

  useEffect(() => {
    const host = turntableRef.current;
    if (!host) return;

    const tokens = readDesignTokens();
    const scene = new THREE.Scene();
    scene.background = tokens.ground.clone();
    sceneRef.current = scene;

    const w = Math.max(host.clientWidth, 260);
    const h = Math.max(host.clientHeight, 260);
    const camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 60);
    camera.position.set(3.8, 2.55, 4.15);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    host.appendChild(renderer.domElement);

    const disposeLighting = setupStudioLighting(renderer, scene, { shadowExtent: 5 });

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.4;
    controls.target.set(w > 720 ? 0.36 : 0, 0.85, 0);
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.minDistance = 2.2;
    controls.maxDistance = 8.5;

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(2.15, 2.25, 0.08, 48),
      new THREE.MeshStandardMaterial({
        color: tokens.groundAlt.clone().lerp(tokens.hairline, 0.55),
        metalness: 0.25,
        roughness: 0.52,
      })
    );
    pedestal.position.y = -0.04;
    pedestal.receiveShadow = true;
    scene.add(pedestal);

    const subGridColor = tokens.ground.clone().lerp(tokens.hairline, 0.42);
    const grid = new THREE.GridHelper(12, 12, tokens.hairline, subGridColor);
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
      renderer.setSize(nw, nh, false);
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
          setLoadError(err instanceof Error ? err.message : 'Failed to load 3D model');
        }
      });
  }, [selectedAsset, reloadNonce]);

  return (
    <section className="cs-vault-shell" aria-label="Equipment library">
      <aside className="cs-vault-sidebar">
        <div className="cs-filter-row" role="tablist" aria-label="Filter equipment">
          {FILTER_TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              id={`asset-filter-${key}`}
              className={`cs-filter-pill ${filter === key ? 'is-on' : ''}`}
              onClick={() => {
                onTapSound();
                setFilter(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="cs-vault-list">
          {filteredAssets.map((item) => {
            const isSel = item.key === selectedAsset.key;
            const locked = item.status === 'COMING_SOON';
            const itemBounties = item.stationId
              ? bounties.filter((b) => b.stationId === item.stationId)
              : [];
            const topPay = itemBounties.reduce((m, b) => Math.max(m, b.payout), 0);

            return (
              <button
                key={item.key}
                type="button"
                id={`asset-card-${item.key}`}
                className={`cs-vault-row ${isSel ? 'is-selected' : ''} ${locked ? 'is-locked' : ''}`}
                onClick={() => {
                  onTapSound();
                  setSelectedKey(item.key);
                }}
              >
                <div className="cs-vault-row-main">
                  <strong className="cs-vault-row-name">{item.name}</strong>
                  <span className="cs-meta-text">{item.sceneName}</span>
                </div>

                {locked ? (
                  <span className="cs-meta-text">Soon</span>
                ) : (
                  <b className="cs-vault-row-pay">${topPay.toFixed(2)}</b>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      <div className="cs-vault-stage">
        <div ref={turntableRef} className="cs-vault-canvas" />

        {loadError && (
          <div className="cs-vp-error" role="alert">
            <AlertTriangle size={15} />
            <span>{loadError}</span>
            <button
              type="button"
              className="cs-btn-secondary cs-btn-sm"
              onClick={() => setReloadNonce((n) => n + 1)}
            >
              Retry
            </button>
          </div>
        )}

        <div className="cs-vault-card">
          <div className="cs-vault-card-top">
            <span className="cs-meta-text">{selectedAsset.sceneName}</span>
            {selectedAsset.status === 'COMING_SOON' && (
              <span className="cs-clip-badge">
                <Lock size={11} />
                <span>Coming soon</span>
              </span>
            )}
          </div>

          <h2 className="cs-card-title">{selectedAsset.name}</h2>
          <p className="cs-meta-text">{selectedAsset.description}</p>

          {selectedAsset.status === 'ACTIVE' ? (
            <div className="cs-vault-actions">
              {linkedBounties.map((b, idx) => {
                const isClaimed = b.id === activeTaskId;
                return (
                  <div key={b.id} className="cs-vault-task-row">
                    <div>
                      <div className="cs-vault-task-title">{b.title}</div>
                      <span className="cs-meta-text">{b.duration}</span>
                    </div>
                    <div className="cs-vault-task-right">
                      <b className="cs-vault-row-pay">${b.payout.toFixed(2)}</b>
                      {isClaimed ? (
                        <button
                          type="button"
                          id={`vault-active-${b.id}`}
                          className="cs-btn-secondary cs-btn-sm"
                          onClick={onGoToStatus}
                        >
                          <Check size={13} />
                          <span>On Glasses</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          id={`vault-claim-${b.id}`}
                          className={
                            idx === 0 ? 'cs-btn-primary cs-btn-sm' : 'cs-btn-secondary cs-btn-sm'
                          }
                          onClick={() => onClaimTask(b)}
                          disabled={b.slotsLeft === 0}
                        >
                          {b.slotsLeft === 0 ? 'Full' : 'View'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                id="vault-open-in-3d-btn"
                className="cs-btn-secondary full"
                onClick={() => onOpenInScene(selectedAsset.sceneId, selectedAsset.stationId)}
              >
                <span>Open in 3D room</span>
                <ArrowUpRight size={15} />
              </button>
            </div>
          ) : (
            <p className="cs-meta-text">More tasks opening here soon.</p>
          )}
        </div>
      </div>
    </section>
  );
}
