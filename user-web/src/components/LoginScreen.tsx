import { ArrowRight } from 'lucide-react';

interface LoginScreenProps {
  onSignIn: () => void;
}

export function LoginScreen({ onSignIn }: LoginScreenProps) {
  return (
    <main className="login-shell">
      <section className="login-card" aria-labelledby="login-heading">
        <div className="brand-row">
          <div className="brand-badge">R</div>
          <span className="brand-label">ROKID // BOUNTY</span>
        </div>

        <div>
          <h1 id="login-heading" className="login-headline">
            Record Daily Tasks. Get Paid.
          </h1>
          <p className="login-sub">
            Turn everyday household routines on your Rokid Glasses into verified robotics training
            data.
          </p>
        </div>

        <div className="onboarding-steps" aria-label="How it works">
          <div className="onboarding-step">
            <span className="onboarding-num">01</span>
            <span>Pick a task on the Bounty Board based on its payout.</span>
          </div>
          <div className="onboarding-step">
            <span className="onboarding-num">02</span>
            <span>Follow the 3-step guide on your Rokid Glasses HUD while recording.</span>
          </div>
          <div className="onboarding-step">
            <span className="onboarding-num">03</span>
            <span>Upload your clip — once quality check passes, cash settles instantly.</span>
          </div>
        </div>

        <button
          type="button"
          id="login-google-btn"
          className="btn-yellow"
          style={{ width: '100%', padding: '14px 24px', fontSize: 17 }}
          onClick={onSignIn}
        >
          <span>Continue with Google</span>
          <ArrowRight size={18} />
        </button>

        <div className="login-hint">Demo Account: Chloe Chen (chloe.chen@gmail.com)</div>
      </section>
    </main>
  );
}
