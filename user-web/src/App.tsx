import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Cuboid,
  Glasses,
  LayoutTemplate,
  List,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  cancelTaskClaimOnBridge,
  initCatalogOnBridge,
  prepareTaskClaimOnBridge,
  subscribeBridgeEvents,
  toggleBoostOnBridge,
  unpairGlassesOnBridge,
  updateDebugStateOnBridge,
  uploadVideoFileToBridge,
  type BridgeDebugSnapshot,
  type BridgeEvent,
  type GlassesRecordingState,
} from './api/liveBridge';
import { AdminWireframePanel } from './components/AdminWireframePanel';
import { ArDebugMonitor } from './components/ArDebugMonitor';
import { AssetVaultPanel } from './components/AssetVaultPanel';
import { BountyListPanel } from './components/BountyListPanel';
import { GlassesModal } from './components/GlassesModal';
import { LeaderboardPanel } from './components/LeaderboardPanel';
import { LoginScreen } from './components/LoginScreen';
import { SceneViewport3D } from './components/SceneViewport3D';
import { StatusPanel, type VerificationStage } from './components/StatusPanel';
import { TaskPreviewModal } from './components/TaskPreviewModal';
import {
  ADMIN_DIMENSION_GAPS,
  BOUNTY_LIST,
  formatStationLabel,
  INITIAL_SUBMISSIONS,
  INITIAL_USER,
  lookupStation,
  SCENE_LEADERBOARDS,
  SCENE_SECTORS,
} from './data/mockData';
import type {
  ActiveTab,
  BountyTask,
  SceneId,
  TaskSubmission,
  UserSession,
} from './types';
import { playTone } from './utils/sfx';
import { useAnimatedNumber } from './utils/useAnimatedNumber';

function measureLocalVideoDurationMs(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const sec = video.duration;
      URL.revokeObjectURL(url);
      if (!Number.isFinite(sec) || sec <= 0) {
        reject(new Error('Selected file has invalid video duration metadata.'));
        return;
      }
      resolve(sec * 1000);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Selected file is not a playable video.'));
    };
    video.src = url;
  });
}

