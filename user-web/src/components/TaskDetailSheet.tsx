import { useEffect } from 'react';
import { ArrowRight, Check, Cuboid, X } from 'lucide-react';
import { splitHudStep } from '../data/mockData';
import type { BountyTask, SceneId } from '../types';

interface TaskDetailSheetProps {
  task: BountyTask;
  stationLabel: string;
  isPreviewMode: boolean;
  isClaimed: boolean;
  onClose: () => void;
  onDispatch: (task: BountyTask) => void;
  onGoToStatus: () => void;
  onJumpToScene: (sceneId: SceneId, stationId: string, taskId: string) => void;
}

export function TaskDetailSheet({
  task,
  stationLabel,
  isPreviewMode,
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
    <div className="nd-sheet-backdrop" onClick={onClose}>
      <div
        className="nd-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="nd-sheet-grab" aria-hidden="true" />

        <div className="nd-modal-top">
          <div>
            <span className="mono-label soft">
              {stationLabel} · {task.duration} · {task.slotsLeft} SLOTS
            </span>
            <h2 id="detail-sheet-title" className="nd-modal-title">
              {task.title}
            </h2>
          </div>

          <button
            type="button"
            id="close-detail-sheet-btn"
            className="icon-sq-btn sm"
            onClick={onClose}
            aria-label="Close details"
          >
            <X size={15} />
          </button>
        </div>

        <div className="nd-sheet-body">
          <div className="nd-sheet-payout-bar">
            <div>
              <span className="mono-label soft">LOCKED PAYOUT</span>
              <b className="nd-sheet-payout-val">${task.payout.toFixed(2)}</b>
            </div>
            <span className="mono-label soft">109° POV · HANDS IN FRAME · 100HZ IMU</span>
          </div>

          <div className="nd-sheet-section">
            <span className="mono-label soft">REQUIRED SETUP PROPS</span>
            <div className="setup-props-wrap">
              {task.requiredProps.map((prop) => (
                <span key={prop} className="setup-prop-chip">
                  {prop}
                </span>
              ))}
            </div>
          </div>

          <div className="nd-sheet-section">
            <span className="mono-label soft">ROKID GLASSES HUD STEPS</span>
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
          </div>

          <div className="nd-sheet-section">
            <span className="mono-label soft">AUTO-QC PASS GATES</span>
            <div className="nd-sheet-checks">
              {task.evalSpec.passChecks.map((label) => (
                <div key={label} className="nd-sheet-check-row">
                  <Check size={13} />
                  <span>{label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="nd-sheet-actions">
          <button
            type="button"
            id="sheet-jump-scene3d-btn"
            className="btn-outline-sharp"
            onClick={() => onJumpToScene(task.sceneId, task.stationId, task.id)}
          >
            <Cuboid size={15} />
            <span>3D SCENE</span>
          </button>

          {isClaimed ? (
            <button
              type="button"
              id="confirm-send-glasses-btn"
              className="btn-outline-sharp nd-sheet-primary"
              onClick={() => {
                onClose();
                onGoToStatus();
              }}
            >
              <Check size={15} />
              <span>ON GLASSES</span>
            </button>
          ) : (
            <button
              type="button"
              id="confirm-send-glasses-btn"
              className="btn-voltage nd-sheet-primary"
              disabled={task.slotsLeft === 0}
              onClick={() => onDispatch(task)}
            >
              <span>
                {task.slotsLeft === 0
                  ? 'SOLD OUT'
                  : isPreviewMode
                    ? 'SIGN IN & CLAIM'
                    : `CLAIM · $${task.payout.toFixed(2)}`}
              </span>
              {task.slotsLeft > 0 && <ArrowRight size={16} />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
