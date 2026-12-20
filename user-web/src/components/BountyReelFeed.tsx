import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { lookupStation } from '../data/mockData';
import type { BountyTask, SceneId, SceneSector } from '../types';

const SHORT_SECTOR_LABELS: Record<SceneId, string> = {
  home: 'Kitchen',
  dining: 'Dining',
  retail: 'Retail',
  factory: 'Factory',
  warehouse: 'Warehouse',
  wetlab: 'Wet Lab',
};

interface BountyReelFeedProps {
  sectors: SceneSector[];
  bounties: BountyTask[];
  boostedTaskIds: Set<string>;
  activeTaskId: string | null;
  isModalOpen: boolean;
  onOpenDetails: (task: BountyTask) => void;
  onQuickClaim: (task: BountyTask) => void;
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
    <section className="cs-reel-stage" aria-label="Task Feed">
      <div className="cs-reel-filters" role="tablist" aria-label="Filter tasks by room">
        <button
          type="button"
          role="tab"
          id="reel-scene-all"
          aria-selected={sceneFilter === 'all'}
          className={`cs-filter-pill ${sceneFilter === 'all' ? 'is-on' : ''}`}
          onClick={() => handleChangeFilter('all')}
        >
          All
        </button>

        {activeSectors.map((sec) => (
          <button
            key={sec.id}
            type="button"
            role="tab"
            id={`reel-scene-${sec.id}`}
            aria-selected={sceneFilter === sec.id}
            className={`cs-filter-pill ${sceneFilter === sec.id ? 'is-on' : ''}`}
            onClick={() => handleChangeFilter(sec.id)}
          >
            {SHORT_SECTOR_LABELS[sec.id]}
          </button>
        ))}
      </div>

      <div className="cs-reel-body">
        <div ref={trackRef} className="cs-reel-track" tabIndex={0} aria-label="Vertical task feed">
          {visibleBounties.map((task, idx) => {
            const isActive = idx === safeActiveIndex;
            const isClaimed = task.id === activeTaskId;
            const isBoosted = boostedTaskIds.has(task.id);
            const { sector } = lookupStation(sectors, task.sceneId, task.stationId);
            const propsLine = task.requiredProps.slice(0, 3).join(' · ');

            return (
              <article
                key={task.id}
                ref={(el) => {
                  slideRefs.current[idx] = el;
                }}
                data-slide-index={idx}
                id={`bounty-slide-${task.id}`}
                className={`cs-reel-slide ${isActive ? 'is-active' : ''}`}
              >
                <div className="cs-reel-card">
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
                      className="cs-reel-media"
                    />
                  ) : (
                    <img
                      src={task.thumbnail}
                      alt={task.title}
                      loading={idx <= 2 ? 'eager' : 'lazy'}
                      className="cs-reel-media"
                    />
                  )}

                  <div className="cs-reel-scrim" aria-hidden="true" />

                  <div className="cs-reel-top-pills">
                    <span className="cs-frosted-pill">{sector.name}</span>
                    <div className="cs-reel-top-right">
                      {isBoosted && <span className="cs-frosted-pill is-money">Bonus</span>}
                      <span className="cs-frosted-pill">{task.duration}</span>
                    </div>
                  </div>

                  <div className="cs-reel-overlay">
                    <div
                      role="button"
                      tabIndex={0}
                      id={`reel-expand-area-${task.id}`}
                      className="cs-reel-summary"
                      onClick={() => onOpenDetails(task)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onOpenDetails(task);
                        }
                      }}
                    >
                      <div className="cs-reel-pay-row">
                        <b className="cs-reel-pay">${task.payout.toFixed(2)}</b>
                        <span className="cs-reel-slots">{task.slotsLeft} spots left</span>
                      </div>

                      <h2 className="cs-reel-title">{task.title}</h2>
                      <p className="cs-reel-props">{propsLine}</p>
                    </div>

                    <div className="cs-reel-cta-row">
                      <button
                        type="button"
                        id={`reel-details-btn-${task.id}`}
                        className="cs-frosted-btn"
                        onClick={() => onOpenDetails(task)}
                      >
                        Steps
                      </button>

                      {isClaimed ? (
                        <button
                          type="button"
                          id={`active-bounty-btn-${task.id}`}
                          className="cs-btn-money cs-reel-claim-btn"
                          onClick={onGoToStatus}
                        >
                          <Check size={15} />
                          <span>On Glasses</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          id={`claim-bounty-btn-${task.id}`}
                          className="cs-btn-primary cs-reel-claim-btn"
                          disabled={task.slotsLeft === 0}
                          onClick={() => onQuickClaim(task)}
                        >
                          <span>{task.slotsLeft === 0 ? 'Full' : 'Claim on Glasses'}</span>
                          {task.slotsLeft > 0 && <ArrowRight size={15} />}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {visibleBounties.length > 1 && (
          <aside className="cs-reel-desktop-nav" aria-label="Task navigation">
            <button
              type="button"
              id="reel-prev-btn"
              className="cs-icon-btn"
              disabled={safeActiveIndex === 0}
              onClick={() => {
                onTapSound();
                scrollToSlide(Math.max(0, safeActiveIndex - 1));
              }}
              aria-label="Previous task"
            >
              <ChevronUp size={18} />
            </button>

            <button
              type="button"
              id="reel-next-btn"
              className="cs-icon-btn"
              disabled={safeActiveIndex >= visibleBounties.length - 1}
              onClick={() => {
                onTapSound();
                scrollToSlide(Math.min(visibleBounties.length - 1, safeActiveIndex + 1));
              }}
              aria-label="Next task"
            >
              <ChevronDown size={18} />
            </button>
          </aside>
        )}
      </div>
    </section>
  );
}
