import { ArrowRight, RotateCcw, UploadCloud } from 'lucide-react';
import type { BountyTask, TaskSubmission } from '../types';

interface StatusPanelProps {
  activeTask: BountyTask | null;
  submissions: TaskSubmission[];
  isChecking: boolean;
  onUploadClip: (pass: boolean) => void;
  onRetryTask: (submissionId: string, taskId: string) => void;
  onGoToBounties: () => void;
}

export function StatusPanel({
  activeTask,
  submissions,
  isChecking,
  onUploadClip,
  onRetryTask,
  onGoToBounties,
}: StatusPanelProps) {
  const readyItems = submissions.filter((s) => s.dataStatus === 'READY');
  const checkingCount = submissions.filter((s) => s.dataStatus === 'CHECKING').length;
  const rejectedCount = submissions.filter((s) => s.dataStatus === 'REJECTED').length;
  const totalEarned = readyItems.reduce((sum, item) => sum + item.payout, 0);

  return (
    <section className="single-panel" aria-labelledby="status-heading">
      <div className="panel-header">
        <div>
          <h1 id="status-heading" className="panel-title">
            My Status &amp; Data
          </h1>
          <p className="panel-guide">
            Track your completed tasks, total earnings, and the processing state of each uploaded
            recording.
          </p>
        </div>
      </div>

      <div className="status-metrics">
        <div className="metric-tile">
          <div className="metric-label">Completed Tasks</div>
          <div className="metric-value">{readyItems.length}</div>
        </div>

        <div className="metric-tile">
          <div className="metric-label">Total Earned</div>
          <div className="metric-value" style={{ color: 'var(--cp-yellow)' }}>
            ${totalEarned.toFixed(2)}
          </div>
        </div>

        <div className="metric-tile">
          <div className="metric-label">Data Pipeline</div>
          <div
            className="metric-value"
            style={{
              fontSize: 22,
              marginTop: 11,
              color: checkingCount > 0 ? 'var(--cp-cyan)' : 'var(--cp-green)',
            }}
          >
            {checkingCount > 0
              ? `${checkingCount} Validating...`
              : `${readyItems.length} Ready · ${rejectedCount} Needs Retry`}
          </div>
        </div>
      </div>

      {activeTask ? (
        <div className="active-capture-box">
          <div>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 11,
                color: 'var(--cp-yellow)',
                textTransform: 'uppercase',
              }}
            >
              CURRENTLY ON GLASSES HUD
            </div>
            <div
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: 22,
                fontWeight: 700,
                marginTop: 2,
              }}
            >
              {activeTask.title} — ${activeTask.payout.toFixed(2)}
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Say &quot;Done&quot; on your glasses when finished to upload video &amp; IMU data.
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              id="upload-recording-btn"
              className="btn-yellow"
              disabled={isChecking}
              onClick={() => onUploadClip(true)}
            >
              <UploadCloud size={17} />
              <span>Upload Recording</span>
            </button>

            <button
              type="button"
              id="simulate-reject-btn"
              className="btn-outline"
              disabled={isChecking}
              onClick={() => onUploadClip(false)}
            >
              Simulate Failed Check
            </button>
          </div>
        </div>
      ) : (
        <div className="guide-banner" style={{ marginBottom: 24 }}>
          <span>No active task on your glasses right now. Claim a bounty to start recording.</span>
          <button
            type="button"
            id="status-pick-bounty-btn"
            className="btn-outline"
            onClick={onGoToBounties}
          >
            <span>Browse Bounties</span>
            <ArrowRight size={14} />
          </button>
        </div>
      )}

      <div className="sub-heading">Recording &amp; Data Status</div>

      <div className="data-list">
        {submissions.map((sub) => {
          const badgeLabel =
            sub.dataStatus === 'READY'
              ? 'Dataset Ready'
              : sub.dataStatus === 'CHECKING'
                ? 'Validating Quality...'
                : 'Needs Re-record';

          const badgeClass =
            sub.dataStatus === 'READY'
              ? 'is-ready'
              : sub.dataStatus === 'CHECKING'
                ? 'is-checking'
                : 'is-rejected';

          const isAlreadyOnHud = activeTask?.id === sub.taskId;

          return (
            <article key={sub.id} id={`data-row-${sub.id}`} className="data-row">
              <div>
                <h2 className="data-row-title">{sub.title}</h2>
                <div className="data-row-note">
                  {sub.submittedAt} · {sub.statusDetail}
                </div>
              </div>

              <span className={`state-pill ${badgeClass}`}>{badgeLabel}</span>

              <div className="data-payout">
                {sub.dataStatus === 'READY' ? (
                  <span style={{ color: 'var(--cp-yellow)' }}>+${sub.payout.toFixed(2)}</span>
                ) : sub.dataStatus === 'CHECKING' ? (
                  <span
                    style={{
                      fontSize: 13,
                      fontFamily: 'var(--font-mono)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    Pending
                  </span>
                ) : isAlreadyOnHud ? (
                  <span
                    style={{
                      fontSize: 12,
                      fontFamily: 'var(--font-mono)',
                      color: 'var(--cp-cyan)',
                    }}
                  >
                    On Glasses
                  </span>
                ) : (
                  <button
                    type="button"
                    id={`retry-task-btn-${sub.id}`}
                    className="btn-outline"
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
