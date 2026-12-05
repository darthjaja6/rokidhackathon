import { Flame, Glasses, LogIn, QrCode } from 'lucide-react';
import { getStreakMultiplier, padTwo } from '../data/mockData';
import type { ActiveTab, GlassesSession, OperatorProfile } from '../types';

interface TopTelemetryBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  openContractCount: number;
  submissionCount: number;
  glasses: GlassesSession;
  operator: OperatorProfile;
  onOpenPairing: () => void;
  onOpenAuth: () => void;
}

export function TopTelemetryBar({
  activeTab,
  onSelectTab,
  openContractCount,
  submissionCount,
  glasses,
  operator,
  onOpenPairing,
  onOpenAuth,
}: TopTelemetryBarProps) {
  const multiplier = getStreakMultiplier(operator.streakCount);
  const isGlassesOnline = operator.signedIn && glasses.paired;

  return (
    <header className="top-header">
      <div className="container top-header-inner">
        <div className="brand-cluster">
          <a
            href="#board"
            id="brand-home-link"
            className="brand-mark"
            onClick={(e) => {
              e.preventDefault();
              onSelectTab('board');
            }}
          >
            <div className="brand-emblem">R</div>
            <div>
              <div className="brand-text-title">ROKID // GIGS</div>
              <div className="brand-text-sub">BOUNTY NETWORK</div>
            </div>
          </a>

          <nav className="primary-nav" aria-label="Primary Navigation">
            <button
              type="button"
              id="nav-tab-board"
              className={`nav-tab ${activeTab === 'board' ? 'is-active' : ''}`}
              onClick={() => onSelectTab('board')}
            >
              <span>Bounty Board</span>
              <span className="nav-badge">{openContractCount}</span>
            </button>

            <button
              type="button"
              id="nav-tab-audit"
              className={`nav-tab ${activeTab === 'audit' ? 'is-active' : ''}`}
              onClick={() => onSelectTab('audit')}
            >
              <span>Quality Audit</span>
              <span className="nav-badge">{submissionCount}</span>
            </button>

            <button
              type="button"
              id="nav-tab-payouts"
              className={`nav-tab ${activeTab === 'payouts' ? 'is-active' : ''}`}
              onClick={() => onSelectTab('payouts')}
            >
              <span>Payouts &amp; Rank</span>
            </button>
          </nav>
        </div>

        <div className="telemetry-cluster">
          <button
            type="button"
            id="open-qr-pairing-btn"
            className="glasses-link-btn"
            onClick={operator.signedIn ? onOpenPairing : onOpenAuth}
          >
            <span className={`status-dot ${isGlassesOnline ? 'is-online' : 'is-offline'}`} />
            <Glasses size={15} />
            {isGlassesOnline ? (
              <span>
                LINKED · {glasses.batteryPct}% · {glasses.imuHz}Hz
              </span>
            ) : (
              <span>PAIR QR</span>
            )}
            <QrCode size={14} color="var(--cp-cyan)" />
          </button>

          {operator.signedIn && (
            <>
              <div className="hud-stat-chip is-streak">
                <span className="hud-stat-label">STREAK</span>
                <span className="hud-stat-value" style={{ color: 'var(--cp-yellow)' }}>
                  <Flame
                    size={13}
                    style={{ display: 'inline', verticalAlign: '-1px', marginRight: 3 }}
                  />
                  {operator.streakCount}x · {multiplier.toFixed(2)}x
                </span>
              </div>

              <div className="hud-stat-chip is-wallet">
                <span className="hud-stat-label">CREDITS</span>
                <span className="hud-stat-value" style={{ color: 'var(--rokid-green)' }}>
                  ${operator.walletBalance.toFixed(2)}
                </span>
              </div>
            </>
          )}

          <button
            type="button"
            id="operator-account-btn"
            className="operator-btn"
            onClick={onOpenAuth}
          >
            {operator.signedIn ? (
              <>
                <div className="operator-avatar">
                  {operator.displayName.slice(0, 2).toUpperCase()}
                </div>
                <div className="operator-meta">
                  <div className="operator-name">{operator.handle}</div>
                  <div className="operator-rank">LV.{padTwo(operator.level)} CAPTURER</div>
                </div>
              </>
            ) : (
              <>
                <LogIn size={15} color="var(--cp-yellow)" />
                <div className="operator-meta">
                  <div className="operator-name">SIGN IN</div>
                  <div className="operator-rank">GOOGLE OAUTH</div>
                </div>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
