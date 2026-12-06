import { useEffect, useRef, useState } from 'react';
import { Activity, Cuboid, Glasses, Volume2, VolumeX } from 'lucide-react';
import { BountiesWorkspace } from './components/BountiesWorkspace';
import { GlassesPanel } from './components/GlassesPanel';
import { LoginScreen } from './components/LoginScreen';
import { StatusPanel, type VerificationStage } from './components/StatusPanel';
import {
  BOUNTY_LIST,
  formatStationTag,
  INITIAL_SUBMISSIONS,
  INITIAL_USER,
  SCENE_SECTORS,
} from './data/mockData';
import type { ActiveTab, BountyTask, TaskSubmission, UserSession } from './types';
import { playTone } from './utils/sfx';
import { useAnimatedNumber } from './utils/useAnimatedNumber';

export default function App() {
  const [user, setUser] = useState<UserSession>(INITIAL_USER);
  const [activeTab, setActiveTab] = useState<ActiveTab>('bounties');
  const [bounties, setBounties] = useState<BountyTask[]>(BOUNTY_LIST);
  const [submissions, setSubmissions] = useState<TaskSubmission[]>(INITIAL_SUBMISSIONS);
  const [verifyStage, setVerifyStage] = useState<VerificationStage>('idle');
  const [lastRewardBurst, setLastRewardBurst] = useState<number | null>(null);
  const [retryingSubId, setRetryingSubId] = useState<string | null>(null);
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
    if (user.authMode === 'preview' && next !== 'bounties') {
      playTone('tap', soundOn);
      showToast('Sign in with Google to access contributor status & glasses link');
      return;
    }
    playTone('tap', soundOn);
    setActiveTab(next);
  }

  function handleConfirmClaim(task: BountyTask) {
    playTone('claim', soundOn);
    resetVerifyPipeline();
    setRetryingSubId(null);
    setUser((prev) => ({ ...prev, authMode: 'signed_in', activeTaskId: task.id }));
    setActiveTab('status');
    showToast(`Deployed "${task.title}" to Rokid Glasses HUD`);
  }

  function handleSignInAndDispatch(task: BountyTask) {
    resetVerifyPipeline();
    setRetryingSubId(null);
    if (user.glassesPaired) {
      playTone('claim', soundOn);
      setUser((prev) => ({ ...prev, authMode: 'signed_in', activeTaskId: task.id }));
      setActiveTab('status');
      showToast(`Signed in & deployed "${task.title}" to Rokid Glasses HUD`);
    } else {
      playTone('tap', soundOn);
      setUser((prev) => ({ ...prev, authMode: 'signed_in', activeTaskId: null }));
      setActiveTab('glasses');
      showToast('Signed in — pair your Rokid Glasses to dispatch this bounty');
    }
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
      stationName: formatStationTag(SCENE_SECTORS, currentTask.sceneId, currentTask.stationId),
      title: currentTask.title,
      submittedAt: 'Just now · 200Hz IMU synced',
      payout: currentTask.payout,
      dataStatus: 'CHECKING',
      gateSummary: 'Gate 1: 109° FOV screening…  →  Gate 2: Queued',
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
                  gateSummary: 'Gate 1: 109° FOV ✗  ·  Hands left frame — click Retry',
                }
              : item
          )
        );
        showToast('Quality gate rejected clip — click Retry to re-record');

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
          item.id === subId
            ? { ...item, gateSummary: 'Gate 1: 109° FOV ✓  →  Gate 2: VLM step check…' }
            : item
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
                gateSummary: 'Gate 1: 109° FOV ✓  →  Gate 2: VLM verified ✓',
              }
            : item
        )
      );
      setBounties((prev) =>
        prev.map((b) =>
          b.id === currentTask.id ? { ...b, slotsLeft: Math.max(0, b.slotsLeft - 1) } : b
        )
      );
      showToast(`Bounty settled! +$${currentTask.payout.toFixed(2)} credited`);

      const tReset = window.setTimeout(() => {
        setVerifyStage('idle');
        setLastRewardBurst(null);
      }, 1900);
      verifyTimersRef.current.push(tReset);
    }, 1250);

    verifyTimersRef.current.push(tVlm, tDone);
  }

  function handleRetryTask(submissionId: string, taskId: string) {
    if (!user.glassesPaired) {
      playTone('tap', soundOn);
      setActiveTab('glasses');
      showToast('Pair your Rokid Glasses first to re-record');
      return;
    }
    const target = bounties.find((b) => b.id === taskId);
    if (!target) throw new Error(`Unknown taskId: ${taskId}`);
    playTone('claim', soundOn);
    resetVerifyPipeline();
    setRetryingSubId(submissionId);
    setUser((prev) => ({ ...prev, activeTaskId: target.id }));
    showToast(`Sent "${target.title}" back to Rokid Glasses HUD`);
  }

  if (user.authMode === 'signed_out') {
    return (
      <LoginScreen
        questCount={bounties.length}
        sceneCount={activeSceneCount}
        glassesPaired={user.glassesPaired}
        glassesDevice={user.glassesDevice}
        onSignIn={() => {
          playTone('claim', soundOn);
          setUser((prev) => ({ ...prev, authMode: 'signed_in' }));
          setActiveTab('bounties');
        }}
        onPreview={() => {
          playTone('tap', soundOn);
          setUser((prev) => ({ ...prev, authMode: 'preview' }));
          setActiveTab('bounties');
        }}
      />
    );
  }

  const isPreview = user.authMode === 'preview';
  const activeTask =
    !isPreview && user.glassesPaired && user.activeTaskId
      ? bounties.find((b) => b.id === user.activeTaskId) ?? null
      : null;

  return (
    <div className="nd-app-shell">
      <div className="nd-ambient-band" aria-hidden="true">
        <img src="/scenes/night-deck/hero.jpg" alt="" />
      </div>

      <header className="nd-topbar">
        <div className="nd-topbar-inner">
          <div className="nd-wordmark">ROKID // BOUNTY</div>

          <nav className="nd-tabs" aria-label="Primary Navigation">
            <button
              type="button"
              id="tab-bounties"
              className={`nd-tab ${activeTab === 'bounties' ? 'is-on' : ''}`}
              onClick={() => switchTab('bounties')}
            >
              {activeTab === 'bounties' && <i className="mark-sq sm" />}
              <span>BOUNTIES</span>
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

            <button
              type="button"
              id="tab-glasses"
              className={`nd-tab ${activeTab === 'glasses' ? 'is-on' : ''}`}
              onClick={() => switchTab('glasses')}
            >
              {activeTab === 'glasses' && <i className="mark-sq sm" />}
              <span>GLASSES</span>
            </button>
          </nav>

          <div className="nd-topbar-right">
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
              <button
                type="button"
                id="header-wallet-btn"
                className="nd-dev-pill"
                onClick={() => switchTab('status')}
                title="View settled balance"
              >
                <span className="mono-pay-inline">${rollingHeaderBalance.toFixed(2)}</span>
                <span className="nd-dev-device-desktop">
                  <span className="nd-pill-sep"> · </span>
                  <span>{user.glassesPaired ? user.glassesDevice : 'UNPAIRED'}</span>
                </span>
              </button>
            )}

            <button
              type="button"
              id="toggle-sound-btn"
              className="icon-sq-btn"
              onClick={() => setSoundOn((prev) => !prev)}
              aria-label={soundOn ? 'Mute UI sound effects' : 'Enable UI sound effects'}
              title={soundOn ? 'Sound FX: On' : 'Sound FX: Muted'}
            >
              {soundOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
            </button>

            <button
              type="button"
              id="signout-btn"
              className="nd-exit-btn"
              onClick={() => {
                resetVerifyPipeline();
                setRetryingSubId(null);
                setUser((prev) => ({ ...prev, authMode: 'signed_out', activeTaskId: null }));
              }}
            >
              EXIT
            </button>
          </div>
        </div>
      </header>

      <main className="nd-stage">
        {activeTab === 'bounties' && (
          <BountiesWorkspace
            sectors={SCENE_SECTORS}
            bounties={bounties}
            activeTaskId={activeTask?.id ?? null}
            glassesPaired={user.glassesPaired}
            isPreviewMode={isPreview}
            onSignInAndDispatch={handleSignInAndDispatch}
            onConfirmClaim={handleConfirmClaim}
            onGoToStatus={() => switchTab('status')}
            onGoToGlasses={() => switchTab('glasses')}
            onTapSound={() => playTone('tap', soundOn)}
            onNotify={showToast}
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
            onGoToBounties={() => switchTab('bounties')}
          />
        )}

        {activeTab === 'glasses' && (
          <GlassesPanel
            user={user}
            onPair={() => {
              playTone('claim', soundOn);
              setUser((prev) => ({ ...prev, glassesPaired: true }));
              showToast('Rokid Glasses linked');
            }}
            onUnpair={() => {
              playTone('tap', soundOn);
              setRetryingSubId(null);
              setUser((prev) => ({ ...prev, glassesPaired: false, activeTaskId: null }));
              showToast('Rokid Glasses disconnected');
            }}
          />
        )}
      </main>

      <nav className="nd-mobile-dock" aria-label="Mobile Navigation">
        <button
          type="button"
          id="mobile-tab-bounties"
          className={`nd-dock-tab ${activeTab === 'bounties' ? 'is-on' : ''}`}
          onClick={() => switchTab('bounties')}
        >
          <Cuboid size={16} />
          <span>BOUNTIES</span>
        </button>

        <button
          type="button"
          id="mobile-tab-status"
          className={`nd-dock-tab ${activeTab === 'status' ? 'is-on' : ''}`}
          onClick={() => switchTab('status')}
        >
          <Activity size={16} />
          <span>MY STATUS</span>
        </button>

        <button
          type="button"
          id="mobile-tab-glasses"
          className={`nd-dock-tab ${activeTab === 'glasses' ? 'is-on' : ''}`}
          onClick={() => switchTab('glasses')}
        >
          <Glasses size={16} />
          <span>GLASSES</span>
        </button>
      </nav>

      {toast && (
        <div className="nd-toast" role="status" aria-live="polite">
          <i className="mark-sq sm" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