export default function App() {
  const [user, setUser] = useState<UserSession>(INITIAL_USER);
  const [activeTab, setActiveTab] = useState<ActiveTab>('scene3d');
  const [adminMode, setAdminMode] = useState<boolean>(false);
  const [selectedSceneId, setSelectedSceneId] = useState<SceneId | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [sceneDrawerOpen, setSceneDrawerOpen] = useState<boolean>(true);

  const [bounties, setBounties] = useState<BountyTask[]>(BOUNTY_LIST);
  const [boostedTaskIds, setBoostedTaskIds] = useState<Set<string>>(() => new Set());
  const [submissions, setSubmissions] = useState<TaskSubmission[]>(INITIAL_SUBMISSIONS);
  const [verifyStage, setVerifyStage] = useState<VerificationStage>('idle');
  const [lastRewardBurst, setLastRewardBurst] = useState<number | null>(null);
  const [retryingSubId, setRetryingSubId] = useState<string | null>(null);

  const [bridgeServerUrl, setBridgeServerUrl] = useState<string>('');
  const [bridgeOnline, setBridgeOnline] = useState<boolean>(false);
  const [glassesRecording, setGlassesRecording] = useState<GlassesRecordingState | null>(null);
  const [debugMonitorOpen, setDebugMonitorOpen] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('debug') === '1';
  });
  const [debugState, setDebugState] = useState<BridgeDebugSnapshot>({
    enabled: true,
    recording: true,
    seq: 0,
    activeClip: null,
    clips: [],
  });

  const [previewModalTask, setPreviewModalTask] = useState<BountyTask | null>(null);
  const [glassesModalOpen, setGlassesModalOpen] = useState<boolean>(false);
  const [pendingClaimTask, setPendingClaimTask] = useState<BountyTask | null>(null);
  const [preparedClaimToken, setPreparedClaimToken] = useState<string>('');

  const [soundOn, setSoundOn] = useState<boolean>(true);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const stageResetTimerRef = useRef<number | null>(null);
  const soundOnRef = useRef<boolean>(soundOn);
  const bountiesRef = useRef<BountyTask[]>(bounties);
  const userRef = useRef<UserSession>(user);
  const pendingClaimRef = useRef<{
    taskId: string | null;
    reworkSubmissionId: string | null;
  }>({
    taskId: null,
    reworkSubmissionId: null,
  });

  useEffect(() => {
    soundOnRef.current = soundOn;
  }, [soundOn]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    bountiesRef.current = bounties;
  }, [bounties]);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3400);
  }

  function cancelPendingClaimIfNeeded() {
    const hadPending = pendingClaimRef.current.taskId !== null;
    pendingClaimRef.current = { taskId: null, reworkSubmissionId: null };
    setPreparedClaimToken('');
    if (hadPending && bridgeOnline && !userRef.current.glassesPaired) {
      cancelTaskClaimOnBridge()
        .then((res) => {
          setUser((prev) => ({ ...prev, pairingToken: res.pairingToken }));
        })
        .catch((err: unknown) => {
          showToast(err instanceof Error ? err.message : 'Failed to cancel pending claim QR');
        });
    }
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toUpperCase() === 'D') {
        e.preventDefault();
        setDebugMonitorOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function handleUpdateDebugState(params: {
    enabled?: boolean;
    recording?: boolean;
    splitNow?: boolean;
  }) {
    updateDebugStateOnBridge(params)
      .then((next) => {
        setDebugState(next);
        if (params.splitNow) {
          showToast('Saved AR debug MP4 to user-web/uploads/debug/');
        }
      })
      .catch((err: unknown) => {
        showToast(err instanceof Error ? err.message : 'Failed to update AR debug state');
      });
  }

  useEffect(() => {
    function handleBridgeEvent(ev: BridgeEvent) {
      switch (ev.type) {
        case 'sync': {
          setBridgeServerUrl(ev.serverUrl);
          setGlassesRecording(ev.recording);
          setDebugState(ev.debug);
          setRetryingSubId(ev.reworkSubmissionId);
          if (ev.paired) {
            pendingClaimRef.current = { taskId: null, reworkSubmissionId: null };
            setPendingClaimTask(null);
            setPreparedClaimToken('');
            setGlassesModalOpen(false);
          }
          setUser((prev) => ({
            ...prev,
            pairingToken: ev.pairingToken,
            glassesPaired: ev.paired,
            glassesDevice: ev.deviceLabel,
            activeTaskId: ev.activeTaskId,
          }));
          if (ev.catalog.length > 0) {
            setBounties(ev.catalog);
            setBoostedTaskIds(new Set(ev.boostedTaskIds));
          }
          if (ev.submissions.length > 0) {
            setSubmissions(ev.submissions);
          }
          break;
        }

        case 'server_url': {
          setBridgeServerUrl(ev.serverUrl);
          break;
        }

        case 'catalog_updated': {
          setBounties(ev.catalog);
          setBoostedTaskIds(new Set(ev.boostedTaskIds));
          break;
        }

        case 'paired': {
          playTone('claim', soundOnRef.current);
          setGlassesModalOpen(false);
          setPendingClaimTask(null);
          setPreparedClaimToken('');
          pendingClaimRef.current = {
            taskId: null,
            reworkSubmissionId: null,
          };
          setRetryingSubId(ev.reworkSubmissionId);
          setUser((prev) => ({
            ...prev,
            glassesPaired: true,
            glassesDevice: ev.deviceLabel,
            activeTaskId: ev.activeTaskId,
          }));
          const claimedTask = bountiesRef.current.find((b) => b.id === ev.activeTaskId) ?? null;
          setAdminMode(false);
          setActiveTab('status');
          if (claimedTask) {
            showToast(`Claimed "${claimedTask.title}" on Rokid Glasses (${ev.deviceLabel})`);
          } else {
            showToast(`Task claimed on Rokid Glasses (${ev.deviceLabel})`);
          }
          break;
        }

        case 'unpaired': {
          setGlassesRecording(null);
          setRetryingSubId(null);
          if (pendingClaimRef.current.taskId === null) {
            setPreparedClaimToken('');
            setGlassesModalOpen(false);
          }
          setUser((prev) => ({
            ...prev,
            pairingToken: ev.pairingToken,
            glassesPaired: false,
            glassesDevice: '',
            activeTaskId: null,
          }));
          break;
        }

        case 'device_telemetry': {
          setUser((prev) => ({
            ...prev,
            glassesDevice: ev.deviceLabel,
          }));
          break;
        }

        case 'recording_state': {
          setGlassesRecording(ev.recording);
          break;
        }

        case 'debug_frame': {
          setDebugState((prev) => ({
            ...prev,
            seq: ev.seq,
            activeClip: ev.activeClip,
          }));
          break;
        }

        case 'debug_state': {
          setDebugState(ev.debug);
          break;
        }

        case 'upload_stage': {
          if (stageResetTimerRef.current !== null) {
            window.clearTimeout(stageResetTimerRef.current);
            stageResetTimerRef.current = null;
          }
          setGlassesRecording(null);
          setVerifyStage(ev.stage);
          if (ev.stage === 'framing' && ev.placeholderSubmission) {
            const placeholder = ev.placeholderSubmission;
            setSubmissions((prev) => [
              placeholder,
              ...prev.filter(
                (item) => item.id !== ev.replacedReworkId && item.id !== ev.submissionId
              ),
            ]);
            if (userRef.current.authMode !== 'signed_out') {
              setAdminMode(false);
              if (userRef.current.authMode === 'preview') {
                setUser((prev) => ({ ...prev, authMode: 'signed_in' }));
              }
              setActiveTab('status');
            }
          } else if (ev.stage === 'steps') {
            const stepNote = ev.hasImuStream
              ? 'Evaluating task action steps & 100Hz IMU telemetry…'
              : 'Evaluating task action steps…';
            setSubmissions((prev) =>
              prev.map((item) =>
                item.id === ev.submissionId ? { ...item, note: stepNote } : item
              )
            );
          }
          break;
        }

        case 'upload_complete': {
          setRetryingSubId(ev.reworkSubmissionId);
          setUser((prev) => ({
            ...prev,
            glassesPaired: ev.paired,
            glassesDevice: ev.deviceLabel,
            pairingToken: ev.pairingToken,
            activeTaskId: ev.activeTaskId,
          }));
          setBounties(ev.catalog);
          setSubmissions(ev.submissions);

          if (ev.verdict.passed) {
            playTone('reward', soundOnRef.current);
            setVerifyStage('done_pass');
            setLastRewardBurst(ev.verdict.payout);
            showToast(
              `${ev.verdict.score}/100 · Task paid! +$${ev.verdict.payout.toFixed(2)} settled`
            );
          } else {
            playTone('error', soundOnRef.current);
            setVerifyStage('done_rework');
            showToast(
              `${ev.verdict.score}/100 · Needs rework — see details below, tap touchpad on glasses to retry`
            );
          }

          if (stageResetTimerRef.current !== null) {
            window.clearTimeout(stageResetTimerRef.current);
          }
          stageResetTimerRef.current = window.setTimeout(() => {
            setVerifyStage('idle');
            setLastRewardBurst(null);
          }, 2200);
          break;
        }
      }
    }

    const unsubscribe = subscribeBridgeEvents(handleBridgeEvent, (online) => {
      setBridgeOnline(online);
      if (!online) {
        setDebugState((prev) => ({ ...prev, seq: 0, activeClip: null }));
        return;
      }
      initCatalogOnBridge(BOUNTY_LIST, SCENE_SECTORS, INITIAL_SUBMISSIONS)
        .then(() => {
          const pending = pendingClaimRef.current;
          if (pending.taskId !== null) {
            return prepareTaskClaimOnBridge({
              taskId: pending.taskId,
              reworkSubmissionId: pending.reworkSubmissionId,
            }).then((prepared) => {
              if (pendingClaimRef.current.taskId !== pending.taskId) return;
              setBridgeServerUrl(prepared.serverUrl);
              setPreparedClaimToken(prepared.pairingToken);
              setUser((prev) => ({
                ...prev,
                glassesPaired: false,
                glassesDevice: '',
                activeTaskId: null,
                pairingToken: prepared.pairingToken,
              }));
            });
          }
          return undefined;
        })
        .catch((err: unknown) => {
          showToast(
            err instanceof Error ? err.message : 'Failed to initialize bridge task catalog'
          );
        });
    });

    return () => {
      unsubscribe();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (stageResetTimerRef.current !== null) window.clearTimeout(stageResetTimerRef.current);
    };
  }, []);

  const totalEarned = submissions
    .filter((s) => s.dataStatus === 'READY')
    .reduce((sum, item) => sum + item.payout, 0);
  const rollingHeaderBalance = useAnimatedNumber(totalEarned);

  const activeSceneCount = SCENE_SECTORS.filter((s) => s.status === 'ACTIVE').length;

  function switchTab(next: ActiveTab) {
    if (user.authMode === 'preview' && next === 'status') {
      playTone('tap', soundOn);
      showToast('Sign in with Google to view your task status');
      return;
    }
    playTone('tap', soundOn);
    setAdminMode(false);
    setActiveTab(next);
  }

  function handleSelectScene(nextSceneId: SceneId | null) {
    playTone('tap', soundOn);
    setSelectedSceneId(nextSceneId);
    setSelectedStationId(null);
    setSelectedTaskId(null);
    setSceneDrawerOpen(true);
  }

  function handleSelectStation(nextStationId: string | null) {
    playTone('tap', soundOn);
    setSelectedStationId(nextStationId);
    if (nextStationId) {
      setSceneDrawerOpen(true);
    } else {
      setSelectedTaskId(null);
    }
  }

  function handleJumpToSceneStation(sceneId: SceneId, stationId: string, taskId?: string) {
    lookupStation(SCENE_SECTORS, sceneId, stationId);
    playTone('tap', soundOn);
    setAdminMode(false);
    setActiveTab('scene3d');
    setSelectedSceneId(sceneId);
    setSelectedStationId(stationId);
    setSelectedTaskId(taskId ?? null);
    setSceneDrawerOpen(true);
  }

  function handleJumpToSceneRoot(sceneId: SceneId) {
    playTone('tap', soundOn);
    setAdminMode(false);
    setActiveTab('scene3d');
    setSelectedSceneId(sceneId);
    setSelectedStationId(null);
    setSelectedTaskId(null);
    setSceneDrawerOpen(true);
  }

  function handleOpenAssetInScene(sceneId: SceneId, stationId: string | null) {
    playTone('tap', soundOn);
    setAdminMode(false);
    setActiveTab('scene3d');
    setSelectedTaskId(null);
    setSceneDrawerOpen(true);
    if (!stationId) {
      setSelectedSceneId(null);
      setSelectedStationId(null);
      return;
    }
    lookupStation(SCENE_SECTORS, sceneId, stationId);
    setSelectedSceneId(sceneId);
    setSelectedStationId(stationId);
  }

  async function handleToggleBoostTask(taskId: string) {
    const target = bounties.find((b) => b.id === taskId);
    if (!target) return;
    try {
      const res = await toggleBoostOnBridge(taskId);
      playTone(res.boosted ? 'claim' : 'tap', soundOn);
      setBounties(res.catalog);
      setBoostedTaskIds(new Set(res.boostedTaskIds));
      showToast(
        res.boosted
          ? `Boosted "${target.title}" to $${res.payout.toFixed(2)}`
          : `Reset "${target.title}" to $${res.payout.toFixed(2)}`
      );
    } catch (err) {
      playTone('error', soundOn);
      showToast(err instanceof Error ? err.message : 'Failed to update task boost');
    }
  }

  async function openTaskClaimModal(task: BountyTask, reworkSubmissionId: string | null) {
    setPreviewModalTask(null);
    playTone('tap', soundOn);
    setAdminMode(false);
    setUser((prev) => ({ ...prev, authMode: 'signed_in' }));
    pendingClaimRef.current = { taskId: task.id, reworkSubmissionId };
    setPendingClaimTask(task);
    setPreparedClaimToken('');

    if (!bridgeOnline) {
      setGlassesModalOpen(true);
      return;
    }

    try {
      const prepared = await prepareTaskClaimOnBridge({
        taskId: task.id,
        reworkSubmissionId,
      });
      if (pendingClaimRef.current.taskId !== task.id) return;
      setBridgeServerUrl(prepared.serverUrl);
      setPreparedClaimToken(prepared.pairingToken);
      setGlassesRecording(null);
      setRetryingSubId(null);
      setUser((prev) => ({
        ...prev,
        authMode: 'signed_in',
        glassesPaired: false,
        glassesDevice: '',
        activeTaskId: null,
        pairingToken: prepared.pairingToken,
      }));
      setGlassesModalOpen(true);
    } catch (err) {
      pendingClaimRef.current = { taskId: null, reworkSubmissionId: null };
      setPendingClaimTask(null);
      setPreparedClaimToken('');
      playTone('error', soundOn);
      showToast(err instanceof Error ? err.message : 'Failed to prepare task claim QR');
    }
  }

  async function handleDispatchTask(task: BountyTask) {
    await openTaskClaimModal(task, null);
  }

  async function handleUnpairGlasses() {
    try {
      await unpairGlassesOnBridge(user.pairingToken);
      playTone('tap', soundOn);
      setPendingClaimTask(null);
      setPreparedClaimToken('');
      pendingClaimRef.current = { taskId: null, reworkSubmissionId: null };
      setGlassesModalOpen(false);
      showToast('Task canceled on Rokid Glasses');
    } catch (err) {
      playTone('error', soundOn);
      showToast(err instanceof Error ? err.message : 'Failed to cancel task on glasses');
    }
  }

  async function handleUploadVideoFile(file: File) {
    if (verifyStage === 'framing' || verifyStage === 'steps') return;
    const currentTask = bounties.find((b) => b.id === user.activeTaskId);
    if (!currentTask) return;

    playTone('tap', soundOn);
    try {
      const durationMs = await measureLocalVideoDurationMs(file);
      await uploadVideoFileToBridge({
        taskId: currentTask.id,
        file,
        durationMs,
      });
    } catch (err) {
      playTone('error', soundOn);
      showToast(err instanceof Error ? err.message : 'Video upload failed');
    }
  }

  async function handleReworkTask(submissionId: string, taskId: string) {
    const target = bounties.find((b) => b.id === taskId);
    if (!target) throw new Error(`Unknown taskId: ${taskId}`);
    const failedSub = submissions.find((s) => s.id === submissionId);
    if (!failedSub) throw new Error(`Unknown submissionId: ${submissionId}`);
    await openTaskClaimModal(target, submissionId);
  }

  if (user.authMode === 'signed_out') {
    return (
      <>
        <LoginScreen
          bountyCount={bounties.length}
          sceneCount={activeSceneCount}
          onSignIn={() => {
            playTone('claim', soundOn);
            setAdminMode(false);
            setUser((prev) => ({ ...prev, authMode: 'signed_in' }));
            setActiveTab('scene3d');
          }}
          onPreview={() => {
            playTone('tap', soundOn);
            setAdminMode(false);
            setUser((prev) => ({ ...prev, authMode: 'preview' }));
            setActiveTab('scene3d');
          }}
        />
        {debugMonitorOpen && (
          <ArDebugMonitor
            debug={debugState}
            bridgeOnline={bridgeOnline}
            onUpdateDebug={handleUpdateDebugState}
            onClose={() => setDebugMonitorOpen(false)}
          />
        )}
      </>
    );
  }

  const isPreview = user.authMode === 'preview';
  const activeTask =
    !isPreview && user.glassesPaired && user.activeTaskId
      ? bounties.find((b) => b.id === user.activeTaskId) ?? null
      : null;

  const isHeaderRecActive =
    Boolean(activeTask) &&
    glassesRecording !== null &&
    glassesRecording.taskId === activeTask?.id;

  const isFullViewportStage = !adminMode && (activeTab === 'scene3d' || activeTab === 'assets');

  return (
    <div className={`nd-app-shell ${isFullViewportStage ? 'is-viewport-locked' : ''}`}>
      <header className="nd-topbar">
        <div className="nd-topbar-inner">
          <button
            type="button"
            className="nd-wordmark"
            onClick={() => {
              playTone('tap', soundOn);
              setAdminMode(false);
              setActiveTab('scene3d');
              setSelectedSceneId(null);
              setSelectedStationId(null);
              setSelectedTaskId(null);
            }}
          >
            ROKID // BOUNTY
          </button>

          <nav className="nd-tabs" aria-label="Primary Navigation">
            <button
              type="button"
              id="tab-scene3d"
              className={`nd-tab ${!adminMode && activeTab === 'scene3d' ? 'is-on' : ''}`}
              onClick={() => switchTab('scene3d')}
            >
              {!adminMode && activeTab === 'scene3d' && <i className="mark-sq sm" />}
              <span>3D SCENES</span>
            </button>

            <button
              type="button"
              id="tab-list"
              className={`nd-tab ${!adminMode && activeTab === 'list' ? 'is-on' : ''}`}
              onClick={() => switchTab('list')}
            >
              {!adminMode && activeTab === 'list' && <i className="mark-sq sm" />}
              <span>LIST</span>
            </button>

            <button
              type="button"
              id="tab-leaderboard"
              className={`nd-tab ${!adminMode && activeTab === 'leaderboard' ? 'is-on' : ''}`}
              onClick={() => switchTab('leaderboard')}
            >
              {!adminMode && activeTab === 'leaderboard' && <i className="mark-sq sm" />}
              <span>LEADERBOARD</span>
            </button>

            <button
              type="button"
              id="tab-assets"
              className={`nd-tab ${!adminMode && activeTab === 'assets' ? 'is-on' : ''}`}
              onClick={() => switchTab('assets')}
            >
              {!adminMode && activeTab === 'assets' && <i className="mark-sq sm" />}
              <span>ASSETS</span>
            </button>

            <button
              type="button"
              id="tab-status"
              className={`nd-tab ${!adminMode && activeTab === 'status' ? 'is-on' : ''}`}
              onClick={() => switchTab('status')}
            >
              {!adminMode && activeTab === 'status' && <i className="mark-sq sm" />}
              <span>MY STATUS</span>
              {activeTask && (adminMode || activeTab !== 'status') && <i className="mark-sq sm" />}
            </button>
          </nav>

          <div className="nd-topbar-right">
            {activeTask && (adminMode || activeTab !== 'status') && (
              <button
                type="button"
                id="header-active-task-btn"
                className="nd-active-chip"
                onClick={() => switchTab('status')}
                title="View active guidance on Rokid Glasses"
              >
                <i className="mark-sq sm" />
                <span>
                  {isHeaderRecActive
                    ? `● REC ${glassesRecording!.elapsedSec}s`
                    : 'ON GLASSES'}
                </span>
              </button>
            )}

            {isPreview ? (
              <button
                type="button"
                id="header-signin-btn"
                className="btn-voltage sm"
                onClick={() => {
                  playTone('claim', soundOn);
                  setUser((prev) => ({ ...prev, authMode: 'signed_in' }));
                }}
              >
                SIGN IN
              </button>
            ) : (
              <>
                {user.glassesPaired && activeTask && (
                  <button
                    type="button"
                    id="header-glasses-btn"
                    className="nd-dev-pill is-paired"
                    onClick={() => {
                      playTone('tap', soundOn);
                      setGlassesModalOpen(true);
                    }}
                    title="Active Rokid Glasses task session"
                  >
                    <Glasses size={14} />
                    <span className="nd-dev-device-desktop">{user.glassesDevice}</span>
                  </button>
                )}

                <button
                  type="button"
                  id="header-wallet-btn"
                  className="nd-dev-pill"
                  onClick={() => switchTab('status')}
                  title="View settled balance"
                >
                  <span className="mono-pay-inline">${rollingHeaderBalance.toFixed(2)}</span>
                </button>
              </>
            )}

            <button
              type="button"
              id="header-admin-btn"
              className={`nd-admin-btn ${adminMode ? 'is-on' : ''}`}
              onClick={() => {
                playTone('tap', soundOn);
                setAdminMode((prev) => !prev);
              }}
              title="Internal dataset dimension-gap wireframe"
            >
              <LayoutTemplate size={13} />
              <span className="nd-admin-label">ADMIN</span>
            </button>

            <button
              type="button"
              id="toggle-sound-btn"
              className="icon-sq-btn sm"
              onClick={() => setSoundOn((prev) => !prev)}
              aria-label={soundOn ? 'Mute UI sound effects' : 'Enable UI sound effects'}
              title={soundOn ? 'Sound FX: On' : 'Sound FX: Muted'}
            >
              {soundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>

            <button
              type="button"
              id="signout-btn"
              className="nd-exit-btn"
              onClick={() => {
                setPreviewModalTask(null);
                setGlassesModalOpen(false);
                setPendingClaimTask(null);
                cancelPendingClaimIfNeeded();
                setAdminMode(false);
                setUser((prev) => ({ ...prev, authMode: 'signed_out' }));
              }}
            >
              EXIT
            </button>
          </div>
        </div>
      </header>

      <main className={`nd-main ${isFullViewportStage ? 'is-full-bleed' : ''}`}>
        {adminMode ? (
          <AdminWireframePanel
            dimensions={ADMIN_DIMENSION_GAPS}
            sectors={SCENE_SECTORS}
            bounties={bounties}
            submissions={submissions}
            boostedTaskIds={boostedTaskIds}
            onToggleBoostTask={handleToggleBoostTask}
            onInspectSceneTask={handleJumpToSceneStation}
            onExitAdmin={() => {
              playTone('tap', soundOn);
              setAdminMode(false);
            }}
            onTapSound={() => playTone('tap', soundOn)}
          />
        ) : (
          <>
            {activeTab === 'scene3d' && (
              <SceneViewport3D
                sectors={SCENE_SECTORS}
                bounties={bounties}
                activeTaskId={activeTask?.id ?? null}
                isPreviewMode={isPreview}
                isModalOpen={Boolean(previewModalTask) || glassesModalOpen}
                selectedSceneId={selectedSceneId}
                selectedStationId={selectedStationId}
                selectedTaskId={selectedTaskId}
                drawerOpen={sceneDrawerOpen}
                onSetDrawerOpen={setSceneDrawerOpen}
                onSelectScene={handleSelectScene}
                onSelectStation={handleSelectStation}
                onSelectTask={setSelectedTaskId}
                onDispatchTask={handleDispatchTask}
                onGoToStatus={() => switchTab('status')}
                onTapSound={() => playTone('tap', soundOn)}
                onLockedNotice={(label) => {
                  playTone('tap', soundOn);
                  showToast(label);
                }}
              />
            )}

            {activeTab === 'list' && (
              <BountyListPanel
                sectors={SCENE_SECTORS}
                bounties={bounties}
                activeTaskId={activeTask?.id ?? null}
                onSelectClaim={(task) => {
                  playTone('tap', soundOn);
                  setPreviewModalTask(task);
                }}
                onJumpToScene={handleJumpToSceneStation}
                onGoToStatus={() => switchTab('status')}
                onTapSound={() => playTone('tap', soundOn)}
              />
            )}

            {activeTab === 'leaderboard' && (
              <LeaderboardPanel
                sectors={SCENE_SECTORS}
                leaderboards={SCENE_LEADERBOARDS}
                onJumpToScene={handleJumpToSceneRoot}
                onTapSound={() => playTone('tap', soundOn)}
              />
            )}

            {activeTab === 'assets' && (
              <AssetVaultPanel
                sectors={SCENE_SECTORS}
                bounties={bounties}
                activeTaskId={activeTask?.id ?? null}
                onOpenInScene={handleOpenAssetInScene}
                onClaimTask={(task) => {
                  playTone('tap', soundOn);
                  setPreviewModalTask(task);
                }}
                onGoToStatus={() => switchTab('status')}
                onTapSound={() => playTone('tap', soundOn)}
              />
            )}

            {activeTab === 'status' && (
              <StatusPanel
                activeTask={activeTask}
                glassesDevice={user.glassesDevice}
                glassesRecording={glassesRecording}
                retryingSubmissionId={retryingSubId}
                submissions={submissions}
                verifyStage={verifyStage}
                lastRewardBurst={lastRewardBurst}
                onUploadVideoFile={handleUploadVideoFile}
                onReworkTask={handleReworkTask}
                onGoToBounties={() => switchTab('scene3d')}
              />
            )}
          </>
        )}
      </main>

      <nav className="nd-mobile-dock" aria-label="Mobile Navigation">
        <button
          type="button"
          id="mobile-tab-scene3d"
          className={`nd-dock-tab ${!adminMode && activeTab === 'scene3d' ? 'is-on' : ''}`}
          onClick={() => switchTab('scene3d')}
        >
          <Cuboid size={16} />
          <span>3D</span>
        </button>

        <button
          type="button"
          id="mobile-tab-list"
          className={`nd-dock-tab ${!adminMode && activeTab === 'list' ? 'is-on' : ''}`}
          onClick={() => switchTab('list')}
        >
          <List size={16} />
          <span>LIST</span>
        </button>

        <button
          type="button"
          id="mobile-tab-leaderboard"
          className={`nd-dock-tab ${!adminMode && activeTab === 'leaderboard' ? 'is-on' : ''}`}
          onClick={() => switchTab('leaderboard')}
        >
          <Trophy size={16} />
          <span>LEADERS</span>
        </button>

        <button
          type="button"
          id="mobile-tab-assets"
          className={`nd-dock-tab ${!adminMode && activeTab === 'assets' ? 'is-on' : ''}`}
          onClick={() => switchTab('assets')}
        >
          <Box size={16} />
          <span>ASSETS</span>
        </button>

        <button
          type="button"
          id="mobile-tab-status"
          className={`nd-dock-tab ${!adminMode && activeTab === 'status' ? 'is-on' : ''}`}
          onClick={() => switchTab('status')}
        >
          <Activity size={16} />
          <span>STATUS</span>
        </button>
      </nav>

      {previewModalTask && (
        <TaskPreviewModal
          task={previewModalTask}
          stationLabel={formatStationLabel(
            SCENE_SECTORS,
            previewModalTask.sceneId,
            previewModalTask.stationId
          )}
          isPreviewMode={isPreview}
          onClose={() => setPreviewModalTask(null)}
          onDispatch={handleDispatchTask}
        />
      )}

      {glassesModalOpen && ((user.glassesPaired && activeTask !== null) || pendingClaimTask !== null) && (
        <GlassesModal
          user={user}
          serverUrl={bridgeServerUrl}
          bridgeOnline={bridgeOnline}
          claimToken={preparedClaimToken}
          claimTask={pendingClaimTask}
          activeTask={activeTask}
          onClose={() => {
            setGlassesModalOpen(false);
            setPendingClaimTask(null);
            cancelPendingClaimIfNeeded();
          }}
          onUnpair={handleUnpairGlasses}
        />
      )}

      {debugMonitorOpen && (
        <ArDebugMonitor
          debug={debugState}
          bridgeOnline={bridgeOnline}
          onUpdateDebug={handleUpdateDebugState}
          onClose={() => setDebugMonitorOpen(false)}
        />
      )}

      {toast && (
        <div className="nd-toast" role="status" aria-live="polite">
          <i className="mark-sq sm" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
