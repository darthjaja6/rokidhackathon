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
import { AdminWireframePanel } from './components/AdminWireframePanel';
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

const DEMO_CLIP_BY_TASK: Partial<Record<string, string>> = {
  'apple-slice': '/videos/leader_kitchen_apple.mp4',
  'espresso-pour': '/videos/leader_dining_espresso.mp4',
  'shelf-restock': '/videos/leader_retail_shelf.mp4',
  'servo-screw': '/videos/leader_factory_screw.mp4',
};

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

  const [previewModalTask, setPreviewModalTask] = useState<BountyTask | null>(null);
  const [glassesModalOpen, setGlassesModalOpen] = useState<boolean>(false);
  const [pendingPairTask, setPendingPairTask] = useState<BountyTask | null>(null);
  const [pendingReworkSubId, setPendingReworkSubId] = useState<string | null>(null);

  const [soundOn, setSoundOn] = useState<boolean>(true);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const verifyTimersRef = useRef<number[]>([]);
  const videoBlobUrlsRef = useRef<string[]>([]);
  const inFlightUploadRef = useRef<{
    subId: string;
    replacedItem: TaskSubmission | null;
  } | null>(null);

  function resetVerifyPipeline() {
    verifyTimersRef.current.forEach((id) => window.clearTimeout(id));
    verifyTimersRef.current = [];
    const cancelled = inFlightUploadRef.current;
    if (cancelled) {
      inFlightUploadRef.current = null;
      setSubmissions((prev) => {
        const withoutPending = prev.filter((item) => item.id !== cancelled.subId);
        return cancelled.replacedItem
          ? [cancelled.replacedItem, ...withoutPending]
          : withoutPending;
      });
    }
    setVerifyStage('idle');
    setLastRewardBurst(null);
  }

  useEffect(() => {
    const createdBlobUrls = videoBlobUrlsRef.current;
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      verifyTimersRef.current.forEach((id) => window.clearTimeout(id));
      createdBlobUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }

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

  function handleToggleBoostTask(taskId: string) {
    const target = bounties.find((b) => b.id === taskId);
    if (!target) return;
    const isBoosted = boostedTaskIds.has(taskId);
    const delta = isBoosted ? -1 : 1;

    playTone(isBoosted ? 'tap' : 'claim', soundOn);
    setBoostedTaskIds((prev) => {
      const next = new Set(prev);
      if (isBoosted) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
    setBounties((prev) =>
      prev.map((b) =>
        b.id === taskId ? { ...b, payout: Number((b.payout + delta).toFixed(2)) } : b
      )
    );
    showToast(
      isBoosted
        ? `Reset "${target.title}" to $${(target.payout - 1).toFixed(2)}`
        : `Boosted "${target.title}" to $${(target.payout + 1).toFixed(2)}`
    );
  }

  function handleDispatchTask(task: BountyTask) {
    setPreviewModalTask(null);
    resetVerifyPipeline();
    setRetryingSubId(null);
    setPendingReworkSubId(null);
    setAdminMode(false);

    if (user.glassesPaired) {
      playTone('claim', soundOn);
      setUser((prev) => ({ ...prev, authMode: 'signed_in', activeTaskId: task.id }));
      setActiveTab('status');
      showToast(`Sent "${task.title}" to Rokid Glasses`);
    } else {
      playTone('tap', soundOn);
      setUser((prev) => ({ ...prev, authMode: 'signed_in' }));
      setPendingPairTask(task);
      setGlassesModalOpen(true);
    }
  }

  function handlePairGlasses() {
    playTone('claim', soundOn);
    const queued = pendingPairTask;
    const queuedReworkSubId = pendingReworkSubId;
    setPendingPairTask(null);
    setPendingReworkSubId(null);
    setGlassesModalOpen(false);

    if (queued) {
      resetVerifyPipeline();
      setRetryingSubId(queuedReworkSubId);
      setUser((prev) => ({
        ...prev,
        authMode: 'signed_in',
        glassesPaired: true,
        activeTaskId: queued.id,
      }));
      setAdminMode(false);
      setActiveTab('status');
      showToast(
        queuedReworkSubId
          ? `Glasses linked — rework guidance for "${queued.title}" sent`
          : `Glasses linked — sent "${queued.title}"`
      );
    } else {
      setUser((prev) => ({ ...prev, glassesPaired: true }));
      showToast('Rokid Glasses linked');
    }
  }

  function handleUnpairGlasses() {
    playTone('tap', soundOn);
    resetVerifyPipeline();
    setRetryingSubId(null);
    setPendingPairTask(null);
    setPendingReworkSubId(null);
    setGlassesModalOpen(false);
    setUser((prev) => ({ ...prev, glassesPaired: false, activeTaskId: null }));
    showToast('Rokid Glasses disconnected');
  }

  function handleUploadClip(pass: boolean, customVideoUrl?: string) {
    if (verifyStage === 'framing' || verifyStage === 'steps') return;
    const currentTask = bounties.find((b) => b.id === user.activeTaskId);
    if (!currentTask) return;

    if (customVideoUrl?.startsWith('blob:')) {
      videoBlobUrlsRef.current.push(customVideoUrl);
    }

    playTone('tap', soundOn);
    resetVerifyPipeline();

    const replacedReworkId = retryingSubId;
    const replacedItem = replacedReworkId
      ? submissions.find((item) => item.id === replacedReworkId) ?? null
      : null;
    setRetryingSubId(null);

    const subId = `rec-${Date.now().toString().slice(-4)}`;
    const pendingItem: TaskSubmission = {
      id: subId,
      taskId: currentTask.id,
      sceneId: currentTask.sceneId,
      stationLabel: formatStationLabel(
        SCENE_SECTORS,
        currentTask.sceneId,
        currentTask.stationId
      ),
      title: currentTask.title,
      submittedAt: 'Just now',
      payout: currentTask.payout,
      dataStatus: 'CHECKING',
      score: null,
      stepChecks: [],
      note: 'Checking hands & counter framing…',
      thumbnail: currentTask.thumbnail,
      videoUrl: customVideoUrl,
    };

    inFlightUploadRef.current = { subId, replacedItem };
    setVerifyStage('framing');
    setUser((prev) => ({ ...prev, activeTaskId: null }));
    setSubmissions((prev) => [
      pendingItem,
      ...prev.filter((item) => item.id !== replacedReworkId),
    ]);

    const tSteps = window.setTimeout(() => {
      setVerifyStage('steps');
      setSubmissions((prev) =>
        prev.map((item) =>
          item.id === subId ? { ...item, note: 'Evaluating task action steps…' } : item
        )
      );
    }, 560);

    if (!pass) {
      const tRework = window.setTimeout(() => {
        inFlightUploadRef.current = null;
        playTone('error', soundOn);
        setVerifyStage('done_rework');
        setSubmissions((prev) =>
          prev.map((item) =>
            item.id === subId
              ? {
                  ...item,
                  payout: 0,
                  dataStatus: 'NEEDS_REWORK',
                  score: 58,
                  stepChecks: currentTask.evalSpec.reworkChecks,
                  note: currentTask.evalSpec.reworkNote,
                }
              : item
          )
        );
        showToast('58/100 · Needs rework — check missed steps and click Rework');

        const tReset = window.setTimeout(() => setVerifyStage('idle'), 1800);
        verifyTimersRef.current.push(tReset);
      }, 1180);
      verifyTimersRef.current.push(tSteps, tRework);
      return;
    }

    const tDone = window.setTimeout(() => {
      inFlightUploadRef.current = null;
      playTone('reward', soundOn);
      setVerifyStage('done_pass');
      setLastRewardBurst(currentTask.payout);
      const resolvedVideoUrl = customVideoUrl ?? DEMO_CLIP_BY_TASK[currentTask.id];
      setSubmissions((prev) =>
        prev.map((item) =>
          item.id === subId
            ? {
                ...item,
                dataStatus: 'READY',
                score: 98,
                stepChecks: currentTask.evalSpec.passChecks.map((label) => ({
                  label,
                  passed: true,
                })),
                note: null,
                videoUrl: resolvedVideoUrl,
              }
            : item
        )
      );
      setBounties((prev) =>
        prev.map((b) =>
          b.id === currentTask.id ? { ...b, slotsLeft: Math.max(0, b.slotsLeft - 1) } : b
        )
      );
      showToast(`98/100 · Task paid! +$${currentTask.payout.toFixed(2)} added`);

      const tReset = window.setTimeout(() => {
        setVerifyStage('idle');
        setLastRewardBurst(null);
      }, 1900);
      verifyTimersRef.current.push(tReset);
    }, 1220);

    verifyTimersRef.current.push(tSteps, tDone);
  }

  function handleReworkTask(submissionId: string, taskId: string) {
    const target = bounties.find((b) => b.id === taskId);
    if (!target) throw new Error(`Unknown taskId: ${taskId}`);

    if (!user.glassesPaired) {
      playTone('tap', soundOn);
      setPendingPairTask(target);
      setPendingReworkSubId(submissionId);
      setGlassesModalOpen(true);
      return;
    }

    playTone('claim', soundOn);
    resetVerifyPipeline();
    setPendingReworkSubId(null);
    setRetryingSubId(submissionId);
    setUser((prev) => ({ ...prev, activeTaskId: target.id }));
    showToast(`Rework guidance for "${target.title}" sent to Rokid Glasses`);
  }

  if (user.authMode === 'signed_out') {
    return (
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
    );
  }

  const isPreview = user.authMode === 'preview';
  const activeTask =
    !isPreview && user.glassesPaired && user.activeTaskId
      ? bounties.find((b) => b.id === user.activeTaskId) ?? null
      : null;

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
                title="Upload active recording"
              >
                <i className="mark-sq sm" />
                <span>ON GLASSES · UPLOAD</span>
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
                <button
                  type="button"
                  id="header-glasses-btn"
                  className={`nd-dev-pill ${user.glassesPaired ? 'is-paired' : ''}`}
                  onClick={() => {
                    playTone('tap', soundOn);
                    setPendingPairTask(null);
                    setPendingReworkSubId(null);
                    setGlassesModalOpen(true);
                  }}
                  title="Rokid Glasses connection"
                >
                  <Glasses size={14} />
                  <span className="nd-dev-device-desktop">
                    {user.glassesPaired ? user.glassesDevice : 'PAIR GLASSES'}
                  </span>
                </button>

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
                resetVerifyPipeline();
                setRetryingSubId(null);
                setPreviewModalTask(null);
                setGlassesModalOpen(false);
                setPendingPairTask(null);
                setPendingReworkSubId(null);
                setAdminMode(false);
                setUser((prev) => ({ ...prev, authMode: 'signed_out', activeTaskId: null }));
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
                retryingSubmissionId={retryingSubId}
                submissions={submissions}
                verifyStage={verifyStage}
                lastRewardBurst={lastRewardBurst}
                onUploadClip={handleUploadClip}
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

      {glassesModalOpen && (
        <GlassesModal
          user={user}
          pendingTask={pendingPairTask}
          onClose={() => {
            setGlassesModalOpen(false);
            setPendingPairTask(null);
            setPendingReworkSubId(null);
          }}
          onPair={handlePairGlasses}
          onUnpair={handleUnpairGlasses}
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
