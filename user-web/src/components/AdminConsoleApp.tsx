import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Glasses,
  Lock,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LeRobotEpisodeStatus, AdminTab, BountyTask, SceneId } from '../types.ts';
import {
  formatStationLabel,
  formatStepRangeLabel,
  SCENE_SECTORS,
  splitHudStep,
} from '../data/mockData.ts';
import {
  composeEffectiveCorpus,
  type LiveEpisodeSpec,
} from '../data/pdiRuntime.ts';
import type {
  PdiCorpusBundle,
  PdiDomainCategory,
  PdiTrainingEvalBundle,
} from '../data/pdiTypes.ts';
import type { WorkspaceSnapshot } from '../state/workspaceStore.ts';
import { PdiCorpusStatsView } from './pdi/PdiCorpusStatsView.tsx';
import { PdiMetricGrowthView } from './pdi/PdiMetricGrowthView.tsx';
import { PdiVideoDetailView } from './pdi/PdiVideoDetailView.tsx';
import { PdiVideoGridView } from './pdi/PdiVideoGridView.tsx';

interface AdminConsoleAppProps {
  workspace: WorkspaceSnapshot;
  bridgeOnline: boolean;
  soundOn: boolean;
  toast: string | null;
  onToggleSound: () => void;
  onToggleBoostTask: (taskId: string) => void;
  onResetDemo: () => void;
  onTapSound: () => void;
}

type OpsSubView = 'coverage' | 'stage';

const LEROBOT_STATUS_LABELS: Record<LeRobotEpisodeStatus, string> = {
  HELD: '3D PIPELINE HELD · AWAITING REWORK',
  QUEUED: '3D LEROBOT · QUEUED FOR CUDA WORKER',
  EXTRACTING_3D: '3D LEROBOT · EXTRACTING POSE & DEPTH',
  EXPORTED: '3D LEROBOT · EPISODE EXPORTED',
};

const API_CONTRACT_LIST = [
  { method: 'POST', route: '/api/session/prepare_claim', role: 'Prepare single-task RB1/RB2 QR token' },
  { method: 'POST', route: '/api/glasses/pair', role: 'Glasses CameraX QR bind & HUD payload' },
  { method: 'GET', route: '/api/glasses/poll', role: 'Headset battery & recording heartbeat' },
  { method: 'POST', route: '/api/glasses/recording_state', role: 'Live temple touchpad capture state' },
  { method: 'POST', route: '/api/glasses/upload', role: '1080p MP4 + 100Hz IMU ingest & QC' },
  { method: 'POST', route: '/api/tasks/boost', role: 'Admin +$1.00 deficit priority boost' },
] as const;

