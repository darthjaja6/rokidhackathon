import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Trophy } from 'lucide-react';
import { skillColorStyle } from '../data/pdiSkillPalette';
import type {
  PdiCorpusBundle,
  PdiEpisode,
  PdiEventSlice,
  PdiPhaseKey,
  PdiPhysicalProperty,
  PdiPropertyKind,
} from '../data/pdiTypes';
import type { SceneId, SceneLeaderboard, SceneSector } from '../types';

interface LeaderboardPanelProps {
  sectors: SceneSector[];
  leaderboards: SceneLeaderboard[];
  onJumpToScene: (sceneId: SceneId) => void;
  onTapSound: () => void;
}

interface EpisodeCanonicalSkillSummary {
  canonicalId: string;
  count: number;
  firstIdx: number;
  peakReadinessPct: number;
}

const PROPERTY_PRIORITY: Record<PdiPropertyKind, number> = {
  contact_region: 0,
  constraint: 1,
  affordance: 2,
  relation: 3,
};

const PROPERTY_BADGE_LABELS: Record<PdiPropertyKind, string> = {
  contact_region: 'CONTACT',
  constraint: 'CONSTRAINT',
  affordance: 'AFFORDANCE',
  relation: 'RELATION',
};

const PHASE_BADGE_LABELS: Record<PdiPhaseKey, string> = {
  pre: 'PRE-STATE',
  act: 'ACTION',
  post: 'POST-STATE',
};

