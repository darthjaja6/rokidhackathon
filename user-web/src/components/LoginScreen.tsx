import { ArrowRight } from 'lucide-react';

interface LoginScreenProps {
  questCount: number;
  sceneCount: number;
  glassesPaired: boolean;
  glassesDevice: string;
  onSignIn: () => void;
  onPreview: () => void;
}

export function LoginScreen({
  questCount,
  sceneCount,
  glassesPaired,
  glassesDevice,
  onSignIn,
  onPreview,
}: LoginScreenProps) {
  return (
    <main className="nd-login-screen">
      <div className="nd-login-bg" aria-hidden="true">
        <img src="/scenes/night-deck/hero.jpg" alt="" />
        <div className="nd-login-scrim" />
      </div>

      <header className="nd-login-top">
        <div className="nd-wordmark">ROKID // BOUNTY</div>
        <div className="nd-spec-pill">109° FOV · 200HZ IMU · SHUTTER ≤ 1/500S</div>
      </header>

      <section className="nd-login-left" aria-labelledby="nd-login-heading">
        <div className="eyebrow-row">
          <i className="mark-sq" />
          <span className="mono-label">
            FIRST-PERSON ROBOTICS BOUNTIES · {sceneCount} ACTIVE 3D SCENES
          </span>
        </div>

        <h1 id="nd-login-heading" className="nd-login-headline">
          Turn everyday tasks into robot data.
        </h1>

        <p className="nd-login-sub">
          Explore interactive 3D spatial scenes across Dining, Retail, and Smart Factory, follow
          three HUD prompts on Rokid Glasses, and earn instant payouts per verified clip.
        </p>

        <div className="nd-login-steps" aria-label="Onboarding steps">
          <div className="nd-login-step">
            <span className="nd-idx is-accent">01</span>
            <strong>PICK 3D SCENE</strong>
            <span>Zoom into Dining, Retail, or Factory workstations.</span>
          </div>
          <div className="nd-login-step">
            <span className="nd-idx">02</span>
            <strong>RECORD POV</strong>
            <span>Follow three hands-free Rokid Glasses HUD prompts.</span>
          </div>
          <div className="nd-login-step">
            <span className="nd-idx">03</span>
            <strong>GET PAID</strong>
            <span>OpenCV + VLM verified clips settle instantly.</span>
          </div>
        </div>

        <div className="nd-login-actions">
          <button
            type="button"
            id="login-google-btn"
            className="btn-voltage lg"
            onClick={onSignIn}
          >
            <span>CONTINUE WITH GOOGLE</span>
          </button>

          <button
            type="button"
            id="login-preview-btn"
            className="nd-text-cta"
            onClick={onPreview}
          >
            <span>Preview {questCount} open bounties</span>
            <ArrowRight size={16} />
          </button>
        </div>
      </section>

      <aside className="nd-hw-float" aria-label="Glasses hardware status">
        <div>
          <span className="mono-label soft">
            {glassesPaired ? glassesDevice : 'HEADSET STANDBY'}
          </span>
          <div className="nd-hw-title">
            {glassesPaired ? 'Rokid Glasses Paired' : 'Scan QR After Sign-In'}
          </div>
          <span className="mono-label soft">WAVEGUIDE 480×640 HUD · READY</span>
        </div>
        <svg
          className="nd-reticle-svg"
          viewBox="0 0 64 48"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <path d="M8 16V6h10M56 16V6H46M8 32v10h10M56 32v10H46" />
          {glassesPaired && <rect x="29" y="21" width="6" height="6" fill="var(--accent)" stroke="none" />}
        </svg>
      </aside>
    </main>
  );
}
