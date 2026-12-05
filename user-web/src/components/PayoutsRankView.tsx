import { ArrowUpRight, Award, Flame, LogIn, Trophy } from 'lucide-react';
import { BASE_LEADERBOARD, getStreakMultiplier, padTwo } from '../data/mockData';
import type { LeaderboardEntry, OperatorProfile } from '../types';

interface PayoutsRankViewProps {
  operator: OperatorProfile;
  onCashOut: () => void;
  onOpenAuth: () => void;
}

export function PayoutsRankView({ operator, onCashOut, onOpenAuth }: PayoutsRankViewProps) {
  const activeStreak = operator.signedIn ? operator.streakCount : 0;
  const currentMultiplier = getStreakMultiplier(activeStreak);

  const combinedLeaderboard: LeaderboardEntry[] = (
    operator.signedIn
      ? [
          ...BASE_LEADERBOARD,
          {
            handle: `${operator.handle} (YOU)`,
            rankLabel: `LV.${padTwo(operator.level)} // FIELD CAPTURER`,
            approvedClips: operator.totalApprovedClips,
            cleanStreak: operator.streakCount,
            totalEarned: operator.lifetimeEarned,
            isCurrentUser: true,
          },
        ]
      : [...BASE_LEADERBOARD]
  ).sort((a, b) => b.totalEarned - a.totalEarned);

  const streakLadder = [
    { minStreak: 0, mult: '1.00x', label: 'Base Rate' },
    { minStreak: 2, mult: '1.15x', label: '2+ Clean Clips' },
    { minStreak: 5, mult: '1.25x', label: '5+ Clean Clips' },
    { minStreak: 10, mult: '1.50x', label: '10+ Max Bonus' },
  ];

  return (
    <section aria-labelledby="payouts-page-heading">
      <div className="hero-banner">
        <div>
          <div className="hero-kicker">CONTRIBUTOR SETTLEMENT &amp; PROGRESSION</div>
          <h1 id="payouts-page-heading" className="hero-title">
            Payouts &amp; Hunter Leaderboard
          </h1>
          <p className="hero-subtitle">
            Approved recordings settle immediately to your withdrawable balance while cumulative
            season earnings determine your contributor leaderboard rank.
          </p>
        </div>
      </div>

      <div className="payouts-grid">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          <div className="panel-box">
            <div className="section-heading">
              <span>AVAILABLE BALANCE</span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--rokid-green)' }}>
                INSTANT SETTLEMENT
              </span>
            </div>

            {operator.signedIn ? (
              <>
                <div className="wallet-big-figure">${operator.walletBalance.toFixed(2)}</div>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontFamily: 'var(--font-mono)',
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                    marginBottom: 18,
                    paddingBottom: 14,
                    borderBottom: '1px solid var(--hairline)',
                  }}
                >
                  <span>LIFETIME EARNED: ${operator.lifetimeEarned.toFixed(2)}</span>
                  <span>APPROVED CLIPS: {operator.totalApprovedClips}</span>
                </div>

                <button
                  type="button"
                  id="withdraw-balance-btn"
                  className="cp-btn-primary"
                  disabled={operator.walletBalance <= 0}
                  onClick={onCashOut}
                >
                  <ArrowUpRight size={18} />
                  WITHDRAW FUNDS (${operator.walletBalance.toFixed(2)})
                </button>
              </>
            ) : (
              <div style={{ paddingTop: 6 }}>
                <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginBottom: 16 }}>
                  Sign in with your contributor account to view withdrawable earnings and request
                  payouts.
                </p>
                <button
                  type="button"
                  id="payouts-signin-btn"
                  className="cp-btn-primary"
                  onClick={onOpenAuth}
                >
                  <LogIn size={18} />
                  SIGN IN WITH GOOGLE
                </button>
              </div>
            )}
          </div>

          <div className="panel-box">
            <div className="section-heading">
              <span>
                <Flame
                  size={18}
                  color="var(--cp-yellow)"
                  style={{ display: 'inline', verticalAlign: '-3px', marginRight: 6 }}
                />
                CLEAN-CAPTURE STREAK MULTIPLIER
              </span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--cp-yellow)' }}>
                ACTIVE: {activeStreak}x ({currentMultiplier.toFixed(2)}x)
              </span>
            </div>

            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Consecutive uploads that pass OpenCV sharpness and hand-in-FOV checks increase your
              per-episode payout multiplier. Rejected clips reset the streak counter.
            </p>

            <div className="streak-tiers">
              {streakLadder.map((tier) => {
                const unlocked = operator.signedIn && activeStreak >= tier.minStreak;
                return (
                  <div
                    key={tier.label}
                    className={`streak-step ${unlocked ? 'is-unlocked' : ''}`}
                  >
                    <div
                      style={{
                        fontFamily: 'var(--font-display)',
                        fontWeight: 700,
                        fontSize: 22,
                        color: unlocked ? 'var(--cp-yellow)' : 'var(--text-muted)',
                      }}
                    >
                      {tier.mult}
                    </div>
                    <div
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 10.5,
                        color: 'var(--text-secondary)',
                        marginTop: 4,
                      }}
                    >
                      {tier.label}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="panel-box">
          <div className="section-heading">
            <span>
              <Trophy
                size={18}
                color="var(--cp-cyan)"
                style={{ display: 'inline', verticalAlign: '-3px', marginRight: 7 }}
              />
              SEASON 01 // TOP OPTICAL CAPTURERS
            </span>
            <Award size={18} color="var(--cp-yellow)" />
          </div>

          <table className="leaderboard-table">
            <thead>
              <tr>
                <th>#</th>
                <th>OPERATOR</th>
                <th>EPISODES</th>
                <th>STREAK</th>
                <th style={{ textAlign: 'right' }}>EARNED</th>
              </tr>
            </thead>
            <tbody>
              {combinedLeaderboard.map((entry, idx) => (
                <tr
                  key={entry.handle}
                  className={`leaderboard-row ${entry.isCurrentUser ? 'is-me' : ''}`}
                >
                  <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                    {padTwo(idx + 1)}
                  </td>
                  <td>
                    <div
                      style={{
                        fontFamily: 'var(--font-display)',
                        fontWeight: 700,
                        fontSize: 16,
                        letterSpacing: '0.03em',
                      }}
                    >
                      {entry.handle}
                    </div>
                    <div
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 10.5,
                        color: 'var(--text-muted)',
                      }}
                    >
                      {entry.rankLabel}
                    </div>
                  </td>
                  <td style={{ fontFamily: 'var(--font-mono)' }}>{entry.approvedClips}</td>
                  <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--cp-yellow)' }}>
                    {entry.cleanStreak}x
                  </td>
                  <td
                    style={{
                      textAlign: 'right',
                      fontFamily: 'var(--font-display)',
                      fontWeight: 700,
                      fontSize: 18,
                      color: 'var(--rokid-green)',
                    }}
                  >
                    ${entry.totalEarned.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
