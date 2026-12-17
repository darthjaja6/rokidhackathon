import { useRef } from 'react';
import { ArrowRight, Check, FileVideo, Glasses, RotateCcw, X } from 'lucide-react';
import type { GlassesRecordingState } from '../api/liveBridge';
import { splitHudStep } from '../data/mockData';
import type { BountyTask, TaskSubmission } from '../types';
import { useAnimatedNumber } from '../utils/useAnimatedNumber';

export type VerificationStage = 'idle' | 'framing' | 'steps' | 'done_pass' | 'done_rework';

interface StatusPanelProps {
  activeTask: BountyTask | null;
  glassesDevice: string;
  glassesRecording: GlassesRecordingState | null;
  retryingSubmissionId: string | null;
  submissions: TaskSubmission[];
  verifyStage: VerificationStage;
  lastRewardBurst: number | null;
  onUploadVideoFile: (file: File) => void;
  onReworkTask: (submissionId: string, taskId: string) => void;
  onGoToBounties: () => void;
}

function formatRecClock(sec: number): string {
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function StatusPanel({
  activeTask,
  glassesDevice,
  glassesRecording,
  retryingSubmissionId,
  submissions,
  verifyStage,
  lastRewardBurst,
  onUploadVideoFile,
  onReworkTask,
  onGoToBounties,
}: StatusPanelProps) {
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const readyItems = submissions.filter((s) => s.dataStatus === 'READY');
  const scoredReady = readyItems.filter((s) => s.score !== null);
  const totalEarned = readyItems.reduce((sum, item) => sum + item.payout, 0);
  const animatedEarned = useAnimatedNumber(totalEarned);

  const avgScore =
    scoredReady.length > 0
      ? Math.round(
          scoredReady.reduce((acc, item) => acc + (item.score ?? 0), 0) / scoredReady.length
        )
      : 96;

  const isBusy = verifyStage === 'framing' || verifyStage === 'steps';
  const isRecordingActive =
    Boolean(activeTask) &&
    glassesRecording !== null &&
    glassesRecording.taskId === activeTask?.id;

  return (
    <section className="app-panel-wrap" aria-label="My Status">
      {(activeTask || verifyStage !== 'idle') && (
        <div className="nd-cockpit">
          {activeTask && (
            <div className="nd-cockpit-main">
              <div className="nd-cockpit-info">
                <div className="eyebrow-row">
                  <i className="mark-sq" />
                  <span className="mono-label">
                    {isRecordingActive
                      ? `● RECORDING ON ${glassesDevice} · ${formatRecClock(
                          glassesRecording!.elapsedSec
                        )}`
                      : retryingSubmissionId
                        ? `REWORK GUIDANCE LIVE ON ${glassesDevice}`
                        : `ACTIVE GUIDANCE LIVE ON ${glassesDevice}`}
                  </span>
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
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v"
                  className="sr-only-input"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    e.target.value = '';
                    onUploadVideoFile(file);
                  }}
                />

                <span className="nd-status-badge is-live">
                  {isRecordingActive ? (
                    <>
                      <i className="mark-sq sm" />
                      <span>
                        REC {formatRecClock(glassesRecording!.elapsedSec)} · TAP TOUCHPAD TO STOP
                      </span>
                    </>
                  ) : (
                    <>
                      <Glasses size={14} />
                      <span>TAP GLASSES TOUCHPAD TO RECORD</span>
                    </>
                  )}
                </span>

                <button
                  type="button"
                  id="upload-video-file-btn"
                  className="btn-outline-sharp sm"
                  disabled={isBusy || isRecordingActive}
                  onClick={() => videoInputRef.current?.click()}
                >
                  <FileVideo size={14} />
                  <span>UPLOAD VIDEO FILE</span>
                </button>
              </div>
            </div>
          )}

          {verifyStage !== 'idle' && (
            <div className="nd-gate-bar" role="status" aria-live="polite">
              <div
                className={`nd-gate-step ${verifyStage === 'framing' ? 'is-active' : 'is-done'}`}
              >
                {verifyStage === 'framing' && <i className="mark-sq sm" />}
                <span>01 · HANDS &amp; SETUP FRAME</span>
              </div>
              <div
                className={`nd-gate-step ${
                  verifyStage === 'steps'
                    ? 'is-active'
                    : verifyStage === 'done_pass'
                      ? 'is-done'
                      : verifyStage === 'done_rework'
                        ? 'is-fail'
                        : ''
                }`}
              >
                {verifyStage === 'steps' && <i className="mark-sq sm" />}
                <span>02 · TASK STEP EVALUATION</span>
              </div>
              <div className={`nd-gate-step ${verifyStage === 'done_pass' ? 'is-done' : ''}`}>
                <span>03 · SCORE &amp; SETTLEMENT</span>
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
          <span className="mono-label soft">VERIFIED CLIPS</span>
          <b className="nd-kpi-val">{readyItems.length}</b>
        </div>

        <div className="nd-kpi-card">
          <span className="mono-label soft">AVG QUALITY SCORE</span>
          <b className="nd-kpi-val">{avgScore}/100</b>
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
                {sub.videoUrl ? (
                  <video src={sub.videoUrl} muted loop autoPlay playsInline />
                ) : (
                  <img src={sub.thumbnail} alt={sub.title} />
                )}
              </div>

              <div className="nd-info">
                <div className="nd-meta-line">
                  <span className="mono-label soft">
                    {sub.stationLabel} · {sub.submittedAt}
                  </span>
                </div>

                <h2 className="nd-row-title">{sub.title}</h2>

                {sub.stepChecks.length > 0 && (
                  <div className="nd-step-eval-row">
                    {sub.stepChecks.map((chk) => (
                      <span
                        key={chk.label}
                        className={`nd-eval-chip ${chk.passed ? 'is-ok' : 'is-miss'}`}
                      >
                        {chk.passed ? <Check size={11} /> : <X size={11} />}
                        <span>{chk.label}</span>
                      </span>
                    ))}
                  </div>
                )}

                {sub.note && <div className="nd-sub-note">{sub.note}</div>}
              </div>

              <div>
                {isChecking ? (
                  <span className="nd-status-badge is-live">
                    <i className="mark-sq sm" />
                    {verifyStage === 'steps' ? 'EVALUATING STEPS' : 'CHECKING FRAME'}
                  </span>
                ) : isReady ? (
                  <span className="nd-status-badge is-ready">
                    {sub.score !== null ? `${sub.score}/100 · ` : ''}PAID
                  </span>
                ) : (
                  <span className="nd-status-badge">
                    {sub.score !== null ? `${sub.score}/100 · ` : ''}NEEDS REWORK
                  </span>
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
                    id={`rework-task-btn-${sub.id}`}
                    className="btn-outline-sharp sm"
                    disabled={isBusy}
                    onClick={() => onReworkTask(sub.id, sub.taskId)}
                  >
                    <RotateCcw size={13} />
                    <span>REWORK</span>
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
