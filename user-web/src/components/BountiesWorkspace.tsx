import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Box,
  Check,
  Cuboid,
  List,
  Lock,
  Radio,
  X,
} from 'lucide-react';
import { AssetVaultPanel } from './AssetVaultPanel';
import { BountyListPanel } from './BountyListPanel';
import { SceneViewport3D } from './SceneViewport3D';
import { lookupStation } from '../data/mockData';
import type {
  BountyTask,
  BountyViewMode,
  SceneId,
  SceneSector,
  SceneStation,
} from '../types';

interface BountiesWorkspaceProps {
  sectors: SceneSector[];
  bounties: BountyTask[];
  activeTaskId: string | null;
  glassesPaired: boolean;
  isPreviewMode: boolean;
  onSignInAndDispatch: (task: BountyTask) => void;
  onConfirmClaim: (task: BountyTask) => void;
  onGoToStatus: () => void;
  onGoToGlasses: () => void;
  onTapSound: () => void;
  onNotify: (msg: string) => void;
}

export function BountiesWorkspace({
  sectors,
  bounties,
  activeTaskId,
  glassesPaired,
  isPreviewMode,
  onSignInAndDispatch,
  onConfirmClaim,
  onGoToStatus,
  onGoToGlasses,
  onTapSound,
  onNotify,
}: BountiesWorkspaceProps) {
  const [viewMode, setViewMode] = useState<BountyViewMode>('scene3d');
  const [selectedSceneId, setSelectedSceneId] = useState<SceneId | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [modalTask, setModalTask] = useState<BountyTask | null>(null);

  useEffect(() => {
    if (!modalTask) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setModalTask(null);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalTask]);

  const activeTask = useMemo(
    () => bounties.find((b) => b.id === activeTaskId) ?? null,
    [bounties, activeTaskId]
  );

  const selectedScene = useMemo(
    () => sectors.find((s) => s.id === selectedSceneId) ?? null,
    [sectors, selectedSceneId]
  );

  const selectedStation = useMemo<SceneStation | null>(() => {
    if (!selectedScene || !selectedStationId) return null;
    const found = selectedScene.stations.find((st) => st.id === selectedStationId);
    if (!found) {
      throw new Error(`Station "${selectedStationId}" missing in scene "${selectedScene.id}"`);
    }
    return found;
  }, [selectedScene, selectedStationId]);

  const stationBounties = useMemo(() => {
    if (!selectedStation) return [];
    return bounties
      .filter((b) => b.stationId === selectedStation.id)
      .sort((a, b) => b.payout - a.payout);
  }, [bounties, selectedStation]);

  function handleSelectScene(nextSceneId: SceneId | null) {
    onTapSound();
    setSelectedSceneId(nextSceneId);
    if (!nextSceneId) {
      setSelectedStationId(null);
      return;
    }
    const sec = sectors.find((s) => s.id === nextSceneId);
    if (!sec) throw new Error(`Unknown sceneId: ${nextSceneId}`);
    const firstActive = sec.stations.find((st) => st.status === 'ACTIVE') ?? null;
    setSelectedStationId(firstActive ? firstActive.id : null);
  }

  function handleSelectStation(st: SceneStation) {
    onTapSound();
    setSelectedStationId(st.id);
  }

  function handleJumpToSceneStation(sceneId: SceneId, stationId: string) {
    lookupStation(sectors, sceneId, stationId);
    onTapSound();
    setViewMode('scene3d');
    setSelectedSceneId(sceneId);
    setSelectedStationId(stationId);
  }

  function handleOpenAssetInScene(sceneId: SceneId, stationId: string | null) {
    onTapSound();
    setViewMode('scene3d');
    if (!stationId) {
      setSelectedSceneId(null);
      setSelectedStationId(null);
      return;
    }
    lookupStation(sectors, sceneId, stationId);
    setSelectedSceneId(sceneId);
    setSelectedStationId(stationId);
  }

  return (
    <section className="workspace-shell" aria-labelledby="bounties-main-heading">
      <div className="blk-header">
        <div>
          <div className="eyebrow-row">
            <i className="mark-sq" />
            <span className="mono-label">SPATIAL BOUNTY TERMINAL · UNIFIED LAB TAXONOMY</span>
          </div>
          <h1 id="bounties-main-heading" className="section-heading">
            {viewMode === 'scene3d'
              ? '3D Spatial Scene Bounties'
              : viewMode === 'list'
                ? 'Open Scene Bounties'
                : '3D Scene & Workstation Asset Vault'}
          </h1>
        </div>

        <div className="view-mode-bar" role="tablist" aria-label="Bounty View Mode">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'scene3d'}
            id="mode-scene3d-btn"
            className={`mode-btn ${viewMode === 'scene3d' ? 'is-on' : ''}`}
            onClick={() => {
              onTapSound();
              setViewMode('scene3d');
            }}
          >
            <Cuboid size={15} />
            <span>3D SCENE</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'list'}
            id="mode-list-btn"
            className={`mode-btn ${viewMode === 'list' ? 'is-on' : ''}`}
            onClick={() => {
              onTapSound();
              setViewMode('list');
            }}
          >
            <List size={15} />
            <span>LIST VIEW</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'assets'}
            id="mode-assets-btn"
            className={`mode-btn ${viewMode === 'assets' ? 'is-on' : ''}`}
            onClick={() => {
              onTapSound();
              setViewMode('assets');
            }}
          >
            <Box size={15} />
            <span>3D ASSETS</span>
          </button>
        </div>
      </div>

      {activeTask && (
        <div className="active-glasses-bar">
          <div className="active-glasses-left">
            <Radio size={15} />
            <span>
              ACTIVE ON GLASSES HUD: <strong>{activeTask.title}</strong>
            </span>
            <b className="mono-pay-inline">${activeTask.payout.toFixed(2)}</b>
          </div>
          <button
            type="button"
            id="banner-goto-status-btn"
            className="btn-outline-sharp sm"
            onClick={onGoToStatus}
          >
            <span>UPLOAD &amp; VERIFY</span>
            <ArrowRight size={14} />
          </button>
        </div>
      )}

      {viewMode === 'scene3d' && (
        <div className="scene-explorer-grid">
          <SceneViewport3D
            sectors={sectors}
            bounties={bounties}
            selectedSceneId={selectedSceneId}
            selectedStationId={selectedStation?.id ?? null}
            onSelectScene={handleSelectScene}
            onSelectStation={handleSelectStation}
            onLockedNotice={(label) => {
              onTapSound();
              onNotify(`${label} — Opening in upcoming dataset wave`);
            }}
          />

          <aside className="spatial-inspector" aria-label="Spatial Scene Inspector">
            {!selectedScene ? (
              <>
                <div className="insp-head">
                  <span className="mono-label soft">SELECT A 3D SECTOR TO EXPAND</span>
                  <h2 className="insp-title">6 Modeled Spatial Sectors</h2>
                  <p className="insp-sub">
                    Overlapping data requests from robotics labs are normalized into unified 3D scenes.
                    Click any active 3D island to zoom inside its workstations.
                  </p>
                </div>

                <div className="sector-card-stack">
                  {sectors.map((sec) => {
                    const locked = sec.status === 'COMING_SOON';
                    const secBounties = bounties.filter((b) => b.sceneId === sec.id);
                    const maxReward = secBounties.reduce((m, b) => Math.max(m, b.payout), 0);

                    return (
                      <button
                        key={sec.id}
                        type="button"
                        id={`inspector-sector-${sec.id}`}
                        className={`sector-summary-card ${locked ? 'is-locked' : ''}`}
                        onClick={() => {
                          if (locked) {
                            onTapSound();
                            onNotify(`${sec.name} — Coming Soon`);
                          } else {
                            handleSelectScene(sec.id);
                          }
                        }}
                      >
                        <div className="sector-card-top">
                          <span className="mono-label soft">{sec.code}</span>
                          {locked ? (
                            <span className="mono-tag-soon">
                              <Lock size={10} /> COMING SOON
                            </span>
                          ) : (
                            <span className="mono-tag-live">{secBounties.length} BOUNTIES</span>
                          )}
                        </div>
                        <div className="sector-card-mid">
                          <div>
                            <strong className="sector-card-name">{sec.name}</strong>
                            <p className="sector-card-desc">{sec.summary}</p>
                          </div>
                          {!locked && (
                            <div className="sector-card-pay">
                              <span className="mono-label soft">UP TO</span>
                              <b>${maxReward.toFixed(2)}</b>
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div className="insp-head">
                  <div className="eyebrow-row" style={{ justifyContent: 'space-between' }}>
                    <span className="mono-label soft">{selectedScene.code} · ACTIVE SCENE</span>
                    <button
                      type="button"
                      className="text-back-link"
                      onClick={() => handleSelectScene(null)}
                    >
                      ← ALL SECTORS
                    </button>
                  </div>
                  <h2 className="insp-title">{selectedScene.name}</h2>
                  <p className="insp-sub">
                    Select any 3D workstation inside the scene to inspect its 109° POV capture boundary
                    and claim active bounties.
                  </p>
                </div>

                <div className="station-selector-list">
                  {selectedScene.stations.map((st) => {
                    const locked = st.status === 'COMING_SOON';
                    const isSel = selectedStation?.id === st.id;
                    const count = bounties.filter((b) => b.stationId === st.id).length;

                    return (
                      <button
                        key={st.id}
                        type="button"
                        id={`station-chip-${st.id}`}
                        className={`station-chip ${isSel ? 'is-selected' : ''} ${locked ? 'is-locked' : ''}`}
                        onClick={() => {
                          if (locked) {
                            onTapSound();
                            onNotify(`${st.name} — Coming Soon`);
                          } else {
                            handleSelectStation(st);
                          }
                        }}
                      >
                        <div className="station-chip-left">
                          <span className="mono-label soft">{st.code}</span>
                          <strong>{st.name}</strong>
                        </div>
                        {locked ? (
                          <span className="mono-tag-soon station-chip-badge">SOON</span>
                        ) : (
                          <span className="mono-tag-live station-chip-badge">{count} QST</span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {selectedStation && (
                  <div className="station-bounty-stack">
                    <div className="station-boundary-note">
                      <span>BOUNDARY {selectedStation.captureBox.join('×')}m</span>
                      <span>{selectedStation.fovSpec}</span>
                    </div>

                    {stationBounties.map((task, idx) => {
                      const isClaimed = task.id === activeTaskId;
                      const isPrimary = idx === 0;
                      return (
                        <article key={task.id} className="insp-bounty-card">
                          <div className={`insp-bounty-shot ${isPrimary ? 'has-ticks' : ''}`}>
                            <img src={task.thumbnail} alt={task.title} />
                            <span className="nd-cam-chip">
                              {isPrimary && <i className="mark-sq sm" />}
                              REC · {task.duration} · 109° POV
                            </span>
                          </div>

                          <div className="insp-bounty-meta">
                            <span className="mono-label soft">
                              {task.slotsLeft} SLOTS · {task.labDemandCount} LABS UNIFIED
                            </span>
                            <span className="mono-label soft">PER CLIP</span>
                          </div>

                          <div className="insp-bounty-row">
                            <h3 className="insp-bounty-title">{task.title}</h3>
                            <div className="insp-bounty-pay">
                              <b>${task.payout.toFixed(2)}</b>
                            </div>
                          </div>

                          <div className="nd-step-pills">
                            {task.hudSteps.map((st) => (
                              <span key={st} className="nd-sp-pill">
                                {st}
                              </span>
                            ))}
                          </div>

                          {isClaimed ? (
                            <button
                              type="button"
                              className="btn-outline-sharp full"
                              onClick={onGoToStatus}
                            >
                              <Check size={15} />
                              <span>ACTIVE ON GLASSES · UPLOAD CLIP</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              id={`scene-claim-btn-${task.id}`}
                              className={isPrimary ? 'btn-voltage full' : 'btn-outline-sharp full'}
                              disabled={task.slotsLeft === 0}
                              onClick={() => {
                                onTapSound();
                                setModalTask(task);
                              }}
                            >
                              <span>
                                {task.slotsLeft === 0 ? 'SOLD OUT' : 'SEND TO GLASSES'}
                              </span>
                              {task.slotsLeft > 0 && <ArrowRight size={16} />}
                            </button>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </aside>
        </div>
      )}

      {viewMode === 'list' && (
        <BountyListPanel
          sectors={sectors}
          bounties={bounties}
          activeTaskId={activeTaskId}
          onSelectClaim={(task) => {
            onTapSound();
            setModalTask(task);
          }}
          onJumpToScene={handleJumpToSceneStation}
          onGoToStatus={onGoToStatus}
          onTapSound={onTapSound}
        />
      )}

      {viewMode === 'assets' && (
        <AssetVaultPanel
          sectors={sectors}
          bounties={bounties}
          activeTaskId={activeTaskId}
          onOpenInScene={handleOpenAssetInScene}
          onClaimTask={(task) => {
            onTapSound();
            setModalTask(task);
          }}
          onGoToStatus={onGoToStatus}
          onTapSound={onTapSound}
        />
      )}

      {modalTask && (
        <div className="nd-modal-backdrop" onClick={() => setModalTask(null)}>
          <div
            className="nd-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dispatch-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="nd-modal-top">
              <div>
                <span className="mono-label">DISPATCH TO ROKID GLASSES · 480×640 HUD</span>
                <h2 id="dispatch-modal-title" className="nd-modal-title">
                  {modalTask.title}
                </h2>
              </div>
              <button
                type="button"
                id="close-claim-modal-btn"
                className="icon-sq-btn"
                onClick={() => setModalTask(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="nd-modal-reward">
              <span className="mono-label soft">VERIFIED CLIP BOUNTY</span>
              <b>${modalTask.payout.toFixed(2)}</b>
            </div>

            <div className="nd-modal-steps">
              <div className="mono-label soft">GLASSES WAVEGUIDE PROMPTS</div>
              {modalTask.hudSteps.map((step) => (
                <div key={step} className="nd-modal-step-row">
                  <i className="mark-sq sm" />
                  <span>{step}</span>
                </div>
              ))}
            </div>

            {isPreviewMode ? (
              <button
                type="button"
                id="modal-signin-btn"
                className="btn-voltage full"
                onClick={() => {
                  const chosen = modalTask;
                  setModalTask(null);
                  onSignInAndDispatch(chosen);
                }}
              >
                <span>SIGN IN WITH GOOGLE &amp; DISPATCH</span>
                <ArrowRight size={16} />
              </button>
            ) : glassesPaired ? (
              <button
                type="button"
                id="confirm-send-glasses-btn"
                className="btn-voltage full"
                onClick={() => {
                  const chosen = modalTask;
                  setModalTask(null);
                  onConfirmClaim(chosen);
                }}
              >
                <span>SEND TO GLASSES &amp; START</span>
                <ArrowRight size={16} />
              </button>
            ) : (
              <button
                type="button"
                id="pair-first-modal-btn"
                className="btn-voltage full"
                onClick={() => {
                  setModalTask(null);
                  onGoToGlasses();
                }}
              >
                <span>PAIR ROKID GLASSES FIRST</span>
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
