import { useState } from 'react';
import { Eye, LogIn, Play, QrCode, Radio, Sparkles, UploadCloud } from 'lucide-react';
import { getStreakMultiplier, padTwo } from '../data/mockData';
import type { BountyTask, ClipSubmission, GlassesSession, OperatorProfile } from '../types';

type FilterMode = 'ALL' | 'URGENT' | 'S' | 'A' | 'B' | 'DEPLOYED';

interface BountyBoardViewProps {
  bounties: BountyTask[];
  submissions: ClipSubmission[];
  selectedTaskId: string;
  onSelectTask: (id: string) => void;
  glasses: GlassesSession;
  operator: OperatorProfile;
  isAuditing: boolean;
  onDeployToGlasses: (task: BountyTask) => void;
  onSimulateUpload: (task: BountyTask) => void;
  onOpenPairing: () => void;
  onOpenAuth: () => void;
}

export function BountyBoardView({
  bounties,
  submissions,
  selectedTaskId,
  onSelectTask,
  glasses,
  operator,
  isAuditing,
  onDeployToGlasses,
  onSimulateUpload,
  onOpenPairing,
  onOpenAuth,
}: BountyBoardViewProps) {
  const [filter, setFilter] = useState<FilterMode>('ALL');
  const [previewStepIdx, setPreviewStepIdx] = useState<number>(0);

  const activeHudTaskId = operator.signedIn && glasses.paired ? glasses.activeTaskId : null;
  const multiplier = operator.signedIn ? getStreakMultiplier(operator.streakCount) : 1.0;

  const passedTaskIds = new Set(
    submissions.filter((s) => s.status === 'PASSED').map((s) => s.taskId)
  );

  const filteredBounties = bounties.filter((item) => {
    if (filter === 'URGENT') return item.urgent;
    if (filter === 'DEPLOYED') return item.id === activeHudTaskId;
    if (filter === 'S' || filter === 'A' || filter === 'B') return item.tier === filter;
    return true;
  });

  const selectedTask = bounties.find((b) => b.id === selectedTaskId) ?? bounties[0];
  const isSelectedOnHud = selectedTask.id === activeHudTaskId;
  const isSelectedCompleted = passedTaskIds.has(selectedTask.id);

  const remainingPoolUsd = bounties.reduce(
    (sum, item) => sum + (item.episodesTarget - item.episodesCollected) * item.basePayout,
    0
  );

  const xpPct = Math.min(100, Math.round((operator.xp / operator.nextLevelXp) * 100));
  const boostedPayout = selectedTask.basePayout * multiplier;
  const activeStep = Math.min(previewStepIdx, selectedTask.hudSteps.length - 1);

  return (
    <section aria-labelledby="board-page-heading">
      <div className="hero-banner">
        <div>
          <div className="hero-kicker">ROKID GLASSES // EGOCENTRIC DATA CONTRACTS</div>
          <h1 id="board-page-heading" className="hero-title">
            Physical AI Bounty Board
          </h1>
          <p className="hero-subtitle">
            Claim household manipulation contracts, beam step-by-step prompts to your 480×640
            waveguide HUD, and earn streak-boosted payouts once AI quality check passes.
          </p>
        </div>

        {operator.signedIn ? (
          <div className="xp-progress-panel">
            <div className="xp-header-row">
              <span style={{ color: 'var(--cp-yellow)', fontWeight: 700 }}>
                LV.{padTwo(operator.level)} // OPERATOR XP
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>
                {operator.xp} / {operator.nextLevelXp} XP
              </span>
            </div>
            <div className="xp-track">
              <div className="xp-fill" style={{ width: `${xpPct}%` }} />
            </div>
          </div>
        ) : (
          <button
            type="button"
            id="hero-signin-prompt-btn"
            className="cp-btn-ghost"
            onClick={onOpenAuth}
          >
            <LogIn size={15} color="var(--cp-yellow)" />
            SIGN IN TO TRACK STREAK &amp; XP
          </button>
        )}
      </div>

      <div className="filter-bar">
        <div className="filter-pills" role="tablist" aria-label="Contract Filters">
          {(
            [
              ['ALL', 'All Contracts'],
              ['URGENT', 'Urgent Priority'],
              ['S', 'Tier-S'],
              ['A', 'Tier-A'],
              ['B', 'Tier-B'],
              ['DEPLOYED', 'On Glasses HUD'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              id={`filter-pill-${key.toLowerCase()}`}
              className={`filter-btn ${filter === key ? 'is-active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="pool-telemetry">
          ACTIVE BOUNTY POOL:{' '}
          <strong>
            $
            {remainingPoolUsd.toLocaleString('en-US', {
              minimumFractionDigits: 0,
              maximumFractionDigits: 0,
            })}
          </strong>{' '}
          AVAILABLE
        </div>
      </div>

      <div className="bounty-workspace">
        {filteredBounties.length === 0 ? (
          <div className="empty-state-box">
            <div
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: 22,
                fontWeight: 700,
                color: 'var(--text-primary)',
                textTransform: 'uppercase',
              }}
            >
              No Contracts Matching Current Filter
            </div>
            <p style={{ marginTop: 6, fontSize: 13.5 }}>
              {filter === 'DEPLOYED'
                ? 'No task is currently active on your Rokid Glasses HUD. Select any contract to deploy it.'
                : 'Switch back to All Contracts to view available manipulation bounties.'}
            </p>
            <button
              type="button"
              id="reset-bounty-filter-btn"
              className="cp-btn-ghost"
              style={{ marginTop: 14 }}
              onClick={() => setFilter('ALL')}
            >
              SHOW ALL CONTRACTS
            </button>
          </div>
        ) : (
          <div className="gig-grid">
            {filteredBounties.map((gig) => {
              const quotaPct = Math.min(
                100,
                Math.round((gig.episodesCollected / gig.episodesTarget) * 100)
              );
              const effectivePay = gig.basePayout * multiplier;
              const isSelected = gig.id === selectedTask.id;
              const isOnHud = gig.id === activeHudTaskId;
              const hasPassed = passedTaskIds.has(gig.id);

              return (
                <article
                  key={gig.id}
                  id={`gig-card-${gig.id}`}
                  className={`gig-card ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => {
                    onSelectTask(gig.id);
                    setPreviewStepIdx(0);
                  }}
                >
                  <div className="gig-thumb-wrap">
                    <img src={gig.thumbnail} alt={gig.title} className="gig-thumb" />
                    <div className="gig-thumb-overlay">
                      <div className="gig-top-badges">
                        <span className={`tier-stamp tier-${gig.tier}`}>TIER {gig.tier}</span>
                        {isOnHud ? (
                          <span className="status-flag is-deployed">ON GLASSES HUD</span>
                        ) : hasPassed ? (
                          <span className="status-flag is-completed">COMPLETED</span>
                        ) : gig.urgent ? (
                          <span className="status-flag is-urgent">URGENT DEMAND</span>
                        ) : null}
                      </div>
                      <div className="gig-code-row">
                        <span>{gig.code}</span>
                        <span>~{gig.estDurationSec}s CLIP</span>
                      </div>
                    </div>
                  </div>

                  <div className="gig-body">
                    <div className="gig-header-line">
                      <h2 className="gig-title">{gig.title}</h2>
                      <div className="gig-payout-box">
                        <div className="gig-payout-amount">${effectivePay.toFixed(2)}</div>
                        <div className="gig-payout-xp">+{gig.xpReward} XP</div>
                      </div>
                    </div>

                    <p className="gig-desc">{gig.description}</p>

                    <div className="quota-block">
                      <div className="quota-labels">
                        <span>EPISODE QUOTA</span>
                        <span>
                          {gig.episodesCollected} / {gig.episodesTarget}
                        </span>
                      </div>
                      <div className="quota-bar">
                        <div className="quota-fill" style={{ width: `${quotaPct}%` }} />
                      </div>
                    </div>

                    <div className="gig-spec-row">
                      <span>{gig.handMode}</span>
                      <span>FOV &ge; {gig.minHandCoveragePct}%</span>
                      <span>IMU 200Hz</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Sticky Right Dossier + Rokid 480x640 Waveguide HUD Simulator */}
        <aside className="dossier-panel" aria-label="Selected Contract Briefing">
          <div className="dossier-top">
            <div>
              <div className="dossier-serial">{selectedTask.code} // CONTRACT BRIEF</div>
              <h2 className="dossier-title">{selectedTask.title}</h2>
              <div className="dossier-buyer">BUYER: {selectedTask.buyerLab}</div>
            </div>
            <span className={`tier-stamp tier-${selectedTask.tier}`}>TIER {selectedTask.tier}</span>
          </div>

          <div className="payout-breakdown">
            <div>
              <div className="payout-cell-label">BASE RATE</div>
              <div className="payout-cell-val">${selectedTask.basePayout.toFixed(2)}</div>
            </div>
            <div>
              <div className="payout-cell-label">STREAK BOOST</div>
              <div className="payout-cell-val" style={{ color: 'var(--cp-cyan)' }}>
                {multiplier.toFixed(2)}x
              </div>
            </div>
            <div>
              <div className="payout-cell-label">YOUR PAYOUT</div>
              <div className="payout-cell-val" style={{ color: 'var(--cp-yellow)' }}>
                ${boostedPayout.toFixed(2)}
              </div>
            </div>
          </div>

          <div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 8,
                fontFamily: 'var(--font-mono)',
                fontSize: 11,
                color: 'var(--text-secondary)',
              }}
            >
              <span>
                <Eye size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                ROKID 480×640 HUD STEP PREVIEW
              </span>
              <span style={{ color: 'var(--rokid-green)' }}>CLICK STEP TO PREVIEW</span>
            </div>

            <div className="rokid-hud-preview">
              <div className="hud-preview-topbar">
                <span className="hud-rec-indicator">
                  <span className="status-dot is-online" />
                  REC · SHUTTER {selectedTask.maxShutter}
                </span>
                <span>
                  STEP {activeStep + 1}/{selectedTask.hudSteps.length} · IMU 200Hz
                </span>
              </div>

              <div className="hud-step-list">
                {selectedTask.hudSteps.map((stepText, idx) => (
                  <button
                    key={stepText}
                    type="button"
                    id={`hud-step-preview-${idx}`}
                    className={`hud-step-item ${idx === activeStep ? 'is-active' : ''}`}
                    onClick={() => setPreviewStepIdx(idx)}
                  >
                    <span className="hud-step-index">{padTwo(idx + 1)}</span>
                    <span>{stepText}</span>
                  </button>
                ))}
              </div>

              <div className="hud-voice-footer">
                <span>VOICE TRIGGER: SAY &quot;DONE&quot; TO UPLOAD</span>
                <span>109&deg; WIDE FOV</span>
              </div>
            </div>
          </div>

          <div className="spec-constraints">
            <div className="spec-item">
              <span>HAND COVERAGE</span>
              <strong>&ge; {selectedTask.minHandCoveragePct}%</strong>
            </div>
            <div className="spec-item">
              <span>MAX EXPOSURE</span>
              <strong>{selectedTask.maxShutter}</strong>
            </div>
            <div className="spec-item">
              <span>EST. DURATION</span>
              <strong>~{selectedTask.estDurationSec}s</strong>
            </div>
            <div className="spec-item">
              <span>REWARD XP</span>
              <strong>+{selectedTask.xpReward} XP</strong>
            </div>
          </div>

          {!operator.signedIn ? (
            <button
              type="button"
              id="dossier-signin-btn"
              className="cp-btn-primary"
              onClick={onOpenAuth}
            >
              <LogIn size={18} />
              SIGN IN WITH GOOGLE TO CLAIM
            </button>
          ) : !glasses.paired ? (
            <button
              type="button"
              id="dossier-pair-glasses-btn"
              className="cp-btn-primary"
              onClick={onOpenPairing}
            >
              <QrCode size={18} />
              PAIR ROKID GLASSES FIRST
            </button>
          ) : isSelectedOnHud ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div
                style={{
                  padding: '9px 12px',
                  background: 'var(--rokid-green-dim)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 11.5,
                  color: 'var(--rokid-green)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <Radio size={14} />
                ACTIVE ON {glasses.deviceId} HUD — READY TO RECORD
              </div>
              <button
                type="button"
                id="dossier-simulate-upload-btn"
                className="cp-btn-cyan"
                disabled={isAuditing}
                onClick={() => onSimulateUpload(selectedTask)}
              >
                <UploadCloud size={18} />
                SAY &quot;DONE&quot; — UPLOAD &amp; RUN QUALITY CHECK
              </button>
            </div>
          ) : (
            <button
              type="button"
              id="dossier-deploy-gig-btn"
              className="cp-btn-primary"
              onClick={() => onDeployToGlasses(selectedTask)}
            >
              {isSelectedCompleted ? (
                <>
                  <Play size={17} />
                  RECORD ANOTHER EPISODE ON GLASSES
                </>
              ) : (
                <>
                  <Sparkles size={17} />
                  CLAIM &amp; DEPLOY TO GLASSES HUD
                </>
              )}
            </button>
          )}
        </aside>
      </div>
    </section>
  );
}