export function AdminConsoleApp({
  workspace,
  bridgeOnline,
  soundOn,
  toast,
  onToggleSound,
  onToggleBoostTask,
  onResetDemo,
  onTapSound,
}: AdminConsoleAppProps) {
  const {
    user,
    bounties,
    boostedTaskIds,
    dimensions,
    submissions,
    sceneSetups,
    retryingSubId,
    verifyStage,
  } = workspace;

  if (dimensions.length === 0) {
    throw new Error('AdminConsoleApp requires at least one dataset dimension');
  }

  const [adminTab, setAdminTab] = useState<AdminTab>('grid');
  const [opsSubView, setOpsSubView] = useState<OpsSubView>('coverage');
  const [selectedDimId, setSelectedDimId] = useState<string>(dimensions[0].id);

  const [baseCorpus, setBaseCorpus] = useState<PdiCorpusBundle | null>(null);
  const [trainingEval, setTrainingEval] = useState<PdiTrainingEvalBundle | null>(null);
  const [pdiLoadError, setPdiLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState<number>(0);

  const [localUsbSpecs, setLocalUsbSpecs] = useState<LiveEpisodeSpec[]>([]);
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string | null>(null);
  const [requestedSeekS, setRequestedSeekS] = useState<number | null>(null);
  const [requestedEventId, setRequestedEventId] = useState<string | null>(null);
  const [detailMountNonce, setDetailMountNonce] = useState<number>(0);
  const ingestedBlobUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadPdiBundles() {
      const [corpusRes, evalRes] = await Promise.all([
        fetch('/pdi/corpus.json', { cache: 'no-cache', signal: controller.signal }),
        fetch('/pdi/training_eval.json', { cache: 'no-cache', signal: controller.signal }),
      ]);

      if (!corpusRes.ok) {
        throw new Error(`HTTP ${corpusRes.status} loading /pdi/corpus.json`);
      }
      if (!evalRes.ok) {
        throw new Error(`HTTP ${evalRes.status} loading /pdi/training_eval.json`);
      }

      const [corpusBundle, evalBundle] = await Promise.all([
        corpusRes.json() as Promise<PdiCorpusBundle>,
        evalRes.json() as Promise<PdiTrainingEvalBundle>,
      ]);

      if (!Array.isArray(corpusBundle.episodes) || corpusBundle.episodes.length === 0) {
        throw new Error('/pdi/corpus.json contains zero indexed episodes');
      }
      if (
        !Array.isArray(evalBundle.validationCurve) ||
        evalBundle.validationCurve.length === 0 ||
        !evalBundle.closedLoopEval
      ) {
        throw new Error('/pdi/training_eval.json is missing validation or closed-loop evaluation data');
      }

      if (controller.signal.aborted) return;
      setPdiLoadError(null);
      setBaseCorpus(corpusBundle);
      setTrainingEval(evalBundle);
    }

    loadPdiBundles().catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setPdiLoadError(err instanceof Error ? err.message : String(err));
    });

    return () => {
      controller.abort();
    };
  }, [reloadToken]);

  useEffect(() => {
    const urls = ingestedBlobUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.length = 0;
    };
  }, []);

  const effectiveCorpus = useMemo<PdiCorpusBundle | null>(() => {
    if (!baseCorpus) return null;
    return composeEffectiveCorpus(baseCorpus, submissions, localUsbSpecs);
  }, [baseCorpus, submissions, localUsbSpecs]);

  const boostedSet = useMemo(() => new Set(boostedTaskIds), [boostedTaskIds]);

  const selectedDim = useMemo(() => {
    const found = dimensions.find((d) => d.id === selectedDimId);
    if (!found) {
      throw new Error(`Unknown AdminDimensionGap id: "${selectedDimId}"`);
    }
    return found;
  }, [dimensions, selectedDimId]);

  const mappedTasks = useMemo<BountyTask[]>(
    () =>
      selectedDim.mappedTaskIds.map((id) => {
        const found = bounties.find((b) => b.id === id);
        if (!found) {
          throw new Error(`Unknown mappedTaskId "${id}" on dimension "${selectedDim.id}"`);
        }
        return found;
      }),
    [bounties, selectedDim]
  );

  const topDeficit = useMemo(() => {
    return dimensions.reduce(
      (worst, dim) => {
        const deficit = 100 - Math.round((dim.collected / dim.target) * 100);
        return deficit > worst.deficit ? { deficit, dim } : worst;
      },
      {
        deficit: 100 - Math.round((dimensions[0].collected / dimensions[0].target) * 100),
        dim: dimensions[0],
      }
    );
  }, [dimensions]);

  const totalCollected = dimensions.reduce((sum, d) => sum + d.collected, 0);
  const totalTarget = dimensions.reduce((sum, d) => sum + d.target, 0);
  const reworkCount = submissions.filter((s) => s.dataStatus === 'NEEDS_REWORK').length;
  const exportedEpisodeCount = submissions.filter((s) => s.lerobotStatus === 'EXPORTED').length;

  const activeTask =
    user.glassesPaired && user.activeTaskId
      ? bounties.find((b) => b.id === user.activeTaskId) ?? null
      : null;

  const latestSetupEntry = useMemo(() => {
    const preferredSceneId = activeTask?.sceneId ?? user.activeSceneId;
    if (preferredSceneId && sceneSetups[preferredSceneId]) {
      return { sceneId: preferredSceneId, setup: sceneSetups[preferredSceneId]! };
    }
    const entries = Object.entries(sceneSetups) as Array<
      [SceneId, NonNullable<(typeof sceneSetups)[SceneId]>]
    >;
    return entries.length > 0 ? { sceneId: entries[0][0], setup: entries[0][1] } : null;
  }, [activeTask, sceneSetups, user.activeSceneId]);

  const latestSetupSectorName = latestSetupEntry
    ? SCENE_SECTORS.find((s) => s.id === latestSetupEntry.sceneId)?.name ?? latestSetupEntry.sceneId
    : null;

  function handleOpenEpisodeDetail(episodeId: string, startS?: number, eventId?: string) {
    setSelectedEpisodeId(episodeId);
    setRequestedSeekS(startS ?? null);
    setRequestedEventId(eventId ?? null);
    setDetailMountNonce((n) => n + 1);
    setAdminTab('detail');
  }

  function handleIngestLocalVideo(payload: {
    fileName: string;
    videoUrl: string;
    durationS: number;
    thumbnailUrl: string;
    category: PdiDomainCategory;
  }) {
    ingestedBlobUrlsRef.current.push(payload.videoUrl);
    const cleanTitle = payload.fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .trim();
    const nextNum = localUsbSpecs.length + 1;
    const epId = `rkd-usb-${String(nextNum).padStart(2, '0')}`;
    const spec: LiveEpisodeSpec = {
      id: epId,
      title: cleanTitle ? `${cleanTitle} (USB Ingest)` : `Rokid Glasses Capture #${nextNum}`,
      sourceBadge: `ROKID GLASSES · USB #${String(nextNum).padStart(2, '0')}`,
      category: payload.category,
      durationS: payload.durationS,
      capturedAtMs: Date.now(),
      videoUrl: payload.videoUrl,
      thumbnailUrl: payload.thumbnailUrl,
    };
    // Append in oldest-to-newest chronological order
    setLocalUsbSpecs((prev) => [...prev, spec]);
    setSelectedEpisodeId(spec.id);
    setRequestedSeekS(0);
    setRequestedEventId(`${epId}-e1`);
    setDetailMountNonce((n) => n + 1);
    setAdminTab('detail');
  }

  function renderPdiGate(
    content: (corpus: PdiCorpusBundle, evalData: PdiTrainingEvalBundle) => React.ReactNode
  ) {
    if (pdiLoadError) {
      return (
        <div className="pdi-error-banner" role="alert">
          <span>PDI LOAD FAILURE · {pdiLoadError}</span>
          <button
            type="button"
            className="btn-voltage sm"
            onClick={() => {
              onTapSound();
              setPdiLoadError(null);
              setReloadToken((n) => n + 1);
            }}
          >
            RETRY LOAD
          </button>
        </div>
      );
    }
    if (!effectiveCorpus || !trainingEval) {
      return (
        <div className="pdi-loading-panel" role="status">
          <i className="mark-sq sm" />
          <span className="mono-label">
            LOADING WAKE-31 PHYSICAL DATA INDEX &amp; POLICY EVAL…
          </span>
        </div>
      );
    }
    return content(effectiveCorpus, trainingEval);
  }

  return (
    <div className="nd-app-shell is-admin-shell">
      <header className="nd-topbar">
        <div className="nd-topbar-inner">
          <button
            type="button"
            className="nd-wordmark"
            onClick={() => {
              onTapSound();
              setAdminTab('grid');
            }}
          >
            ROKID // ADMIN
          </button>

          <nav className="nd-tabs" aria-label="Post-Processing and Admin Views">
            <button
              type="button"
              id="admin-tab-grid"
              className={`nd-tab ${adminTab === 'grid' ? 'is-on' : ''}`}
              onClick={() => {
                onTapSound();
                setAdminTab('grid');
              }}
            >
              {adminTab === 'grid' && <i className="mark-sq sm" />}
              <span>01 GRID</span>
            </button>

            <button
              type="button"
              id="admin-tab-detail"
              className={`nd-tab ${adminTab === 'detail' ? 'is-on' : ''}`}
              onClick={() => {
                onTapSound();
                setAdminTab('detail');
              }}
            >
              {adminTab === 'detail' && <i className="mark-sq sm" />}
              <span>02 DETAIL</span>
            </button>

            <button
              type="button"
              id="admin-tab-growth"
              className={`nd-tab ${adminTab === 'growth' ? 'is-on' : ''}`}
              onClick={() => {
                onTapSound();
                setAdminTab('growth');
              }}
            >
              {adminTab === 'growth' && <i className="mark-sq sm" />}
              <span>03 GROWTH</span>
            </button>

            <button
              type="button"
              id="admin-tab-stats"
              className={`nd-tab ${adminTab === 'stats' ? 'is-on' : ''}`}
              onClick={() => {
                onTapSound();
                setAdminTab('stats');
              }}
            >
              {adminTab === 'stats' && <i className="mark-sq sm" />}
              <span>04 STATS</span>
            </button>

            <button
              type="button"
              id="admin-tab-ops"
              className={`nd-tab ${adminTab === 'ops' ? 'is-on' : ''}`}
              onClick={() => {
                onTapSound();
                setAdminTab('ops');
              }}
            >
              {adminTab === 'ops' && <i className="mark-sq sm" />}
              <span>05 OPS</span>
              {(activeTask || verifyStage !== 'idle') && adminTab !== 'ops' && (
                <i className="mark-sq sm" />
              )}
            </button>
          </nav>

          <div className="nd-topbar-right">
            <span className={`nd-dev-pill ${user.glassesPaired || bridgeOnline ? 'is-paired' : ''}`}>
              <Glasses size={14} />
              <span className="nd-dev-device-desktop">
                {user.glassesPaired
                  ? `${user.glassesDevice} · ${bridgeOnline ? 'LAN LIVE' : 'DEMO'}`
                  : bridgeOnline
                    ? 'BRIDGE READY'
                    : 'HEADSET OFFLINE'}
              </span>
            </span>

            <button
              type="button"
              id="admin-reset-demo-btn"
              className="btn-outline-sharp sm"
              onClick={onResetDemo}
              title="Reset shared demo state across Admin and User tabs"
            >
              <RotateCcw size={13} />
              <span>RESET</span>
            </button>

            <button
              type="button"
              id="admin-toggle-sound-btn"
              className="icon-sq-btn sm"
              onClick={onToggleSound}
              aria-label={soundOn ? 'Mute UI sound effects' : 'Enable UI sound effects'}
            >
              {soundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>

            <a
              id="admin-open-user-link"
              href="/"
              target="_blank"
              rel="noreferrer"
              className="btn-voltage sm"
            >
              <span>USER APP</span>
              <ArrowUpRight size={14} />
            </a>
          </div>
        </div>
      </header>

      <main className="nd-main">
        <section className="app-panel-wrap wf-shell" aria-label="Internal Post-Processing & Admin Console">
          {adminTab === 'grid' &&
            renderPdiGate((corpus) => (
              <PdiVideoGridView
                corpus={corpus}
                onSelectEpisode={handleOpenEpisodeDetail}
                onIngestLocalVideo={handleIngestLocalVideo}
                onTapSound={onTapSound}
              />
            ))}

          {adminTab === 'detail' &&
            renderPdiGate((corpus) => {
              const defaultEpisodeId = corpus.featuredIds[0];
              if (!defaultEpisodeId) {
                throw new Error('corpus.featuredIds is empty');
              }
              const targetEpisodeId = selectedEpisodeId ?? defaultEpisodeId;
              const resolvedEpisode = corpus.episodes.find((ep) => ep.id === targetEpisodeId);
              if (!resolvedEpisode) {
                throw new Error(`Unknown PDI episode id "${targetEpisodeId}"`);
              }
              return (
                <PdiVideoDetailView
                  key={`${resolvedEpisode.id}:${resolvedEpisode.videoUrl}:${detailMountNonce}`}
                  corpus={corpus}
                  selectedEpisodeId={resolvedEpisode.id}
                  initialSeekS={requestedSeekS}
                  initialEventId={requestedEventId}
                  onSelectEpisode={handleOpenEpisodeDetail}
                  onBackToGrid={() => setAdminTab('grid')}
                  onTapSound={onTapSound}
                />
              );
            })}

          {adminTab === 'growth' &&
            renderPdiGate((corpus, evalData) => (
              <PdiMetricGrowthView
                corpus={corpus}
                trainingEval={evalData}
                onJumpToSkillSample={handleOpenEpisodeDetail}
                onTapSound={onTapSound}
              />
            ))}

          {adminTab === 'stats' &&
            renderPdiGate((corpus) => (
              <PdiCorpusStatsView
                corpus={corpus}
                onSelectEpisode={handleOpenEpisodeDetail}
                onTapSound={onTapSound}
              />
            ))}

          {adminTab === 'ops' && (
            <div className="pdi-view-stack">
              <div className="pdi-section-head">
                <div className="pdi-head-copy">
                  <div className="eyebrow-row">
                    <i className="mark-sq sm" />
                    <span className="mono-label">05 · LIVE DEFICIT BOUNTIES &amp; GLASSES STAGE OPS</span>
                  </div>
                  <h1 className="pdi-section-title">
                    ACTIVE COLLECTION DISPATCH &amp; DIRECT-CLOUD TELEMETRY
                  </h1>
                </div>

                <div className="filter-strip" role="group" aria-label="Operations sub-view">
                  <button
                    type="button"
                    id="admin-ops-sub-coverage"
                    className={`filter-tab ${opsSubView === 'coverage' ? 'is-on' : ''}`}
                    onClick={() => {
                      onTapSound();
                      setOpsSubView('coverage');
                    }}
                  >
                    DEFICIT &amp; BOUNTY BOOST
                  </button>
                  <button
                    type="button"
                    id="admin-ops-sub-stage"
                    className={`filter-tab ${opsSubView === 'stage' ? 'is-on' : ''}`}
                    onClick={() => {
                      onTapSound();
                      setOpsSubView('stage');
                    }}
                  >
                    LIVE GLASSES &amp; 3D QUEUE
                  </button>
                </div>
              </div>

              <div className="wf-kpi-strip">
                <div className="wf-kpi-cell">
                  <span className="mono-label soft">DATASET PROGRESS</span>
                  <b>
                    {totalCollected.toLocaleString()} / {totalTarget.toLocaleString()}
                  </b>
                </div>

                <div className="wf-kpi-cell">
                  <span className="mono-label soft">LARGEST DEFICIT</span>
                  <b>
                    -{topDeficit.deficit}% · {topDeficit.dim.dimensionName.split(' ')[0]}
                  </b>
                </div>

                <div className="wf-kpi-cell">
                  <span className="mono-label soft">3D LEROBOT EPISODES</span>
                  <b>{exportedEpisodeCount} Ready</b>
                </div>

                <div className="wf-kpi-cell">
                  <span className="mono-label soft">STEP REWORK QUEUE</span>
                  <b>{reworkCount} Active</b>
                </div>
              </div>

              {opsSubView === 'coverage' ? (
                <div className="wf-main-grid">
                  <div className="wf-panel">
                    <div className="wf-panel-head">
                      <span className="mono-label">01 · PHYSICAL MANIPULATION DIMENSIONS</span>
                      <span className="mono-label soft">SELECT DEFICIT AXIS</span>
                    </div>

                    <div className="wf-dim-stack">
                      {dimensions.map((dim) => {
                        const pct = Math.min(100, Math.round((dim.collected / dim.target) * 100));
                        const deficit = Math.max(0, 100 - pct);
                        const isSel = dim.id === selectedDim.id;

                        return (
                          <button
                            key={dim.id}
                            type="button"
                            id={`wf-dim-${dim.id}`}
                            className={`wf-dim-card ${isSel ? 'is-selected' : ''}`}
                            onClick={() => {
                              onTapSound();
                              setSelectedDimId(dim.id);
                            }}
                          >
                            <div className="wf-dim-top">
                              <span className="mono-label soft">{dim.axisCode}</span>
                              <span className="wf-deficit-tag">-{deficit}% DEFICIT</span>
                            </div>

                            <strong className="wf-dim-name">{dim.dimensionName}</strong>
                            <span className="wf-dim-scale">{dim.scaleSpec}</span>

                            <div className="wf-bar-row">
                              <div className="wf-bar-track">
                                <div className="wf-bar-fill" style={{ width: `${pct}%` }} />
                              </div>
                              <span className="mono-label soft">
                                {dim.collected}/{dim.target}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="wf-panel">
                    <div className="wf-panel-head">
                      <span className="mono-label">02 · MAPPED CONTRIBUTOR BOUNTIES</span>
                      <span className="mono-label soft">{mappedTasks.length} TASKS</span>
                    </div>

                    <div className="wf-bridge-note">
                      <span className="mono-label soft">SELECTED DEFICIT AXIS</span>
                      <strong>{selectedDim.dimensionName}</strong>
                      <span className="mono-label soft">
                        TRANSLATED INTO EVERYDAY NON-TECHNICAL CONTRIBUTOR TASKS
                      </span>
                    </div>

                    <div className="wf-mapped-list">
                      {mappedTasks.map((task) => {
                        const boosted = boostedSet.has(task.id);
                        const isLockedOnHeadset = activeTask?.id === task.id;
                        const stationLabel = formatStationLabel(
                          SCENE_SECTORS,
                          task.sceneId,
                          task.stationId
                        );

                        return (
                          <div key={task.id} className="wf-task-card">
                            <div className="wf-task-top">
                              <span className="mono-label soft">
                                {stationLabel} · {task.slotsLeft} SLOTS LEFT
                              </span>
                              <b className="wf-task-pay">${task.payout.toFixed(2)}</b>
                            </div>

                            <strong className="wf-task-title">{task.title}</strong>

                            <div className="wf-prop-row">
                              {task.requiredProps.map((prop) => (
                                <span key={prop} className="wf-prop-chip">
                                  {prop}
                                </span>
                              ))}
                            </div>

                            <div className="wf-task-actions">
                              {isLockedOnHeadset ? (
                                <button
                                  type="button"
                                  id={`wf-boost-${task.id}`}
                                  className="btn-outline-sharp sm"
                                  disabled
                                  title="Payout is locked while an active headset session is recording this task"
                                >
                                  <Lock size={13} />
                                  <span>PAYOUT LOCKED · RECORDING ON GLASSES</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  id={`wf-boost-${task.id}`}
                                  className={boosted ? 'btn-voltage sm' : 'btn-outline-sharp sm'}
                                  onClick={() => onToggleBoostTask(task.id)}
                                >
                                  <Sparkles size={13} />
                                  <span>
                                    {boosted ? 'PRIORITY BOOSTED (+$1.00)' : 'BOOST BOUNTY (+$1.00)'}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="wf-main-grid">
                  <div className="wf-panel">
                    <div className="wf-panel-head">
                      <span className="mono-label">01 · LIVE ROKID GLASSES SESSION</span>
                      <span className="mono-label soft">
                        {bridgeOnline ? 'WI-FI BRIDGE · LIVE APK' : 'WEB DEMO · SIMULATED'}
                      </span>
                    </div>

                    <div className="nd-device-card">
                      <div>
                        <span className="mono-label soft">
                          SESSION {user.sessionId.slice(0, 8).toUpperCase()}
                        </span>
                        <strong className="nd-device-id">
                          {user.glassesPaired ? user.glassesDevice : 'No Headset Linked'}
                        </strong>
                      </div>
                      <span className={`nd-status-badge ${user.glassesPaired ? 'is-ready' : ''}`}>
                        {user.glassesPaired ? 'ONLINE' : 'OFFLINE'}
                      </span>
                    </div>

                    <div className="admin-telemetry-block">
                      <div className="eyebrow-row is-spread">
                        <span className="mono-label soft">COUNTER SETUP SNAPSHOT</span>
                        <span className="mono-label soft">
                          {latestSetupSectorName
                            ? latestSetupSectorName.toUpperCase()
                            : 'NO PHOTO YET'}
                        </span>
                      </div>

                      {latestSetupEntry ? (
                        <>
                          <div className="admin-setup-shot has-ticks">
                            <img
                              src={latestSetupEntry.setup.photoUrl}
                              alt="Latest contributor counter setup"
                            />
                          </div>
                          <div className="wf-prop-row">
                            {latestSetupEntry.setup.props.map((prop) => (
                              <span key={prop} className="wf-prop-chip is-detected">
                                {prop}
                              </span>
                            ))}
                          </div>
                        </>
                      ) : (
                        <div className="admin-empty-box">
                          Waiting for contributor counter setup photo from Rokid Glasses or User
                          App.
                        </div>
                      )}
                    </div>

                    <div className="admin-telemetry-block">
                      <div className="eyebrow-row is-spread">
                        <span className="mono-label soft">IN-LENS HUD GUIDANCE</span>
                        <span className="mono-label">
                          {activeTask
                            ? retryingSubId
                              ? `REWORK · ${formatStepRangeLabel(user.targetStepIndices)}`
                              : 'RECORDING · STEPS 01–03'
                            : verifyStage !== 'idle'
                              ? 'VLM EVALUATING'
                              : 'STANDBY'}
                        </span>
                      </div>

                      {activeTask ? (() => {
                        if (user.lockedTaskPayout === null) {
                          throw new Error(`Active task "${activeTask.id}" is missing lockedTaskPayout`);
                        }
                        return (
                          <div className="admin-active-card">
                            <div className="wf-task-top">
                              <strong className="wf-task-title">{activeTask.title}</strong>
                              <b className="wf-task-pay">
                                ${user.lockedTaskPayout.toFixed(2)}
                              </b>
                            </div>

                            <div className="drawer-steps">
                              {activeTask.hudSteps.map((raw, idx) => {
                                const { num, text } = splitHudStep(raw);
                                const isTargeted = user.targetStepIndices.includes(idx);
                                return (
                                  <div
                                    key={raw}
                                    className={`drawer-step-row ${isTargeted ? '' : 'is-kept-row'}`}
                                  >
                                    <span className={`nd-idx ${isTargeted ? 'is-accent' : ''}`}>
                                      {isTargeted ? num : `${num} ✓`}
                                    </span>
                                    <span>{isTargeted ? text : `${text} (Kept)`}</span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })() : (
                        <div className="admin-empty-box">
                          No active task currently dispatched to the headset HUD.
                        </div>
                      )}
                    </div>

                    <div className="admin-telemetry-block">
                      <div className="eyebrow-row is-spread">
                        <span className="mono-label soft">ROKID GLASSES LAN BRIDGE API</span>
                        <span className="mono-label soft">HTTP + 100HZ IMU + SSE</span>
                      </div>

                      <div className="admin-api-list">
                        {API_CONTRACT_LIST.map((ep) => (
                          <div key={ep.route} className="admin-api-row">
                            <code className="admin-api-route">
                              {ep.method} {ep.route}
                            </code>
                            <span className="mono-label soft">{ep.role}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="wf-panel">
                    <div className="wf-panel-head">
                      <span className="mono-label">
                        02 · VLM QUALITY GATE &amp; 3D LEROBOT QUEUE
                      </span>
                      <span className="mono-label soft">{submissions.length} CLIPS</span>
                    </div>

                    <div className="wf-mapped-list">
                      {submissions.map((sub) => {
                        const isChecking = sub.dataStatus === 'CHECKING';
                        const isReady = sub.dataStatus === 'READY';

                        return (
                          <article key={sub.id} className="wf-task-card">
                            <div className="wf-task-top">
                              <span className="mono-label soft">
                                {sub.stationLabel} · {sub.submittedAt}
                              </span>

                              {isChecking ? (
                                <span className="nd-status-badge is-live">
                                  <i className="mark-sq sm" />
                                  EVALUATING
                                </span>
                              ) : isReady ? (
                                <span className="nd-status-badge is-ready">
                                  {sub.score}/100 · PAID ${sub.payout.toFixed(2)}
                                </span>
                              ) : (
                                <span className="nd-status-badge">
                                  {sub.score}/100 · NEEDS REWORK
                                </span>
                              )}
                            </div>

                            <strong className="wf-task-title">{sub.title}</strong>

                            {sub.stepChecks.length > 0 && (
                              <div className="nd-step-eval-row">
                                {sub.stepChecks.map((chk) => (
                                  <span
                                    key={chk.label}
                                    className={`nd-eval-chip ${chk.passed ? 'is-ok' : 'is-miss'}`}
                                  >
                                    {chk.passed ? <Check size={11} /> : <X size={11} />}
                                    <span>{chk.label}</span>
                                  </span>
                                ))}
                              </div>
                            )}

                            {sub.note && <div className="nd-sub-note">{sub.note}</div>}

                            <div className="admin-pipeline-foot">
                              <span className="mono-label soft">
                                {isChecking
                                  ? 'VLM VERIFYING SEGMENTED CLIPS'
                                  : LEROBOT_STATUS_LABELS[sub.lerobotStatus]}
                              </span>
                              <span className="mono-label">
                                LOCKED ${sub.lockedPayout.toFixed(2)}
                              </span>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      {toast && (
        <div className="nd-toast" role="status" aria-live="polite">
          <i className="mark-sq sm" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
