import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Sparkles } from 'lucide-react';
import { formatStationLabel } from '../data/mockData';
import type {
  AdminDimensionGap,
  BountyTask,
  SceneId,
  SceneSector,
  TaskSubmission,
} from '../types';

interface AdminWireframePanelProps {
  dimensions: AdminDimensionGap[];
  sectors: SceneSector[];
  bounties: BountyTask[];
  submissions: TaskSubmission[];
  boostedTaskIds: ReadonlySet<string>;
  onToggleBoostTask: (taskId: string) => void;
  onInspectSceneTask: (sceneId: SceneId, stationId: string, taskId: string) => void;
  onExitAdmin: () => void;
  onTapSound: () => void;
}

export function AdminWireframePanel({
  dimensions,
  sectors,
  bounties,
  submissions,
  boostedTaskIds,
  onToggleBoostTask,
  onInspectSceneTask,
  onExitAdmin,
  onTapSound,
}: AdminWireframePanelProps) {
  if (dimensions.length === 0) {
    throw new Error('AdminWireframePanel requires at least one AdminDimensionGap');
  }

  const [selectedDimId, setSelectedDimId] = useState<string>(dimensions[0].id);

  const selectedDim = useMemo(() => {
    const found = dimensions.find((d) => d.id === selectedDimId);
    if (!found) {
      throw new Error(`Unknown AdminDimensionGap id: "${selectedDimId}"`);
    }
    return found;
  }, [dimensions, selectedDimId]);

  const mappedTasks = useMemo(
    () =>
      selectedDim.mappedTaskIds.map((id) => {
        const found = bounties.find((b) => b.id === id);
        if (!found) {
          throw new Error(`Unknown mappedTaskId "${id}" on dimension "${selectedDim.id}"`);
        }
        return found;
      }),
    [bounties, selectedDim]
  );

  const topDeficit = useMemo(() => {
    return dimensions.reduce((worst, dim) => {
      const deficit = 100 - Math.round((dim.collected / dim.target) * 100);
      return deficit > worst.deficit ? { deficit, dim } : worst;
    }, {
      deficit: 100 - Math.round((dimensions[0].collected / dimensions[0].target) * 100),
      dim: dimensions[0],
    });
  }, [dimensions]);

  const totalCollected = dimensions.reduce((s, d) => s + d.collected, 0);
  const totalTarget = dimensions.reduce((s, d) => s + d.target, 0);
  const reworkCount = submissions.filter((s) => s.dataStatus === 'NEEDS_REWORK').length;

  return (
    <section className="app-panel-wrap wf-shell" aria-label="Internal Admin Dashboard Wireframe">
      <div className="wf-banner">
        <div>
          <div className="eyebrow-row">
            <span className="wf-badge">WIREFRAME · INTERNAL DATA ENGINE</span>
            <span className="mono-label soft">HIDDEN FROM CONTRIBUTORS · DIMENSION SCHEMA TBD</span>
          </div>
          <h1 className="wf-title">Dataset Coverage Gaps → Scene Bounty Mapper</h1>
          <p className="wf-sub">
            Identifies missing physical manipulation scales in the training dataset and translates
            them into plain, non-technical everyday tasks across contributor scenes.
          </p>
        </div>

        <button
          type="button"
          id="admin-back-user-btn"
          className="btn-outline-sharp sm"
          onClick={onExitAdmin}
        >
          <ArrowLeft size={14} />
          <span>BACK TO USER APP</span>
        </button>
      </div>

      <div className="wf-kpi-strip">
        <div className="wf-kpi-cell">
          <span className="mono-label soft">[WF-01] DATASET QUOTA</span>
          <b>
            {totalCollected.toLocaleString()} / {totalTarget.toLocaleString()}
          </b>
        </div>
        <div className="wf-kpi-cell">
          <span className="mono-label soft">[WF-02] TOP DEFICIT DIMENSION</span>
          <b>
            -{topDeficit.deficit}% · {topDeficit.dim.dimensionName.split(' ')[0]}
          </b>
        </div>
        <div className="wf-kpi-cell">
          <span className="mono-label soft">[WF-03] SETUP PHOTOS MATCHED</span>
          <b>1,420</b>
        </div>
        <div className="wf-kpi-cell">
          <span className="mono-label soft">[WF-04] REWORK QUEUE</span>
          <b>{reworkCount} Active · 16.4% Avg</b>
        </div>
      </div>

      <div className="wf-main-grid">
        <div className="wf-panel">
          <div className="wf-panel-head">
            <span className="mono-label">01 · LATENT DATA DIMENSIONS &amp; SCALES (WIREFRAME)</span>
            <span className="mono-label soft">SELECT DEFICIT</span>
          </div>

          <div className="wf-dim-stack">
            {dimensions.map((dim) => {
              const pct = Math.round((dim.collected / dim.target) * 100);
              const deficit = 100 - pct;
              const isSel = dim.id === selectedDim.id;

              return (
                <button
                  key={dim.id}
                  type="button"
                  id={`wf-dim-${dim.id}`}
                  className={`wf-dim-card ${isSel ? 'is-selected' : ''}`}
                  onClick={() => {
                    onTapSound();
                    setSelectedDimId(dim.id);
                  }}
                >
                  <div className="wf-dim-top">
                    <span className="mono-label soft">{dim.axisCode}</span>
                    <span className="wf-deficit-tag">-{deficit}% DEFICIT</span>
                  </div>

                  <strong className="wf-dim-name">{dim.dimensionName}</strong>
                  <span className="wf-dim-scale">{dim.scaleSpec}</span>

                  <div className="wf-bar-row">
                    <div className="wf-bar-track">
                      <div className="wf-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="mono-label soft">
                      {dim.collected}/{dim.target}
                    </span>
                  </div>
                </button>
              );
            })}

            <div className="wf-placeholder-slot">
              + PLACEHOLDER: ADDITIONAL PHYSICAL SCALE / TAXONOMY AXES (TO BE DEFINED)
            </div>
          </div>
        </div>

        <div className="wf-panel">
          <div className="wf-panel-head">
            <span className="mono-label">02 · MAPPED C-SIDE SCENES &amp; PLAIN TASKS</span>
            <span className="mono-label soft">{mappedTasks.length} TASKS COLLECTING THIS AXIS</span>
          </div>

          <div className="wf-bridge-note">
            <span className="mono-label soft">INTERNAL DEFICIT</span>
            <strong>{selectedDim.dimensionName}</strong>
            <span className="mono-label soft">
              ↓ TRANSLATED INTO NON-TECHNICAL CONTRIBUTOR BOUNTIES ↓
            </span>
          </div>

          <div className="wf-mapped-list">
            {mappedTasks.map((task) => {
              const boosted = boostedTaskIds.has(task.id);
              const stationLabel = formatStationLabel(sectors, task.sceneId, task.stationId);

              return (
                <div key={task.id} className="wf-task-card">
                  <div className="wf-task-top">
                    <span className="mono-label soft">{stationLabel}</span>
                    <b className="wf-task-pay">${task.payout.toFixed(2)}</b>
                  </div>

                  <strong className="wf-task-title">{task.title}</strong>

                  <div className="wf-prop-row">
                    {task.requiredProps.map((prop) => (
                      <span key={prop} className="wf-prop-chip">
                        {prop}
                      </span>
                    ))}
                  </div>

                  <div className="wf-task-actions">
                    <button
                      type="button"
                      id={`wf-boost-${task.id}`}
                      className={boosted ? 'btn-voltage sm' : 'btn-outline-sharp sm'}
                      onClick={() => onToggleBoostTask(task.id)}
                    >
                      <Sparkles size={13} />
                      <span>{boosted ? 'PRIORITY BOOSTED (+$1.00)' : 'BOOST BOUNTY (+$1.00)'}</span>
                    </button>

                    <button
                      type="button"
                      className="btn-outline-sharp sm"
                      onClick={() => onInspectSceneTask(task.sceneId, task.stationId, task.id)}
                    >
                      <span>VIEW C-SIDE 3D</span>
                      <ArrowUpRight size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
