import { ArrowRight } from 'lucide-react';

interface LoginScreenProps {
  bountyCount: number;
  sceneCount: number;
  onSignIn: () => void;
  onPreview: () => void;
}

export function LoginScreen({
  bountyCount,
  sceneCount,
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
      </header>

      <section className="nd-login-left" aria-labelledby="nd-login-heading">
        <div className="eyebrow-row">
          <i className="mark-sq" />
          <span className="mono-label">
            {sceneCount} ACTIVE SCENES · {bountyCount} OPEN BOUNTIES
          </span>
        </div>

        <h1 id="nd-login-heading" className="nd-login-headline">
          Turn everyday tasks into robot data.
        </h1>

        <p className="nd-login-sub">
          Pick a 3D workstation, follow three hands-free prompts on Rokid Glasses, and earn instant
          payouts per clip.
        </p>

        <div className="nd-login-flow" aria-label="How it works">
          <span>
            <b className="nd-idx is-accent">01</b> PICK SCENE
          </span>
          <span className="nd-flow-sep">→</span>
          <span>
            <b className="nd-idx">02</b> RECORD POV
          </span>
          <span className="nd-flow-sep">→</span>
          <span>
            <b className="nd-idx">03</b> GET PAID
          </span>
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
            <span>Preview {bountyCount} open bounties</span>
            <ArrowRight size={16} />
          </button>
        </div>
      </section>
    </main>
  );
}
