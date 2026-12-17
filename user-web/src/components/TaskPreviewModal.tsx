import { useEffect } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { splitHudStep } from '../data/mockData';
import type { BountyTask } from '../types';

interface TaskPreviewModalProps {
  task: BountyTask;
  stationLabel: string;
  isPreviewMode: boolean;
  onClose: () => void;
  onDispatch: (task: BountyTask) => void;
}

export function TaskPreviewModal({
  task,
  stationLabel,
  isPreviewMode,
  onClose,
  onDispatch,
}: TaskPreviewModalProps) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="nd-modal-backdrop" onClick={onClose}>
      <div
        className="nd-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dispatch-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="nd-modal-top">
          <div>
            <span className="mono-label soft">
              {stationLabel} · {task.duration}
            </span>
            <h2 id="dispatch-modal-title" className="nd-modal-title">
              {task.title}
            </h2>
          </div>

          <button
            type="button"
            id="close-claim-modal-btn"
            className="icon-sq-btn sm"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={15} />
          </button>
        </div>

        <div className="nd-modal-reward">
          <span className="mono-label soft">BOUNTY PAYOUT</span>
          <b>${task.payout.toFixed(2)}</b>
        </div>

        <div className="drawer-steps">
          {task.hudSteps.map((raw) => {
            const { num, text } = splitHudStep(raw);
            return (
              <div key={raw} className="drawer-step-row">
                <span className="nd-idx is-accent">{num}</span>
                <span>{text}</span>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          id="confirm-send-glasses-btn"
          className="btn-voltage full"
          onClick={() => onDispatch(task)}
        >
          <span>{isPreviewMode ? 'SIGN IN & CLAIM ON GLASSES' : 'CLAIM ON GLASSES'}</span>
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
