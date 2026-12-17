import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Cuboid,
  Layers,
} from 'lucide-react';
import { lookupStation } from '../data/mockData';
import type { BountyTask, SceneId, SceneSector } from '../types';

const SHORT_SECTOR_LABELS: Record<SceneId, string> = {
  home: 'KITCHEN',
  dining: 'DINING',
  retail: 'RETAIL',
  factory: 'FACTORY',
  warehouse: 'WAREHOUSE',
  wetlab: 'WETLAB',
};

interface BountyReelFeedProps {
  sectors: SceneSector[];
  bounties: BountyTask[];
  boostedTaskIds: Set<string>;
  activeTaskId: string | null;
  isModalOpen: boolean;
  onOpenDetails: (task: BountyTask) => void;
  onQuickClaim: (task: BountyTask) => void;
  onJumpToScene: (sceneId: SceneId, stationId: string, taskId: string) => void;
  onGoToStatus: () => void;
  onTapSound: () => void;
}

export function BountyReelFeed({
  sectors,
  bounties,
  boostedTaskIds,
  activeTaskId,
  isModalOpen,
  onOpenDetails,
  onQuickClaim,
  onJumpToScene,
  onGoToStatus,
  onTapSound,
}: BountyReelFeedProps) {
  const [sceneFilter, setSceneFilter] = useState<'all' | SceneId>('all');
  const [activeIndex, setActiveIndex] = useState<number>(0);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLElement | null>>([]);
  const videoRefs = useRef<Array<HTMLVideoElement | null>>([]);

  const activeSectors = useMemo(
    () => sectors.filter((s) => s.status === 'ACTIVE'),
    [sectors]
  );

  const visibleBounties = useMemo(() => {
    const filtered =
      sceneFilter === 'all' ? bounties : bounties.filter((b) => b.sceneId === sceneFilter);
    return [...filtered].sort((a, b) => {
      if (b.payout !== a.payout) return b.payout - a.payout;
      return parseInt(a.duration, 10) - parseInt(b.duration, 10);
    });
  }, [bounties, sceneFilter]);

  const safeActiveIndex =
    visibleBounties.length === 0 ? 0 : Math.min(activeIndex, visibleBounties.length - 1);

  useEffect(() => {
    const root = trackRef.current;
    if (!root || visibleBounties.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.6) continue;
          const idx = Number((entry.target as HTMLElement).dataset.slideIndex);
          if (Number.isInteger(idx)) {
            setActiveIndex(idx);
          }
        }
      },
      { root, threshold: [0.6, 0.85] }
    );

    slideRefs.current.slice(0, visibleBounties.length).forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [visibleBounties]);

  useEffect(() => {
    videoRefs.current.forEach((video, idx) => {
      if (!video) return;
      if (idx === safeActiveIndex && !isModalOpen) {
        void video.play().catch((err: unknown) => {
          if (
            err instanceof DOMException &&
            (err.name === 'AbortError' || err.name === 'NotAllowedError')
          ) {
            return;
          }
          throw err;
        });
      } else {
        video.pause();
      }
    });
  }, [safeActiveIndex, isModalOpen, visibleBounties]);

  useEffect(() => {
    if (isModalOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        scrollToSlide(Math.min(visibleBounties.length - 1, safeActiveIndex + 1));
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        scrollToSlide(Math.max(0, safeActiveIndex - 1));
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen, safeActiveIndex, visibleBounties.length]);

  function scrollToSlide(nextIndex: number) {
    const slide = slideRefs.current[nextIndex];
    if (!slide) return;
    slide.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function handleChangeFilter(nextFilter: 'all' | SceneId) {
    onTapSound();
    setSceneFilter(nextFilter);
    setActiveIndex(0);
    trackRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }

  return (
    <section className="nd-reel-stage" aria-label="Short-Video Task Feed">
      <div className="nd-reel-hud-top">
        <div className="nd-reel-filters" role="tablist" aria-label="Filter Bounties by Scene">
          <button
            type="button"
            role="tab"
            id="reel-scene-all"
            aria-selected={sceneFilter === 'all'}
            className={`nd-reel-filter-pill ${sceneFilter === 'all' ? 'is-on' : ''}`}
            onClick={() => handleChangeFilter('all')}
          >
            ALL
          </button>

          {activeSectors.map((sec) => {
            const label = SHORT_SECTOR_LABELS[sec.id];
            return (
              <button
                key={sec.id}
                type="button"
                role="tab"
                id={`reel-scene-${sec.id}`}
                aria-selected={sceneFilter === sec.id}
                className={`nd-reel-filter-pill ${sceneFilter === sec.id ? 'is-on' : ''}`}
                onClick={() => handleChangeFilter(sec.id)}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="nd-reel-counter" aria-live="polite">
          <span>{String(safeActiveIndex + 1).padStart(2, '0')}</span>
          <span className="nd-reel-counter-sep">/</span>
          <span>{String(visibleBounties.length).padStart(2, '0')}</span>
        </div>
      </div>

      <div ref={trackRef} className="nd-reel-track" tabIndex={0} aria-label="Vertical Task Stream">
        {visibleBounties.map((task, idx) => {
          const isActive = idx === safeActiveIndex;
          const isClaimed = task.id === activeTaskId;
          const isBoosted = boostedTaskIds.has(task.id);
          const { sector } = lookupStation(sectors, task.sceneId, task.stationId);
          const shortSector = SHORT_SECTOR_LABELS[sector.id];
          const previewProps = task.requiredProps.slice(0, 2);
          const remainingPropsCount = Math.max(0, task.requiredProps.length - previewProps.length);

          return (
            <article
              key={task.id}
              ref={(el) => {
                slideRefs.current[idx] = el;
              }}
              data-slide-index={idx}
              id={`bounty-slide-${task.id}`}
              className={`nd-reel-slide ${isActive ? 'is-active' : ''}`}
            >
              <div className="nd-reel-card">
                {task.previewVideoUrl ? (
                  <video
                    ref={(el) => {
                      videoRefs.current[idx] = el;
                    }}
                    src={task.previewVideoUrl}
                    poster={task.thumbnail}
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    className="nd-reel-media"
                  />
                ) : (
                  <img
                    src={task.thumbnail}
                    alt={task.title}
                    loading={idx <= 2 ? 'eager' : 'lazy'}
                    className="nd-reel-media"
                  />
                )}

                <div className="nd-reel-scrim" aria-hidden="true" />
                <div className="nd-reel-ticks" aria-hidden="true">
                  <span className="rt tl" />
                  <span className="rt tr" />
                  <span className="rt bl" />
                  <span className="rt br" />
                </div>

                <div className="nd-reel-rail">
                  <button
                    type="button"
                    id={`rail-details-btn-${task.id}`}
                    className="nd-reel-rail-btn"
                    onClick={() => onOpenDetails(task)}
                    aria-label={`Inspect details and steps for ${task.title}`}
                  >
                    <Layers size={16} />
                    <span>STEPS</span>
                  </button>

                  <button
                    type="button"
                    id={`rail-scene3d-btn-${task.id}`}
                    className="nd-reel-rail-btn"
                    onClick={() => onJumpToScene(task.sceneId, task.stationId, task.id)}
                    aria-label={`Open ${task.title} in 3D Scene`}
                  >
                    <Cuboid size={16} />
                    <span>3D</span>
                  </button>
                </div>

                <div className="nd-reel-overlay">
                  <div
                    role="button"
                    tabIndex={0}
                    id={`reel-expand-area-${task.id}`}
                    className="nd-reel-summary"
                    onClick={() => onOpenDetails(task)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenDetails(task);
                      }
                    }}
                  >
                    <div className="nd-reel-meta-row">
                      <div className="nd-reel-badge-pair">
                        <span className="nd-reel-scene-tag">
                          <i className="mark-sq sm" />
                          <span>
                            {shortSector} · {task.duration.toUpperCase()}
                          </span>
                        </span>
                        {isBoosted && <span className="nd-reel-boost-tag">BOOSTED</span>}
                        {isClaimed && <span className="nd-reel-claimed-tag">ON GLASSES</span>}
                      </div>

                      <b className="nd-reel-payout">${task.payout.toFixed(2)}</b>
                    </div>

                    <h2 className="nd-reel-title">{task.title}</h2>

                    <div className="nd-reel-glimpse">
                      <div className="nd-reel-props-inline">
                        {previewProps.map((prop) => (
                          <span key={prop} className="nd-reel-prop-pill">
                            {prop}
                          </span>
                        ))}
                        {remainingPropsCount > 0 && (
                          <span className="nd-reel-prop-pill">+{remainingPropsCount}</span>
                        )}
                      </div>

                      <span className="nd-reel-detail-cue">
                        <span>{task.slotsLeft} SLOTS · DETAILS</span>
                        <ArrowUpRight size={12} />
                      </span>
                    </div>
                  </div>

                  <div className="nd-reel-cta-row">
                    <button
                      type="button"
                      id={`reel-details-btn-${task.id}`}
                      className="btn-outline-sharp nd-reel-details-btn"
                      onClick={() => onOpenDetails(task)}
                    >
                      DETAILS
                    </button>

                    {isClaimed ? (
                      <button
                        type="button"
                        id={`active-bounty-btn-${task.id}`}
                        className="btn-outline-sharp nd-reel-claim-btn"
                        onClick={onGoToStatus}
                      >
                        <Check size={15} />
                        <span>ON GLASSES</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        id={`claim-bounty-btn-${task.id}`}
                        className="btn-voltage nd-reel-claim-btn"
                        disabled={task.slotsLeft === 0}
                        onClick={() => onQuickClaim(task)}
                      >
                        {task.slotsLeft === 0 ? 'SOLD OUT' : 'CLAIM ON GLASSES'}
                      </button>
                    )}
                  </div>

                  {idx === 0 && visibleBounties.length > 1 && (
                    <div className="nd-reel-swipe-hint">
                      <ArrowDown size={11} />
                      <span>SWIPE FOR NEXT TASK</span>
                    </div>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {visibleBounties.length > 1 && (
        <aside className="nd-reel-desktop-nav" aria-label="Slide Navigation">
          <button
            type="button"
            id="reel-prev-btn"
            className="icon-sq-btn sm"
            disabled={safeActiveIndex === 0}
            onClick={() => {
              onTapSound();
              scrollToSlide(Math.max(0, safeActiveIndex - 1));
            }}
            aria-label="Previous task"
          >
            <ChevronUp size={15} />
          </button>

          <div className="nd-reel-dots" role="tablist" aria-label="Task position">
            {visibleBounties.map((task, idx) => (
              <button
                key={task.id}
                type="button"
                className={`nd-reel-dot ${idx === safeActiveIndex ? 'is-on' : ''}`}
                onClick={() => {
                  onTapSound();
                  scrollToSlide(idx);
                }}
                aria-label={`Jump to ${task.title}`}
              />
            ))}
          </div>

          <button
            type="button"
            id="reel-next-btn"
            className="icon-sq-btn sm"
            disabled={safeActiveIndex >= visibleBounties.length - 1}
            onClick={() => {
              onTapSound();
              scrollToSlide(Math.min(visibleBounties.length - 1, safeActiveIndex + 1));
            }}
            aria-label="Next task"
          >
            <ChevronDown size={15} />
          </button>
        </aside>
      )}
    </section>
  );
}
