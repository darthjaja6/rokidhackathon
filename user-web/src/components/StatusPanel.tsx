import { ArrowRight, RotateCcw, UploadCloud } from 'lucide-react';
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
    <section className="workspace-shell" aria-labelledby="status-heading">
      <div className="blk-header">
        <div>
          <div className="eyebrow-row">
            <i className="mark-sq" />
            <span className="mono-label">CONTRIBUTOR TELEMETRY</span>
          </div>
          <h1 id="status-heading" className="section-heading">
            Completed Tasks &amp; Data Status
          </h1>
        </div>
        <span className="mono-label soft">2-STAGE QC · OPENCV + VLM</span>
      </div>

      <div className="nd-kpi-grid">
        <div className="nd-kpi-card">
          <span className="mono-label soft">TOTAL EARNED</span>
          <b className="nd-kpi-val">${animatedEarned.toFixed(2)}</b>
          <span className="nd-kpi-sub">Instant USDC / Stripe payout</span>
          {lastRewardBurst !== null && (
            <span key={lastRewardBurst + totalEarned} className="nd-reward-pop">
              +${lastRewardBurst.toFixed(2)}
            </span>
          )}
        </div>

        <div className="nd-kpi-card">
          <span className="mono-label soft">VERIFIED CLIPS</span>
          <b className="nd-kpi-val">{readyItems.length}</b>
          <span className="nd-kpi-sub">LeRobot v2 · 3D hand trajectory</span>
        </div>

        <div className="nd-kpi-card">
          <span className="mono-label soft">QC PASS RATE</span>
          <b className="nd-kpi-val">{passRate}%</b>
          <span className="nd-kpi-sub">OpenCV + VLM two-stage gate</span>
        </div>
      </div>

      {activeTask || verifyStage !== 'idle' ? (
        <div className="nd-cockpit">
          {activeTask && (
            <div className="nd-cockpit-main">
              <div>
                <div className="eyebrow-row">
                  <i className="mark-sq" />
                  <span className="mono-label">LIVE ON ROKID GLASSES HUD</span>
                </div>
                <h2 className="nd-cockpit-title">
                  {activeTask.title}{' '}
                  <span className="mono-pay-inline">(${activeTask.payout.toFixed(2)})</span>
                </h2>
                <p className="nd-cockpit-sub">
                  Say &quot;Done&quot; on glasses when finished to upload 109° POV video + 200Hz IMU
                  stream.
                </p>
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
                  className="btn-outline-sharp"
                  disabled={isBusy}
                  onClick={() => onUploadClip(false)}
                >
                  <span>TEST FOV REJECT</span>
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
                <span>GATE 01 // OPENCV 109° FOV &amp; SHUTTER</span>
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
                <span>GATE 02 // VLM 3-STEP KEYFRAME CHECK</span>
              </div>
              <div className={`nd-gate-step ${verifyStage === 'done_pass' ? 'is-done' : ''}`}>
                <span>GATE 03 // LEROBOT EPISODE &amp; PAYOUT</span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="active-glasses-bar">
          <span className="mono-label soft">
            NO ACTIVE QUEST ON GLASSES · SELECT A WORKSTATION IN 3D SCENE TO RECORD
          </span>
          <button
            type="button"
            id="status-pick-bounty-btn"
            className="btn-outline-sharp sm"
            onClick={onGoToBounties}
          >
            <span>OPEN 3D SCENES</span>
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
              <div className={`nd-thumb ${isChecking ? 'has-ticks' : ''}`}>
                <img src={sub.thumbnail} alt={sub.title} loading="lazy" />
              </div>

              <div className="nd-info">
                <div className="nd-meta-line">
                  <span className="mono-label">{sub.stationName}</span>
                  <span className="mono-label soft">{sub.submittedAt}</span>
                </div>
                <h2 className="nd-row-title">{sub.title}</h2>
                <div className="nd-qc-track">{sub.gateSummary}</div>
              </div>

              <div>
                {isChecking ? (
                  <span className="nd-status-badge is-live">
                    <i className="mark-sq sm" />
                    {verifyStage === 'vlm' ? 'VALIDATING · VLM CHECK' : 'SCREENING · 109° FOV'}
                  </span>
                ) : isReady ? (
                  <span className="nd-status-badge is-ready">DATASET READY · PAID</span>
                ) : (
                  <span className="nd-status-badge">NEEDS RE-RECORD</span>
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
