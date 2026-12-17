import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Cuboid,
  Glasses,
  List,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AdminConsoleApp } from './components/AdminConsoleApp';
import { AssetVaultPanel } from './components/AssetVaultPanel';
import { BountyListPanel } from './components/BountyListPanel';
import { GlassesModal } from './components/GlassesModal';
import { LeaderboardPanel } from './components/LeaderboardPanel';
import { LoginScreen } from './components/LoginScreen';
import { SceneViewport3D } from './components/SceneViewport3D';
import { StatusPanel } from './components/StatusPanel';
import { TaskPreviewModal } from './components/TaskPreviewModal';
import {
  computeFailedStepIndices,
  formatStationLabel,
  formatStepRangeLabel,
  lookupStation,
  SCENE_LEADERBOARDS,
  SCENE_SECTORS,
} from './data/mockData';
import { useWorkspaceStore } from './state/workspaceStore';
import type {
  ActiveTab,
  BountyTask,
  CapturedSceneSetup,
  SceneId,
  TaskSubmission,
} from './types';
import { playTone } from './utils/sfx';
import { useAnimatedNumber } from './utils/useAnimatedNumber';

const DEMO_CLIP_BY_TASK: Partial<Record<string, string>> = {
  'apple-slice': '/videos/leader_kitchen_apple.mp4',
  'espresso-pour': '/videos/leader_dining_espresso.mp4',
  'shelf-restock': '/videos/leader_retail_shelf.mp4',
  'servo-screw': '/videos/leader_factory_screw.mp4',
};

function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

