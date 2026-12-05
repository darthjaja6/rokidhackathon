import { ArrowRight, CheckCircle2, Loader2, RotateCcw, UploadCloud, XCircle } from 'lucide-react';
import type { BountyTask, TaskSubmission } from '../types';
import { useAnimatedNumber } from '../utils/useAnimatedNumber';

export type VerificationStage = 'idle' | 'opencv' | 'vlm' | 'done_pass' | 'done_fail';

interface StatusPanelProps {
  activeTask: BountyTask | null;
  submissions: TaskSubmission[];
  verifyStage: VerificationStage;
  lastRewardBurst: number | null;
  onUploadClip: (pass: boolean) => void;
  onRetryTask: (submissionId: string, taskId: string) => void;
  onGoToBounties: () => void;
}

export function StatusPanel({
  activeTask,
  submissions,
  verifyStage,
  lastRewardBurst,
  onUploadClip,
  onRetryTask,
  onGoToBounties,
}: StatusPanelProps) {
  const readyItems = submissions.filter((s) => s.dataStatus === 'READY');
  const checkingCount = submissions.filter((s) => s.dataStatus === 'CHECKING').length;
  const rejectedCount = submissions.filter((s) => s.dataStatus === 'REJECTED').length;
  const totalEarned = readyItems.reduce((sum, item) => sum + item.payout, 0);

  const animatedEarned = useAnimatedNumber(totalEarned);
  const completedCount = readyItems.length;
  const tierLevel = Math.floor(completedCount / 3) + 1;
  const nextMilestone = tierLevel * 3;
  const milestonePct = Math.min(100, Math.round(((completedCount % 3 || (completedCount > 0 ? 3 : 0)) / 3) * 100));

  const isBusy = verifyStage === 'opencv' || verifyStage === 'vlm';

  return (
    <section className="board-shell" aria-labelledby="status-heading">
      <div className="board-header">
        <div>
          <div className="board-kicker">CONTRIBUTOR DASHBOARD // LIVE TELEMETRY</div>
          <h1 id="status-heading" className="board-title">
            My Status &amp; Data Pipeline
          </h1>
          <p className="board-sub">
            Monitor your settled earnings, completed quest milestones, and AI verification status.
          </p>
        </div>
      </div>

      <div className="status-hero-grid">
        <div className="stat-card is-gold">
          <div className="stat-kicker">Total Earned (USDC)</div>
          <div className="stat-big" style={{ color: 'var(--cp-yellow)' }}>
            ${animatedEarned.toFixed(2)}
          </div>
          <div className="stat-sub">Instant payout on approval</div>
          {lastRewardBurst !== null && (
            <span key={lastRewardBurst + totalEarned} className="reward-burst">
              +${lastRewardBurst.toFixed(2)}
            </span>
          )}
        </div>

        <div className="stat-card">
          <div className="stat-kicker">Completed Tasks</div>
          <div className="stat-big">{completedCount}</div>
          <div className="stat-sub">
            LV.0{tierLevel} · {completedCount}/{nextMilestone} to next tier
          </div>
          <div className="milestone-bar">
            <div className="milestone-fill" style={{ width: `${milestonePct}%` }} />
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-kicker">Dataset Pipeline</div>
          <div
            className="stat-big"
            style={{
              fontSize: 24,
              marginTop: 14,
              color: checkingCount > 0 ? 'var(--cp-cyan)' : 'var(--cp-green)',
            }}
          >
            {checkingCount > 0 ? `${checkingCount} Validating` : `${completedCount} In Dataset`}
          </div>
          <div className="stat-sub">
            {rejectedCount > 0 ? `${rejectedCount} clip needs re-record` : '100% clean pass rate'}
          </div>
        </div>
      </div>

      {(activeTask || verifyStage !== 'idle') ? (
        <div className="recording-cockpit">
          {activeTask && (
            <div className="cockpit-top">
              <div>
                <div className="board-kicker" style={{ color: 'var(--cp-yellow)' }}>
                  LIVE ON ROKID GLASSES HUD
                </div>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 23, fontWeight: 700 }}>
                  {activeTask.title}{' '}
                  <span style={{ color: 'var(--cp-yellow)' }}>(${activeTask.payout.toFixed(2)})</span>
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                  Say &quot;Done&quot; on glasses when finished to upload MP4 + 200Hz IMU stream.
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  id="upload-recording-btn"
                  className="btn-cyber"
                  disabled={isBusy}
                  onClick={() => onUploadClip(true)}
                >
                  <UploadCloud size={17} />
                  <span>Upload &amp; Verify</span>
                </button>

                <button
                  type="button"
                  id="simulate-reject-btn"
                  className="btn-secondary"
                  disabled={isBusy}
                  onClick={() => onUploadClip(false)}
                >
                  Test Blur Reject
                </button>
              </div>
            </div>
          )}

          {verifyStage !== 'idle' && (
            <div className="pipeline-stepper" role="status" aria-live="polite">
              <div
                className={`pipe-step ${
                  verifyStage === 'opencv'
                    ? 'is-active'
                    : verifyStage === 'done_fail'
                      ? 'is-err'
                      : 'is-done'
                }`}
              >
                01 // OpenCV Blur &amp; Hand FOV
              </div>
              <div
                className={`pipe-step ${
                  verifyStage === 'vlm'
                    ? 'is-active'
                    : verifyStage === 'done_pass'
                      ? 'is-done'
                      : ''
                }`}
              >
                02 // VLM Step Verification
              </div>
              <div className={`pipe-step ${verifyStage === 'done_pass' ? 'is-done' : ''}`}>
                03 // 3D Episode &amp; Payout
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="active-hud-strip" style={{ marginBottom: 24 }}>
          <span style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
            No active quest on your glasses. Claim a bounty to start earning.
          </span>
          <button
            type="button"
            id="status-pick-bounty-btn"
            className="btn-secondary"
            onClick={onGoToBounties}
          >
            <span>Explore Bounties</span>
            <ArrowRight size={14} />
          </button>
        </div>
      )}

      <div className="section-label">Uploaded Recording &amp; Data Status</div>

      <div className="feed-list">
        {submissions.map((sub) => {
          const isAlreadyOnHud = activeTask?.id === sub.taskId;

          return (
            <article key={sub.id} id={`data-row-${sub.id}`} className="feed-row">
              <img src={sub.thumbnail} alt={sub.title} className="feed-thumb" />

              <div>
                <h2 className="feed-title">{sub.title}</h2>
                <div className="feed-detail">
                  {sub.submittedAt} · {sub.statusDetail}
                </div>
              </div>

              {sub.dataStatus === 'READY' ? (
                <span className="status-badge is-ready">
                  <CheckCircle2 size={13} />
                  <span>Dataset Ready</span>
                </span>
              ) : sub.dataStatus === 'CHECKING' ? (
                <span className="status-badge is-checking">
                  <Loader2 size={13} />
                  <span>Validating...</span>
                </span>
              ) : (
                <span className="status-badge is-rejected">
                  <XCircle size={13} />
                  <span>Needs Re-record</span>
                </span>
              )}

              <div className="feed-amount">
                {sub.dataStatus === 'READY' ? (
                  <span style={{ color: 'var(--cp-yellow)' }}>+${sub.payout.toFixed(2)}</span>
                ) : sub.dataStatus === 'CHECKING' ? (
                  <span
                    style={{
                      fontSize: 12,
                      fontFamily: 'var(--font-mono)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    AUDITING
                  </span>
                ) : isAlreadyOnHud ? (
                  <span
                    style={{
                      fontSize: 11.5,
                      fontFamily: 'var(--font-mono)',
                      color: 'var(--cp-cyan)',
                    }}
                  >
                    ON HUD
                  </span>
                ) : (
                  <button
                    type="button"
                    id={`retry-task-btn-${sub.id}`}
                    className="btn-secondary"
                    style={{ padding: '6px 12px', fontSize: 13 }}
                    onClick={() => onRetryTask(sub.id, sub.taskId)}
                  >
                    <RotateCcw size={13} />
                    <span>Retry</span>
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
