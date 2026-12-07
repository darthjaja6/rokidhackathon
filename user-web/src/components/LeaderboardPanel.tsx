import { useMemo, useState } from 'react';
import { Trophy } from 'lucide-react';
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
  const activeSectors = useMemo(
    () => sectors.filter((s) => s.status === 'ACTIVE'),
    [sectors]
  );

  const [selectedSceneId, setSelectedSceneId] = useState<SceneId>(
    leaderboards[0]?.sceneId ?? 'home'
  );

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
        <article className="lb-showcase-card" aria-label="Top Contributor Video">
          <div className="lb-video-frame has-ticks">
            <video
              key={currentBoard.championVideoUrl}
              src={currentBoard.championVideoUrl}
              poster={currentBoard.championPosterUrl}
              autoPlay
              loop
              muted
              playsInline
              controls
              className="lb-video"
            />
            <span className="nd-cam-chip">#01 · {currentSector.name.toUpperCase()}</span>
          </div>

          <div className="lb-showcase-foot">
            <div>
              <div className="eyebrow-row">
                <i className="mark-sq sm" />
                <span className="mono-label">TOP RECORDING · @{currentBoard.championHandle}</span>
              </div>
              <h2 className="lb-showcase-title">{currentBoard.championTaskTitle}</h2>
            </div>

            <div className="lb-score-box">
              <span className="mono-label soft">QUALITY SCORE</span>
              <b className="lb-score-num">{currentBoard.championScore}/100</b>
            </div>
          </div>
        </article>

        <div className="lb-rank-list" aria-label="Top Contributors Ranking">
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
                  </div>
                  <span className="mono-label soft">{person.bestTask}</span>
                </div>

                <div className="lb-person-stats">
                  <span className="mono-label">
                    {person.avgScore} PTS · {person.clipsCount} CLIPS
                  </span>
                  <b className="lb-earned">${person.earned.toFixed(2)}</b>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