export default function App() {
  const toastTimerRef = useRef<number | null>(null);
  const verifyTimersRef = useRef<number[]>([]);
  const exportTimersRef = useRef<number[]>([]);
  const videoBlobUrlsRef = useRef<string[]>([]);
  const inFlightUploadRef = useRef<{
    subId: string;
    replacedItem: TaskSubmission | null;
    blobUrl?: string;
  } | null>(null);

  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    isAdminPath(window.location.pathname)
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('scene3d');
  const [selectedSceneId, setSelectedSceneId] = useState<SceneId | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [sceneDrawerOpen, setSceneDrawerOpen] = useState<boolean>(true);

  const [lastRewardBurst, setLastRewardBurst] = useState<number | null>(null);
  const [previewModalTaskId, setPreviewModalTaskId] = useState<string | null>(null);
  const [glassesModalOpen, setGlassesModalOpen] = useState<boolean>(false);
  const [pendingPairTaskId, setPendingPairTaskId] = useState<string | null>(null);
  const [pendingReworkSubId, setPendingReworkSubId] = useState<string | null>(null);

  const [soundOn, setSoundOn] = useState<boolean>(true);
  const [toast, setToast] = useState<string | null>(null);
  const [resetNonce, setResetNonce] = useState<number>(0);

  function resetLocalUiAndTimers() {
    verifyTimersRef.current.forEach((id) => window.clearTimeout(id));
    verifyTimersRef.current = [];
    exportTimersRef.current.forEach((id) => window.clearTimeout(id));
    exportTimersRef.current = [];
    inFlightUploadRef.current = null;
    videoBlobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    videoBlobUrlsRef.current.length = 0;
    setLastRewardBurst(null);
    setPreviewModalTaskId(null);
    setGlassesModalOpen(false);
    setPendingPairTaskId(null);
    setPendingReworkSubId(null);
    setSelectedSceneId(null);
    setSelectedStationId(null);
    setSelectedTaskId(null);
    setSceneDrawerOpen(true);
    setActiveTab('scene3d');
    setResetNonce((n) => n + 1);
  }

  const { workspace, updateWorkspace, resetWorkspace } = useWorkspaceStore(resetLocalUiAndTimers);
  const { user, bounties, submissions, sceneSetups, retryingSubId, verifyStage } = workspace;

  const previewModalTask = previewModalTaskId
    ? bounties.find((b) => b.id === previewModalTaskId) ?? null
    : null;
  const pendingPairTask = pendingPairTaskId
    ? bounties.find((b) => b.id === pendingPairTaskId) ?? null
    : null;

  useEffect(() => {
    function onPopState() {
      setIsAdminRoute(isAdminPath(window.location.pathname));
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const createdBlobUrls = videoBlobUrlsRef.current;
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      verifyTimersRef.current.forEach((id) => window.clearTimeout(id));
      exportTimersRef.current.forEach((id) => window.clearTimeout(id));
      createdBlobUrls.forEach((url) => URL.revokeObjectURL(url));
      createdBlobUrls.length = 0;
    };
  }, []);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }

  function resetVerifyPipeline() {
    verifyTimersRef.current.forEach((id) => window.clearTimeout(id));
    verifyTimersRef.current = [];
    const cancelled = inFlightUploadRef.current;
    inFlightUploadRef.current = null;
    if (cancelled?.blobUrl) {
      URL.revokeObjectURL(cancelled.blobUrl);
      const idx = videoBlobUrlsRef.current.indexOf(cancelled.blobUrl);
      if (idx >= 0) {
        videoBlobUrlsRef.current.splice(idx, 1);
      }
    }
    setLastRewardBurst(null);
    updateWorkspace((prev) => {
      if (!cancelled) {
        return prev.verifyStage === 'idle' ? prev : { ...prev, verifyStage: 'idle' };
      }
      const withoutPending = prev.submissions.filter((item) => item.id !== cancelled.subId);
      return {
        ...prev,
        verifyStage: 'idle',
        submissions: cancelled.replacedItem
          ? [cancelled.replacedItem, ...withoutPending]
          : withoutPending,
      };
    });
  }

  const totalEarned = submissions
    .filter((s) => s.dataStatus === 'READY')
    .reduce((sum, item) => sum + item.payout, 0);
  const rollingHeaderBalance = useAnimatedNumber(totalEarned);

  const activeSceneCount = SCENE_SECTORS.filter((s) => s.status === 'ACTIVE').length;

  function handleToggleBoostTask(taskId: string) {
    type BoostOutcome =
      | { kind: 'locked' }
      | { kind: 'missing' }
      | { kind: 'updated'; wasBoosted: boolean; title: string; payout: number };
    let outcome = { kind: 'missing' } as BoostOutcome;

    updateWorkspace((prev) => {
      if (prev.user.glassesPaired && prev.user.activeTaskId === taskId) {
        outcome = { kind: 'locked' };
        return prev;
      }
      const target = prev.bounties.find((b) => b.id === taskId);
      if (!target) {
        outcome = { kind: 'missing' };
        return prev;
      }
      const nextSet = new Set(prev.boostedTaskIds);
      const wasBoosted = nextSet.has(taskId);
      const delta = wasBoosted ? -1 : 1;
      const nextPayout = Number((target.payout + delta).toFixed(2));
      if (wasBoosted) nextSet.delete(taskId);
      else nextSet.add(taskId);

      outcome = { kind: 'updated', wasBoosted, title: target.title, payout: nextPayout };
      return {
        ...prev,
        boostedTaskIds: Array.from(nextSet),
        bounties: prev.bounties.map((b) => (b.id === taskId ? { ...b, payout: nextPayout } : b)),
      };
    });

    if (outcome.kind === 'locked') {
      playTone('error', soundOn);
      showToast('Payout is locked while a headset session is actively recording this task');
      return;
    }
    if (outcome.kind === 'updated') {
      const { wasBoosted, title, payout } = outcome;
      playTone(wasBoosted ? 'tap' : 'claim', soundOn);
      showToast(
        wasBoosted
          ? `Reset "${title}" to $${payout.toFixed(2)}`
          : `Boosted "${title}" to $${payout.toFixed(2)}`
      );
    }
  }

  function handleResetDemo() {
    playTone('tap', soundOn);
    resetLocalUiAndTimers();
    resetWorkspace();
    showToast('Reset shared workspace to demo baseline');
  }

  if (isAdminRoute) {
    return (
      <AdminConsoleApp
        key={resetNonce}
        workspace={workspace}
        soundOn={soundOn}
        toast={toast}
        onToggleSound={() => setSoundOn((prev) => !prev)}
        onToggleBoostTask={handleToggleBoostTask}
        onResetDemo={handleResetDemo}
        onTapSound={() => playTone('tap', soundOn)}
      />
    );
  }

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
    setSelectedTaskId(null);
    setSceneDrawerOpen(true);
    updateWorkspace((prev) => ({
      ...prev,
      user: { ...prev.user, activeSceneId: nextSceneId },
    }));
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
    setActiveTab('scene3d');
    setSelectedSceneId(sceneId);
    setSelectedStationId(stationId);
    setSelectedTaskId(taskId ?? null);
    setSceneDrawerOpen(true);
    updateWorkspace((prev) => ({
      ...prev,
      user: { ...prev.user, activeSceneId: sceneId },
    }));
  }

  function handleJumpToSceneRoot(sceneId: SceneId) {
    playTone('tap', soundOn);
    setActiveTab('scene3d');
    setSelectedSceneId(sceneId);
    setSelectedStationId(null);
    setSelectedTaskId(null);
    setSceneDrawerOpen(true);
    updateWorkspace((prev) => ({
      ...prev,
      user: { ...prev.user, activeSceneId: sceneId },
    }));
  }

  function handleOpenAssetInScene(sceneId: SceneId, stationId: string | null) {
    playTone('tap', soundOn);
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
    updateWorkspace((prev) => ({
      ...prev,
      user: { ...prev.user, activeSceneId: sceneId },
    }));
  }

  function handleUpdateSceneSetups(
    updater: (
      prev: Partial<Record<SceneId, CapturedSceneSetup>>
    ) => Partial<Record<SceneId, CapturedSceneSetup>>
  ) {
    updateWorkspace((prev) => ({
      ...prev,
      sceneSetups: updater(prev.sceneSetups),
    }));
  }

  function handleDispatchTask(task: BountyTask) {
    setPreviewModalTaskId(null);
    resetVerifyPipeline();
    setPendingReworkSubId(null);

    if (user.glassesPaired) {
      let lockedPayout = task.payout;
      updateWorkspace((prev) => {
        const latestTask = prev.bounties.find((b) => b.id === task.id) ?? task;
        lockedPayout = latestTask.payout;
        return {
          ...prev,
          retryingSubId: null,
          user: {
            ...prev.user,
            authMode: 'signed_in',
            activeSceneId: latestTask.sceneId,
            activeTaskId: latestTask.id,
            lockedTaskPayout: lockedPayout,
            targetStepIndices: [0, 1, 2],
          },
        };
      });
      playTone('claim', soundOn);
      setActiveTab('status');
      showToast(`Sent "${task.title}" ($${lockedPayout.toFixed(2)} locked) to Rokid Glasses`);
    } else {
      playTone('tap', soundOn);
      updateWorkspace((prev) => ({
        ...prev,
        retryingSubId: null,
        user: { ...prev.user, authMode: 'signed_in', activeSceneId: task.sceneId },
      }));
      setPendingPairTaskId(task.id);
      setGlassesModalOpen(true);
    }
  }

  function handlePairGlasses() {
    playTone('claim', soundOn);
    const queuedTaskId = pendingPairTaskId;
    const queuedReworkSubId = pendingReworkSubId;
    setPendingPairTaskId(null);
    setPendingReworkSubId(null);
    setGlassesModalOpen(false);

    if (queuedTaskId) {
      resetVerifyPipeline();
      let toastMsg = 'Rokid Glasses linked directly to cloud';
      updateWorkspace((prev) => {
        const latestTask = prev.bounties.find((b) => b.id === queuedTaskId);
        if (!latestTask) {
          return { ...prev, user: { ...prev.user, glassesPaired: true } };
        }
        const reworkSub = queuedReworkSubId
          ? prev.submissions.find((s) => s.id === queuedReworkSubId) ?? null
          : null;
        const targetSteps = reworkSub ? computeFailedStepIndices(reworkSub.stepChecks) : [0, 1, 2];
        const lockedPayout = reworkSub ? reworkSub.lockedPayout : latestTask.payout;
        toastMsg = queuedReworkSubId
          ? `Glasses linked — partial rework (${formatStepRangeLabel(targetSteps)}) sent`
          : `Glasses linked — sent "${latestTask.title}"`;
        return {
          ...prev,
          retryingSubId: queuedReworkSubId,
          user: {
            ...prev.user,
            authMode: 'signed_in',
            glassesPaired: true,
            activeSceneId: latestTask.sceneId,
            activeTaskId: latestTask.id,
            lockedTaskPayout: lockedPayout,
            targetStepIndices: targetSteps,
          },
        };
      });
      setActiveTab('status');
      showToast(toastMsg);
    } else {
      updateWorkspace((prev) => ({
        ...prev,
        user: { ...prev.user, glassesPaired: true },
      }));
      showToast('Rokid Glasses linked directly to cloud');
    }
  }

  function handleUnpairGlasses() {
    playTone('tap', soundOn);
    resetVerifyPipeline();
    setPendingPairTaskId(null);
    setPendingReworkSubId(null);
    setGlassesModalOpen(false);
    updateWorkspace((prev) => ({
      ...prev,
      retryingSubId: null,
      user: {
        ...prev.user,
        glassesPaired: false,
        activeTaskId: null,
        lockedTaskPayout: null,
        targetStepIndices: [0, 1, 2],
      },
    }));
    showToast('Rokid Glasses disconnected');
  }

  function handleUploadClip(
    pass: boolean,
    customMedia?: { blobUrl: string; durationS: number; posterDataUrl: string }
  ) {
    if (verifyStage === 'framing' || verifyStage === 'steps') return;
    const currentTask = bounties.find((b) => b.id === user.activeTaskId);
    if (!currentTask) return;

    const customVideoUrl = customMedia?.blobUrl;
    const lockedPayout = user.lockedTaskPayout ?? currentTask.payout;
    const replacedReworkId = retryingSubId;
    const replacedItem = replacedReworkId
      ? submissions.find((item) => item.id === replacedReworkId) ?? null
      : null;

    playTone('tap', soundOn);
    resetVerifyPipeline();

    if (customVideoUrl?.startsWith('blob:')) {
      videoBlobUrlsRef.current.push(customVideoUrl);
    }

    const subId = replacedReworkId ?? `rec-${Date.now().toString().slice(-4)}`;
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
      lockedPayout,
      payout: 0,
      dataStatus: 'CHECKING',
      score: null,
      stepChecks: replacedItem ? replacedItem.stepChecks.filter((c) => c.passed) : [],
      note: 'Checking 60Hz IMU counter pitch & hand framing…',
      thumbnail: customMedia?.posterDataUrl ?? currentTask.thumbnail,
      lerobotStatus: 'HELD',
      videoUrl: customVideoUrl,
      videoDurationS: customMedia?.durationS,
    };

    inFlightUploadRef.current = { subId, replacedItem, blobUrl: customVideoUrl };
    updateWorkspace((prev) => ({
      ...prev,
      verifyStage: 'framing',
      retryingSubId: null,
      user: {
        ...prev.user,
        activeTaskId: null,
        lockedTaskPayout: null,
        targetStepIndices: [0, 1, 2],
      },
      submissions: [
        pendingItem,
        ...prev.submissions.filter((item) => item.id !== replacedReworkId && item.id !== subId),
      ],
    }));

    const tSteps = window.setTimeout(() => {
      updateWorkspace((prev) => ({
        ...prev,
        verifyStage: 'steps',
        submissions: prev.submissions.map((item) =>
          item.id === subId ? { ...item, note: 'Evaluating segmented action steps…' } : item
        ),
      }));
    }, 560);

    if (!pass) {
      const tRework = window.setTimeout(() => {
        inFlightUploadRef.current = null;
        playTone('error', soundOn);
        const failedSteps = computeFailedStepIndices(currentTask.evalSpec.reworkChecks);
        updateWorkspace((prev) => ({
          ...prev,
          verifyStage: 'done_rework',
          submissions: prev.submissions.map((item) =>
            item.id === subId
              ? {
                  ...item,
                  payout: 0,
                  dataStatus: 'NEEDS_REWORK',
                  score: 58,
                  stepChecks: currentTask.evalSpec.reworkChecks,
                  note: currentTask.evalSpec.reworkNote,
                  lerobotStatus: 'HELD',
                }
              : item
          ),
        }));
        showToast(
          `58/100 · Partial rework needed (${formatStepRangeLabel(failedSteps)}) — passed steps kept`
        );

        const tReset = window.setTimeout(() => {
          updateWorkspace((prev) => ({ ...prev, verifyStage: 'idle' }));
        }, 1800);
        verifyTimersRef.current.push(tReset);
      }, 1180);
      verifyTimersRef.current.push(tSteps, tRework);
      return;
    }

    const tDone = window.setTimeout(() => {
      inFlightUploadRef.current = null;
      playTone('reward', soundOn);
      setLastRewardBurst(lockedPayout);
      const resolvedVideoUrl = customVideoUrl ?? DEMO_CLIP_BY_TASK[currentTask.id];
      updateWorkspace((prev) => ({
        ...prev,
        verifyStage: 'done_pass',
        submissions: prev.submissions.map((item) =>
          item.id === subId
            ? {
                ...item,
                payout: lockedPayout,
                dataStatus: 'READY',
                score: 98,
                stepChecks: currentTask.evalSpec.passChecks.map((label) => ({
                  label,
                  passed: true,
                })),
                note: null,
                lerobotStatus: 'QUEUED',
                videoUrl: resolvedVideoUrl,
              }
            : item
        ),
        bounties: prev.bounties.map((b) =>
          b.id === currentTask.id ? { ...b, slotsLeft: Math.max(0, b.slotsLeft - 1) } : b
        ),
        dimensions: prev.dimensions.map((dim) =>
          dim.mappedTaskIds.includes(currentTask.id)
            ? { ...dim, collected: Math.min(dim.target, dim.collected + 1) }
            : dim
        ),
      }));
      showToast(`98/100 · Task paid! +$${lockedPayout.toFixed(2)} added`);

      const tStageReset = window.setTimeout(() => {
        setLastRewardBurst(null);
        updateWorkspace((prev) => ({
          ...prev,
          verifyStage: prev.verifyStage === 'done_pass' ? 'idle' : prev.verifyStage,
        }));
      }, 1900);
      verifyTimersRef.current.push(tStageReset);

      const tExport = window.setTimeout(() => {
        updateWorkspace((prev) => ({
          ...prev,
          submissions: prev.submissions.map((item) =>
            item.id === subId && item.lerobotStatus === 'QUEUED'
              ? { ...item, lerobotStatus: 'EXPORTED' }
              : item
          ),
        }));
      }, 1900);
      exportTimersRef.current.push(tExport);
    }, 1220);

    verifyTimersRef.current.push(tSteps, tDone);
  }

  function handleReworkTask(submissionId: string, taskId: string) {
    const target = bounties.find((b) => b.id === taskId);
    if (!target) throw new Error(`Unknown taskId: ${taskId}`);
    const targetSub = submissions.find((s) => s.id === submissionId);
    if (!targetSub) throw new Error(`Unknown submissionId: ${submissionId}`);

    if (!user.glassesPaired) {
      playTone('tap', soundOn);
      setPendingPairTaskId(target.id);
      setPendingReworkSubId(submissionId);
      setGlassesModalOpen(true);
      return;
    }

    const failedSteps = computeFailedStepIndices(targetSub.stepChecks);
    playTone('claim', soundOn);
    resetVerifyPipeline();
    setPendingReworkSubId(null);
    updateWorkspace((prev) => ({
      ...prev,
      retryingSubId: submissionId,
      user: {
        ...prev.user,
        activeSceneId: target.sceneId,
        activeTaskId: target.id,
        lockedTaskPayout: targetSub.lockedPayout,
        targetStepIndices: failedSteps,
      },
    }));
    showToast(
      `Partial rework (${formatStepRangeLabel(failedSteps)}) sent to Rokid Glasses — passed steps kept`
    );
  }

  if (user.authMode === 'signed_out') {
    return (
      <LoginScreen
        bountyCount={bounties.length}
        sceneCount={activeSceneCount}
        onSignIn={() => {
          playTone('claim', soundOn);
          updateWorkspace((prev) => ({
            ...prev,
            user: { ...prev.user, authMode: 'signed_in' },
          }));
          setActiveTab('scene3d');
        }}
        onPreview={() => {
          playTone('tap', soundOn);
          updateWorkspace((prev) => ({
            ...prev,
            user: { ...prev.user, authMode: 'preview' },
          }));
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
              setSelectedTaskId(null);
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
              id="tab-leaderboard"
              className={`nd-tab ${activeTab === 'leaderboard' ? 'is-on' : ''}`}
              onClick={() => switchTab('leaderboard')}
            >
              {activeTab === 'leaderboard' && <i className="mark-sq sm" />}
              <span>LEADERBOARD</span>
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
                title="View active glasses session"
              >
                <i className="mark-sq sm" />
                <span>ON GLASSES · STATUS</span>
              </button>
            )}

            {isPreview ? (
              <button
                type="button"
                id="header-signin-btn"
                className="btn-voltage sm"
                onClick={() => {
                  playTone('claim', soundOn);
                  updateWorkspace((prev) => ({
                    ...prev,
                    user: { ...prev.user, authMode: 'signed_in' },
                  }));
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
                    setPendingPairTaskId(null);
                    setPendingReworkSubId(null);
                    setGlassesModalOpen(true);
                  }}
                  title="Rokid Glasses direct-cloud link"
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
                setPreviewModalTaskId(null);
                setGlassesModalOpen(false);
                setPendingPairTaskId(null);
                setPendingReworkSubId(null);
                updateWorkspace((prev) => ({
                  ...prev,
                  retryingSubId: null,
                  user: {
                    ...prev.user,
                    authMode: 'signed_out',
                    activeTaskId: null,
                    lockedTaskPayout: null,
                    targetStepIndices: [0, 1, 2],
                  },
                }));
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
            sceneSetups={sceneSetups}
            onUpdateSceneSetups={handleUpdateSceneSetups}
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
              setPreviewModalTaskId(task.id);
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
              setPreviewModalTaskId(task.id);
            }}
            onGoToStatus={() => switchTab('status')}
            onTapSound={() => playTone('tap', soundOn)}
          />
        )}

        {activeTab === 'status' && (
          <StatusPanel
            activeTask={activeTask}
            lockedTaskPayout={user.lockedTaskPayout}
            targetStepIndices={user.targetStepIndices}
            retryingSubmissionId={retryingSubId}
            submissions={submissions}
            verifyStage={verifyStage}
            lastRewardBurst={lastRewardBurst}
            onUploadClip={handleUploadClip}
            onUploadError={(msg) => {
              playTone('error', soundOn);
              showToast(msg);
            }}
            onReworkTask={handleReworkTask}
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
          <span>3D</span>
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
          id="mobile-tab-leaderboard"
          className={`nd-dock-tab ${activeTab === 'leaderboard' ? 'is-on' : ''}`}
          onClick={() => switchTab('leaderboard')}
        >
          <Trophy size={16} />
          <span>LEADERS</span>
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
          onClose={() => setPreviewModalTaskId(null)}
          onDispatch={handleDispatchTask}
        />
      )}

      {glassesModalOpen && (
        <GlassesModal
          user={user}
          currentSceneId={selectedSceneId}
          pendingTask={pendingPairTask}
          onClose={() => {
            setGlassesModalOpen(false);
            setPendingPairTaskId(null);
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
