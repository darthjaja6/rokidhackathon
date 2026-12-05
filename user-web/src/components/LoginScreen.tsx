import { ArrowRight, Sparkles } from 'lucide-react';

interface LoginScreenProps {
  totalPoolUsd: number;
  questCount: number;
  onSignIn: () => void;
}

export function LoginScreen({ totalPoolUsd, questCount, onSignIn }: LoginScreenProps) {
  return (
    <main className="login-portal">
      <section className="login-frame" aria-labelledby="login-heading">
        <div className="login-top-row">
          <div className="brand-lockup">
            <div className="brand-glyph">R</div>
            <span className="brand-wordmark">ROKID // BOUNTY</span>
          </div>

          <span className="pool-live-tag">
            <span className="live-dot" />
            <span>POOL LIVE · ${totalPoolUsd.toLocaleString('en-US')}</span>
          </span>
        </div>

        <div className="visor-stage" aria-hidden="true">
          <div className="visor-scanline" />
          <div className="visor-hud-readout">
            <span>OPTIC_HUD // 480×640 READY</span>
            <span>IMU_SYNC // 200HZ LOCKED</span>
            <span style={{ color: 'var(--cp-green)' }}>{questCount} ACTIVE BOUNTY POOLS</span>
          </div>
          <div className="visor-payout-sample">
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-secondary)' }}>
              UP TO
            </div>
            <div className="visor-payout-num">$8.00</div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
              PER 60S CLIP
            </div>
          </div>
        </div>

        <div>
          <h1 id="login-heading" className="login-title">
            Turn Daily Actions Into Instant Bounties
          </h1>
          <p className="login-lead">
            Claim physical-world quests, follow hands-free prompts on your Rokid Glasses HUD, and
            earn instant payouts when AI quality check passes.
          </p>
        </div>

        <div className="quest-loop-cards" aria-label="How it works">
          <div className="loop-step-card">
            <span className="loop-step-num">STEP 01</span>
            <span className="loop-step-text">Pick a high-paying quest from the live board</span>
          </div>
          <div className="loop-step-card">
            <span className="loop-step-num">STEP 02</span>
            <span className="loop-step-text">Record hands-free via Rokid Glasses HUD</span>
          </div>
          <div className="loop-step-card">
            <span className="loop-step-num">STEP 03</span>
            <span className="loop-step-text">Pass AI check &amp; settle cash immediately</span>
          </div>
        </div>

        <button
          type="button"
          id="login-google-btn"
          className="btn-cyber"
          style={{ width: '100%', padding: '14px 24px', fontSize: 17.5 }}
          onClick={onSignIn}
        >
          <Sparkles size={17} />
          <span>Continue with Google</span>
          <ArrowRight size={18} />
        </button>

        <div className="login-footer-meta">
          <span>DEMO: Chloe Chen</span>
          <span>INSTANT USDC / STRIPE PAYOUT</span>
        </div>
      </section>
    </main>
  );
}
