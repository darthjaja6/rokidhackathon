import { useMemo, useState } from 'react';
import { Check, Layers } from 'lucide-react';
import { lookupStation } from '../data/mockData';
import type { BountyTask, SceneId, SceneSector } from '../types';

type SortMode = 'reward' | 'duration';

interface BountyListPanelProps {
  sectors: SceneSector[];
  bounties: BountyTask[];
  activeTaskId: string | null;
  onSelectClaim: (task: BountyTask) => void;
  onJumpToScene: (sceneId: SceneId, stationId: string) => void;
  onGoToStatus: () => void;
  onTapSound: () => void;
}

export function BountyListPanel({
  sectors,
  bounties,
  activeTaskId,
  onSelectClaim,
  onJumpToScene,
  onGoToStatus,
  onTapSound,
}: BountyListPanelProps) {
  const [sceneFilter, setSceneFilter] = useState<'all' | SceneId>('all');
  const [sortBy, setSortBy] = useState<SortMode>('reward');

  const activeSectors = useMemo(
    () => sectors.filter((s) => s.status === 'ACTIVE'),
    [sectors]
  );

  const visibleBounties = useMemo(() => {
    const base =
      sceneFilter === 'all'
        ? bounties
        : bounties.filter((b) => b.sceneId === sceneFilter);
    return [...base].sort((a, b) => {
      if (sortBy === 'reward') return b.payout - a.payout;
      return parseInt(a.duration, 10) - parseInt(b.duration, 10);
    });
  }, [bounties, sceneFilter, sortBy]);

  return (
    <div className="list-view-wrap">
      <div className="list-toolbar">
        <div className="filter-strip" role="tablist" aria-label="Filter Bounties by Scene">
          <button
            type="button"
            role="tab"
            aria-selected={sceneFilter === 'all'}
            id="list-scene-all"
            className={`filter-tab ${sceneFilter === 'all' ? 'is-on' : ''}`}
            onClick={() => {
              onTapSound();
              setSceneFilter('all');
            }}
          >
            ALL SCENES ({bounties.length})
          </button>
          {activeSectors.map((sec) => {
            const count = bounties.filter((b) => b.sceneId === sec.id).length;
            return (
              <button
                key={sec.id}
                type="button"
                role="tab"
                aria-selected={sceneFilter === sec.id}
                id={`list-scene-${sec.id}`}
                className={`filter-tab ${sceneFilter === sec.id ? 'is-on' : ''}`}
                onClick={() => {
                  onTapSound();
                  setSceneFilter(sec.id);
                }}
              >
                {sec.name.toUpperCase()} ({count})
              </button>
            );
          })}
        </div>

        <div className="sort-group" role="group" aria-label="Sort bounties">
          <button
            type="button"
            id="sort-by-reward-btn"
            className={`filter-tab ${sortBy === 'reward' ? 'is-on' : ''}`}
            onClick={() => {
              onTapSound();
              setSortBy('reward');
            }}
          >
            TOP PAYOUT
          </button>
          <button
            type="button"
            id="sort-by-duration-btn"
            className={`filter-tab ${sortBy === 'duration' ? 'is-on' : ''}`}
            onClick={() => {
              onTapSound();
              setSortBy('duration');
            }}
          >
            FASTEST
          </button>
        </div>
      </div>

      <div className="nd-bounty-list">
        {visibleBounties.map((item, idx) => {
          const isFeatured = idx === 0;
          const isClaimed = item.id === activeTaskId;
          const fillPct = Math.round(((item.totalSlots - item.slotsLeft) / item.totalSlots) * 100);
          const { sector, station } = lookupStation(sectors, item.sceneId, item.stationId);

          return (
            <article
              key={item.id}
              id={`bounty-row-${item.id}`}
              className={`nd-row ${isFeatured ? 'is-featured' : ''}`}
            >
              <div className={`nd-thumb ${isFeatured ? 'has-ticks' : ''}`}>
                <img src={item.thumbnail} alt={item.title} loading="lazy" />
                <span className="nd-cam-chip">
                  {isFeatured && <i className="mark-sq sm" />}
                  REC · {item.duration} · 109° POV
                </span>
              </div>

              <div className="nd-info">
                <div className="nd-meta-line">
                  <span className={`nd-idx ${isFeatured ? 'is-accent' : ''}`}>
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    className="nd-scene-link"
                    onClick={() => onJumpToScene(item.sceneId, item.stationId)}
                    title="Inspect this workstation in 3D Scene View"
                  >
                    <Layers size={11} />
                    <span>
                      {sector.name.toUpperCase()} // {station.name.toUpperCase()}
                    </span>
                  </button>
                  <span className="mono-label soft">
                    {item.slotsLeft} SLOTS LEFT · {item.labDemandCount} LABS UNIFIED
                  </span>
                  <span className="nd-sbar">
                    <i style={{ width: `${fillPct}%` }} />
                  </span>
                </div>

                <h2 className="nd-row-title">{item.title}</h2>

                <div className="nd-step-pills">
                  {item.hudSteps.map((st) => (
                    <span key={st} className="nd-sp-pill">
                      {st}
                    </span>
                  ))}
                </div>
              </div>

              <div className="nd-pay-col">
                <b className="nd-pay-num">${item.payout.toFixed(2)}</b>
                <span className="mono-label soft">PER CLIP</span>
              </div>

              <div className="nd-act-col">
                {isClaimed ? (
                  <button
                    type="button"
                    id={`active-bounty-btn-${item.id}`}
                    className="btn-outline-sharp full"
                    onClick={onGoToStatus}
                  >
                    <Check size={14} />
                    <span>ON GLASSES</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    id={`claim-bounty-btn-${item.id}`}
                    className={isFeatured ? 'btn-voltage full' : 'btn-outline-sharp full'}
                    disabled={item.slotsLeft === 0}
                    onClick={() => onSelectClaim(item)}
                  >
                    {item.slotsLeft === 0
                      ? 'SOLD OUT'
                      : isFeatured
                        ? 'SEND TO GLASSES'
                        : 'SELECT →'}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
