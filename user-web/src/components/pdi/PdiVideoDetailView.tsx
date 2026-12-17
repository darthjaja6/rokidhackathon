import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { canonicalSkillColorStyle, skillColorStyle } from '../../data/pdiSkillPalette.ts';
import type {
  PdiCorpusBundle,
  PdiEpisode,
  PdiEventSlice,
  PdiPhaseKey,
  PdiPropertyKind,
} from '../../data/pdiTypes.ts';
import './PdiGridDetail.css';

interface PdiVideoDetailViewProps {
  corpus: PdiCorpusBundle;
  selectedEpisodeId: string;
  initialSeekS: number | null;
  initialEventId: string | null;
  onSelectEpisode: (episodeId: string, startS?: number, eventId?: string) => void;
  onBackToGrid: () => void;
  onTapSound: () => void;
}

const PROPERTY_SHORT_LABELS: Record<PdiPropertyKind, string> = {
  contact_region: 'CONTACT',
  relation: 'RELATION',
  affordance: 'AFFORDANCE',
  constraint: 'CONSTRAINT',
};

const SPEED_OPTIONS = [0.5, 1, 1.5] as const;

function formatPreciseTime(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const rem = clamped - mins * 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem.toFixed(1)}`;
}

function findBestSliceIndexAtTime(events: PdiEventSlice[], t: number): number {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i];
    const isLast = i === events.length - 1;
    const withinEnd = isLast ? t <= ev.endS + 0.05 : t < ev.endS - 0.01;
    if (t >= ev.startS - 0.02 && withinEnd) {
      return i;
    }
  }
  return -1;
}

function findNearestSliceIndex(events: PdiEventSlice[], t: number): number {
  const direct = findBestSliceIndexAtTime(events, t);
  if (direct !== -1) return direct;
  let bestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    const dist = Math.min(Math.abs(t - ev.startS), Math.abs(t - ev.endS));
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function resolveInitialSliceIndex(
  events: PdiEventSlice[],
  initialEventId: string | null,
  startTime: number
): number {
  if (initialEventId) {
    const byId = events.findIndex((ev) => ev.id === initialEventId || ev.ref === initialEventId);
    if (byId >= 0) return byId;
  }
  return findNearestSliceIndex(events, startTime);
}

function resolvePhaseAtTime(slice: PdiEventSlice, t: number): PdiPhaseKey | null {
  if (t < slice.startS - 0.04 || t > slice.endS + 0.04) return null;
  if (t < slice.actRange[0]) return 'pre';
  if (t <= slice.actRange[1] && t < slice.postRange[0]) return 'act';
  if (t >= slice.postRange[0]) return 'post';
  return 'act';
}

export function PdiVideoDetailView({
  corpus,
  selectedEpisodeId,
  initialSeekS,
  initialEventId,
  onSelectEpisode,
  onBackToGrid,
  onTapSound,
}: PdiVideoDetailViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const feedStripRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingRef = useRef<boolean>(false);

  const episodeIndex = useMemo(
    () => corpus.episodes.findIndex((ep) => ep.id === selectedEpisodeId),
    [corpus.episodes, selectedEpisodeId]
  );
  if (episodeIndex < 0) {
    throw new Error(`Unknown PDI episode "${selectedEpisodeId}"`);
  }

  const episode: PdiEpisode = corpus.episodes[episodeIndex];
  if (episode.events.length === 0) {
    throw new Error(`Selected PDI episode "${selectedEpisodeId}" has no grounded event slices`);
  }

  const initialIdx = resolveInitialSliceIndex(
    episode.events,
    initialEventId,
    initialSeekS ?? episode.events[0].startS
  );
  const startTime = initialSeekS ?? episode.events[initialIdx].startS;
  const pendingSeekRef = useRef<number | null>(startTime);

  const [currentTime, setCurrentTime] = useState<number>(startTime);
  const [selectedSliceIdx, setSelectedSliceIdx] = useState<number>(initialIdx);
  const [hoveredSkillId, setHoveredSkillId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [videoErrorEntry, setVideoErrorEntry] = useState<{
    sourceUrl: string;
    message: string;
  } | null>(null);
  const [readySourceUrl, setReadySourceUrl] = useState<string | null>(null);

  const videoError =
    videoErrorEntry?.sourceUrl === episode.videoUrl ? videoErrorEntry.message : null;
  const videoFrameReady = readySourceUrl === episode.videoUrl;

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, episode.videoUrl]);

  // 60 FPS playhead & phase synchronization while video is actively playing
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const vid = videoRef.current;
      if (vid && !vid.paused && !vid.ended) {
        const t = vid.currentTime;
        setCurrentTime(t);
        const hit = findBestSliceIndexAtTime(episode.events, t);
        if (hit !== -1) {
          setSelectedSliceIdx(hit);
        }
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, episode.events]);

  const episodeSkills = useMemo(() => {
    const counts = new Map<string, { count: number; firstIdx: number }>();
    episode.events.forEach((ev, idx) => {
      const prev = counts.get(ev.skillId);
      if (prev) {
        prev.count += 1;
      } else {
        counts.set(ev.skillId, { count: 1, firstIdx: idx });
      }
    });
    return Array.from(counts.entries()).map(([skillId, info]) => ({
      skillId,
      count: info.count,
      firstIdx: info.firstIdx,
    }));
  }, [episode.events]);

  const timeTicks = useMemo(() => {
    const dur = episode.durationS;
    return [0, 0.25, 0.5, 0.75, 1].map((r) => ({
      pct: r * 100,
      label: `${(dur * r).toFixed(dur >= 20 ? 0 : 1)}s`,
    }));
  }, [episode.durationS]);

  function applySeek(targetS: number, autoPlay = false, explicitSliceIdx?: number) {
    const clamped = Math.max(0, Math.min(episode.durationS, targetS));
    setCurrentTime(clamped);
    setSelectedSliceIdx(
      explicitSliceIdx !== undefined
        ? explicitSliceIdx
        : findNearestSliceIndex(episode.events, clamped)
    );
    const vid = videoRef.current;
    if (vid && vid.readyState >= 1) {
      vid.currentTime = clamped;
      pendingSeekRef.current = null;
      if (autoPlay) {
        void vid.play().catch(() => {
          setIsPlaying(false);
        });
      }
    } else {
      pendingSeekRef.current = clamped;
    }
  }

  const clampedSelectedIdx = Math.min(
    episode.events.length - 1,
    Math.max(0, selectedSliceIdx)
  );
  const selectedCandidate = episode.events[clampedSelectedIdx];
  const selectedContainsPlayhead =
    currentTime >= selectedCandidate.startS - 0.04 &&
    currentTime <= selectedCandidate.endS + 0.04;

  const activeSliceIdx = selectedContainsPlayhead
    ? clampedSelectedIdx
    : findNearestSliceIndex(episode.events, currentTime);
  const activeSlice = episode.events[activeSliceIdx];
  const activePhase = resolvePhaseAtTime(activeSlice, currentTime);

  const hasActiveSkill = corpus.skills.some((s) => s.id === activeSlice.skillId);
  if (!hasActiveSkill) {
    throw new Error(
      `Unknown skillId "${activeSlice.skillId}" referenced by slice "${activeSlice.id}"`
    );
  }

  // Smooth horizontal-only centering of the active slice pill below the timeline
  useEffect(() => {
    const container = feedStripRef.current;
    if (!container) return;
    const pill = container.querySelector<HTMLElement>(`[data-slice-idx="${activeSliceIdx}"]`);
    if (!pill) return;
    const targetLeft = pill.offsetLeft - container.clientWidth / 2 + pill.offsetWidth / 2;
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [activeSliceIdx]);

  const completedSlicesCount = useMemo(
    () => episode.events.filter((ev) => currentTime >= ev.endS - 0.05).length,
    [currentTime, episode.events]
  );

  function togglePlayPause() {
    onTapSound();
    const vid = videoRef.current;
    if (!vid || !episode.videoUrl) return;
    if (vid.paused) {
      void vid.play().catch((err: unknown) => {
        setVideoErrorEntry({
          sourceUrl: episode.videoUrl,
          message: err instanceof Error ? err.message : 'Playback blocked by browser.',
        });
      });
    } else {
      vid.pause();
    }
  }

  function retryVideoStream() {
    onTapSound();
    setVideoErrorEntry(null);
    setReadySourceUrl(null);
    pendingSeekRef.current = currentTime;
    videoRef.current?.load();
  }

  function stepSlice(delta: -1 | 1) {
    onTapSound();
    const nextIdx = Math.max(0, Math.min(episode.events.length - 1, activeSliceIdx + delta));
    applySeek(episode.events[nextIdx].startS, false, nextIdx);
  }

  function scrubAtClientX(clientX: number) {
    const el = timelineRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    applySeek(ratio * episode.durationS);
  }

  const liveCaptionText =
    activePhase === 'pre'
      ? activeSlice.preStateText
      : activePhase === 'act'
        ? activeSlice.actionText
        : activePhase === 'post'
          ? activeSlice.postStateText
          : activeSlice.summary;

  const phaseShortLabel =
    activePhase === 'pre'
      ? 'PRE-STATE'
      : activePhase === 'act'
        ? 'ACTION'
        : activePhase === 'post'
          ? 'POST-STATE'
          : 'BETWEEN SLICES';

  const imp = activeSlice.improvement;
  const hasCanonicalMerge = activeSlice.canonicalSkillId !== activeSlice.skillId;
  const playheadPct = Math.max(0, Math.min(100, (currentTime / episode.durationS) * 100));

  function phaseCardStateClass(key: PdiPhaseKey): string {
    if (activePhase === key) return `is-lit is-${key}`;
    if (
      (activePhase === 'act' && key === 'pre') ||
      (activePhase === 'post' && (key === 'pre' || key === 'act'))
    ) {
      return 'is-done';
    }
    return '';
  }

  return (
    <div className="pdi-view-stack">
      <div className="pdi-detail-nav">
        <div className="pdi-detail-nav-left">
          <button
            type="button"
            id="pdi-back-to-grid-btn"
            className="btn-outline-sharp sm"
            onClick={() => {
              onTapSound();
              onBackToGrid();
            }}
          >
            <ArrowLeft size={13} />
            <span>01 GRID</span>
          </button>

          <div className="pdi-ep-select-group">
            <button
              type="button"
              className="icon-sq-btn sm"
              disabled={episodeIndex === 0}
              aria-label="Previous video"
              onClick={() => {
                onTapSound();
                if (episodeIndex > 0) {
                  onSelectEpisode(corpus.episodes[episodeIndex - 1].id);
                }
              }}
            >
              <ChevronLeft size={14} />
            </button>

            <select
              id="pdi-episode-select"
              aria-label="Select indexed video episode"
              className="pdi-episode-select"
              value={episode.id}
              onChange={(e) => {
                onTapSound();
                onSelectEpisode(e.target.value);
              }}
            >
              {corpus.episodes.map((ep, idx) => (
                <option key={ep.id} value={ep.id}>
                  [{String(idx + 1).padStart(2, '0')}/{corpus.episodes.length}] {ep.title} (
                  {ep.events.length} {ep.events.length === 1 ? 'slice' : 'slices'})
                </option>
              ))}
            </select>

            <button
              type="button"
              className="icon-sq-btn sm"
              disabled={episodeIndex >= corpus.episodes.length - 1}
              aria-label="Next video"
              onClick={() => {
                onTapSound();
                if (episodeIndex < corpus.episodes.length - 1) {
                  onSelectEpisode(corpus.episodes[episodeIndex + 1].id);
                }
              }}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>

        <span className="nd-status-badge is-ready">
          {episode.source === 'rokid_glasses' && <i className="mark-sq sm" />}
          <span>{episode.sourceBadge}</span>
        </span>
      </div>

      <div className="pdi-detail-grid">
        {/* ───────── Left Column: Video + Prominent Multi-Color Slice -> Skill Visualizer ───────── */}
        <div className="pdi-detail-left">
          <div className="wf-panel pdi-player-card">
            <div className="pdi-player-viewport">
              <div className="pdi-player-frame" onClick={togglePlayPause}>
                <img
                  src={episode.thumbnailUrl}
                  alt=""
                  className={`pdi-video-poster-underlay ${videoFrameReady ? 'is-hidden' : ''}`}
                />

                <video
                  ref={videoRef}
                  src={episode.videoUrl}
                  preload="metadata"
                  playsInline
                  className="pdi-video-el"
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onEnded={() => setIsPlaying(false)}
                  onLoadedMetadata={(e) => {
                    const vid = e.currentTarget;
                    vid.playbackRate = playbackRate;
                    if (pendingSeekRef.current !== null) {
                      const target = Math.max(
                        0,
                        Math.min(vid.duration || episode.durationS, pendingSeekRef.current)
                      );
                      pendingSeekRef.current = null;
                      if (Math.abs(vid.currentTime - target) > 0.15) {
                        vid.currentTime = target;
                      }
                    }
                  }}
                  onLoadedData={() => setReadySourceUrl(episode.videoUrl)}
                  onCanPlay={() => setReadySourceUrl(episode.videoUrl)}
                  onSeeked={(e) => {
                    if (e.currentTarget.readyState >= 2) {
                      setReadySourceUrl(episode.videoUrl);
                    }
                  }}
                  onTimeUpdate={(e) => {
                    if (pendingSeekRef.current !== null) return;
                    const vid = e.currentTarget;
                    const t = vid.currentTime;
                    setCurrentTime(t);
                    if (!vid.paused) {
                      const hit = findBestSliceIndexAtTime(episode.events, t);
                      if (hit !== -1) {
                        setSelectedSliceIdx(hit);
                      }
                    }
                  }}
                  onError={() => {
                    setVideoErrorEntry({
                      sourceUrl: episode.videoUrl,
                      message: `Failed to stream video "${episode.videoUrl}".`,
                    });
                  }}
                />

                <div className="pdi-hud-tl" style={skillColorStyle(activeSlice.skillId)}>
                  <i className="pdi-skill-dot lg" />
                  <span className="pdi-hud-skill">{activeSlice.skillId}</span>
                  {hasCanonicalMerge && (
                    <span
                      className="pdi-lineage-chip is-hud"
                      style={canonicalSkillColorStyle(activeSlice.canonicalSkillId)}
                    >
                      → {activeSlice.canonicalSkillId}
                    </span>
                  )}
                  <span
                    className={`pdi-choice-tag ${activeSlice.choice === 'CREATE' ? 'is-create' : ''}`}
                  >
                    {activeSlice.choice}
                  </span>
                </div>

                <div className={`pdi-hud-tr ${activePhase ? `is-${activePhase}` : ''}`}>
                  <i className="pdi-phase-dot" />
                  <span>{phaseShortLabel}</span>
                </div>

                <div className="pdi-hud-caption" style={skillColorStyle(activeSlice.skillId)}>
                  <p>{liveCaptionText}</p>
                </div>
              </div>
            </div>

            {videoError && (
              <div className="pdi-error-banner" role="alert">
                <span>{videoError}</span>
                <button type="button" className="btn-outline-sharp sm" onClick={retryVideoStream}>
                  RETRY STREAM
                </button>
              </div>
            )}

            <div className="pdi-transport-bar">
              <div className="pdi-transport-btns">
                <button
                  type="button"
                  id="pdi-play-toggle-btn"
                  className="btn-voltage sm"
                  disabled={!episode.videoUrl}
                  onClick={togglePlayPause}
                >
                  {isPlaying ? <Pause size={13} /> : <Play size={13} />}
                  <span>{isPlaying ? 'PAUSE' : 'PLAY'}</span>
                </button>

                <button
                  type="button"
                  id="pdi-prev-slice-btn"
                  className="btn-outline-sharp sm"
                  disabled={activeSliceIdx === 0}
                  onClick={() => stepSlice(-1)}
                >
                  <SkipBack size={13} />
                  <span>PREV</span>
                </button>

                <button
                  type="button"
                  id="pdi-next-slice-btn"
                  className="btn-outline-sharp sm"
                  disabled={activeSliceIdx >= episode.events.length - 1}
                  onClick={() => stepSlice(1)}
                >
                  <span>NEXT</span>
                  <SkipForward size={13} />
                </button>
              </div>

              <div className="pdi-transport-right">
                <div className="pdi-speed-pills" role="group" aria-label="Playback speed">
                  {SPEED_OPTIONS.map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      className={`pdi-speed-btn ${playbackRate === spd ? 'is-on' : ''}`}
                      onClick={() => {
                        onTapSound();
                        setPlaybackRate(spd);
                      }}
                    >
                      {spd}×
                    </button>
                  ))}
                </div>

                <span className="pdi-clock-readout">
                  {formatPreciseTime(currentTime)} / {formatPreciseTime(episode.durationS)}
                </span>
              </div>
            </div>

            {/* ─── HERO BELOW-VIDEO SLICE -> SKILL VISUALIZER ─── */}
            <div className="pdi-below-video-stage">
              <div className="pdi-ep-skill-legend">
                <span className="mono-label soft">VIDEO SKILLS ({episodeSkills.length})</span>

                <div className="pdi-ep-skill-chips">
                  {episodeSkills.map((es) => {
                    const isCurrentSkill = es.skillId === activeSlice.skillId;
                    return (
                      <button
                        key={es.skillId}
                        type="button"
                        className={`pdi-ep-skill-chip ${isCurrentSkill ? 'is-current' : ''}`}
                        style={skillColorStyle(es.skillId)}
                        onMouseEnter={() => setHoveredSkillId(es.skillId)}
                        onMouseLeave={() => setHoveredSkillId(null)}
                        onClick={() => {
                          onTapSound();
                          const targetEv = episode.events[es.firstIdx];
                          applySeek(targetEv.startS, false, es.firstIdx);
                        }}
                      >
                        <i className="pdi-skill-dot" />
                        <code>{es.skillId}</code>
                        <span className="pdi-chip-count">×{es.count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pdi-ruler-row" aria-hidden="true">
                {timeTicks.map((tk) => (
                  <span key={tk.pct} className="pdi-ruler-tick">
                    {tk.label}
                  </span>
                ))}
              </div>

              <div
                ref={timelineRef}
                id="pdi-timeline-track"
                className="pdi-timeline-track"
                role="slider"
                aria-label="Episode slice-to-skill timeline"
                aria-valuemin={0}
                aria-valuemax={episode.durationS}
                aria-valuenow={Number(currentTime.toFixed(1))}
                tabIndex={0}
                onPointerDown={(e) => {
                  isScrubbingRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  scrubAtClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (!isScrubbingRef.current) return;
                  scrubAtClientX(e.clientX);
                }}
                onPointerUp={(e) => {
                  if (isScrubbingRef.current) {
                    isScrubbingRef.current = false;
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }}
                onPointerCancel={() => {
                  isScrubbingRef.current = false;
                }}
                onLostPointerCapture={() => {
                  isScrubbingRef.current = false;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    applySeek(currentTime + 0.5);
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    applySeek(currentTime - 0.5);
                  }
                }}
              >
                <div className="pdi-timeline-rail" />

                {episode.events.map((ev, idx) => {
                  const leftPct = (ev.startS / episode.durationS) * 100;
                  const widthPct = Math.max(
                    1.2,
                    Math.min(100 - leftPct, ((ev.endS - ev.startS) / episode.durationS) * 100)
                  );
                  const span = Math.max(0.05, ev.endS - ev.startS);

                  const preWidth = Math.min(
                    100,
                    Math.max(8, ((ev.preRange[1] - ev.preRange[0]) / span) * 100)
                  );
                  const preLeft = Math.min(
                    100 - preWidth,
                    Math.max(0, ((ev.preRange[0] - ev.startS) / span) * 100)
                  );

                  const actWidth = Math.min(
                    100,
                    Math.max(10, ((ev.actRange[1] - ev.actRange[0]) / span) * 100)
                  );
                  const actLeft = Math.min(
                    100 - actWidth,
                    Math.max(0, ((ev.actRange[0] - ev.startS) / span) * 100)
                  );

                  const postWidth = Math.min(
                    100,
                    Math.max(8, ((ev.postRange[1] - ev.postRange[0]) / span) * 100)
                  );
                  const postLeft = Math.min(
                    100 - postWidth,
                    Math.max(0, ((ev.postRange[0] - ev.startS) / span) * 100)
                  );

                  const isSel = idx === activeSliceIdx;
                  const isDimmed = hoveredSkillId !== null && hoveredSkillId !== ev.skillId;

                  return (
                    <div
                      key={ev.id}
                      className={[
                        'pdi-timeline-seg',
                        isSel ? 'is-active' : '',
                        isDimmed ? 'is-dimmed' : '',
                        ev.choice === 'CREATE' ? 'is-create' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      style={{
                        ...skillColorStyle(ev.skillId),
                        left: `${leftPct}%`,
                        width: `${widthPct}%`,
                      }}
                      title={`#${idx + 1} ${ev.skillId} (${ev.choice} · +${ev.improvement.deltaPct.toFixed(1)}%)`}
                    >
                      {widthPct >= 10.5 && (
                        <span className="pdi-seg-label">{ev.skillId}</span>
                      )}

                      <span
                        className="pdi-seg-phase is-pre"
                        style={{ left: `${preLeft}%`, width: `${preWidth}%` }}
                      />
                      <span
                        className="pdi-seg-phase is-act"
                        style={{ left: `${actLeft}%`, width: `${actWidth}%` }}
                      />
                      <span
                        className="pdi-seg-phase is-post"
                        style={{ left: `${postLeft}%`, width: `${postWidth}%` }}
                      />
                    </div>
                  );
                })}

                <div className="pdi-playhead" style={{ left: `${playheadPct}%` }} />
              </div>

              <div className="pdi-scrubber-legend">
                <div className="pdi-phase-key">
                  <span className="pdi-key-item is-pre">
                    <i /> Pre-State
                  </span>
                  <span className="pdi-key-item is-act">
                    <i /> Action
                  </span>
                  <span className="pdi-key-item is-post">
                    <i /> Post-State
                  </span>
                  <span className="pdi-key-item is-create">
                    <i /> New Skill (CREATE)
                  </span>
                </div>

                <span className="mono-label soft">
                  {completedSlicesCount}/{episode.events.length} SLICES
                </span>
              </div>

              {/* Horizontal Auto-Scrolling Slice -> Skill Cards */}
              <div ref={feedStripRef} className="pdi-feed-strip">
                {episode.events.map((ev, idx) => {
                  const isSel = idx === activeSliceIdx;
                  const isPast = !isSel && currentTime >= ev.endS - 0.04;
                  const isDimmed = hoveredSkillId !== null && hoveredSkillId !== ev.skillId;

                  return (
                    <button
                      key={ev.id}
                      type="button"
                      id={`pdi-slice-row-${idx}`}
                      data-slice-idx={idx}
                      className={[
                        'pdi-feed-pill',
                        isSel ? 'is-active' : '',
                        isPast ? 'is-past' : '',
                        isDimmed ? 'is-dimmed' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      style={skillColorStyle(ev.skillId)}
                      onClick={() => {
                        onTapSound();
                        applySeek(ev.startS, false, idx);
                      }}
                    >
                      <div className="pdi-feed-pill-top">
                        <span className="pdi-feed-idx">
                          #{String(idx + 1).padStart(2, '0')} · {ev.startS.toFixed(1)}–
                          {ev.endS.toFixed(1)}s
                        </span>
                        <span
                          className={`pdi-choice-tag ${ev.choice === 'CREATE' ? 'is-create' : ''}`}
                        >
                          {ev.choice}
                        </span>
                      </div>

                      <div className="pdi-feed-pill-mid">
                        <span className="pdi-feed-skill">
                          <i className="pdi-skill-dot" />
                          <code>{ev.skillId}</code>
                        </span>
                        <span className="pdi-gain-chip">
                          +{ev.improvement.deltaPct.toFixed(1)}%
                        </span>
                      </div>

                      <div className="pdi-feed-pill-target">
                        {ev.improvement.newObjectMorphology}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* ───────── Right Column: Unified Visual Skill Grounding & Live 3-Phase Inspector ───────── */}
        <div className="pdi-detail-right">
          <div className="wf-panel pdi-exp-panel" style={skillColorStyle(activeSlice.skillId)}>
            <div className="pdi-exp-header">
              <div className="pdi-exp-meta">
                <span className="mono-label soft">
                  SLICE {String(activeSliceIdx + 1).padStart(2, '0')} /{' '}
                  {String(episode.events.length).padStart(2, '0')} ·{' '}
                  {activeSlice.startS.toFixed(1)}s → {activeSlice.endS.toFixed(1)}s
                </span>
                <strong className="pdi-exp-transfer">{imp.newObjectMorphology}</strong>
              </div>

              <div className="pdi-skill-badge-group">
                <div
                  className={`pdi-skill-hero-badge ${activeSlice.choice === 'CREATE' ? 'is-create' : ''}`}
                >
                  <span className="pdi-hero-choice">{activeSlice.choice}</span>
                  <code>{activeSlice.skillId}</code>
                </div>
                {hasCanonicalMerge && (
                  <span
                    className="pdi-lineage-chip"
                    style={canonicalSkillColorStyle(activeSlice.canonicalSkillId)}
                    title={`Distilled into canonical skill "${activeSlice.canonicalSkillId}"`}
                  >
                    → {activeSlice.canonicalSkillId}
                  </span>
                )}
              </div>
            </div>

            {/* Compact Visual Skill Readiness Lift Meter */}
            <div className="pdi-lift-meter">
              <div className="pdi-lift-top">
                <span className="mono-label soft">
                  SKILL READINESS · #{imp.instanceOrdinal}/{imp.totalSkillInstances}
                </span>

                <div className="pdi-readiness-nums">
                  <span className="mono-label">
                    {imp.readinessBeforePct.toFixed(1)}% → {imp.readinessAfterPct.toFixed(1)}%
                  </span>
                  <span className="pdi-delta-badge">+{imp.deltaPct.toFixed(1)}%</span>
                </div>
              </div>

              <div
                className="pdi-dual-bar-track"
                aria-label="Skill readiness gain from current slice"
              >
                <div
                  className="pdi-dual-bar-prior"
                  style={{ width: `${Math.min(100, imp.readinessBeforePct)}%` }}
                />
                <div
                  className="pdi-dual-bar-delta"
                  style={{
                    width: `${Math.max(1.2, Math.min(100 - imp.readinessBeforePct, imp.deltaPct))}%`,
                  }}
                />
              </div>

              {imp.constraintGains[0] && (
                <div className="pdi-lift-gain-line">{imp.constraintGains[0]}</div>
              )}
            </div>

            {/* Live Color-Coded Pre-State -> Action -> Post-State Cards */}
            <div className="pdi-phase-stack">
              <button
                type="button"
                className={`pdi-phase-card ${phaseCardStateClass('pre')}`}
                onClick={() => {
                  onTapSound();
                  applySeek(activeSlice.preRange[0], false, activeSliceIdx);
                }}
              >
                <div className="pdi-phase-card-top">
                  <span className="pdi-phase-title is-pre">● 1. PRE-STATE</span>
                  <span className="mono-label soft">
                    {activeSlice.preRange[0].toFixed(1)}s – {activeSlice.preRange[1].toFixed(1)}s
                  </span>
                </div>
                <p>{activeSlice.preStateText}</p>
              </button>

              <button
                type="button"
                className={`pdi-phase-card ${phaseCardStateClass('act')}`}
                onClick={() => {
                  onTapSound();
                  applySeek(activeSlice.actRange[0], false, activeSliceIdx);
                }}
              >
                <div className="pdi-phase-card-top">
                  <span className="pdi-phase-title is-act">● 2. ACTION</span>
                  <span className="mono-label soft">
                    {activeSlice.actRange[0].toFixed(1)}s – {activeSlice.actRange[1].toFixed(1)}s
                  </span>
                </div>
                <p>{activeSlice.actionText}</p>
              </button>

              <button
                type="button"
                className={`pdi-phase-card ${phaseCardStateClass('post')}`}
                onClick={() => {
                  onTapSound();
                  applySeek(activeSlice.postRange[0], false, activeSliceIdx);
                }}
              >
                <div className="pdi-phase-card-top">
                  <span className="pdi-phase-title is-post">● 3. POST-STATE</span>
                  <span className="mono-label soft">
                    {activeSlice.postRange[0].toFixed(1)}s – {activeSlice.postRange[1].toFixed(1)}s
                  </span>
                </div>
                <p>{activeSlice.postStateText}</p>
              </button>
            </div>

            {/* Compact Typed Role Chips & Physical Badges */}
            <div className="pdi-grounding-compact">
              <div className="pdi-role-chip-row">
                {activeSlice.bindings.map((b) => (
                  <span key={`${b.role}-${b.label}`} className="pdi-role-chip">
                    <b>{b.role}</b>
                    <span>{b.label}</span>
                  </span>
                ))}
              </div>

              <div className="pdi-prop-compact-list">
                {activeSlice.properties.map((prop, pIdx) => (
                  <div key={`${prop.kind}-${pIdx}`} className="pdi-prop-compact-row">
                    <span className={`pdi-prop-badge is-${prop.kind}`}>
                      {PROPERTY_SHORT_LABELS[prop.kind]}
                    </span>
                    <span className={`pdi-epistemic-badge is-${prop.epistemic}`}>
                      {prop.epistemic}
                    </span>
                    <span className="pdi-prop-compact-text">{prop.text}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ───────── Compact Cross-Video Skill Palette Ribbon ───────── */}
      <div className="wf-panel pdi-library-panel">
        <div className="wf-panel-head">
          <span className="mono-label">SKILL LIBRARY ({corpus.skills.length})</span>
          <span className="mono-label soft">CLICK SKILL TO JUMP TO SAMPLE</span>
        </div>

        <div className="pdi-library-grid">
          {corpus.skills.map((sk) => {
            const isCurrent = sk.id === activeSlice.skillId;
            return (
              <button
                key={sk.id}
                type="button"
                id={`pdi-lib-skill-${sk.id}`}
                className={`pdi-lib-chip ${isCurrent ? 'is-current' : ''}`}
                style={skillColorStyle(sk.id)}
                onClick={() => {
                  onTapSound();
                  if (sk.sampleEpisodeId === episode.id) {
                    const hitIdx = episode.events.findIndex((ev) => ev.id === sk.sampleEventId);
                    applySeek(sk.sampleStartS, true, hitIdx >= 0 ? hitIdx : undefined);
                  } else {
                    onSelectEpisode(sk.sampleEpisodeId, sk.sampleStartS, sk.sampleEventId);
                  }
                }}
              >
                <div className="pdi-lib-chip-top">
                  <span className="pdi-lib-name">
                    <i className="pdi-skill-dot" />
                    <code>{sk.id}</code>
                  </span>
                  <span className="mono-label soft">×{sk.eventCount}</span>
                </div>

                <div className="pdi-lib-bar">
                  <span style={{ width: `${Math.min(100, sk.readinessPct)}%` }} />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
