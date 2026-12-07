import { useEffect, useRef, useState } from 'react';
import { Activity, Box, Cuboid, Glasses, List, Volume2, VolumeX } from 'lucide-react';
import { AssetVaultPanel } from './components/AssetVaultPanel';
import { BountyListPanel } from './components/BountyListPanel';
import { GlassesModal } from './components/GlassesModal';
import { LoginScreen } from './components/LoginScreen';
import { SceneViewport3D } from './components/SceneViewport3D';
import { StatusPanel, type VerificationStage } from './components/StatusPanel';
import { TaskPreviewModal } from './components/TaskPreviewModal';
import {
  BOUNTY_LIST,
  formatStationLabel,
  INITIAL_SUBMISSIONS,
  INITIAL_USER,
  lookupStation,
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

export default function App() {
  const [user, setUser] = useState<UserSession>(INITIAL_USER);
  const [activeTab, setActiveTab] = useState<ActiveTab>('scene3d');
  const [selectedSceneId, setSelectedSceneId] = useState<SceneId | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);

  const [bounties, setBounties] = useState<BountyTask[]>(BOUNTY_LIST);
  const [submissions, setSubmissions] = useState<TaskSubmission[]>(INITIAL_SUBMISSIONS);
  const [verifyStage, setVerifyStage] = useState<VerificationStage>('idle');
  const [lastRewardBurst, setLastRewardBurst] = useState<number | null>(null);
  const [retryingSubId, setRetryingSubId] = useState<string | null>(null);

  const [previewModalTask, setPreviewModalTask] = useState<BountyTask | null>(null);
  const [glassesModalOpen, setGlassesModalOpen] = useState<boolean>(false);
  const [pendingPairTask, setPendingPairTask] = useState<BountyTask | null>(null);

  const [soundOn, setSoundOn] = useState<boolean>(true);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const verifyTimersRef = useRef<number[]>([]);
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
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      verifyTimersRef.current.forEach((id) => window.clearTimeout(id));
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
    setActiveTab(next);
  }

  function handleSelectScene(nextSceneId: SceneId | null) {
    playTone('tap', soundOn);
    setSelectedSceneId(nextSceneId);
    setSelectedStationId(null);
  }

  function handleSelectStation(nextStationId: string | null) {
    playTone('tap', soundOn);
    setSelectedStationId(nextStationId);
  }

  function handleJumpToSceneStation(sceneId: SceneId, stationId: string) {
    lookupStation(SCENE_SECTORS, sceneId, stationId);
    playTone('tap', soundOn);
    setActiveTab('scene3d');
    setSelectedSceneId(sceneId);
    setSelectedStationId(stationId);
  }

  function handleOpenAssetInScene(sceneId: SceneId, stationId: string | null) {
    playTone('tap', soundOn);
    setActiveTab('scene3d');
    if (!stationId) {
      setSelectedSceneId(null);
      setSelectedStationId(null);
      return;
    }
    lookupStation(SCENE_SECTORS, sceneId, stationId);
    setSelectedSceneId(sceneId);
    setSelectedStationId(stationId);
  }

  function handleDispatchTask(task: BountyTask) {
    setPreviewModalTask(null);
    resetVerifyPipeline();
    setRetryingSubId(null);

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
    setPendingPairTask(null);
    setGlassesModalOpen(false);

    if (queued) {
      setUser((prev) => ({
        ...prev,
        authMode: 'signed_in',
        glassesPaired: true,
        activeTaskId: queued.id,
      }));
      setActiveTab('status');
      showToast(`Glasses linked — sent "${queued.title}"`);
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
    setGlassesModalOpen(false);
    setUser((prev) => ({ ...prev, glassesPaired: false, activeTaskId: null }));
    showToast('Rokid Glasses disconnected');
  }

  function handleUploadClip(pass: boolean) {
    if (verifyStage === 'opencv' || verifyStage === 'vlm') return;
    const currentTask = bounties.find((b) => b.id === user.activeTaskId);
    if (!currentTask) return;

    playTone('tap', soundOn);
    resetVerifyPipeline();

    const replacedRejectedId = retryingSubId;
    const replacedItem = replacedRejectedId
      ? submissions.find((item) => item.id === replacedRejectedId) ?? null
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
      note: 'Checking camera framing…',
      thumbnail: currentTask.thumbnail,
    };

    inFlightUploadRef.current = { subId, replacedItem };
    setVerifyStage('opencv');
    setUser((prev) => ({ ...prev, activeTaskId: null }));
    setSubmissions((prev) => [
      pendingItem,
      ...prev.filter((item) => item.id !== replacedRejectedId),
    ]);

    if (!pass) {
      const tFail = window.setTimeout(() => {
        inFlightUploadRef.current = null;
        playTone('error', soundOn);
        setVerifyStage('done_fail');
        setSubmissions((prev) =>
          prev.map((item) =>
            item.id === subId
              ? {
                  ...item,
                  payout: 0,
                  dataStatus: 'REJECTED',
                  note: 'Hands left camera frame — click Retry to record again',
                }
              : item
          )
        );
        showToast('Clip rejected — keep both hands in view and click Retry');

        const tReset = window.setTimeout(() => setVerifyStage('idle'), 1800);
        verifyTimersRef.current.push(tReset);
      }, 750);
      verifyTimersRef.current.push(tFail);
      return;
    }

    const tVlm = window.setTimeout(() => {
      setVerifyStage('vlm');
      setSubmissions((prev) =>
        prev.map((item) =>
          item.id === subId ? { ...item, note: 'Verifying three action steps…' } : item
        )
      );
    }, 620);

    const tDone = window.setTimeout(() => {
      inFlightUploadRef.current = null;
      playTone('reward', soundOn);
      setVerifyStage('done_pass');
      setLastRewardBurst(currentTask.payout);
      setSubmissions((prev) =>
        prev.map((item) =>
          item.id === subId
            ? {
                ...item,
                dataStatus: 'READY',
                note: null,
              }
            : item
        )
      );
      setBounties((prev) =>
        prev.map((b) =>
          b.id === currentTask.id ? { ...b, slotsLeft: Math.max(0, b.slotsLeft - 1) } : b
        )
      );
      showToast(`Task paid! +$${currentTask.payout.toFixed(2)} added`);

      const tReset = window.setTimeout(() => {
        setVerifyStage('idle');
        setLastRewardBurst(null);
      }, 1900);
      verifyTimersRef.current.push(tReset);
    }, 1250);

    verifyTimersRef.current.push(tVlm, tDone);
  }

  function handleRetryTask(submissionId: string, taskId: string) {
    const target = bounties.find((b) => b.id === taskId);
    if (!target) throw new Error(`Unknown taskId: ${taskId}`);

    if (!user.glassesPaired) {
      playTone('tap', soundOn);
      setPendingPairTask(target);
      setGlassesModalOpen(true);
      return;
    }

    playTone('claim', soundOn);
    resetVerifyPipeline();
    setRetryingSubId(submissionId);
    setUser((prev) => ({ ...prev, activeTaskId: target.id }));
    showToast(`Sent "${target.title}" back to Rokid Glasses`);
  }

  if (user.authMode === 'signed_out') {
    return (
      <LoginScreen
        bountyCount={bounties.length}
        sceneCount={activeSceneCount}
        onSignIn={() => {
          playTone('claim', soundOn);
          setUser((prev) => ({ ...prev, authMode: 'signed_in' }));
          setActiveTab('scene3d');
        }}
        onPreview={() => {
          playTone('tap', soundOn);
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

  const isFullViewportStage = activeTab === 'scene3d' || activeTab === 'assets';

  return (
    <div className={`nd-app-shell ${isFullViewportStage ? 'is-viewport-locked' : ''}`}>
      <header className="nd-topbar">
        <div className="nd-topbar-inner">
          <button
            type="button"
            className="nd-wordmark"
            onClick={() => {
              playTone('tap', soundOn);
              setActiveTab('scene3d');
              setSelectedSceneId(null);
              setSelectedStationId(null);
            }}
          >
            ROKID // BOUNTY
          </button>

          <nav className="nd-tabs" aria-label="Primary Navigation">
            <button
              type="button"
              id="tab-scene3d"
              className={`nd-tab ${activeTab === 'scene3d' ? 'is-on' : ''}`}
              onClick={() => switchTab('scene3d')}
            >
              {activeTab === 'scene3d' && <i className="mark-sq sm" />}
              <span>3D SCENES</span>
            </button>

            <button
              type="button"
              id="tab-list"
              className={`nd-tab ${activeTab === 'list' ? 'is-on' : ''}`}
              onClick={() => switchTab('list')}
            >
              {activeTab === 'list' && <i className="mark-sq sm" />}
              <span>LIST</span>
            </button>

            <button
              type="button"
              id="tab-assets"
              className={`nd-tab ${activeTab === 'assets' ? 'is-on' : ''}`}
              onClick={() => switchTab('assets')}
            >
              {activeTab === 'assets' && <i className="mark-sq sm" />}
              <span>ASSETS</span>
            </button>

            <button
              type="button"
              id="tab-status"
              className={`nd-tab ${activeTab === 'status' ? 'is-on' : ''}`}
              onClick={() => switchTab('status')}
            >
              {activeTab === 'status' && <i className="mark-sq sm" />}
              <span>MY STATUS</span>
              {activeTask && activeTab !== 'status' && <i className="mark-sq sm" />}
            </button>
          </nav>

          <div className="nd-topbar-right">
            {activeTask && activeTab !== 'status' && (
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
                setUser((prev) => ({ ...prev, authMode: 'signed_out', activeTaskId: null }));
              }}
            >
              EXIT
            </button>
          </div>
        </div>
      </header>

      <main className={`nd-main ${isFullViewportStage ? 'is-full-bleed' : ''}`}>
        {activeTab === 'scene3d' && (
          <SceneViewport3D
            sectors={SCENE_SECTORS}
            bounties={bounties}
            activeTaskId={activeTask?.id ?? null}
            isPreviewMode={isPreview}
            isModalOpen={Boolean(previewModalTask) || glassesModalOpen}
            selectedSceneId={selectedSceneId}
            selectedStationId={selectedStationId}
            onSelectScene={handleSelectScene}
            onSelectStation={handleSelectStation}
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
            onRetryTask={handleRetryTask}
            onGoToBounties={() => switchTab('scene3d')}
          />
        )}
      </main>

      <nav className="nd-mobile-dock" aria-label="Mobile Navigation">
        <button
          type="button"
          id="mobile-tab-scene3d"
          className={`nd-dock-tab ${activeTab === 'scene3d' ? 'is-on' : ''}`}
          onClick={() => switchTab('scene3d')}
        >
          <Cuboid size={16} />
          <span>3D SCENES</span>
        </button>

        <button
          type="button"
          id="mobile-tab-list"
          className={`nd-dock-tab ${activeTab === 'list' ? 'is-on' : ''}`}
          onClick={() => switchTab('list')}
        >
          <List size={16} />
          <span>LIST</span>
        </button>

        <button
          type="button"
          id="mobile-tab-assets"
          className={`nd-dock-tab ${activeTab === 'assets' ? 'is-on' : ''}`}
          onClick={() => switchTab('assets')}
        >
          <Box size={16} />
          <span>ASSETS</span>
        </button>

        <button
          type="button"
          id="mobile-tab-status"
          className={`nd-dock-tab ${activeTab === 'status' ? 'is-on' : ''}`}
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
