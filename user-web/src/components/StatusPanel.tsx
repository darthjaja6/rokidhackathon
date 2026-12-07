import { ArrowRight, RotateCcw, UploadCloud } from 'lucide-react';
import { splitHudStep } from '../data/mockData';
import type { BountyTask, TaskSubmission } from '../types';
import { useAnimatedNumber } from '../utils/useAnimatedNumber';

export type VerificationStage = 'idle' | 'opencv' | 'vlm' | 'done_pass' | 'done_fail';

interface StatusPanelProps {
  activeTask: BountyTask | null;
  retryingSubmissionId: string | null;
  submissions: TaskSubmission[];
  verifyStage: VerificationStage;
  lastRewardBurst: number | null;
  onUploadClip: (pass: boolean) => void;
  onRetryTask: (submissionId: string, taskId: string) => void;
  onGoToBounties: () => void;
}

export function StatusPanel({
  activeTask,
  retryingSubmissionId,
  submissions,
  verifyStage,
  lastRewardBurst,
  onUploadClip,
  onRetryTask,
  onGoToBounties,
}: StatusPanelProps) {
  const readyItems = submissions.filter((s) => s.dataStatus === 'READY');
  const finishedItems = submissions.filter((s) => s.dataStatus !== 'CHECKING');
  const totalEarned = readyItems.reduce((sum, item) => sum + item.payout, 0);
  const animatedEarned = useAnimatedNumber(totalEarned);

  const passRate =
    finishedItems.length > 0
      ? Math.round((readyItems.length / finishedItems.length) * 100)
      : 100;

  const isBusy = verifyStage === 'opencv' || verifyStage === 'vlm';

  return (
    <section className="app-panel-wrap" aria-label="My Status">
      {(activeTask || verifyStage !== 'idle') && (
        <div className="nd-cockpit">
          {activeTask && (
            <div className="nd-cockpit-main">
              <div className="nd-cockpit-info">
                <div className="eyebrow-row">
                  <i className="mark-sq" />
                  <span className="mono-label">ACTIVE ON ROKID GLASSES</span>
                </div>
                <h1 className="nd-cockpit-title">
                  {activeTask.title}{' '}
                  <span className="mono-pay-inline">${activeTask.payout.toFixed(2)}</span>
                </h1>
                <div className="nd-cockpit-steps">
                  {activeTask.hudSteps.map((raw) => {
                    const { num, text } = splitHudStep(raw);
                    return (
                      <span key={raw} className="nd-cockpit-step">
                        <b className="nd-idx is-accent">{num}</b> {text}
                      </span>
                    );
                  })}
                </div>
              </div>

              <div className="nd-cockpit-btns">
                <button
                  type="button"
                  id="upload-recording-btn"
                  className="btn-voltage"
                  disabled={isBusy}
                  onClick={() => onUploadClip(true)}
                >
                  <UploadCloud size={16} />
                  <span>UPLOAD &amp; VERIFY</span>
                </button>

                <button
                  type="button"
                  id="simulate-reject-btn"
                  className="btn-outline-sharp sm"
                  disabled={isBusy}
                  onClick={() => onUploadClip(false)}
                >
                  <span>TEST REJECT</span>
                </button>
              </div>
            </div>
          )}

          {verifyStage !== 'idle' && (
            <div className="nd-gate-bar" role="status" aria-live="polite">
              <div
                className={`nd-gate-step ${
                  verifyStage === 'opencv'
                    ? 'is-active'
                    : verifyStage === 'done_fail'
                      ? 'is-fail'
                      : 'is-done'
                }`}
              >
                {verifyStage === 'opencv' && <i className="mark-sq sm" />}
                <span>01 · FRAMING CHECK</span>
              </div>
              <div
                className={`nd-gate-step ${
                  verifyStage === 'vlm'
                    ? 'is-active'
                    : verifyStage === 'done_pass'
                      ? 'is-done'
                      : ''
                }`}
              >
                {verifyStage === 'vlm' && <i className="mark-sq sm" />}
                <span>02 · ACTION CHECK</span>
              </div>
              <div className={`nd-gate-step ${verifyStage === 'done_pass' ? 'is-done' : ''}`}>
                <span>03 · PAID</span>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="nd-kpi-grid">
        <div className="nd-kpi-card">
          <span className="mono-label soft">TOTAL EARNED</span>
          <b className="nd-kpi-val">${animatedEarned.toFixed(2)}</b>
          {lastRewardBurst !== null && (
            <span key={lastRewardBurst + totalEarned} className="nd-reward-pop">
              +${lastRewardBurst.toFixed(2)}
            </span>
          )}
        </div>

        <div className="nd-kpi-card">
          <span className="mono-label soft">COMPLETED TASKS</span>
          <b className="nd-kpi-val">{readyItems.length}</b>
        </div>

        <div className="nd-kpi-card">
          <span className="mono-label soft">PASS RATE</span>
          <b className="nd-kpi-val">{passRate}%</b>
        </div>
      </div>

      {!activeTask && verifyStage === 'idle' && (
        <div className="nd-idle-prompt">
          <span className="mono-label soft">NO ACTIVE TASK ON GLASSES</span>
          <button
            type="button"
            id="status-pick-bounty-btn"
            className="btn-outline-sharp sm"
            onClick={onGoToBounties}
          >
            <span>EXPLORE 3D SCENES</span>
            <ArrowRight size={14} />
          </button>
        </div>
      )}

      <div className="nd-sub-list">
        {submissions.map((sub) => {
          const isChecking = sub.dataStatus === 'CHECKING';
          const isReady = sub.dataStatus === 'READY';
          const isRetryingThis = retryingSubmissionId === sub.id;

          return (
            <article key={sub.id} id={`data-row-${sub.id}`} className="nd-sub-row">
              <div className={`nd-thumb sm ${isChecking ? 'has-ticks' : ''}`}>
                <img src={sub.thumbnail} alt={sub.title} />
              </div>

              <div className="nd-info">
                <div className="nd-meta-line">
                  <span className="mono-label soft">
                    {sub.stationLabel} · {sub.submittedAt}
                  </span>
                </div>
                <h2 className="nd-row-title">{sub.title}</h2>
                {sub.note && <div className="nd-sub-note">{sub.note}</div>}
              </div>

              <div>
                {isChecking ? (
                  <span className="nd-status-badge is-live">
                    <i className="mark-sq sm" />
                    {verifyStage === 'vlm' ? 'CHECKING STEPS' : 'CHECKING FRAME'}
                  </span>
                ) : isReady ? (
                  <span className="nd-status-badge is-ready">PAID</span>
                ) : (
                  <span className="nd-status-badge">NEEDS RETRY</span>
                )}
              </div>

              <div className="nd-sub-amt">
                {isReady ? (
                  <b>+${sub.payout.toFixed(2)}</b>
                ) : isChecking ? (
                  <span className="mono-label soft">${sub.payout.toFixed(2)}</span>
                ) : isRetryingThis ? (
                  <span className="mono-label">ON GLASSES</span>
                ) : (
                  <button
                    type="button"
                    id={`retry-task-btn-${sub.id}`}
                    className="btn-outline-sharp sm"
                    disabled={isBusy}
                    onClick={() => onRetryTask(sub.id, sub.taskId)}
                  >
                    <RotateCcw size={13} />
                    <span>RETRY</span>
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
