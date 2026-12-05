import { useEffect, useRef, useState } from 'react';
import { Activity, Crosshair, Glasses, Volume2, VolumeX } from 'lucide-react';
import { BountyListPanel } from './components/BountyListPanel';
import { GlassesPanel } from './components/GlassesPanel';
import { LoginScreen } from './components/LoginScreen';
import { StatusPanel, type VerificationStage } from './components/StatusPanel';
import { BOUNTY_LIST, INITIAL_SUBMISSIONS, INITIAL_USER } from './data/mockData';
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
  const [soundOn, setSoundOn] = useState<boolean>(true);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const verifyTimersRef = useRef<number[]>([]);
  const retryingSubIdRef = useRef<string | null>(null);

  function clearVerifyTimers() {
    verifyTimersRef.current.forEach((id) => window.clearTimeout(id));
    verifyTimersRef.current = [];
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      clearVerifyTimers();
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

  const totalPoolUsd = Math.round(
    bounties.reduce((sum, item) => sum + item.slotsLeft * item.payout, 0)
  );

  function switchTab(next: ActiveTab) {
    playTone('tap', soundOn);
    setActiveTab(next);
  }

  function handleConfirmClaim(task: BountyTask) {
    playTone('claim', soundOn);
    retryingSubIdRef.current = null;
    setUser((prev) => ({ ...prev, activeTaskId: task.id }));
    setActiveTab('status');
    showToast(`Deployed "${task.title}" to Rokid Glasses HUD`);
  }

  function handleUploadClip(pass: boolean) {
    if (verifyStage === 'opencv' || verifyStage === 'vlm') return;
    const currentTask = bounties.find((b) => b.id === user.activeTaskId);
    if (!currentTask) return;

    playTone('tap', soundOn);
    clearVerifyTimers();

    const replacedRejectedId = retryingSubIdRef.current;
    retryingSubIdRef.current = null;

    const subId = `rec-${Date.now().toString().slice(-4)}`;
    const pendingItem: TaskSubmission = {
      id: subId,
      taskId: currentTask.id,
      title: currentTask.title,
      submittedAt: 'Just now',
      payout: currentTask.payout,
      dataStatus: 'CHECKING',
      statusDetail: 'Running OpenCV sharpness & hand-in-FOV screening...',
      thumbnail: currentTask.thumbnail,
    };

    setVerifyStage('opencv');
    setUser((prev) => ({ ...prev, activeTaskId: null }));
    setSubmissions((prev) => [
      pendingItem,
      ...prev.filter((item) => item.id !== replacedRejectedId),
    ]);

    if (!pass) {
      const tFail = window.setTimeout(() => {
        playTone('error', soundOn);
        setVerifyStage('done_fail');
        setSubmissions((prev) =>
          prev.map((item) =>
            item.id === subId
              ? {
                  ...item,
                  payout: 0,
                  dataStatus: 'REJECTED',
                  statusDetail: 'Motion blur / hands left camera frame · Click Retry to re-record',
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
            ? { ...item, statusDetail: 'Verifying 3/3 HUD steps on sampled keyframes...' }
            : item
        )
      );
    }, 620);

    const tDone = window.setTimeout(() => {
      playTone('reward', soundOn);
      setVerifyStage('done_pass');
      setLastRewardBurst(currentTask.payout);
      setSubmissions((prev) =>
        prev.map((item) =>
          item.id === subId
            ? {
                ...item,
                dataStatus: 'READY',
                statusDetail: 'OpenCV + VLM verified · 3D hand trajectory added to training pool',
              }
            : item
        )
      );
      setBounties((prev) =>
        prev.map((b) =>
          b.id === currentTask.id ? { ...b, slotsLeft: Math.max(1, b.slotsLeft - 1) } : b
        )
      );
      showToast(`Bounty settled! +$${currentTask.payout.toFixed(2)} USDC credited`);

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
    if (!target) return;
    playTone('claim', soundOn);
    retryingSubIdRef.current = submissionId;
    setUser((prev) => ({ ...prev, activeTaskId: target.id }));
    showToast(`Sent "${target.title}" back to Rokid Glasses HUD`);
  }

  if (!user.signedIn) {
    return (
      <LoginScreen
        totalPoolUsd={totalPoolUsd}
        questCount={bounties.length}
        onSignIn={() => {
          playTone('claim', soundOn);
          setUser((prev) => ({ ...prev, signedIn: true }));
          setActiveTab('bounties');
        }}
      />
    );
  }

  const activeTask =
    user.glassesPaired && user.activeTaskId
      ? bounties.find((b) => b.id === user.activeTaskId) ?? null
      : null;

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="top-header-inner">
          <div className="brand-lockup">
            <div className="brand-glyph">R</div>
            <span className="brand-wordmark">ROKID // BOUNTY</span>
          </div>

          {/* Desktop Centered Segmented Switcher */}
          <nav className="segmented-tabs" aria-label="Primary Navigation">
            <button
              type="button"
              id="tab-bounties"
              className={`seg-tab ${activeTab === 'bounties' ? 'is-active' : ''}`}
              onClick={() => switchTab('bounties')}
            >
              <span>Bounties</span>
              <span className="seg-count">{bounties.length}</span>
            </button>

            <button
              type="button"
              id="tab-status"
              className={`seg-tab ${activeTab === 'status' ? 'is-active' : ''}`}
              onClick={() => switchTab('status')}
            >
              <span>My Status</span>
              {activeTask && <span className="live-dot" />}
            </button>

            <button
              type="button"
              id="tab-glasses"
              className={`seg-tab ${activeTab === 'glasses' ? 'is-active' : ''}`}
              onClick={() => switchTab('glasses')}
            >
              <span>Glasses</span>
            </button>
          </nav>

          <div className="header-right">
            <button
              type="button"
              id="header-wallet-btn"
              className="wallet-chip"
              onClick={() => switchTab('status')}
              title="View earnings & status"
            >
              <span>${rollingHeaderBalance.toFixed(2)}</span>
            </button>

            <button
              type="button"
              id="toggle-sound-btn"
              className="icon-toggle-btn"
              onClick={() => setSoundOn((prev) => !prev)}
              aria-label={soundOn ? 'Mute UI sound effects' : 'Enable UI sound effects'}
              title={soundOn ? 'Sound FX: On' : 'Sound FX: Muted'}
            >
              {soundOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>

            <div className="user-pill">
              <span className="user-name-desktop">{user.name.split(' ')[0]}</span>
              <button
                type="button"
                id="signout-btn"
                className="user-pill-signout"
                onClick={() => {
                  clearVerifyTimers();
                  setVerifyStage('idle');
                  setSubmissions((prev) => prev.filter((item) => item.dataStatus !== 'CHECKING'));
                  setUser((prev) => ({ ...prev, signedIn: false }));
                }}
              >
                Exit
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="stage-container">
        {activeTab === 'bounties' && (
          <BountyListPanel
            bounties={bounties}
            activeTaskId={activeTask?.id ?? null}
            glassesPaired={user.glassesPaired}
            onConfirmClaim={handleConfirmClaim}
            onGoToStatus={() => switchTab('status')}
            onGoToGlasses={() => switchTab('glasses')}
            onTapSound={() => playTone('tap', soundOn)}
          />
        )}

        {activeTab === 'status' && (
          <StatusPanel
            activeTask={activeTask}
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
              retryingSubIdRef.current = null;
              setUser((prev) => ({ ...prev, glassesPaired: false, activeTaskId: null }));
              showToast('Rokid Glasses disconnected');
            }}
          />
        )}
      </main>

      {/* Mobile Native-Style Floating Bottom Dock */}
      <nav className="mobile-dock" aria-label="Mobile Navigation">
        <button
          type="button"
          id="mobile-tab-bounties"
          className={`dock-btn ${activeTab === 'bounties' ? 'is-active' : ''}`}
          onClick={() => switchTab('bounties')}
        >
          <Crosshair size={18} />
          <span>Bounties</span>
        </button>

        <button
          type="button"
          id="mobile-tab-status"
          className={`dock-btn ${activeTab === 'status' ? 'is-active' : ''}`}
          onClick={() => switchTab('status')}
        >
          {activeTask && <span className="dock-dot" />}
          <Activity size={18} />
          <span>My Status</span>
        </button>

        <button
          type="button"
          id="mobile-tab-glasses"
          className={`dock-btn ${activeTab === 'glasses' ? 'is-active' : ''}`}
          onClick={() => switchTab('glasses')}
        >
          <Glasses size={18} />
          <span>Glasses</span>
        </button>
      </nav>

      {toast && (
        <div className="toast-pill" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
