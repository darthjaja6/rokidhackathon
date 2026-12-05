import { useState } from 'react';
import { ArrowRight, Check, X } from 'lucide-react';
import type { BountyTask } from '../types';

interface BountyListPanelProps {
  bounties: BountyTask[];
  activeTaskId: string | null;
  glassesPaired: boolean;
  onConfirmClaim: (task: BountyTask) => void;
  onGoToStatus: () => void;
  onGoToGlasses: () => void;
}

export function BountyListPanel({
  bounties,
  activeTaskId,
  glassesPaired,
  onConfirmClaim,
  onGoToStatus,
  onGoToGlasses,
}: BountyListPanelProps) {
  const [previewTask, setPreviewTask] = useState<BountyTask | null>(null);
  const activeTask = bounties.find((b) => b.id === activeTaskId) ?? null;

  return (
    <section className="single-panel" aria-labelledby="bounties-heading">
      <div className="panel-header">
        <div>
          <h1 id="bounties-heading" className="panel-title">
            Available Bounties
          </h1>
          <p className="panel-guide">
            Select a task below to send recording instructions to your Rokid Glasses.
          </p>
        </div>
      </div>

      {activeTask && (
        <div className="guide-banner">
          <span>
            Active on Glasses: <strong>{activeTask.title}</strong> (${activeTask.payout.toFixed(2)})
          </span>
          <button
            type="button"
            id="banner-goto-status-btn"
            className="btn-outline"
            onClick={onGoToStatus}
          >
            <span>Go to My Status</span>
            <ArrowRight size={14} />
          </button>
        </div>
      )}

      <div className="bounty-list">
        {bounties.map((item) => {
          const isClaimed = item.id === activeTaskId;
          return (
            <article
              key={item.id}
              id={`bounty-row-${item.id}`}
              className={`bounty-row ${isClaimed ? 'is-claimed' : ''}`}
            >
              <img src={item.thumbnail} alt={item.title} className="bounty-thumb" />

              <div>
                <h2 className="bounty-info-title">{item.title}</h2>
                <p className="bounty-info-desc">{item.summary}</p>
                <div className="bounty-meta-time">{item.duration}</div>
              </div>

              <div className="bounty-right">
                <div className="bounty-price-wrap">
                  <div className="bounty-price">${item.payout.toFixed(2)}</div>
                  <div className="bounty-price-unit">per clip</div>
                </div>

                {isClaimed ? (
                  <button
                    type="button"
                    id={`active-bounty-btn-${item.id}`}
                    className="btn-outline"
                    onClick={onGoToStatus}
                  >
                    <Check size={15} color="var(--cp-cyan)" />
                    <span>Active</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    id={`claim-bounty-btn-${item.id}`}
                    className="btn-yellow"
                    onClick={() => setPreviewTask(item)}
                  >
                    Claim
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {previewTask && (
        <div className="modal-backdrop" onClick={() => setPreviewTask(null)}>
          <div
            className="modal-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="claim-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <h2 id="claim-modal-title" className="panel-title" style={{ fontSize: 24 }}>
                  {previewTask.title}
                </h2>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 28, fontWeight: 700, color: 'var(--cp-yellow)', marginTop: 4 }}>
                  ${previewTask.payout.toFixed(2)}{' '}
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--text-muted)', fontWeight: 400 }}>
                    REWARD UPON APPROVAL
                  </span>
                </div>
              </div>
              <button
                type="button"
                id="close-claim-modal-btn"
                className="btn-outline"
                style={{ padding: '6px 10px' }}
                onClick={() => setPreviewTask(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
              These 3 steps will display on your Rokid Glasses HUD while you record hands-free:
            </p>

            <div className="hud-steps-box">
              {previewTask.hudSteps.map((step, i) => (
                <div key={step} className="hud-step-line">
                  <strong>0{i + 1}</strong>
                  <span>{step}</span>
                </div>
              ))}
            </div>

            {glassesPaired ? (
              <button
                type="button"
                id="confirm-send-glasses-btn"
                className="btn-yellow"
                style={{ width: '100%' }}
                onClick={() => {
                  const chosen = previewTask;
                  setPreviewTask(null);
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
                className="btn-yellow"
                style={{ width: '100%' }}
                onClick={() => {
                  setPreviewTask(null);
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