function formatClock(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const rem = clamped - mins * 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem.toFixed(1)}`;
}

function findActiveSliceIndexAtTime(events: PdiEventSlice[], t: number): number {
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
  const hit = findActiveSliceIndexAtTime(events, t);
  if (hit !== -1) return hit;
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

function resolvePhaseAtTime(slice: PdiEventSlice, t: number): PdiPhaseKey | null {
  if (t < slice.startS - 0.04 || t > slice.endS + 0.04) return null;
  if (t < slice.actRange[0]) return 'pre';
  if (t < slice.postRange[0]) return 'act';
  return 'post';
}

function selectPrimaryAssertion(properties: PdiPhysicalProperty[]): PdiPhysicalProperty {
  if (properties.length === 0) {
    throw new Error('PDI slice is missing physical properties');
  }
  let best = properties[0];
  for (let i = 1; i < properties.length; i += 1) {
    const candidate = properties[i];
    const bestScore =
      (best.epistemic === 'observed' ? 0 : 10) + PROPERTY_PRIORITY[best.kind];
    const candidateScore =
      (candidate.epistemic === 'observed' ? 0 : 10) + PROPERTY_PRIORITY[candidate.kind];
    if (candidateScore < bestScore) {
      best = candidate;
    }
  }
  return best;
}

interface ChampionEpisodeStageProps {
  episode: PdiEpisode;
  sectorName: string;
  championHandle: string;
  onTapSound: () => void;
}

function ChampionEpisodeStage({
  episode,
  sectorName,
  championHandle,
  onTapSound,
}: ChampionEpisodeStageProps) {
  if (episode.events.length === 0) {
    throw new Error(`Champion episode "${episode.id}" has zero grounded event slices`);
  }

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingRef = useRef<boolean>(false);

  const [currentTime, setCurrentTime] = useState<number>(episode.events[0].startS);
  const [selectedSliceIdx, setSelectedSliceIdx] = useState<number>(0);
  const [hoveredCanonicalId, setHoveredCanonicalId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const episodeMetrics = useMemo(() => {
    const byCanonical = new Map<string, EpisodeCanonicalSkillSummary>();
    let totalClaims = 0;
    let observedClaims = 0;
    let peakReadinessPct = 0;
    let peakSkillId = episode.events[0].canonicalSkillId;

    episode.events.forEach((ev, idx) => {
      const cid = ev.canonicalSkillId;
      const afterPct = ev.improvement.readinessAfterPct;
      if (afterPct > peakReadinessPct) {
        peakReadinessPct = afterPct;
        peakSkillId = cid;
      }

      const existing = byCanonical.get(cid);
      if (!existing) {
        byCanonical.set(cid, {
          canonicalId: cid,
          count: 1,
          firstIdx: idx,
          peakReadinessPct: afterPct,
        });
      } else {
        existing.count += 1;
        if (afterPct > existing.peakReadinessPct) {
          existing.peakReadinessPct = afterPct;
        }
      }

      for (const prop of ev.properties) {
        totalClaims += 1;
        if (prop.epistemic === 'observed') {
          observedClaims += 1;
        }
      }
    });

    const skills = Array.from(byCanonical.values()).sort(
      (a, b) => b.count - a.count || a.firstIdx - b.firstIdx
    );

    return {
      skills,
      totalClaims,
      observedClaims,
      peakReadinessPct,
      peakSkillId,
    };
  }, [episode.events]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const vid = videoRef.current;
      if (vid && !vid.paused && !vid.ended) {
        const t = vid.currentTime;
        setCurrentTime(t);
        const hit = findActiveSliceIndexAtTime(episode.events, t);
        if (hit !== -1) {
          setSelectedSliceIdx(hit);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, episode.events]);

  const activeSlice = episode.events[selectedSliceIdx];
  const livePhase = resolvePhaseAtTime(activeSlice, currentTime);
  const primaryClaim = selectPrimaryAssertion(activeSlice.properties);
  const playheadPct = Math.min(100, Math.max(0, (currentTime / episode.durationS) * 100));
  const pendingSeekRef = useRef<number | null>(null);

  function seekToTime(nextTime: number, explicitSliceIdx?: number) {
    const clamped = Math.max(0, Math.min(episode.durationS, nextTime));
    setCurrentTime(clamped);
    const resolvedIdx =
      explicitSliceIdx !== undefined
        ? explicitSliceIdx
        : findNearestSliceIndex(episode.events, clamped);
    setSelectedSliceIdx(resolvedIdx);
    const vid = videoRef.current;
    if (vid && vid.readyState >= 1) {
      pendingSeekRef.current = null;
      vid.currentTime = clamped;
    } else {
      pendingSeekRef.current = clamped;
    }
  }

  function scrubAtClientX(clientX: number) {
    const track = timelineRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    seekToTime(ratio * episode.durationS);
  }

  return (
    <article className="lb-showcase-card" aria-label="Top Indexed Contributor Recording">
      <div className="lb-video-frame has-ticks">
        <video
          ref={videoRef}
          src={episode.videoUrl}
          poster={episode.thumbnailUrl}
          autoPlay
          loop
          muted
          playsInline
          controls
          className="lb-video"
          onLoadedMetadata={(e) => {
            if (pendingSeekRef.current !== null) {
              e.currentTarget.currentTime = pendingSeekRef.current;
              pendingSeekRef.current = null;
            }
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            setCurrentTime(t);
            const hit = findActiveSliceIndexAtTime(episode.events, t);
            if (hit !== -1) {
              setSelectedSliceIdx(hit);
            }
          }}
        />
        <span className="nd-cam-chip">
          #01 · {sectorName.toUpperCase()} · @{championHandle}
        </span>

        <div
          className="lb-live-hud"
          style={skillColorStyle(activeSlice.canonicalSkillId)}
        >
          <span className="lb-live-skill">
            <i className="lb-skill-dot" />
            <code>{activeSlice.canonicalSkillId}</code>
          </span>
          <span className={`lb-phase-pill ${livePhase ? `is-${livePhase}` : ''}`}>
            {livePhase ? PHASE_BADGE_LABELS[livePhase] : 'OBSERVING'}
          </span>
        </div>
      </div>

      <div className="lb-pdi-stage">
        <div className="lb-skill-bar">
          <div className="lb-skill-chips" role="group" aria-label="Distilled skills in recording">
            {episodeMetrics.skills.map((sk) => {
              const isCurrent = sk.canonicalId === activeSlice.canonicalSkillId;
              return (
                <button
                  key={sk.canonicalId}
                  type="button"
                  className={`lb-skill-chip ${isCurrent ? 'is-current' : ''}`}
                  style={skillColorStyle(sk.canonicalId)}
                  onMouseEnter={() => setHoveredCanonicalId(sk.canonicalId)}
                  onMouseLeave={() => setHoveredCanonicalId(null)}
                  onClick={() => {
                    onTapSound();
                    const firstEv = episode.events[sk.firstIdx];
                    seekToTime(firstEv.startS, sk.firstIdx);
                  }}
                >
                  <i className="lb-skill-dot" />
                  <code>{sk.canonicalId}</code>
                  <span className="lb-chip-mult">×{sk.count}</span>
                </button>
              );
            })}
          </div>

          <span className="lb-clock">
            {formatClock(currentTime)} / {formatClock(episode.durationS)}
          </span>
        </div>

        <div
          ref={timelineRef}
          id="lb-pdi-timeline"
          className="lb-timeline-track"
          role="slider"
          aria-label="Grounded skill-slice timeline"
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
              seekToTime(currentTime + 0.5);
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              seekToTime(currentTime - 0.5);
            }
          }}
        >
          <div className="lb-timeline-rail" />

          {episode.events.map((ev, idx) => {
            const span = ev.endS - ev.startS;
            if (span <= 0) {
              throw new Error(`Invalid non-positive slice span on "${episode.id}/${ev.id}"`);
            }
            const leftPct = (ev.startS / episode.durationS) * 100;
            const widthPct = Math.max(
              1.4,
              Math.min(100 - leftPct, (span / episode.durationS) * 100)
            );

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

            const isSel = idx === selectedSliceIdx;
            const isDimmed =
              hoveredCanonicalId !== null && hoveredCanonicalId !== ev.canonicalSkillId;

            return (
              <div
                key={ev.id}
                className={[
                  'lb-timeline-seg',
                  isSel ? 'is-active' : '',
                  isDimmed ? 'is-dimmed' : '',
                  ev.choice === 'CREATE' ? 'is-create' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{
                  ...skillColorStyle(ev.canonicalSkillId),
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                }}
              >
                {widthPct >= 12 && (
                  <span className="lb-seg-label">{ev.canonicalSkillId}</span>
                )}
                <span
                  className="lb-seg-phase is-pre"
                  style={{ left: `${preLeft}%`, width: `${preWidth}%` }}
                />
                <span
                  className="lb-seg-phase is-act"
                  style={{ left: `${actLeft}%`, width: `${actWidth}%` }}
                />
                <span
                  className="lb-seg-phase is-post"
                  style={{ left: `${postLeft}%`, width: `${postWidth}%` }}
                />
              </div>
            );
          })}

          <div className="lb-playhead" style={{ left: `${playheadPct}%` }} />
        </div>

        <div className="lb-phase-legend">
          <div className="lb-phase-keys">
            <span className="lb-key-item is-pre">
              <i /> PRE-STATE
            </span>
            <span className="lb-key-item is-act">
              <i /> ACTION
            </span>
            <span className="lb-key-item is-post">
              <i /> POST-STATE
            </span>
          </div>

          <span className="mono-label soft">
            SLICE {String(selectedSliceIdx + 1).padStart(2, '0')} /{' '}
            {String(episode.events.length).padStart(2, '0')}
          </span>
        </div>

        <div
          className="lb-slice-card"
          style={skillColorStyle(activeSlice.canonicalSkillId)}
        >
          <div className="lb-slice-head">
            <div className="lb-slice-head-left">
              <span className="mono-label">
                #{String(selectedSliceIdx + 1).padStart(2, '0')} ·{' '}
                {activeSlice.startS.toFixed(1)}–{activeSlice.endS.toFixed(1)}s
              </span>
              <span
                className={`lb-choice-badge ${activeSlice.choice === 'CREATE' ? 'is-create' : ''}`}
              >
                {activeSlice.choice} · {activeSlice.canonicalSkillId}
              </span>
            </div>

            <div className="lb-slice-lift">
              <span className="mono-label soft">
                {activeSlice.improvement.readinessBeforePct.toFixed(1)}% →{' '}
                {activeSlice.improvement.readinessAfterPct.toFixed(1)}%
              </span>
              <b className="lb-delta-pill">
                +{activeSlice.improvement.deltaPct.toFixed(1)}%
              </b>
            </div>
          </div>

          <div className="lb-claim-row">
            <span className={`lb-prop-badge is-${primaryClaim.kind}`}>
              {PROPERTY_BADGE_LABELS[primaryClaim.kind]}
            </span>
            <p className="lb-claim-text">{primaryClaim.text}</p>
          </div>
        </div>
      </div>

      <div className="lb-showcase-foot">
        <div className="lb-foot-title-wrap">
          <div className="eyebrow-row">
            <i className="mark-sq sm" />
            <span className="mono-label">
              TOP INDEXED · {episode.sourceBadge}
            </span>
          </div>
          <h2 className="lb-showcase-title">{episode.title}</h2>
        </div>

        <div className="lb-eval-kpis" aria-label="Physical Data Index Model Evaluation">
          <div className="lb-kpi-cell">
            <span className="mono-label soft">GROUNDED SLICES</span>
            <b className="lb-kpi-val">{episode.events.length}</b>
            <span className="lb-kpi-sub">{episodeMetrics.skills.length} SKILLS</span>
          </div>

          <div className="lb-kpi-cell">
            <span className="mono-label soft">PHYSICAL CLAIMS</span>
            <b className="lb-kpi-val">
              {episodeMetrics.observedClaims}/{episodeMetrics.totalClaims}
            </b>
            <span className="lb-kpi-sub">OBSERVED</span>
          </div>

          <div className="lb-kpi-cell is-accent">
            <span className="mono-label soft">PEAK READINESS</span>
            <b className="lb-kpi-val">{episodeMetrics.peakReadinessPct.toFixed(1)}%</b>
            <span className="lb-kpi-sub">{episodeMetrics.peakSkillId}</span>
          </div>
        </div>
      </div>
    </article>
  );
}

export function LeaderboardPanel({
  sectors,
  leaderboards,
  onJumpToScene,
  onTapSound,
}: LeaderboardPanelProps) {
  if (leaderboards.length === 0) {
    throw new Error('SCENE_LEADERBOARDS must contain at least one scene leaderboard');
  }

  const activeSectors = useMemo(
    () => sectors.filter((s) => s.status === 'ACTIVE'),
    [sectors]
  );

  const [selectedSceneId, setSelectedSceneId] = useState<SceneId>(leaderboards[0].sceneId);
  const [corpus, setCorpus] = useState<PdiCorpusBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadCorpus() {
      const res = await fetch('/pdi/corpus.json', {
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading /pdi/corpus.json`);
      }
      const bundle = (await res.json()) as PdiCorpusBundle;
      if (!Array.isArray(bundle.episodes) || bundle.episodes.length === 0) {
        throw new Error('/pdi/corpus.json contains zero indexed episodes');
      }
      if (controller.signal.aborted) return;
      setLoadError(null);
      setCorpus(bundle);
    }

    loadCorpus().catch((err: unknown) => {
      if (controller.signal.aborted) return;
      setLoadError(err instanceof Error ? err.message : String(err));
    });

    return () => {
      controller.abort();
    };
  }, [reloadNonce]);

  const currentBoard = useMemo(() => {
    const found = leaderboards.find((lb) => lb.sceneId === selectedSceneId);
    if (!found) {
      throw new Error(`Missing leaderboard for scene "${selectedSceneId}"`);
    }
    return found;
  }, [leaderboards, selectedSceneId]);

  const currentSector = useMemo(() => {
    const found = sectors.find((s) => s.id === currentBoard.sceneId);
    if (!found) {
      throw new Error(`Missing sector "${currentBoard.sceneId}"`);
    }
    return found;
  }, [sectors, currentBoard.sceneId]);

  const championEpisode = useMemo<PdiEpisode | null>(() => {
    if (!corpus) return null;
    const found = corpus.episodes.find((ep) => ep.id === currentBoard.championEpisodeId);
    if (!found) {
      throw new Error(
        `Champion episode "${currentBoard.championEpisodeId}" not found in /pdi/corpus.json`
      );
    }
    return found;
  }, [corpus, currentBoard.championEpisodeId]);

  return (
    <section className="app-panel-wrap" aria-label="Scene Leaderboard">
      <div className="list-toolbar">
        <div className="filter-strip" role="tablist" aria-label="Select Scene Leaderboard">
          {activeSectors.map((sec) => {
            const isOn = sec.id === currentBoard.sceneId;
            return (
              <button
                key={sec.id}
                type="button"
                role="tab"
                aria-selected={isOn}
                id={`lb-scene-${sec.id}`}
                className={`filter-tab ${isOn ? 'is-on' : ''}`}
                onClick={() => {
                  onTapSound();
                  setSelectedSceneId(sec.id);
                }}
              >
                {sec.name.toUpperCase()}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          id="lb-try-scene-btn"
          className="btn-outline-sharp sm"
          onClick={() => onJumpToScene(currentSector.id)}
        >
          <span>ENTER {currentSector.name.toUpperCase()}</span>
        </button>
      </div>

      <div className="lb-grid">
        {loadError ? (
          <div className="lb-showcase-card lb-status-box" role="alert">
            <span className="mono-label">INDEX LOAD ERROR · {loadError}</span>
            <button
              type="button"
              className="btn-outline-sharp sm"
              onClick={() => {
                onTapSound();
                setReloadNonce((n) => n + 1);
              }}
            >
              <RotateCcw size={13} />
              <span>RETRY INDEX</span>
            </button>
          </div>
        ) : !championEpisode ? (
          <div className="lb-showcase-card lb-status-box" aria-busy="true">
            <span className="mono-label soft">LOADING INDEXED EPISODE SLICES…</span>
          </div>
        ) : (
          <ChampionEpisodeStage
            key={championEpisode.id}
            episode={championEpisode}
            sectorName={currentSector.name}
            championHandle={currentBoard.championHandle}
            onTapSound={onTapSound}
          />
        )}

        <div className="lb-rank-panel" aria-label="Top Contributors Ranking">
          <div className="lb-rank-header">
            <div className="eyebrow-row">
              <i className="mark-sq sm" />
              <span className="mono-label">INDEXED CONTRIBUTORS</span>
            </div>
            <span className="mono-label soft">SLICES · PHYSICAL CLAIMS</span>
          </div>

          <div className="lb-rank-list">
            {currentBoard.leaders.map((person) => {
              const isTop = person.rank === 1;
              return (
                <div
                  key={person.handle}
                  className={`lb-rank-row ${isTop ? 'is-top' : ''}`}
                >
                  <span className={`nd-idx ${isTop ? 'is-accent' : ''}`}>
                    {String(person.rank).padStart(2, '0')}
                  </span>

                  <div className="lb-person-main">
                    <div className="lb-person-head">
                      <strong className="lb-handle">@{person.handle}</strong>
                      {isTop && <Trophy size={13} className="lb-trophy" />}
                      <span className="lb-clips-tag">{person.clipsCount} EPS</span>
                    </div>

                    <div className="lb-person-skills">
                      {person.topCanonicalSkills.map((skillId) => (
                        <span
                          key={skillId}
                          className="lb-mini-skill"
                          style={skillColorStyle(skillId)}
                        >
                          <i className="lb-skill-dot" />
                          <code>{skillId}</code>
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="lb-person-stats">
                    <span className="mono-label">
                      {person.groundedSlices} SLICES · {person.observedClaims} CLAIMS
                    </span>
                    <b className="lb-earned">${person.earned.toFixed(2)}</b>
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
