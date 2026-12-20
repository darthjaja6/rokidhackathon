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
  PRIOR_WEEK_DAILY_EARNINGS,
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
  availableCashOut: number;
  onCashOut: (amount: number) => void;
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
  availableCashOut,
  onCashOut,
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

  const avgQualityLabel =
    scoredReady.length > 0
      ? `${Math.round(
          scoredReady.reduce((acc, item) => acc + item.score!, 0) / scoredReady.length
        )}%`
      : '—';

  const latestPaidItem = readyItems[0] ?? null;
  const livePillAmount = lastRewardBurst ?? latestPaidItem?.payout ?? null;

  const weekBars = [
    ...PRIOR_WEEK_DAILY_EARNINGS.map((d) => ({ label: d.day, amount: d.amount, isNow: false })),
    { label: 'Now', amount: totalEarned, isNow: true },
  ];
  const weekTotal = weekBars.reduce((sum, bar) => sum + bar.amount, 0);
  const maxBarAmount = Math.max(...weekBars.map((b) => b.amount), 1);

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
    <section className="cs-status-page" aria-label="Earnings and Status">
      {/* Dark gradient wallet hero card */}
      <div className="cs-wallet-card">
        <div className="cs-wallet-top">
          <span className="cs-wallet-label">Total Earned</span>
          {livePillAmount !== null && (
            <span className="cs-wallet-live-pill">
              <i className="cs-live-dot" />
              <span>+${livePillAmount.toFixed(2)} live</span>
            </span>
          )}
        </div>

        <div className="cs-wallet-amount-row">
          <b className="cs-wallet-amount">${animatedEarned.toFixed(2)}</b>
          {lastRewardBurst !== null && (
            <span key={lastRewardBurst + totalEarned} className="cs-reward-pop">
              +${lastRewardBurst.toFixed(2)}
            </span>
          )}
        </div>

        <div className="cs-wallet-foot">
          <span className="cs-wallet-sub">
            {availableCashOut <= 0 && totalEarned > 0
              ? 'Sent to your bank card'
              : 'Ready to cash out'}
          </span>
          <button
            type="button"
            id="cash-out-btn"
            className="cs-cashout-btn"
            disabled={availableCashOut <= 0}
            onClick={() => onCashOut(availableCashOut)}
          >
            {availableCashOut <= 0 && totalEarned > 0 ? (
              <>
                <Check size={14} />
                <span>Cashed Out</span>
              </>
            ) : (
              <>
                <span>Cash Out</span>
                <ArrowRight size={14} />
              </>
            )}
          </button>
        </div>
      </div>

      {/* 2-up rounded KPI stat cards */}
      <div className="cs-stat-grid">
        <div className="cs-stat-card">
          <span className="cs-stat-label">Paid Clips</span>
          <b className="cs-stat-val">{readyItems.length}</b>
        </div>
        <div className="cs-stat-card">
          <span className="cs-stat-label">Avg Quality</span>
          <b className="cs-stat-val">{avgQualityLabel}</b>
        </div>
      </div>

      {/* Weekly earnings bar card */}
      <div className="cs-week-card">
        <div className="cs-week-head">
          <span className="cs-week-title">This Week</span>
          <b className="cs-week-total">${weekTotal.toFixed(2)}</b>
        </div>

        <div className="cs-week-bars" role="img" aria-label={`Weekly earnings total $${weekTotal.toFixed(2)}`}>
          {weekBars.map((bar, idx) => {
            const heightPct = Math.max(18, Math.round((bar.amount / maxBarAmount) * 100));
            return (
              <div key={`${bar.label}-${idx}`} className="cs-week-col">
                <div className="cs-week-bar-track">
                  <div
                    className={`cs-week-bar-fill ${bar.isNow ? 'is-now' : ''}`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span className={`cs-week-day ${bar.isNow ? 'is-now' : ''}`}>{bar.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Latest verified payout banner */}
      {latestPaidItem && (
        <div className="cs-verified-banner" role="status">
          <span className="cs-verified-left">
            <Check size={15} className="cs-verified-check" />
            <span>Latest clip verified</span>
          </span>
          <b className="cs-verified-amt">+${latestPaidItem.payout.toFixed(2)}</b>
        </div>
      )}

      {/* Active task on glasses / live checking card */}
      {(activeTask || verifyStage !== 'idle') && (
        <div className="cs-active-card">
          {activeTask && (
            <>
              <div className="cs-active-head">
                <img src={activeTask.thumbnail} alt={activeTask.title} className="cs-active-thumb" />
                <div className="cs-active-copy">
                  <span className="cs-active-eyebrow">
                    {bridgeOnline
                      ? isRecordingActive
                        ? `Recording · ${formatRecClock(glassesRecording!.elapsedSec)}`
                        : retryingSubmissionId
                          ? `Redo on ${glassesDevice} · ${formatStepRangeLabel(targetStepIndices)}`
                          : `Ready on ${glassesDevice}`
                      : retryingSubmissionId
                        ? `Redo on glasses · ${formatStepRangeLabel(targetStepIndices)}`
                        : 'Active on Rokid Glasses'}
                  </span>
                  <h2 className="cs-active-title">{activeTask.title}</h2>
                </div>
                <b className="cs-active-pay">${lockedTaskPayout!.toFixed(2)}</b>
              </div>

              <div className="cs-active-steps">
                {activeTask.hudSteps.map((raw, idx) => {
                  const { num, text } = splitHudStep(raw);
                  const isTargeted = targetStepIndices.includes(idx);
                  return (
                    <div
                      key={raw}
                      className={`cs-active-step ${isTargeted ? 'is-target' : 'is-kept'}`}
                    >
                      <span className="cs-step-num">
                        {isTargeted ? Number(num) : <Check size={12} />}
                      </span>
                      <span>{text}</span>
                    </div>
                  );
                })}
              </div>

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
                <div className="cs-active-actions">
                  <span className="cs-pill-money">
                    <Glasses size={14} />
                    <span>
                      {isRecordingActive
                        ? `Recording ${formatRecClock(glassesRecording!.elapsedSec)} · tap glasses to stop`
                        : 'Tap glasses touchpad to record'}
                    </span>
                  </span>
                  <button
                    type="button"
                    id="upload-video-file-btn"
                    className="cs-btn-secondary cs-btn-sm"
                    disabled={isBusy || isRecordingActive}
                    onClick={() => videoInputRef.current?.click()}
                  >
                    <FileVideo size={14} />
                    <span>Upload video</span>
                  </button>
                </div>
              ) : (
                <details className="cs-sim-details">
                  <summary id="toggle-demo-sim-summary" className="cs-sim-summary">
                    Test upload (demo)
                  </summary>
                  <div className="cs-active-actions">
                    <button
                      type="button"
                      id="upload-recording-btn"
                      className="cs-btn-primary cs-btn-sm"
                      disabled={isBusy}
                      onClick={() => onUploadClip(true)}
                    >
                      <UploadCloud size={15} />
                      <span>{isPartialRework ? 'Pass redo clip' : 'Pass demo clip'}</span>
                    </button>

                    <button
                      type="button"
                      id="simulate-reject-btn"
                      className="cs-btn-secondary cs-btn-sm"
                      disabled={isBusy}
                      onClick={() => onUploadClip(false)}
                    >
                      <span>Test redo clip</span>
                    </button>

                    <button
                      type="button"
                      id="upload-video-file-btn"
                      className="cs-btn-secondary cs-btn-sm"
                      disabled={isBusy}
                      onClick={() => videoInputRef.current?.click()}
                    >
                      <FileVideo size={14} />
                      <span>Upload MP4</span>
                    </button>
                  </div>
                </details>
              )}
            </>
          )}

          {verifyStage !== 'idle' && (
            <div className="cs-verify-steps" role="status" aria-live="polite">
              <span className={`cs-verify-pill ${verifyStage === 'framing' ? 'is-on' : 'is-done'}`}>
                1. Camera view
              </span>
              <span
                className={`cs-verify-pill ${
                  verifyStage === 'steps'
                    ? 'is-on'
                    : verifyStage === 'done_pass'
                      ? 'is-done'
                      : verifyStage === 'done_rework'
                        ? 'is-warn'
                        : ''
                }`}
              >
                2. Steps check
              </span>
              <span className={`cs-verify-pill ${verifyStage === 'done_pass' ? 'is-done' : ''}`}>
                3. Paid!
              </span>
            </div>
          )}
        </div>
      )}

      {/* Recent clips payout list */}
      <div className="cs-clips-card">
        <div className="cs-clips-head">
          <h2 className="cs-clips-title">Recent Clips</h2>
          {!activeTask && (
            <button
              type="button"
              id="status-pick-bounty-btn"
              className="cs-link-btn"
              onClick={onGoToBounties}
            >
              <span>Find tasks</span>
              <ArrowRight size={14} />
            </button>
          )}
        </div>

        <div className="cs-clips-list">
          {submissions.map((sub) => {
            const isChecking = sub.dataStatus === 'CHECKING';
            const isReady = sub.dataStatus === 'READY';
            const isRetryingThis = retryingSubmissionId === sub.id;
            const failedIndices = computeFailedStepIndices(sub.stepChecks);
            const reworkLabel = `Redo ${formatStepRangeLabel(failedIndices)}`;

            return (
              <article key={sub.id} id={`data-row-${sub.id}`} className="cs-clip-row">
                <div className="cs-clip-thumb-wrap">
                  {sub.videoUrl ? (
                    <video
                      src={sub.videoUrl}
                      muted
                      loop
                      autoPlay
                      playsInline
                      className="cs-clip-thumb"
                    />
                  ) : (
                    <img src={sub.thumbnail} alt={sub.title} className="cs-clip-thumb" />
                  )}
                </div>

                <div className="cs-clip-info">
                  <strong className="cs-clip-title">{sub.title}</strong>
                  <div className="cs-clip-meta">
                    {isChecking ? (
                      <span className="cs-clip-badge is-live">Checking clip…</span>
                    ) : isReady ? (
                      <span className="cs-clip-badge is-paid">
                        {sub.score !== null ? `${sub.score}% · Paid` : 'Paid'}
                      </span>
                    ) : (
                      <span className="cs-clip-badge is-warn">
                        Redo {formatStepRangeLabel(failedIndices)}
                      </span>
                    )}
                    <span className="cs-clip-time">{sub.submittedAt}</span>
                  </div>

                  {!isReady && sub.stepChecks.length > 0 && (
                    <div className="cs-clip-checks">
                      {sub.stepChecks.map((chk) => (
                        <span
                          key={chk.label}
                          className={`cs-check-chip ${chk.passed ? 'is-ok' : 'is-miss'}`}
                        >
                          {chk.passed ? <Check size={11} /> : <X size={11} />}
                          <span>{chk.label.replace(/^\d+\s+/, '')}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  {!isReady && sub.note && <p className="cs-clip-note">{sub.note}</p>}
                </div>

                <div className="cs-clip-right">
                  {isReady ? (
                    <b className="cs-clip-pay is-paid">+${sub.payout.toFixed(2)}</b>
                  ) : isChecking ? (
                    <span className="cs-clip-pay">${sub.lockedPayout.toFixed(2)}</span>
                  ) : isRetryingThis ? (
                    <span className="cs-clip-badge is-live">On glasses</span>
                  ) : (
                    <button
                      type="button"
                      id={`rework-task-btn-${sub.id}`}
                      className="cs-btn-primary cs-btn-sm"
                      disabled={isBusy}
                      onClick={() => onReworkTask(sub.id, sub.taskId)}
                    >
                      <RotateCcw size={13} />
                      <span>
                        {reworkLabel} · ${sub.lockedPayout.toFixed(2)}
                      </span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
