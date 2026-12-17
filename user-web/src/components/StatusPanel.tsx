import { useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  FileVideo,
  Glasses,
  RotateCcw,
  UploadCloud,
  X,
} from 'lucide-react';
import type { GlassesRecordingState } from '../api/liveBridge';
import {
  computeFailedStepIndices,
  formatStepRangeLabel,
  splitHudStep,
} from '../data/mockData';
import type { BountyTask, TaskSubmission } from '../types';
import { probeVideoFile, type ProbedVideoFile } from '../utils/probeVideoFile';
import { useAnimatedNumber } from '../utils/useAnimatedNumber';

export type VerificationStage = 'idle' | 'framing' | 'steps' | 'done_pass' | 'done_rework';

interface StatusPanelProps {
  activeTask: BountyTask | null;
  lockedTaskPayout: number | null;
  targetStepIndices: number[];
  glassesDevice: string;
  glassesRecording: GlassesRecordingState | null;
  bridgeOnline: boolean;
  retryingSubmissionId: string | null;
  submissions: TaskSubmission[];
  verifyStage: VerificationStage;
  lastRewardBurst: number | null;
  onUploadClip: (pass: boolean, customMedia?: ProbedVideoFile) => void;
  onUploadVideoFile: (file: File) => void;
  onUploadError: (message: string) => void;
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
  lockedTaskPayout,
  targetStepIndices,
  glassesDevice,
  glassesRecording,
  bridgeOnline,
  retryingSubmissionId,
  submissions,
  verifyStage,
  lastRewardBurst,
  onUploadClip,
  onUploadVideoFile,
  onUploadError,
  onReworkTask,
  onGoToBounties,
}: StatusPanelProps) {
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const [probingUpload, setProbingUpload] = useState<boolean>(false);

  const readyItems = submissions.filter((s) => s.dataStatus === 'READY');
  const scoredReady = readyItems.filter((s) => s.score !== null);
  const totalEarned = readyItems.reduce((sum, item) => sum + item.payout, 0);
  const animatedEarned = useAnimatedNumber(totalEarned);

  if (activeTask && lockedTaskPayout === null) {
    throw new Error(`Active task "${activeTask.id}" is missing lockedTaskPayout`);
  }

  const avgScoreLabel =
    scoredReady.length > 0
      ? `${Math.round(
          scoredReady.reduce((acc, item) => acc + item.score!, 0) / scoredReady.length
        )}/100`
      : '—';

  const isBusy = probingUpload || verifyStage === 'framing' || verifyStage === 'steps';
  const isPartialRework = Boolean(retryingSubmissionId) && targetStepIndices.length < 3;
  const isRecordingActive =
    bridgeOnline &&
    Boolean(activeTask) &&
    glassesRecording !== null &&
    glassesRecording.taskId === activeTask?.id;

  async function handleFileChange(file: File | undefined) {
    if (!file) return;
    if (bridgeOnline) {
      onUploadVideoFile(file);
      if (videoInputRef.current) videoInputRef.current.value = '';
      return;
    }
    setProbingUpload(true);
    try {
      const probed = await probeVideoFile(file);
      onUploadClip(true, probed);
    } catch (err) {
      onUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setProbingUpload(false);
      if (videoInputRef.current) videoInputRef.current.value = '';
    }
  }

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
                    {bridgeOnline
                      ? isRecordingActive
                        ? `● RECORDING ON ${glassesDevice} · ${formatRecClock(
                            glassesRecording!.elapsedSec
                          )}`
                        : retryingSubmissionId
                          ? `REWORK GUIDANCE LIVE ON ${glassesDevice} · ${formatStepRangeLabel(
                              targetStepIndices
                            )}`
                          : `ACTIVE GUIDANCE LIVE ON ${glassesDevice}`
                      : retryingSubmissionId
                        ? `PARTIAL REWORK ON ROKID GLASSES · ${formatStepRangeLabel(
                            targetStepIndices
                          )}`
                        : 'ACTIVE GUIDANCE ON ROKID GLASSES · 3 SEGMENTED STEPS'}
                  </span>
                </div>
                <h1 className="nd-cockpit-title">
                  {activeTask.title}{' '}
                  <span className="mono-pay-inline">${lockedTaskPayout!.toFixed(2)}</span>
                </h1>
                <div className="nd-cockpit-steps">
                  {activeTask.hudSteps.map((raw, idx) => {
                    const { num, text } = splitHudStep(raw);
                    const isTargeted = targetStepIndices.includes(idx);
                    return (
                      <span
                        key={raw}
                        className={`nd-cockpit-step ${isTargeted ? 'is-target' : 'is-kept'}`}
                      >
                        {isTargeted ? (
                          <b className="nd-idx is-accent">{num}</b>
                        ) : (
                          <span className="nd-step-kept-tag">
                            <Check size={11} />
                            <span>{num} KEPT</span>
                          </span>
                        )}
                        <span>{text}</span>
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
                    void handleFileChange(e.target.files?.[0]);
                  }}
                />

                {bridgeOnline ? (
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
                ) : (
                  <>
                    <button
                      type="button"
                      id="upload-recording-btn"
                      className="btn-voltage"
                      disabled={isBusy}
                      onClick={() => onUploadClip(true)}
                    >
                      <UploadCloud size={16} />
                      <span>
                        {isPartialRework
                          ? 'SUBMIT REWORK (PASS)'
                          : 'SIMULATE GLASSES UPLOAD (PASS)'}
                      </span>
                    </button>

                    <button
                      type="button"
                      id="simulate-reject-btn"
                      className="btn-outline-sharp sm"
                      disabled={isBusy}
                      onClick={() => onUploadClip(false)}
                    >
                      <span>SIMULATE STEP REWORK</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  id="upload-video-file-btn"
                  className="btn-outline-sharp sm"
                  disabled={isBusy || isRecordingActive}
                  onClick={() => videoInputRef.current?.click()}
                >
                  <FileVideo size={14} />
                  <span>{bridgeOnline ? 'UPLOAD VIDEO FILE' : 'UPLOAD MP4'}</span>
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
                <span>01 · IMU &amp; COUNTER FRAMING</span>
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
                <span>02 · VLM SEGMENTED STEP CHECK</span>
              </div>
              <div className={`nd-gate-step ${verifyStage === 'done_pass' ? 'is-done' : ''}`}>
                <span>03 · PAYOUT SETTLEMENT</span>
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
          <span className="mono-label soft">PAID CLIPS</span>
          <b className="nd-kpi-val">{readyItems.length}</b>
        </div>

        <div className="nd-kpi-card">
          <span className="mono-label soft">AVG QUALITY SCORE</span>
          <b className="nd-kpi-val">{avgScoreLabel}</b>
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
            <span>BROWSE TASK FEED</span>
            <ArrowRight size={14} />
          </button>
        </div>
      )}

      <div className="nd-sub-list">
        {submissions.map((sub) => {
          const isChecking = sub.dataStatus === 'CHECKING';
          const isReady = sub.dataStatus === 'READY';
          const isRetryingThis = retryingSubmissionId === sub.id;
          const failedIndices = computeFailedStepIndices(sub.stepChecks);
          const reworkLabel = `REWORK ${formatStepRangeLabel(failedIndices)}`;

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
                  <span className="mono-label soft">${sub.lockedPayout.toFixed(2)}</span>
                ) : isRetryingThis ? (
                  <span className="mono-label">ON GLASSES</span>
                ) : (
                  <div className="nd-rework-col">
                    <span className="mono-label soft">${sub.lockedPayout.toFixed(2)} LOCKED</span>
                    <button
                      type="button"
                      id={`rework-task-btn-${sub.id}`}
                      className="btn-outline-sharp sm"
                      disabled={isBusy}
                      onClick={() => onReworkTask(sub.id, sub.taskId)}
                    >
                      <RotateCcw size={13} />
                      <span>{reworkLabel}</span>
                    </button>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
