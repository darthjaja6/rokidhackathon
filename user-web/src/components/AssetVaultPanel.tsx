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
  ['all', 'ALL'],
  ['home', 'KITCHEN'],
  ['dining', 'DINING'],
  ['retail', 'RETAIL'],
  ['factory', 'FACTORY'],
  ['upcoming', 'SOON'],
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
        metalness: 0.35,
        roughness: 0.48,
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
          setLoadError(err instanceof Error ? err.message : 'Failed to load 3D CAD model');
        }
      });
  }, [selectedAsset, reloadNonce]);

  return (
    <section className="vault-split-shell" aria-label="3D Asset Library">
      <aside className="vault-sidebar">
        <div className="vault-filter-bar" role="tablist" aria-label="Filter 3D Assets">
          {FILTER_TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              id={`asset-filter-${key}`}
              className={`vault-filter-pill ${filter === key ? 'is-on' : ''}`}
              onClick={() => {
                onTapSound();
                setFilter(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="vault-list">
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
                className={`vault-row ${isSel ? 'is-selected' : ''} ${locked ? 'is-locked' : ''}`}
                onClick={() => {
                  onTapSound();
                  setSelectedKey(item.key);
                }}
              >
                <div className="vault-row-main">
                  <strong className="vault-row-name">{item.name}</strong>
                  <span className="mono-label soft">{item.sceneName}</span>
                </div>

                {locked ? (
                  <span className="mono-label soft">SOON</span>
                ) : (
                  <b className="vault-row-pay">${topPay.toFixed(2)}</b>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      <div className="vault-stage">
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

        <div className="vault-overlay-card">
          <div className="eyebrow-row is-spread">
            <span className="mono-label soft">{selectedAsset.sceneName}</span>
            {selectedAsset.status === 'COMING_SOON' && (
              <span className="eyebrow-row mono-label soft">
                <Lock size={11} />
                <span>COMING SOON</span>
              </span>
            )}
          </div>

          <h2 className="vault-overlay-title">{selectedAsset.name}</h2>
          <p className="vault-overlay-desc">{selectedAsset.description}</p>

          {selectedAsset.status === 'ACTIVE' ? (
            <div className="vault-overlay-actions">
              {linkedBounties.map((b, idx) => {
                const isClaimed = b.id === activeTaskId;
                return (
                  <div key={b.id} className="vault-linked-bounty">
                    <div>
                      <div className="vault-bounty-name">{b.title}</div>
                      <span className="mono-label soft">{b.duration}</span>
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
                <span>OPEN IN 3D SCENE</span>
                <ArrowUpRight size={15} />
              </button>
            </div>
          ) : (
            <div className="vault-soon-note">Opening in upcoming bounty release.</div>
          )}
        </div>

        <span className="vault-credit-tag">Blender 4.0 CAD · CC0 Poly Haven</span>
      </div>
    </section>
  );
}
