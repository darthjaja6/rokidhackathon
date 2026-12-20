import { useEffect } from 'react';
import { ArrowRight, Check, Cuboid, X } from 'lucide-react';
import { splitHudStep } from '../data/mockData';
import type { BountyTask, SceneId } from '../types';

interface TaskDetailSheetProps {
  task: BountyTask;
  stationLabel: string;
  isClaimed: boolean;
  onClose: () => void;
  onDispatch: (task: BountyTask) => void;
  onGoToStatus: () => void;
  onJumpToScene: (sceneId: SceneId, stationId: string, taskId: string) => void;
}

export function TaskDetailSheet({
  task,
  stationLabel,
  isClaimed,
  onClose,
  onDispatch,
  onGoToStatus,
  onJumpToScene,
}: TaskDetailSheetProps) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="cs-sheet-backdrop" onClick={onClose}>
      <div
        className="cs-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cs-sheet-grab" aria-hidden="true" />

        <div className="cs-modal-top">
          <div>
            <span className="cs-meta-text">
              {stationLabel} · {task.duration}
            </span>
            <h2 id="detail-sheet-title" className="cs-modal-title">
              {task.title}
            </h2>
          </div>

          <button
            type="button"
            id="close-detail-sheet-btn"
            className="cs-icon-btn"
            onClick={onClose}
            aria-label="Close details"
          >
            <X size={16} />
          </button>
        </div>

        <div className="cs-sheet-body">
          <div className="cs-sheet-pay-row">
            <span className="cs-meta-text">You earn</span>
            <b className="cs-sheet-pay-val">${task.payout.toFixed(2)}</b>
          </div>

          <div className="cs-sheet-section">
            <h3 className="cs-section-label">What you need</h3>
            <div className="cs-chip-row">
              {task.requiredProps.map((prop) => (
                <span key={prop} className="cs-soft-pill">
                  {prop}
                </span>
              ))}
            </div>
          </div>

          <div className="cs-sheet-section">
            <h3 className="cs-section-label">3 simple steps</h3>
            <div className="cs-step-list">
              {task.hudSteps.map((raw) => {
                const { num, text } = splitHudStep(raw);
                return (
                  <div key={raw} className="cs-step-row">
                    <span className="cs-step-num">{Number(num)}</span>
                    <span>{text}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="cs-sheet-section">
            <h3 className="cs-section-label">How quality is checked</h3>
            <div className="cs-quality-list">
              <div className="cs-quality-row">
                <Check size={14} className="cs-quality-icon" aria-hidden="true" />
                <span>Keep both hands and items clearly inside the camera view</span>
              </div>
              {task.evalSpec.passChecks.map((raw) => (
                <div key={raw} className="cs-quality-row">
                  <Check size={14} className="cs-quality-icon" aria-hidden="true" />
                  <span>{splitHudStep(raw).text}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="cs-sheet-actions">
          <button
            type="button"
            id="sheet-jump-scene3d-btn"
            className="cs-btn-secondary"
            onClick={() => onJumpToScene(task.sceneId, task.stationId, task.id)}
          >
            <Cuboid size={15} />
            <span>3D Room</span>
          </button>

          {isClaimed ? (
            <button
              type="button"
              id="confirm-send-glasses-btn"
              className="cs-btn-secondary cs-sheet-primary"
              onClick={() => {
                onClose();
                onGoToStatus();
              }}
            >
              <Check size={15} />
              <span>On Glasses</span>
            </button>
          ) : (
            <button
              type="button"
              id="confirm-send-glasses-btn"
              className="cs-btn-primary cs-sheet-primary"
              disabled={task.slotsLeft === 0}
              onClick={() => onDispatch(task)}
            >
              <span>
                {task.slotsLeft === 0
                  ? 'Full'
                  : `Claim · $${task.payout.toFixed(2)}`}
              </span>
              {task.slotsLeft > 0 && <ArrowRight size={16} />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
