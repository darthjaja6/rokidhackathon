import { useEffect, useRef, useState } from 'react';
import { BountyListPanel } from './components/BountyListPanel';
import { GlassesPanel } from './components/GlassesPanel';
import { LoginScreen } from './components/LoginScreen';
import { StatusPanel } from './components/StatusPanel';
import { BOUNTY_LIST, INITIAL_SUBMISSIONS, INITIAL_USER } from './data/mockData';
import type { ActiveTab, BountyTask, TaskSubmission, UserSession } from './types';

export default function App() {
  const [user, setUser] = useState<UserSession>(INITIAL_USER);
  const [activeTab, setActiveTab] = useState<ActiveTab>('bounties');
  const [submissions, setSubmissions] = useState<TaskSubmission[]>(INITIAL_SUBMISSIONS);
  const [isChecking, setIsChecking] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const checkTimerRef = useRef<number | null>(null);
  const retryingSubmissionIdRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (checkTimerRef.current !== null) window.clearTimeout(checkTimerRef.current);
    };
  }, []);

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }

  function handleConfirmClaim(task: BountyTask) {
    retryingSubmissionIdRef.current = null;
    setUser((prev) => ({ ...prev, activeTaskId: task.id }));
    setActiveTab('status');
    showToast(`Sent "${task.title}" to Rokid Glasses HUD`);
  }

  function handleUploadClip(pass: boolean) {
    if (isChecking) return;
    const currentTask = BOUNTY_LIST.find((b) => b.id === user.activeTaskId);
    if (!currentTask) return;

    const replacedRejectedId = retryingSubmissionIdRef.current;
    retryingSubmissionIdRef.current = null;

    const subId = `rec-${Date.now().toString().slice(-4)}`;
    const pendingItem: TaskSubmission = {
      id: subId,
      taskId: currentTask.id,
      title: currentTask.title,
      submittedAt: 'Just now',
      payout: currentTask.payout,
      dataStatus: 'CHECKING',
      statusDetail: 'Checking frame sharpness, hand visibility & step completion...',
    };

    setIsChecking(true);
    // Clear active HUD session once clip is uploaded from glasses
    setUser((prev) => ({ ...prev, activeTaskId: null }));
    setSubmissions((prev) => [
      pendingItem,
      ...prev.filter((item) => item.id !== replacedRejectedId),
    ]);

    checkTimerRef.current = window.setTimeout(() => {
      setSubmissions((prev) =>
        prev.map((item) => {
          if (item.id !== subId) return item;
          if (pass) {
            return {
              ...item,
              dataStatus: 'READY',
              statusDetail: 'Quality passed · 3D hand trajectory extracted & added to dataset',
            };
          }
          return {
            ...item,
            payout: 0,
            dataStatus: 'REJECTED',
            statusDetail: 'Rejected: severe motion blur / hands left camera frame · Please re-record',
          };
        })
      );

      if (pass) {
        showToast(`Approved! +$${currentTask.payout.toFixed(2)} added to your balance`);
      } else {
        showToast('Clip rejected by quality check — click Retry to re-record');
      }

      setIsChecking(false);
    }, 1100);
  }

  function handleRetryTask(submissionId: string, taskId: string) {
    if (!user.glassesPaired) {
      setActiveTab('glasses');
      return;
    }
    const target = BOUNTY_LIST.find((b) => b.id === taskId);
    if (!target) return;
    retryingSubmissionIdRef.current = submissionId;
    setUser((prev) => ({ ...prev, activeTaskId: target.id }));
    showToast(`Sent "${target.title}" back to Rokid Glasses HUD`);
  }

  if (!user.signedIn) {
    return (
      <LoginScreen
        onSignIn={() => {
          setUser((prev) => ({ ...prev, signedIn: true }));
          setActiveTab('bounties');
        }}
      />
    );
  }

  const activeTask =
    user.glassesPaired && user.activeTaskId
      ? BOUNTY_LIST.find((b) => b.id === user.activeTaskId) ?? null
      : null;

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-bar-inner">
          <div className="brand-row">
            <div className="brand-badge">R</div>
            <span className="brand-label">ROKID // BOUNTY</span>
          </div>

          <nav className="center-tabs" aria-label="Main Tabs">
            <button
              type="button"
              id="tab-bounties"
              className={`tab-btn ${activeTab === 'bounties' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('bounties')}
            >
              Bounties
            </button>

            <button
              type="button"
              id="tab-status"
              className={`tab-btn ${activeTab === 'status' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('status')}
            >
              <span>My Status</span>
              {activeTask && <span className="tab-dot" />}
            </button>

            <button
              type="button"
              id="tab-glasses"
              className={`tab-btn ${activeTab === 'glasses' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('glasses')}
            >
              Glasses
            </button>
          </nav>

          <div className="user-right">
            <span>{user.name}</span>
            <button
              type="button"
              id="signout-btn"
              className="signout-link"
              onClick={() => {
                if (checkTimerRef.current !== null) {
                  window.clearTimeout(checkTimerRef.current);
                  checkTimerRef.current = null;
                }
                setIsChecking(false);
                setUser((prev) => ({ ...prev, signedIn: false }));
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="stage-wrap">
        {activeTab === 'bounties' && (
          <BountyListPanel
            bounties={BOUNTY_LIST}
            activeTaskId={activeTask?.id ?? null}
            glassesPaired={user.glassesPaired}
            onConfirmClaim={handleConfirmClaim}
            onGoToStatus={() => setActiveTab('status')}
            onGoToGlasses={() => setActiveTab('glasses')}
          />
        )}

        {activeTab === 'status' && (
          <StatusPanel
            activeTask={activeTask}
            submissions={submissions}
            isChecking={isChecking}
            onUploadClip={handleUploadClip}
            onRetryTask={handleRetryTask}
            onGoToBounties={() => setActiveTab('bounties')}
          />
        )}

        {activeTab === 'glasses' && (
          <GlassesPanel
            user={user}
            onPair={() => {
              setUser((prev) => ({ ...prev, glassesPaired: true }));
              showToast('Rokid Glasses connected');
            }}
            onUnpair={() => {
              retryingSubmissionIdRef.current = null;
              setUser((prev) => ({ ...prev, glassesPaired: false, activeTaskId: null }));
              showToast('Rokid Glasses disconnected');
            }}
          />
        )}
      </main>

      {toast && (
        <div className="toast-bar" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
