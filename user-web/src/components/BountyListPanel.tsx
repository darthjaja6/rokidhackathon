import { useState, type PointerEvent } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronUp, Radio, Sparkles, X } from 'lucide-react';
import type { BountyTask } from '../types';

type SortMode = 'reward' | 'duration';

interface BountyListPanelProps {
  bounties: BountyTask[];
  activeTaskId: string | null;
  glassesPaired: boolean;
  onConfirmClaim: (task: BountyTask) => void;
  onGoToStatus: () => void;
  onGoToGlasses: () => void;
  onTapSound: () => void;
}

export function BountyListPanel({
  bounties,
  activeTaskId,
  glassesPaired,
  onConfirmClaim,
  onGoToStatus,
  onGoToGlasses,
  onTapSound,
}: BountyListPanelProps) {
  const [sortBy, setSortBy] = useState<SortMode>('reward');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [modalTask, setModalTask] = useState<BountyTask | null>(null);

  const activeTask = bounties.find((b) => b.id === activeTaskId) ?? null;

  const sortedBounties = [...bounties].sort((a, b) => {
    if (sortBy === 'reward') return b.payout - a.payout;
    return parseInt(a.duration, 10) - parseInt(b.duration, 10);
  });

  function handlePointerMove(e: PointerEvent<HTMLElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }

  return (
    <section className="board-shell" aria-labelledby="bounties-heading">
      <div className="board-header">
        <div>
          <div className="board-kicker">SEASON 01 // LIVE QUEST BOARD</div>
          <h1 id="bounties-heading" className="board-title">
            Active Bounties
          </h1>
          <p className="board-sub">
            Tap any quest to preview HUD prompts, or claim directly to beam steps to your glasses.
          </p>
        </div>

        <div className="sort-switch" role="group" aria-label="Sort bounties">
          <button
            type="button"
            id="sort-by-reward-btn"
            className={`sort-opt ${sortBy === 'reward' ? 'is-active' : ''}`}
            onClick={() => {
              onTapSound();
              setSortBy('reward');
            }}
          >
            Top Payout
          </button>
          <button
            type="button"
            id="sort-by-duration-btn"
            className={`sort-opt ${sortBy === 'duration' ? 'is-active' : ''}`}
            onClick={() => {
              onTapSound();
              setSortBy('duration');
            }}
          >
            Fastest
          </button>
        </div>
      </div>

      {activeTask && (
        <div className="active-hud-strip">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Radio size={16} color="var(--cp-cyan)" />
            <span style={{ fontSize: 13.5 }}>
              Active on Glasses: <strong>{activeTask.title}</strong>{' '}
              <span style={{ color: 'var(--cp-yellow)', fontWeight: 700 }}>
                (${activeTask.payout.toFixed(2)})
              </span>
            </span>
          </div>
          <button
            type="button"
            id="banner-goto-status-btn"
            className="btn-secondary"
            onClick={onGoToStatus}
          >
            <span>Upload &amp; Verify</span>
            <ArrowRight size={14} />
          </button>
        </div>
      )}

      <div className="quest-list">
        {sortedBounties.map((item) => {
          const isClaimed = item.id === activeTaskId;
          const isExpanded = expandedId === item.id;
          const filledPct = Math.round(((item.totalSlots - item.slotsLeft) / item.totalSlots) * 100);
          const tagClass =
            item.tag === 'HIGH REWARD'
              ? 'tag-high'
              : item.tag === 'HOT QUEST'
                ? 'tag-hot'
                : 'tag-quick';

          return (
            <article
              key={item.id}
              id={`bounty-row-${item.id}`}
              className={`quest-card ${isClaimed ? 'is-active-hud' : ''}`}
              onPointerMove={handlePointerMove}
            >
              <div
                className="quest-card-main"
                onClick={() => {
                  onTapSound();
                  setExpandedId(isExpanded ? null : item.id);
                }}
              >
                <div className="quest-thumb-box">
                  <img src={item.thumbnail} alt={item.title} className="quest-thumb-img" />
                  <span className="quest-duration-chip">~{item.duration}</span>
                </div>

                <div className="quest-mid">
                  <div className="quest-tag-row">
                    <span className={`quest-tag ${tagClass}`}>{item.tag}</span>
                    <span className="quest-expand-hint">
                      <span>HUD Steps</span>
                      {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </span>
                  </div>

                  <h2 className="quest-title">{item.title}</h2>
                  <p className="quest-desc">{item.summary}</p>

                  <div className="slot-bar-wrap">
                    <div className="slot-track">
                      <div className="slot-fill" style={{ width: `${filledPct}%` }} />
                    </div>
                    <span className="slot-label">{item.slotsLeft} slots left</span>
                  </div>
                </div>

                <div className="quest-cta-zone" onClick={(e) => e.stopPropagation()}>
                  <div className="reward-plaque">
                    <div className="reward-amount">${item.payout.toFixed(2)}</div>
                    <div className="reward-unit">USDC / Clip</div>
                  </div>

                  {isClaimed ? (
                    <button
                      type="button"
                      id={`active-bounty-btn-${item.id}`}
                      className="btn-secondary"
                      onClick={onGoToStatus}
                    >
                      <Check size={15} color="var(--cp-cyan)" />
                      <span>Active</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      id={`claim-bounty-btn-${item.id}`}
                      className="btn-cyber"
                      onClick={() => {
                        onTapSound();
                        setModalTask(item);
                      }}
                    >
                      Claim
                    </button>
                  )}
                </div>
              </div>

              <div className={`quest-drawer ${isExpanded ? 'is-open' : ''}`}>
                <div className="quest-drawer-inner">
                  <div className="quest-drawer-content">
                    <div className="inline-hud-box">
                      <div className="inline-hud-kicker">
                        ROKID 480×640 HUD GUIDE · KEEP BOTH HANDS IN VIEW
                      </div>
                      {item.hudSteps.map((step, idx) => (
                        <div key={step} className="inline-hud-step">
                          <strong style={{ color: 'var(--cp-green)' }}>0{idx + 1}</strong>
                          <span>{step}</span>
                        </div>
                      ))}
                    </div>

                    {!isClaimed && (
                      <button
                        type="button"
                        id={`drawer-claim-btn-${item.id}`}
                        className="btn-cyber"
                        onClick={() => setModalTask(item)}
                      >
                        <Sparkles size={16} />
                        <span>Deploy to Glasses</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {modalTask && (
        <div className="modal-backdrop" onClick={() => setModalTask(null)}>
          <div
            className="modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="claim-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <div className="board-kicker">DISPATCH TO ROKID GLASSES</div>
                <h2 id="claim-modal-title" className="board-title" style={{ fontSize: 25 }}>
                  {modalTask.title}
                </h2>
              </div>
              <button
                type="button"
                id="close-claim-modal-btn"
                className="icon-toggle-btn"
                onClick={() => setModalTask(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'baseline',
                justifyContent: 'space-between',
                padding: '12px 16px',
                borderRadius: 10,
                background: 'var(--cp-yellow-tint)',
                border: '1px solid rgba(252, 238, 9, 0.25)',
              }}
            >
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--text-secondary)' }}>
                INSTANT BOUNTY REWARD
              </span>
              <span
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 32,
                  fontWeight: 700,
                  color: 'var(--cp-yellow)',
                  lineHeight: 1,
                }}
              >
                ${modalTask.payout.toFixed(2)}
              </span>
            </div>

            <div className="inline-hud-box">
              <div className="inline-hud-kicker">GLASSES HUD STEP-BY-STEP DISPLAY</div>
              {modalTask.hudSteps.map((step, i) => (
                <div key={step} className="inline-hud-step">
                  <strong style={{ color: 'var(--cp-green)' }}>0{i + 1}</strong>
                  <span>{step}</span>
                </div>
              ))}
            </div>

            {glassesPaired ? (
              <button
                type="button"
                id="confirm-send-glasses-btn"
                className="btn-cyber"
                style={{ width: '100%' }}
                onClick={() => {
                  const chosen = modalTask;
                  setModalTask(null);
                  onConfirmClaim(chosen);
                }}
              >
                <span>Send to Glasses &amp; Start</span>
                <ArrowRight size={17} />
              </button>
            ) : (
              <button
                type="button"
                id="pair-first-modal-btn"
                className="btn-cyber"
                style={{ width: '100%' }}
                onClick={() => {
                  setModalTask(null);
                  onGoToGlasses();
                }}
              >
                Pair Rokid Glasses First
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
