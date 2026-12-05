import { useEffect, useRef, useState } from 'react';
import { BountyBoardView } from './components/BountyBoardView';
import { OperatorAuthModal } from './components/OperatorAuthModal';
import { PayoutsRankView } from './components/PayoutsRankView';
import { QrPairingModal } from './components/QrPairingModal';
import { QualityAuditView, type ActiveAuditProgress } from './components/QualityAuditView';
import { TopTelemetryBar } from './components/TopTelemetryBar';
import {
  getStreakMultiplier,
  INITIAL_BOUNTIES,
  INITIAL_GLASSES,
  INITIAL_OPERATOR,
  INITIAL_SUBMISSIONS,
} from './data/mockData';
import type {
  ActiveTab,
  BountyTask,
  ClipSubmission,
  GlassesSession,
  OperatorProfile,
} from './types';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('board');
  const [operator, setOperator] = useState<OperatorProfile>(INITIAL_OPERATOR);
  const [glasses, setGlasses] = useState<GlassesSession>(INITIAL_GLASSES);
  const [bounties, setBounties] = useState<BountyTask[]>(INITIAL_BOUNTIES);
  const [submissions, setSubmissions] = useState<ClipSubmission[]>(INITIAL_SUBMISSIONS);
  const [selectedTaskId, setSelectedTaskId] = useState<string>(INITIAL_BOUNTIES[0].id);

  const [showPairingModal, setShowPairingModal] = useState<boolean>(false);
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [auditProgress, setAuditProgress] = useState<ActiveAuditProgress | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const auditTimersRef = useRef<number[]>([]);

  function clearAuditTimers() {
    auditTimersRef.current.forEach((id) => window.clearTimeout(id));
    auditTimersRef.current = [];
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      clearAuditTimers();
    };
  }, []);

  function showToast(message: string) {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3600);
  }

  function handleDeployToGlasses(task: BountyTask) {
    if (!operator.signedIn) {
      setShowAuthModal(true);
      return;
    }
    if (!glasses.paired) {
      setShowPairingModal(true);
      return;
    }

    setGlasses((prev) => ({ ...prev, activeTaskId: task.id }));
    setSelectedTaskId(task.id);
    showToast(`HUD SYNCED // "${task.title}" deployed to ${glasses.deviceId}`);
  }

  function handleRunAuditSimulation(task: BountyTask, willPass: boolean) {
    if (auditProgress !== null) return;
    if (!operator.signedIn) {
      setShowAuthModal(true);
      return;
    }
    if (!glasses.paired || glasses.activeTaskId !== task.id) {
      setShowPairingModal(true);
      return;
    }

    clearAuditTimers();
    setActiveTab('audit');
    const stepCount = task.hudSteps.length;
    setAuditProgress({ taskTitle: task.title, stepCount, stage: 'opencv' });

    if (!willPass) {
      // Stage 1 physical screening short-circuits before VLM & GPU post-processing
      const tFail = window.setTimeout(() => {
        setAuditProgress({ taskTitle: task.title, stepCount, stage: 'rejected_opencv' });
        const failedSub: ClipSubmission = {
          id: `sub-${Date.now().toString().slice(-4)}`,
          taskId: task.id,
          taskCode: task.code,
          taskTitle: task.title,
          recordedAt: 'Just now · Wi-Fi Upload',
          durationSec: task.estDurationSec,
          imuHz: glasses.imuHz,
          sharpnessScore: 62,
          handCoveragePct: 58,
          vlmStepsVerified: null,
          totalSteps: stepCount,
          status: 'FAILED',
          grade: 'REJECTED',
          payoutEarned: 0,
          xpEarned: 0,
          failureReason: `Stage 01 Physical Gate: 00:11–00:17 motion blur & hands exited 109° FOV (58% coverage < ${task.minHandCoveragePct}% required). VLM & GPU post-processing skipped.`,
          thumbnail: task.thumbnail,
        };

        setSubmissions((prev) => [failedSub, ...prev]);
        setOperator((prev) => ({ ...prev, streakCount: 0 }));
        showToast('STAGE 01 REJECTED // Low hand-in-FOV coverage; streak reset to 0x.');

        const tClear = window.setTimeout(() => {
          setAuditProgress(null);
        }, 1600);
        auditTimersRef.current.push(tClear);
      }, 650);

      auditTimersRef.current.push(tFail);
      return;
    }

    const tVlm = window.setTimeout(() => {
      setAuditProgress({ taskTitle: task.title, stepCount, stage: 'vlm' });
    }, 650);

    const tPass = window.setTimeout(() => {
      setAuditProgress({ taskTitle: task.title, stepCount, stage: 'passed' });

      const mult = getStreakMultiplier(operator.streakCount);
      const earnedUsd = +(task.basePayout * mult).toFixed(2);
      const earnedXp = task.xpReward;

      const passedSub: ClipSubmission = {
        id: `sub-${Date.now().toString().slice(-4)}`,
        taskId: task.id,
        taskCode: task.code,
        taskTitle: task.title,
        recordedAt: 'Just now · Wi-Fi Upload',
        durationSec: task.estDurationSec,
        imuHz: glasses.imuHz,
        sharpnessScore: 97,
        handCoveragePct: 95,
        vlmStepsVerified: stepCount,
        totalSteps: stepCount,
        status: 'PASSED',
        grade: 'S-RANK',
        payoutEarned: earnedUsd,
        xpEarned: earnedXp,
        thumbnail: task.thumbnail,
      };

      setSubmissions((prev) => [passedSub, ...prev]);
      setGlasses((prev) => ({ ...prev, activeTaskId: null }));

      setOperator((prev) => {
        const totalXp = prev.xp + earnedXp;
        const leveledUp = totalXp >= prev.nextLevelXp;
        return {
          ...prev,
          walletBalance: +(prev.walletBalance + earnedUsd).toFixed(2),
          lifetimeEarned: +(prev.lifetimeEarned + earnedUsd).toFixed(2),
          streakCount: prev.streakCount + 1,
          totalApprovedClips: prev.totalApprovedClips + 1,
          level: leveledUp ? prev.level + 1 : prev.level,
          xp: leveledUp ? totalXp - prev.nextLevelXp : totalXp,
          nextLevelXp: leveledUp ? prev.nextLevelXp + 500 : prev.nextLevelXp,
        };
      });

      setBounties((prev) =>
        prev.map((item) =>
          item.id === task.id
            ? { ...item, episodesCollected: Math.min(item.episodesTarget, item.episodesCollected + 1) }
            : item
        )
      );

      showToast(`S-RANK PASS // +$${earnedUsd.toFixed(2)} & +${earnedXp} XP credited!`);

      const tClear = window.setTimeout(() => {
        setAuditProgress(null);
      }, 1600);
      auditTimersRef.current.push(tClear);
    }, 1350);

    auditTimersRef.current.push(tVlm, tPass);
  }

  function handleRetryRejectedTask(taskId: string) {
    const target = bounties.find((b) => b.id === taskId);
    if (!target) return;
    handleDeployToGlasses(target);
    setActiveTab('board');
  }

  function handleCashOut() {
    if (!operator.signedIn) {
      setShowAuthModal(true);
      return;
    }
    const amount = operator.walletBalance;
    if (amount <= 0) return;
    setOperator((prev) => ({ ...prev, walletBalance: 0 }));
    showToast(`PAYOUT SENT // $${amount.toFixed(2)} transferred to linked account.`);
  }

  const activeHudTask =
    operator.signedIn && glasses.paired && glasses.activeTaskId
      ? bounties.find((b) => b.id === glasses.activeTaskId) ?? null
      : null;

  const openContractCount = bounties.filter((b) => b.episodesCollected < b.episodesTarget).length;

  return (
    <div className="app-shell">
      <TopTelemetryBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        openContractCount={openContractCount}
        submissionCount={submissions.length}
        glasses={glasses}
        operator={operator}
        onOpenPairing={() => setShowPairingModal(true)}
        onOpenAuth={() => setShowAuthModal(true)}
      />

      <main className="main-content">
        <div className="container">
          {activeTab === 'board' && (
            <BountyBoardView
              bounties={bounties}
              submissions={submissions}
              selectedTaskId={selectedTaskId}
              onSelectTask={setSelectedTaskId}
              glasses={glasses}
              operator={operator}
              isAuditing={auditProgress !== null}
              onDeployToGlasses={handleDeployToGlasses}
              onSimulateUpload={(task) => handleRunAuditSimulation(task, true)}
              onOpenPairing={() => setShowPairingModal(true)}
              onOpenAuth={() => setShowAuthModal(true)}
            />
          )}

          {activeTab === 'audit' && (
            <QualityAuditView
              submissions={submissions}
              activeHudTask={activeHudTask}
              auditProgress={auditProgress}
              onRunAuditSimulation={handleRunAuditSimulation}
              onRetryRejectedTask={handleRetryRejectedTask}
              onGoToBoard={() => setActiveTab('board')}
            />
          )}

          {activeTab === 'payouts' && (
            <PayoutsRankView
              operator={operator}
              onCashOut={handleCashOut}
              onOpenAuth={() => setShowAuthModal(true)}
            />
          )}
        </div>
      </main>

      {showPairingModal && operator.signedIn && (
        <QrPairingModal
          glasses={glasses}
          operator={operator}
          onClose={() => setShowPairingModal(false)}
          onCompletePairing={() => {
            setGlasses((prev) => ({ ...prev, paired: true, batteryPct: 96 }));
            setShowPairingModal(false);
            showToast(`ROKID GLASSES LINKED // ${glasses.deviceId} online`);
          }}
          onUnpair={() => {
            setGlasses((prev) => ({ ...prev, paired: false, activeTaskId: null }));
            showToast('OPTICAL LINK TERMINATED // Glasses unpaired');
          }}
          onRotateToken={() => {
            const nextToken = `rkd_pair_${Math.random().toString(16).slice(2, 12)}`;
            setGlasses((prev) => ({ ...prev, pairingToken: nextToken }));
          }}
        />
      )}

      {showAuthModal && (
        <OperatorAuthModal
          operator={operator}
          onClose={() => setShowAuthModal(false)}
          onSignInGoogle={() => {
            setOperator((prev) => ({ ...prev, signedIn: true }));
            setShowAuthModal(false);
            showToast(`SIGNED IN // Welcome back, ${operator.displayName}`);
          }}
          onSignOut={() => {
            setOperator((prev) => ({ ...prev, signedIn: false }));
            setGlasses((prev) => ({ ...prev, paired: false, activeTaskId: null }));
            setShowAuthModal(false);
            showToast('SESSION CLOSED // Signed out');
          }}
        />
      )}

      {toast && (
        <div className="cyber-toast" role="status" aria-live="polite">
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--text-primary)' }}>
            {toast}
          </div>
        </div>
      )}
    </div>
  );
}
