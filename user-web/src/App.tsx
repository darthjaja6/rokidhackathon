import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Boxes,
  Cuboid,
  Film,
  Glasses,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  cancelTaskClaimOnBridge,
  initCatalogOnBridge,
  prepareTaskClaimOnBridge,
  probeBridgeOnline,
  resetWorkspaceOnBridge,
  subscribeBridgeEvents,
  toggleBoostOnBridge,
  unpairGlassesOnBridge,
  updateDebugStateOnBridge,
  uploadVideoFileToBridge,
  type BridgeDebugSnapshot,
  type BridgeEvent,
  type GlassesRecordingState,
} from './api/liveBridge';
import { AdminConsoleApp } from './components/AdminConsoleApp';
import { ArDebugMonitor } from './components/ArDebugMonitor';
import { AssetVaultPanel } from './components/AssetVaultPanel';
import { BountyReelFeed } from './components/BountyReelFeed';
import { GlassesModal } from './components/GlassesModal';
import { LeaderboardPanel } from './components/LeaderboardPanel';
import { LoginScreen } from './components/LoginScreen';
import { SceneViewport3D } from './components/SceneViewport3D';
import { StatusPanel } from './components/StatusPanel';
import { TaskDetailSheet } from './components/TaskDetailSheet';
import {
  ADMIN_DIMENSION_GAPS,
  BOUNTY_LIST,
  computeFailedStepIndices,
  formatStationLabel,
  formatStepRangeLabel,
  INITIAL_SUBMISSIONS,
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
import { probeVideoFile, type ProbedVideoFile } from './utils/probeVideoFile';
import { playTone } from './utils/sfx';
import { useAnimatedNumber } from './utils/useAnimatedNumber';

const DEMO_CLIP_BY_TASK: Partial<Record<string, { url: string; durationS: number }>> = {
  'apple-slice': { url: '/videos/leader_kitchen_orange.mp4', durationS: 6.0 },
  'espresso-pour': { url: '/videos/leader_dining_espresso.mp4', durationS: 4.0 },
  'shelf-restock': { url: '/videos/leader_retail_shelf.mp4', durationS: 4.0 },
  'servo-screw': { url: '/videos/leader_factory_screw.mp4', durationS: 4.0 },
};

const INITIAL_DEBUG_STATE: BridgeDebugSnapshot = {
  enabled: false,
  recording: false,
  seq: 0,
  activeClip: null,
  clips: [],
};

function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

function deriveDimensionsFromSubmissions(subs: TaskSubmission[]) {
  const liveReady = subs.filter((s) => s.isLiveCapture === true && s.dataStatus === 'READY');
  return ADMIN_DIMENSION_GAPS.map((baseDim) => {
    const extra = liveReady.filter((s) => baseDim.mappedTaskIds.includes(s.taskId)).length;
    return {
      ...baseDim,
      collected: Math.min(baseDim.target, baseDim.collected + extra),
    };
  });
}

export default function App() {
  const toastTimerRef = useRef<number | null>(null);
  const verifyTimersRef = useRef<number[]>([]);
  const exportTimersRef = useRef<number[]>([]);
  const stageResetTimerRef = useRef<number | null>(null);
  const videoBlobUrlsRef = useRef<string[]>([]);
  const pendingClaimRef = useRef<{ taskId: string | null; reworkSubmissionId: string | null }>({
    taskId: null,
    reworkSubmissionId: null,
  });
  const inFlightUploadRef = useRef<{
    subId: string;
    replacedItem: TaskSubmission | null;
    blobUrl?: string;
  } | null>(null);

  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    isAdminPath(window.location.pathname)
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('feed');
  const [selectedSceneId, setSelectedSceneId] = useState<SceneId | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [sceneDrawerOpen, setSceneDrawerOpen] = useState<boolean>(true);

  const [lastRewardBurst, setLastRewardBurst] = useState<number | null>(null);
  const [detailSheetTaskId, setDetailSheetTaskId] = useState<string | null>(null);
  const [glassesModalOpen, setGlassesModalOpen] = useState<boolean>(false);
  const [pendingPairTaskId, setPendingPairTaskId] = useState<string | null>(null);
  const [pendingReworkSubId, setPendingReworkSubId] = useState<string | null>(null);

  const [bridgeOnline, setBridgeOnline] = useState<boolean>(false);
  const [bridgeServerUrl, setBridgeServerUrl] = useState<string>('');
  const [preparedClaimToken, setPreparedClaimToken] = useState<string>('');
  const [glassesRecording, setGlassesRecording] = useState<GlassesRecordingState | null>(null);
  const [debugMonitorOpen, setDebugMonitorOpen] = useState<boolean>(false);
  const [debugState, setDebugState] = useState<BridgeDebugSnapshot>(INITIAL_DEBUG_STATE);
  const [bridgeReconnectNonce, setBridgeReconnectNonce] = useState<number>(0);

  const [soundOn, setSoundOn] = useState<boolean>(true);
  const [toast, setToast] = useState<string | null>(null);
  const [resetNonce, setResetNonce] = useState<number>(0);

  function resetLocalUiAndTimers() {
    verifyTimersRef.current.forEach((id) => window.clearTimeout(id));
    verifyTimersRef.current = [];
    exportTimersRef.current.forEach((id) => window.clearTimeout(id));
    exportTimersRef.current = [];
    if (stageResetTimerRef.current !== null) {
      window.clearTimeout(stageResetTimerRef.current);
      stageResetTimerRef.current = null;
    }
    inFlightUploadRef.current = null;
    pendingClaimRef.current = { taskId: null, reworkSubmissionId: null };
    videoBlobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    videoBlobUrlsRef.current.length = 0;
    setLastRewardBurst(null);
    setDetailSheetTaskId(null);
    setGlassesModalOpen(false);
    setPendingPairTaskId(null);
    setPendingReworkSubId(null);
    setPreparedClaimToken('');
    setSelectedSceneId(null);
    setSelectedStationId(null);
    setSelectedTaskId(null);
    setSceneDrawerOpen(true);
    setActiveTab('feed');
    setResetNonce((n) => n + 1);
  }

  const { workspace, updateWorkspace, resetWorkspace } = useWorkspaceStore(resetLocalUiAndTimers);
  const { user, bounties, boostedTaskIds, submissions, sceneSetups, retryingSubId, verifyStage } =
    workspace;

  const bountiesRef = useRef<BountyTask[]>(bounties);
  const submissionsRef = useRef<TaskSubmission[]>(submissions);
  const soundOnRef = useRef<boolean>(soundOn);
  const authModeRef = useRef(user.authMode);

  useEffect(() => {
    bountiesRef.current = bounties;
  }, [bounties]);

  useEffect(() => {
    submissionsRef.current = submissions;
  }, [submissions]);

  useEffect(() => {
    soundOnRef.current = soundOn;
  }, [soundOn]);

  useEffect(() => {
    authModeRef.current = user.authMode;
  }, [user.authMode]);

  const detailSheetTask = detailSheetTaskId
    ? bounties.find((b) => b.id === detailSheetTaskId) ?? null
    : null;
  const pendingPairTask = pendingPairTaskId
    ? bounties.find((b) => b.id === pendingPairTaskId) ?? null
    : null;

  const boostedSet = useMemo(() => new Set(boostedTaskIds), [boostedTaskIds]);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }

  useEffect(() => {
    function onPopState() {
      setIsAdminRoute(isAdminPath(window.location.pathname));
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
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

  useEffect(() => {
    const createdBlobUrls = videoBlobUrlsRef.current;
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (stageResetTimerRef.current !== null) window.clearTimeout(stageResetTimerRef.current);
      verifyTimersRef.current.forEach((id) => window.clearTimeout(id));
      exportTimersRef.current.forEach((id) => window.clearTimeout(id));
      createdBlobUrls.forEach((url) => URL.revokeObjectURL(url));
      createdBlobUrls.length = 0;
    };
  }, []);

  useEffect(() => {
    function handleBridgeEvent(ev: BridgeEvent) {
      switch (ev.type) {
        case 'sync': {
          setBridgeServerUrl(ev.serverUrl);
          setGlassesRecording(ev.recording);
          setDebugState(ev.debug);
          if (ev.paired) {
            pendingClaimRef.current = { taskId: null, reworkSubmissionId: null };
            setPendingPairTaskId(null);
            setPendingReworkSubId(null);
            setPreparedClaimToken('');
            setGlassesModalOpen(false);
          }
          updateWorkspace((prev) => {
            const effectiveCatalog = ev.catalog.length > 0 ? ev.catalog : prev.bounties;
            const effectiveSubs = ev.submissions.length > 0 ? ev.submissions : prev.submissions;
            const activeItem = ev.activeTaskId
              ? effectiveCatalog.find((b) => b.id === ev.activeTaskId) ?? null
              : null;
            const reworkSub = ev.reworkSubmissionId
              ? effectiveSubs.find((s) => s.id === ev.reworkSubmissionId) ?? null
              : null;
            const targetSteps = reworkSub
              ? computeFailedStepIndices(reworkSub.stepChecks)
              : [0, 1, 2];
            const lockedPayout = reworkSub
              ? reworkSub.lockedPayout
              : activeItem
                ? activeItem.payout
                : null;
            return {
              ...prev,
              retryingSubId: ev.reworkSubmissionId,
              bounties: effectiveCatalog,
              boostedTaskIds: ev.boostedTaskIds,
              submissions: effectiveSubs,
              dimensions: deriveDimensionsFromSubmissions(effectiveSubs),
              user: {
                ...prev.user,
                pairingToken: ev.pairingToken,
                glassesPaired: ev.paired,
                glassesDevice: ev.deviceLabel,
                activeTaskId: ev.activeTaskId,
                lockedTaskPayout: lockedPayout,
                targetStepIndices: targetSteps,
              },
            };
          });
          break;
        }

        case 'server_url': {
          setBridgeServerUrl(ev.serverUrl);
          break;
        }

        case 'catalog_updated': {
          updateWorkspace((prev) => ({
            ...prev,
            bounties: ev.catalog,
            boostedTaskIds: ev.boostedTaskIds,
          }));
          break;
        }

        case 'paired': {
          playTone('claim', soundOnRef.current);
          setGlassesModalOpen(false);
          setPendingPairTaskId(null);
          setPendingReworkSubId(null);
          setPreparedClaimToken('');
          pendingClaimRef.current = { taskId: null, reworkSubmissionId: null };

          let pairedTitle = 'Task claimed on Rokid Glasses';
          updateWorkspace((prev) => {
            const activeItem = prev.bounties.find((b) => b.id === ev.activeTaskId) ?? null;
            const reworkSub = ev.reworkSubmissionId
              ? prev.submissions.find((s) => s.id === ev.reworkSubmissionId) ?? null
              : null;
            const targetSteps = reworkSub
              ? computeFailedStepIndices(reworkSub.stepChecks)
              : [0, 1, 2];
            const lockedPayout = reworkSub
              ? reworkSub.lockedPayout
              : activeItem
                ? activeItem.payout
                : null;
            if (activeItem) {
              pairedTitle = ev.reworkSubmissionId
                ? `Rework (${formatStepRangeLabel(targetSteps)}) sent to ${ev.deviceLabel}`
                : `Claimed "${activeItem.title}" on ${ev.deviceLabel}`;
            }
            return {
              ...prev,
              retryingSubId: ev.reworkSubmissionId,
              user: {
                ...prev.user,
                authMode: prev.user.authMode === 'signed_out' ? 'signed_out' : 'signed_in',
                glassesPaired: true,
                glassesDevice: ev.deviceLabel,
                activeSceneId: activeItem?.sceneId ?? prev.user.activeSceneId,
                activeTaskId: ev.activeTaskId,
                lockedTaskPayout: lockedPayout,
                targetStepIndices: targetSteps,
              },
            };
          });

          if (!isAdminPath(window.location.pathname) && authModeRef.current !== 'signed_out') {
            setActiveTab('status');
          }
          showToast(pairedTitle);
          break;
        }

        case 'unpaired': {
          setGlassesRecording(null);
          if (pendingClaimRef.current.taskId === null) {
            setPreparedClaimToken('');
            setGlassesModalOpen(false);
          }
          updateWorkspace((prev) => ({
            ...prev,
            retryingSubId: null,
            user: {
              ...prev.user,
              pairingToken: ev.pairingToken,
              glassesPaired: false,
              glassesDevice: '',
              activeTaskId: null,
              lockedTaskPayout: null,
              targetStepIndices: [0, 1, 2],
            },
          }));
          break;
        }

        case 'device_telemetry': {
          updateWorkspace((prev) => ({
            ...prev,
            user: { ...prev.user, glassesDevice: ev.deviceLabel },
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
          updateWorkspace((prev) => {
            if (ev.stage === 'framing' && ev.placeholderSubmission) {
              const placeholder = ev.placeholderSubmission;
              return {
                ...prev,
                verifyStage: 'framing',
                submissions: [
                  placeholder,
                  ...prev.submissions.filter(
                    (item) => item.id !== ev.replacedReworkId && item.id !== ev.submissionId
                  ),
                ],
                user:
                  prev.user.authMode === 'preview'
                    ? { ...prev.user, authMode: 'signed_in' }
                    : prev.user,
              };
            }
            if (ev.stage === 'steps') {
              const stepNote = ev.hasImuStream
                ? 'Evaluating task action steps & 100Hz IMU telemetry…'
                : 'Evaluating task action steps…';
              return {
                ...prev,
                verifyStage: 'steps',
                submissions: prev.submissions.map((item) =>
                  item.id === ev.submissionId ? { ...item, note: stepNote } : item
                ),
              };
            }
            return { ...prev, verifyStage: ev.stage };
          });

          if (
            ev.stage === 'framing' &&
            !isAdminPath(window.location.pathname) &&
            authModeRef.current !== 'signed_out'
          ) {
            setActiveTab('status');
          }
          break;
        }

        case 'upload_complete': {
          updateWorkspace((prev) => {
            const activeItem = ev.activeTaskId
              ? ev.catalog.find((b) => b.id === ev.activeTaskId) ?? null
              : null;
            const reworkSub = ev.reworkSubmissionId
              ? ev.submissions.find((s) => s.id === ev.reworkSubmissionId) ?? null
              : null;
            const targetSteps = reworkSub
              ? computeFailedStepIndices(reworkSub.stepChecks)
              : [0, 1, 2];
            const lockedPayout = reworkSub
              ? reworkSub.lockedPayout
              : activeItem
                ? activeItem.payout
                : null;
            return {
              ...prev,
              retryingSubId: ev.reworkSubmissionId,
              verifyStage: ev.verdict.passed ? 'done_pass' : 'done_rework',
              bounties: ev.catalog,
              submissions: ev.submissions,
              dimensions: deriveDimensionsFromSubmissions(ev.submissions),
              user: {
                ...prev.user,
                glassesPaired: ev.paired,
                glassesDevice: ev.deviceLabel,
                pairingToken: ev.pairingToken,
                activeTaskId: ev.activeTaskId,
                lockedTaskPayout: lockedPayout,
                targetStepIndices: targetSteps,
              },
            };
          });

          if (ev.verdict.passed) {
            playTone('reward', soundOnRef.current);
            setLastRewardBurst(ev.verdict.payout);
            showToast(
              `${ev.verdict.score}/100 · Task paid! +$${ev.verdict.payout.toFixed(2)} settled`
            );
          } else {
            playTone('error', soundOnRef.current);
            showToast(
              `${ev.verdict.score}/100 · Needs rework — tap touchpad on glasses to retry`
            );
          }

          if (stageResetTimerRef.current !== null) {
            window.clearTimeout(stageResetTimerRef.current);
          }
          stageResetTimerRef.current = window.setTimeout(() => {
            setLastRewardBurst(null);
            updateWorkspace((prev) => ({
              ...prev,
              verifyStage: prev.verifyStage.startsWith('done_') ? 'idle' : prev.verifyStage,
            }));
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
              updateWorkspace((prev) => ({
                ...prev,
                retryingSubId: null,
                user: {
                  ...prev.user,
                  glassesPaired: false,
                  glassesDevice: '',
                  activeTaskId: null,
                  lockedTaskPayout: null,
                  targetStepIndices: [0, 1, 2],
                  pairingToken: prepared.pairingToken,
                },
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
    };
  }, [bridgeReconnectNonce, updateWorkspace]);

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

  function cancelPendingClaimIfNeeded() {
    if (pendingClaimRef.current.taskId === null) return;
    pendingClaimRef.current = { taskId: null, reworkSubmissionId: null };
    setPreparedClaimToken('');
    if (!bridgeOnline) return;
    void cancelTaskClaimOnBridge().catch((err: unknown) => {
      showToast(err instanceof Error ? err.message : 'Failed to release pending claim');
    });
  }

  const totalEarned = submissions
    .filter((s) => s.dataStatus === 'READY')
    .reduce((sum, item) => sum + item.payout, 0);
  const rollingHeaderBalance = useAnimatedNumber(totalEarned);
  const activeSceneCount = SCENE_SECTORS.filter((s) => s.status === 'ACTIVE').length;

  async function handleToggleBoostTask(taskId: string) {
    const target = bounties.find((b) => b.id === taskId);
    if (!target) return;

    if (user.glassesPaired && user.activeTaskId === taskId) {
      playTone('error', soundOn);
      showToast('Payout is locked while a headset session is actively recording this task');
      return;
    }

    if (bridgeOnline) {
      try {
        const res = await toggleBoostOnBridge(taskId);
        playTone(res.boosted ? 'claim' : 'tap', soundOn);
        updateWorkspace((prev) => ({
          ...prev,
          bounties: res.catalog,
          boostedTaskIds: res.boostedTaskIds,
        }));
        showToast(
          res.boosted
            ? `Boosted "${target.title}" to $${res.payout.toFixed(2)}`
            : `Reset "${target.title}" to $${res.payout.toFixed(2)}`
        );
      } catch (err) {
        playTone('error', soundOn);
        showToast(err instanceof Error ? err.message : 'Failed to update task boost');
      }
      return;
    }

    const wasBoosted = boostedSet.has(taskId);
    const nextPayout = Number((target.payout + (wasBoosted ? -1 : 1)).toFixed(2));
    updateWorkspace((prev) => {
      const nextSet = new Set(prev.boostedTaskIds);
      if (wasBoosted) nextSet.delete(taskId);
      else nextSet.add(taskId);
      return {
        ...prev,
        boostedTaskIds: Array.from(nextSet),
        bounties: prev.bounties.map((b) => (b.id === taskId ? { ...b, payout: nextPayout } : b)),
      };
    });
    playTone(wasBoosted ? 'tap' : 'claim', soundOn);
    showToast(
      wasBoosted
        ? `Reset "${target.title}" to $${nextPayout.toFixed(2)}`
        : `Boosted "${target.title}" to $${nextPayout.toFixed(2)}`
    );
  }

  function handleResetDemo() {
    playTone('tap', soundOn);
    resetLocalUiAndTimers();
    resetWorkspace();
    if (bridgeOnline) {
      void resetWorkspaceOnBridge({
        tasks: BOUNTY_LIST,
        submissions: INITIAL_SUBMISSIONS,
      }).catch((err: unknown) => {
        showToast(err instanceof Error ? err.message : 'Failed to reset bridge state');
      });
    }
    showToast('Reset shared workspace to demo baseline');
  }

  if (isAdminRoute) {
    return (
      <>
        <AdminConsoleApp
          key={resetNonce}
          workspace={workspace}
          bridgeOnline={bridgeOnline}
          soundOn={soundOn}
          toast={toast}
          onToggleSound={() => setSoundOn((prev) => !prev)}
          onToggleBoostTask={(id) => {
            void handleToggleBoostTask(id);
          }}
          onResetDemo={handleResetDemo}
          onTapSound={() => playTone('tap', soundOn)}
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
    setDetailSheetTaskId(null);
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

  async function openTaskClaimModal(task: BountyTask, reworkSubmissionId: string | null) {
    setDetailSheetTaskId(null);
    resetVerifyPipeline();

    if (!bridgeOnline) {
      // Standalone web demo path (and re-probe once in case `npm run bridge` started mid-session)
      void probeBridgeOnline()
        .then((onlineNow) => {
          if (onlineNow) setBridgeReconnectNonce((n) => n + 1);
        })
        .catch((err: unknown) => {
          showToast(err instanceof Error ? err.message : String(err));
        });

      if (user.glassesPaired && reworkSubmissionId === null) {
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
        return;
      }

      playTone('tap', soundOn);
      updateWorkspace((prev) => ({
        ...prev,
        retryingSubId: null,
        user: { ...prev.user, authMode: 'signed_in', activeSceneId: task.sceneId },
      }));
      setPendingPairTaskId(task.id);
      setPendingReworkSubId(reworkSubmissionId);
      setGlassesModalOpen(true);
      return;
    }

    playTone('tap', soundOn);
    pendingClaimRef.current = { taskId: task.id, reworkSubmissionId };
    setPendingPairTaskId(task.id);
    setPendingReworkSubId(reworkSubmissionId);
    setPreparedClaimToken('');
    updateWorkspace((prev) => ({
      ...prev,
      user: { ...prev.user, authMode: 'signed_in', activeSceneId: task.sceneId },
    }));

    try {
      const prepared = await prepareTaskClaimOnBridge({
        taskId: task.id,
        reworkSubmissionId,
      });
      if (pendingClaimRef.current.taskId !== task.id) return;
      setBridgeServerUrl(prepared.serverUrl);
      setPreparedClaimToken(prepared.pairingToken);
      setGlassesRecording(null);
      updateWorkspace((prev) => ({
        ...prev,
        retryingSubId: null,
        user: {
          ...prev.user,
          authMode: 'signed_in',
          glassesPaired: false,
          glassesDevice: '',
          activeTaskId: null,
          lockedTaskPayout: null,
          targetStepIndices: [0, 1, 2],
          pairingToken: prepared.pairingToken,
        },
      }));
      setGlassesModalOpen(true);
    } catch (err) {
      pendingClaimRef.current = { taskId: null, reworkSubmissionId: null };
      setPendingPairTaskId(null);
      setPendingReworkSubId(null);
      setPreparedClaimToken('');
      playTone('error', soundOn);
      showToast(err instanceof Error ? err.message : 'Failed to prepare task claim QR');
    }
  }

  function handleDispatchTask(task: BountyTask) {
    void openTaskClaimModal(task, null);
  }

  function handleSimulatePairGlasses() {
    playTone('claim', soundOn);
    const queuedTaskId = pendingPairTaskId;
    const queuedReworkSubId = pendingReworkSubId;
    setPendingPairTaskId(null);
    setPendingReworkSubId(null);
    setGlassesModalOpen(false);

    if (queuedTaskId) {
      resetVerifyPipeline();
      let toastMsg = 'Rokid Glasses linked · RKD-884A';
      updateWorkspace((prev) => {
        const latestTask = prev.bounties.find((b) => b.id === queuedTaskId);
        if (!latestTask) {
          return {
            ...prev,
            user: {
              ...prev.user,
              glassesPaired: true,
              glassesDevice: 'RKD-884A · 94%',
            },
          };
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
            glassesDevice: 'RKD-884A · 94%',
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
        user: {
          ...prev.user,
          glassesPaired: true,
          glassesDevice: 'RKD-884A · 94%',
        },
      }));
      showToast('Rokid Glasses linked · RKD-884A');
    }
  }

  async function handleUnpairGlasses() {
    if (bridgeOnline) {
      try {
        await unpairGlassesOnBridge(user.pairingToken);
        playTone('tap', soundOn);
        setPendingPairTaskId(null);
        setPendingReworkSubId(null);
        setPreparedClaimToken('');
        pendingClaimRef.current = { taskId: null, reworkSubmissionId: null };
        setGlassesModalOpen(false);
        showToast('Task canceled on Rokid Glasses');
      } catch (err) {
        playTone('error', soundOn);
        showToast(err instanceof Error ? err.message : 'Failed to cancel task on glasses');
      }
      return;
    }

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
        glassesDevice: '',
        activeTaskId: null,
        lockedTaskPayout: null,
        targetStepIndices: [0, 1, 2],
      },
    }));
    showToast('Rokid Glasses disconnected');
  }

  async function handleUploadVideoFileToBridge(file: File) {
    if (verifyStage === 'framing' || verifyStage === 'steps') return;
    const currentTask = bounties.find((b) => b.id === user.activeTaskId);
    if (!currentTask) return;

    playTone('tap', soundOn);
    try {
      const probed = await probeVideoFile(file);
      URL.revokeObjectURL(probed.blobUrl);
      await uploadVideoFileToBridge({
        taskId: currentTask.id,
        file,
        durationMs: Math.round(probed.durationS * 1000),
      });
    } catch (err) {
      playTone('error', soundOn);
      showToast(err instanceof Error ? err.message : 'Video upload failed');
    }
  }

  function handleUploadClipDemo(pass: boolean, customMedia?: ProbedVideoFile) {
    if (verifyStage === 'framing' || verifyStage === 'steps') return;
    const currentTask = bounties.find((b) => b.id === user.activeTaskId);
    if (!currentTask) return;

    if (user.lockedTaskPayout === null) {
      throw new Error(`Active task "${currentTask.id}" is missing lockedTaskPayout`);
    }
    const customVideoUrl = customMedia?.blobUrl;
    const lockedPayout = user.lockedTaskPayout;
    const replacedReworkId = retryingSubId;
    const replacedItem = replacedReworkId
      ? submissions.find((item) => item.id === replacedReworkId) ?? null
      : null;

    playTone('tap', soundOn);
    resetVerifyPipeline();

    if (customVideoUrl?.startsWith('blob:')) {
      videoBlobUrlsRef.current.push(customVideoUrl);
    }

    const nowMs = Date.now();
    const subId = replacedReworkId ?? `rec-${nowMs.toString().slice(-4)}`;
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
      note: 'Checking 100Hz IMU counter pitch & hand framing…',
      thumbnail: customMedia?.posterDataUrl ?? currentTask.thumbnail,
      lerobotStatus: 'HELD',
      isLiveCapture: true,
      capturedAtMs: nowMs,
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
      const demoClip = DEMO_CLIP_BY_TASK[currentTask.id];
      const resolvedVideoUrl = customVideoUrl ?? demoClip?.url;
      const resolvedVideoDurationS = customMedia?.durationS ?? demoClip?.durationS;
      updateWorkspace((prev) => {
        const nextSubmissions = prev.submissions.map((item) =>
          item.id === subId
            ? {
                ...item,
                payout: lockedPayout,
                dataStatus: 'READY' as const,
                score: 98,
                stepChecks: currentTask.evalSpec.passChecks.map((label) => ({
                  label,
                  passed: true,
                })),
                note: null,
                lerobotStatus: 'QUEUED' as const,
                videoUrl: resolvedVideoUrl,
                videoDurationS: resolvedVideoDurationS,
              }
            : item
        );
        return {
          ...prev,
          verifyStage: 'done_pass',
          submissions: nextSubmissions,
          bounties: prev.bounties.map((b) =>
            b.id === currentTask.id ? { ...b, slotsLeft: Math.max(0, b.slotsLeft - 1) } : b
          ),
          dimensions: deriveDimensionsFromSubmissions(nextSubmissions),
        };
      });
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

    if (bridgeOnline || !user.glassesPaired) {
      void openTaskClaimModal(target, submissionId);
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
      <>
        <LoginScreen
          bountyCount={bounties.length}
          sceneCount={activeSceneCount}
          onSignIn={() => {
            playTone('claim', soundOn);
            updateWorkspace((prev) => ({
              ...prev,
              user: { ...prev.user, authMode: 'signed_in' },
            }));
            setActiveTab('feed');
          }}
          onPreview={() => {
            playTone('tap', soundOn);
            updateWorkspace((prev) => ({
              ...prev,
              user: { ...prev.user, authMode: 'preview' },
            }));
            setActiveTab('feed');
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

  const isReelTab = activeTab === 'feed';
  const isFullViewportStage =
    activeTab === 'feed' || activeTab === 'scene3d' || activeTab === 'assets';
  const isModalOrSheetOpen = Boolean(detailSheetTask) || glassesModalOpen;

  return (
    <div
      className={`nd-app-shell ${isFullViewportStage ? 'is-viewport-locked' : ''} ${
        isReelTab ? 'is-reel-locked' : ''
      }`}
    >
      <header className="nd-topbar">
        <div className="nd-topbar-inner">
          <button
            type="button"
            className="nd-wordmark"
            onClick={() => {
              playTone('tap', soundOn);
              setActiveTab('feed');
            }}
          >
            ROKID // BOUNTY
          </button>

          <nav className="nd-tabs" aria-label="Primary Navigation">
            <button
              type="button"
              id="tab-feed"
              className={`nd-tab ${activeTab === 'feed' ? 'is-on' : ''}`}
              onClick={() => switchTab('feed')}
            >
              {activeTab === 'feed' && <i className="mark-sq sm" />}
              <span>FEED</span>
            </button>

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
                  title="Rokid Glasses pairing & LAN bridge"
                >
                  <Glasses size={14} />
                  <span className="nd-dev-device-desktop">
                    {user.glassesPaired
                      ? user.glassesDevice
                      : bridgeOnline
                        ? 'BRIDGE READY'
                        : 'PAIR GLASSES'}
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
                setDetailSheetTaskId(null);
                setGlassesModalOpen(false);
                setPendingPairTaskId(null);
                setPendingReworkSubId(null);
                cancelPendingClaimIfNeeded();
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
        {activeTab === 'feed' && (
          <BountyReelFeed
            sectors={SCENE_SECTORS}
            bounties={bounties}
            boostedTaskIds={boostedSet}
            activeTaskId={activeTask?.id ?? null}
            isModalOpen={isModalOrSheetOpen}
            onOpenDetails={(task) => {
              playTone('tap', soundOn);
              setDetailSheetTaskId(task.id);
            }}
            onQuickClaim={(task) => {
              handleDispatchTask(task);
            }}
            onJumpToScene={handleJumpToSceneStation}
            onGoToStatus={() => switchTab('status')}
            onTapSound={() => playTone('tap', soundOn)}
          />
        )}

        {activeTab === 'scene3d' && (
          <SceneViewport3D
            sectors={SCENE_SECTORS}
            bounties={bounties}
            sceneSetups={sceneSetups}
            onUpdateSceneSetups={handleUpdateSceneSetups}
            activeTaskId={activeTask?.id ?? null}
            isPreviewMode={isPreview}
            isModalOpen={isModalOrSheetOpen}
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
              setDetailSheetTaskId(task.id);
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
            glassesDevice={user.glassesDevice}
            glassesRecording={glassesRecording}
            bridgeOnline={bridgeOnline}
            retryingSubmissionId={retryingSubId}
            submissions={submissions}
            verifyStage={verifyStage}
            lastRewardBurst={lastRewardBurst}
            onUploadClip={handleUploadClipDemo}
            onUploadVideoFile={(file) => {
              void handleUploadVideoFileToBridge(file);
            }}
            onUploadError={(msg) => {
              playTone('error', soundOn);
              showToast(msg);
            }}
            onReworkTask={handleReworkTask}
            onGoToBounties={() => switchTab('feed')}
          />
        )}
      </main>

      <nav className="nd-mobile-dock" aria-label="Mobile Navigation">
        <button
          type="button"
          id="mobile-tab-feed"
          className={`nd-dock-tab ${activeTab === 'feed' ? 'is-on' : ''}`}
          onClick={() => switchTab('feed')}
        >
          <Film size={16} />
          <span>FEED</span>
        </button>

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
          <Boxes size={16} />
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

      {detailSheetTask && (
        <TaskDetailSheet
          task={detailSheetTask}
          stationLabel={formatStationLabel(
            SCENE_SECTORS,
            detailSheetTask.sceneId,
            detailSheetTask.stationId
          )}
          isPreviewMode={isPreview}
          isClaimed={activeTask?.id === detailSheetTask.id}
          onClose={() => setDetailSheetTaskId(null)}
          onDispatch={handleDispatchTask}
          onGoToStatus={() => switchTab('status')}
          onJumpToScene={handleJumpToSceneStation}
        />
      )}

      {glassesModalOpen && (
        <GlassesModal
          user={user}
          serverUrl={bridgeServerUrl}
          bridgeOnline={bridgeOnline}
          claimToken={preparedClaimToken}
          claimTask={pendingPairTask}
          activeTask={activeTask}
          onClose={() => {
            setGlassesModalOpen(false);
            setPendingPairTaskId(null);
            setPendingReworkSubId(null);
            cancelPendingClaimIfNeeded();
          }}
          onSimulatePair={handleSimulatePairGlasses}
          onUnpair={() => {
            void handleUnpairGlasses();
          }}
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
