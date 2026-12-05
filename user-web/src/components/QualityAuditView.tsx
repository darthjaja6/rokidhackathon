import { AlertTriangle, ArrowLeft, CheckCircle2, Cpu, RotateCcw, UploadCloud } from 'lucide-react';
import type { BountyTask, ClipSubmission } from '../types';

export interface ActiveAuditProgress {
  taskTitle: string;
  stepCount: number;
  stage: 'opencv' | 'vlm' | 'passed' | 'rejected_opencv';
}

interface QualityAuditViewProps {
  submissions: ClipSubmission[];
  activeHudTask: BountyTask | null;
  auditProgress: ActiveAuditProgress | null;
  onRunAuditSimulation: (task: BountyTask, pass: boolean) => void;
  onRetryRejectedTask: (taskId: string) => void;
  onGoToBoard: () => void;
}

export function QualityAuditView({
  submissions,
  activeHudTask,
  auditProgress,
  onRunAuditSimulation,
  onRetryRejectedTask,
  onGoToBoard,
}: QualityAuditViewProps) {
  const stage1Class = !auditProgress
    ? ''
    : auditProgress.stage === 'opencv'
      ? 'is-running'
      : auditProgress.stage === 'rejected_opencv'
        ? 'is-failed'
        : 'is-done';

  const stage2Class = !auditProgress
    ? ''
    : auditProgress.stage === 'vlm'
      ? 'is-running'
      : auditProgress.stage === 'passed'
        ? 'is-done'
        : auditProgress.stage === 'rejected_opencv'
          ? 'is-skipped'
          : '';

  const stage3Class = !auditProgress
    ? ''
    : auditProgress.stage === 'passed'
      ? 'is-done'
      : auditProgress.stage === 'rejected_opencv'
        ? 'is-skipped'
        : '';

  return (
    <section aria-labelledby="audit-page-heading">
      <div className="hero-banner">
        <div>
          <div className="hero-kicker">SUBSYSTEM 02 // OPENCV + VLM GATEKEEPER</div>
          <h1 id="audit-page-heading" className="hero-title">
            Video Quality Check &amp; Audit Log
          </h1>
          <p className="hero-subtitle">
            Uploaded clips pass physical motion-blur and hand-in-FOV screening before VLM keyframe
            verification, gating payouts and downstream GPU 3D post-processing.
          </p>
        </div>
      </div>

      <div className="audit-simulator-bar">
        {activeHudTask ? (
          <>
            <div>
              <div className="dossier-serial">GLASSES WI-FI UPLOAD SIMULATOR // ACTIVE HUD TASK</div>
              <div
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 21,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  marginTop: 2,
                }}
              >
                {activeHudTask.title} ({activeHudTask.code})
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                Simulate an upload from your paired Rokid Glasses to inspect the two-stage quality
                gate.
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                id="sim-clean-upload-btn"
                className="cp-btn-primary"
                style={{ width: 'auto' }}
                disabled={auditProgress !== null}
                onClick={() => onRunAuditSimulation(activeHudTask, true)}
              >
                <UploadCloud size={17} />
                UPLOAD CLEAN CLIP (PASS)
              </button>

              <button
                type="button"
                id="sim-blurry-upload-btn"
                className="cp-btn-ghost"
                disabled={auditProgress !== null}
                onClick={() => onRunAuditSimulation(activeHudTask, false)}
              >
                <AlertTriangle size={15} color="var(--cp-crimson)" />
                SIMULATE OUT-OF-FOV CLIP (FAIL)
              </button>
            </div>
          </>
        ) : (
          <>
            <div>
              <div className="dossier-serial">GLASSES WI-FI UPLOAD SIMULATOR // IDLE</div>
              <div
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 20,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  marginTop: 2,
                }}
              >
                No Active Contract Deployed on Rokid Glasses
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                Sign in, pair your glasses, and deploy a contract from the Bounty Board before
                uploading a recording.
              </div>
            </div>

            <button
              type="button"
              id="audit-goto-board-btn"
              className="cp-btn-primary"
              style={{ width: 'auto' }}
              onClick={onGoToBoard}
            >
              <ArrowLeft size={17} />
              SELECT CONTRACT ON BOUNTY BOARD
            </button>
          </>
        )}
      </div>

      {auditProgress && (
        <div className="audit-live-pipeline" role="status" aria-live="polite">
          <div className={`pipeline-stage-box ${stage1Class}`}>
            <div className="dossier-serial">STAGE 01 // PHYSICAL SCREENING</div>
            <div
              style={{
                fontFamily: 'var(--font-display)',
                fontWeight: 700,
                fontSize: 18,
                marginTop: 4,
              }}
            >
              OpenCV Sharpness &amp; Hand-in-FOV
            </div>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 11.5,
                color: 'var(--text-secondary)',
                marginTop: 4,
              }}
            >
              {auditProgress.stage === 'opencv'
                ? 'Scanning Laplacian sharpness & 200Hz IMU sync...'
                : auditProgress.stage === 'rejected_opencv'
                  ? 'Rejected: motion blur & low hand-in-frame coverage.'
                  : 'Passed physical sharpness & hand coverage check.'}
            </div>
          </div>

          <div className={`pipeline-stage-box ${stage2Class}`}>
            <div className="dossier-serial">STAGE 02 // SEMANTIC KEYFRAMES</div>
            <div
              style={{
                fontFamily: 'var(--font-display)',
                fontWeight: 700,
                fontSize: 18,
                marginTop: 4,
              }}
            >
              VLM Step Completion Check
            </div>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 11.5,
                color: 'var(--text-secondary)',
                marginTop: 4,
              }}
            >
              {auditProgress.stage === 'vlm'
                ? `Verifying ${auditProgress.stepCount}/${auditProgress.stepCount} HUD steps on sampled keyframes...`
                : auditProgress.stage === 'passed'
                  ? `Verified ${auditProgress.stepCount}/${auditProgress.stepCount} task steps completed.`
                  : auditProgress.stage === 'rejected_opencv'
                    ? 'Skipped — gated by Stage 01 physical failure.'
                    : 'Waiting for Stage 01...'}
            </div>
          </div>

          <div className={`pipeline-stage-box ${stage3Class}`}>
            <div className="dossier-serial">STAGE 03 // SETTLEMENT &amp; DISPATCH</div>
            <div
              style={{
                fontFamily: 'var(--font-display)',
                fontWeight: 700,
                fontSize: 18,
                marginTop: 4,
              }}
            >
              Payout &amp; Post-Processing Gate
            </div>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 11.5,
                color: 'var(--text-secondary)',
                marginTop: 4,
              }}
            >
              {auditProgress.stage === 'passed'
                ? 'Approved -> Credited wallet & queued GPU 3D pipeline!'
                : auditProgress.stage === 'rejected_opencv'
                  ? 'Skipped -> Post-processing gated to save GPU compute.'
                  : 'Awaiting verdict...'}
            </div>
          </div>
        </div>
      )}

      <div className="submission-list">
        {submissions.map((sub) => {
          const passed = sub.status === 'PASSED';
          return (
            <article key={sub.id} id={`submission-row-${sub.id}`} className="submission-card">
              <img src={sub.thumbnail} alt={sub.taskTitle} className="submission-thumb" />

              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span className="dossier-serial">{sub.taskCode}</span>
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 11.5,
                      color: 'var(--text-muted)',
                    }}
                  >
                    {sub.recordedAt} · {sub.durationSec}s
                  </span>
                </div>

                <h2
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: 22,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    marginTop: 3,
                  }}
                >
                  {sub.taskTitle}
                </h2>

                <div className="metrics-strip">
                  <span className="metric-pill">
                    SHARPNESS: <strong>{sub.sharpnessScore}/100</strong>
                  </span>
                  <span className="metric-pill">
                    HAND-IN-FOV:{' '}
                    <strong
                      style={{
                        color: passed ? 'var(--rokid-green)' : 'var(--cp-crimson)',
                      }}
                    >
                      {sub.handCoveragePct}%
                    </strong>
                  </span>
                  <span className="metric-pill">
                    VLM STEPS:{' '}
                    <strong>
                      {sub.vlmStepsVerified === null
                        ? 'SKIPPED'
                        : `${sub.vlmStepsVerified}/${sub.totalSteps}`}
                    </strong>
                  </span>
                  <span className="metric-pill">
                    IMU SYNC: <strong>{sub.imuHz}Hz</strong>
                  </span>
                </div>

                {passed ? (
                  <div
                    style={{
                      marginTop: 10,
                      fontFamily: 'var(--font-mono)',
                      fontSize: 11.5,
                      color: 'var(--cp-cyan)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <Cpu size={13} />
                    Dispatched to GPU Post-Processing (3D Hand Extraction &amp; LeRobot Packaging)
                  </div>
                ) : (
                  <div className="reject-banner">
                    <strong>QUALITY GATE REJECTED:</strong> {sub.failureReason}
                  </div>
                )}
              </div>

              <div className="grade-box">
                <div className={`grade-stamp ${passed ? 'is-pass' : 'is-fail'}`}>
                  {passed ? (
                    <>
                      <CheckCircle2
                        size={18}
                        style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }}
                      />
                      {sub.grade}
                    </>
                  ) : (
                    sub.grade
                  )}
                </div>

                {passed ? (
                  <div style={{ marginTop: 6 }}>
                    <div
                      style={{
                        fontFamily: 'var(--font-display)',
                        fontWeight: 700,
                        fontSize: 22,
                        color: 'var(--cp-yellow)',
                      }}
                    >
                      +${sub.payoutEarned.toFixed(2)}
                    </div>
                    <div
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 11,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      +{sub.xpEarned} XP
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    id={`retry-rejected-btn-${sub.id}`}
                    className="cp-btn-ghost"
                    style={{ marginTop: 10 }}
                    onClick={() => onRetryRejectedTask(sub.taskId)}
                  >
                    <RotateCcw size={14} />
                    RE-DEPLOY TO HUD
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
