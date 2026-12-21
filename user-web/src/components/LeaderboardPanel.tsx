import { useMemo, useState } from 'react';
import { ArrowRight, Trophy } from 'lucide-react';
import type { SceneId, SceneLeaderboard, SceneSector } from '../types';

interface LeaderboardPanelProps {
  sectors: SceneSector[];
  leaderboards: SceneLeaderboard[];
  onJumpToScene: (sceneId: SceneId) => void;
  onTapSound: () => void;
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

  const currentBoard = useMemo(() => {
    const found = leaderboards.find((lb) => lb.sceneId === selectedSceneId);
    if (!found) {
      throw new Error(`Missing leaderboard for scene "${selectedSceneId}"`);
    }
    return found;
  }, [leaderboards, selectedSceneId]);

  const maxEarned = Math.max(...currentBoard.leaders.map((p) => p.earned), 1);

  return (
    <section className="cs-ranks-page" aria-label="Weekly Ranks">
      <div className="cs-ranks-toolbar">
        <div className="cs-filter-row" role="tablist" aria-label="Select room leaderboard">
          {activeSectors.map((sec) => {
            const isOn = sec.id === currentBoard.sceneId;
            return (
              <button
                key={sec.id}
                type="button"
                role="tab"
                aria-selected={isOn}
                id={`lb-scene-${sec.id}`}
                className={`cs-filter-pill ${isOn ? 'is-on' : ''}`}
                onClick={() => {
                  onTapSound();
                  setSelectedSceneId(sec.id);
                }}
              >
                {sec.name}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          id="lb-try-scene-btn"
          className="cs-btn-secondary cs-btn-sm"
          onClick={() => onJumpToScene(currentBoard.sceneId)}
        >
          <span>Open 3D room</span>
          <ArrowRight size={14} />
        </button>
      </div>

      <div className="cs-ranks-grid">
        <article className="cs-card cs-example-card">
          <div className="cs-example-head">
            <span className="cs-section-label">Top Example Clip</span>
            <span className="cs-clip-badge is-paid">
              {currentBoard.exampleQualityPct}% quality
            </span>
          </div>

          <div className="cs-example-media-wrap">
            <video
              key={currentBoard.exampleVideoUrl}
              src={currentBoard.exampleVideoUrl}
              poster={currentBoard.examplePosterUrl}
              autoPlay
              loop
              muted
              playsInline
              className="cs-example-video"
            />
          </div>

          <div className="cs-example-foot">
            <h2 className="cs-card-title">{currentBoard.exampleTitle}</h2>
            <p className="cs-meta-text">
              Watch how @{currentBoard.exampleHandle} keeps both hands steady and clear in view.
            </p>
          </div>
        </article>

        <div className="cs-card cs-earners-card" aria-label="Top weekly earners">
          <div className="cs-example-head">
            <span className="cs-section-label">Top Weekly Earners</span>
            <span className="cs-meta-text">{currentBoard.regionLabel}</span>
          </div>

          <div className="cs-earner-list">
            {currentBoard.leaders.map((person) => {
              const isTop = person.rank === 1;
              const barPct = Math.max(16, Math.round((person.earned / maxEarned) * 100));
              return (
                <div key={person.handle} className={`cs-earner-row ${isTop ? 'is-top' : ''}`}>
                  <div className="cs-earner-rank">
                    {isTop ? <Trophy size={15} /> : <span>{person.rank}</span>}
                  </div>

                  <div className="cs-earner-body">
                    <div className="cs-earner-line">
                      <strong className="cs-earner-name">@{person.handle}</strong>
                      <b className="cs-earner-pay">${person.earned.toFixed(2)}</b>
                    </div>

                    <div className="cs-earner-meta">
                      <span>{person.city}</span>
                      <span>
                        {person.clipsCount} clips · {person.avgQualityPct}% quality
                      </span>
                    </div>

                    <div className="cs-progress-track">
                      <div
                        className={`cs-progress-fill ${isTop ? 'is-top' : ''}`}
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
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
