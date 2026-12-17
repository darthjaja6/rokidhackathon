import { useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { getSkillColorVar, skillColorStyle } from '../../data/pdiSkillPalette.ts';
import type {
  PdiCorpusBundle,
  PdiDomainCategory,
  PdiEpisode,
} from '../../data/pdiTypes.ts';
import { probeVideoFile } from '../../utils/probeVideoFile.ts';
import './PdiGridDetail.css';

interface PdiVideoGridViewProps {
  corpus: PdiCorpusBundle;
  onSelectEpisode: (episodeId: string, startS?: number) => void;
  onIngestLocalVideo: (payload: {
    fileName: string;
    videoUrl: string;
    durationS: number;
    thumbnailUrl: string;
    category: PdiDomainCategory;
  }) => void;
  onTapSound: () => void;
}

type GridScopeFilter = 'FEATURED' | 'ALL' | 'ROKID';
type DomainFilter = 'ALL' | PdiDomainCategory;

const DOMAIN_CATEGORIES: readonly PdiDomainCategory[] = [
  'Drawers & Cabinets',
  'Controls & Closures',
  'Stacking & Sorting',
  'Containers & Pouring',
  'Workbench & Tooling',
  'Dining & Counter',
];

function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function inferCategoryFromFilename(name: string): PdiDomainCategory {
  const lower = name.toLowerCase();
  if (
    lower.includes('drawer') ||
    lower.includes('cabinet') ||
    lower.includes('cupboard') ||
    lower.includes('closet')
  ) {
    return 'Drawers & Cabinets';
  }
  if (
    lower.includes('knob') ||
    lower.includes('dial') ||
    lower.includes('switch') ||
    lower.includes('button') ||
    lower.includes('lid') ||
    lower.includes('cap') ||
    lower.includes('zipper') ||
    lower.includes('latch')
  ) {
    return 'Controls & Closures';
  }
  if (
    lower.includes('pour') ||
    lower.includes('kettle') ||
    lower.includes('pitcher') ||
    lower.includes('water') ||
    lower.includes('liquid') ||
    lower.includes('container')
  ) {
    return 'Containers & Pouring';
  }
  if (
    lower.includes('screw') ||
    lower.includes('tool') ||
    lower.includes('drill') ||
    lower.includes('wrench') ||
    lower.includes('clamp') ||
    lower.includes('bench')
  ) {
    return 'Workbench & Tooling';
  }
  if (
    lower.includes('stack') ||
    lower.includes('sort') ||
    lower.includes('shelf') ||
    lower.includes('retail') ||
    lower.includes('box') ||
    lower.includes('fold')
  ) {
    return 'Stacking & Sorting';
  }
  return 'Dining & Counter';
}

export function PdiVideoGridView({
  corpus,
  onSelectEpisode,
  onIngestLocalVideo,
  onTapSound,
}: PdiVideoGridViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [scopeFilter, setScopeFilter] = useState<GridScopeFilter>('FEATURED');
  const [domainFilter, setDomainFilter] = useState<DomainFilter>('ALL');
  const [ingesting, setIngesting] = useState<boolean>(false);
  const [ingestError, setIngestError] = useState<string | null>(null);

  const totalSlices = useMemo(
    () => corpus.episodes.reduce((sum, ep) => sum + ep.events.length, 0),
    [corpus.episodes]
  );

  const episodeById = useMemo(
    () => new Map(corpus.episodes.map((ep) => [ep.id, ep])),
    [corpus.episodes]
  );

  const featuredEpisodes = useMemo<PdiEpisode[]>(
    () =>
      corpus.featuredIds
        .map((id) => episodeById.get(id))
        .filter((ep): ep is PdiEpisode => ep !== undefined),
    [corpus.featuredIds, episodeById]
  );

  const rokidEpisodes = useMemo<PdiEpisode[]>(
    () => corpus.episodes.filter((ep) => ep.source === 'rokid_glasses'),
    [corpus.episodes]
  );

  const effectiveScope: GridScopeFilter =
    scopeFilter === 'ROKID' && rokidEpisodes.length === 0 ? 'FEATURED' : scopeFilter;

  const scopeEpisodes = useMemo<PdiEpisode[]>(() => {
    if (effectiveScope === 'FEATURED') return featuredEpisodes;
    if (effectiveScope === 'ROKID') return rokidEpisodes;
    return corpus.episodes;
  }, [corpus.episodes, effectiveScope, featuredEpisodes, rokidEpisodes]);

  const domainCounts = useMemo(() => {
    const counts = new Map<PdiDomainCategory, number>();
    for (const ep of scopeEpisodes) {
      counts.set(ep.category, (counts.get(ep.category) ?? 0) + 1);
    }
    return counts;
  }, [scopeEpisodes]);

  const filteredEpisodes = useMemo<PdiEpisode[]>(() => {
    if (domainFilter === 'ALL') return scopeEpisodes;
    return scopeEpisodes.filter((ep) => ep.category === domainFilter);
  }, [domainFilter, scopeEpisodes]);

  async function handleFileSelected(files: FileList | null) {
    if (!files || files.length === 0) return;
    const file = files[0];
    setIngestError(null);
    setIngesting(true);
    try {
      const { blobUrl, durationS, posterDataUrl } = await probeVideoFile(file);
      onIngestLocalVideo({
        fileName: file.name,
        videoUrl: blobUrl,
        durationS,
        thumbnailUrl: posterDataUrl,
        category: inferCategoryFromFilename(file.name),
      });
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : String(err));
    } finally {
      setIngesting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  return (
    <div className="pdi-view-stack">
      <div className="pdi-grid-toolbar">
        <div className="pdi-grid-toolbar-left">
          <div className="filter-strip" role="group" aria-label="Filter videos by subset">
            <button
              type="button"
              id="pdi-src-featured"
              className={`filter-tab ${effectiveScope === 'FEATURED' ? 'is-on' : ''}`}
              onClick={() => {
                onTapSound();
                setScopeFilter('FEATURED');
              }}
            >
              FEATURED ({featuredEpisodes.length})
            </button>
            <button
              type="button"
              id="pdi-src-all"
              className={`filter-tab ${effectiveScope === 'ALL' ? 'is-on' : ''}`}
              onClick={() => {
                onTapSound();
                setScopeFilter('ALL');
              }}
            >
              ALL ({corpus.episodes.length})
            </button>
            {rokidEpisodes.length > 0 && (
              <button
                type="button"
                id="pdi-src-rokid"
                className={`filter-tab ${effectiveScope === 'ROKID' ? 'is-on' : ''}`}
                onClick={() => {
                  onTapSound();
                  setScopeFilter('ROKID');
                }}
              >
                ROKID ({rokidEpisodes.length})
              </button>
            )}
          </div>

          <select
            id="pdi-domain-select"
            aria-label="Filter videos by manipulation domain"
            className={`pdi-domain-select ${domainFilter !== 'ALL' ? 'is-filtered' : ''}`}
            value={domainFilter}
            onChange={(e) => {
              onTapSound();
              setDomainFilter(e.target.value as DomainFilter);
            }}
          >
            <option value="ALL">ALL DOMAINS ({DOMAIN_CATEGORIES.length})</option>
            {DOMAIN_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat} ({domainCounts.get(cat) ?? 0})
              </option>
            ))}
          </select>

          <span className="mono-label soft">
            {totalSlices} SLICES · {corpus.skills.length} SKILLS
          </span>
        </div>

        <div className="pdi-head-actions">
          <input
            ref={fileInputRef}
            id="pdi-ingest-video-input"
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/*"
            className="sr-only-input"
            onChange={(e) => {
              void handleFileSelected(e.target.files);
            }}
          />
          <button
            type="button"
            id="pdi-ingest-video-btn"
            className="btn-voltage sm"
            disabled={ingesting}
            onClick={() => {
              onTapSound();
              fileInputRef.current?.click();
            }}
          >
            <Upload size={13} />
            <span>{ingesting ? 'SLICING…' : '+ INGEST MP4'}</span>
          </button>
        </div>
      </div>

      {ingestError && (
        <div className="pdi-error-banner" role="alert">
          <span>INGEST ERROR · {ingestError}</span>
          <button
            type="button"
            className="btn-outline-sharp sm"
            onClick={() => setIngestError(null)}
          >
            DISMISS
          </button>
        </div>
      )}

      {filteredEpisodes.length === 0 ? (
        <div className="admin-empty-box">No indexed videos match this filter.</div>
      ) : (
        <div className="pdi-video-grid">
          {filteredEpisodes.map((ep) => {
            const uniqueSkills = Array.from(new Set(ep.events.map((e) => e.skillId)));
            const visibleSkills = uniqueSkills.slice(0, 2);
            const overflowSkills = uniqueSkills.length - visibleSkills.length;
            const dur = Math.max(0.1, ep.durationS);

            return (
              <button
                key={ep.id}
                type="button"
                id={`pdi-card-${ep.id}`}
                className="pdi-video-card"
                onClick={() => {
                  onTapSound();
                  onSelectEpisode(ep.id);
                }}
              >
                <div className="pdi-card-media">
                  <img src={ep.thumbnailUrl} alt={ep.title} loading="lazy" />

                  <span className="pdi-card-badge-tl">
                    {ep.source === 'rokid_glasses' && <i className="mark-sq sm" />}
                    <span>{ep.source === 'rokid_glasses' ? 'ROKID' : ep.id.toUpperCase()}</span>
                  </span>

                  <span className="pdi-card-badge-br">
                    {ep.events.length} {ep.events.length === 1 ? 'slice' : 'slices'} ·{' '}
                    {formatClock(ep.durationS)}
                  </span>

                  <div className="pdi-card-mini-timeline" aria-hidden="true">
                    {ep.events.map((ev) => {
                      const leftPct = Math.max(0, Math.min(100, (ev.startS / dur) * 100));
                      const widthPct = Math.max(
                        1.4,
                        Math.min(100 - leftPct, ((ev.endS - ev.startS) / dur) * 100)
                      );
                      return (
                        <span
                          key={ev.id}
                          className="pdi-card-mini-seg"
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                            background: getSkillColorVar(ev.skillId),
                          }}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="pdi-card-body">
                  <strong className="pdi-card-title">{ep.title}</strong>

                  <div className="pdi-skill-pill-row">
                    {visibleSkills.map((sid) => (
                      <span key={sid} className="pdi-skill-tag" style={skillColorStyle(sid)}>
                        <i className="pdi-skill-dot" />
                        <span>{sid}</span>
                      </span>
                    ))}
                    {overflowSkills > 0 && (
                      <span className="pdi-skill-tag is-more">+{overflowSkills}</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
