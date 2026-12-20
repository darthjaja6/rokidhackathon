import { ArrowRight } from 'lucide-react';

interface LoginScreenProps {
  onSignIn: () => void;
}

export function LoginScreen({ onSignIn }: LoginScreenProps) {
  return (
    <main className="cs-login-page">
      <div className="cs-login-card" aria-labelledby="cs-login-heading">
        <div className="cs-brand-mark" aria-hidden="true">
          R
        </div>
        <div className="cs-login-brand">Rokid Bounty</div>

        <h1 id="cs-login-heading" className="cs-login-title">
          Earn daily cash with simple tasks
        </h1>

        <p className="cs-login-sub">
          Record short clips with Rokid Glasses. Get paid the same day.
        </p>

        <div className="cs-login-pills" aria-label="Highlights">
          <span className="cs-login-pill">$4.60–$8.50 / clip</span>
          <span className="cs-login-pill">30–60 sec</span>
          <span className="cs-login-pill is-money">Same-day pay</span>
        </div>

        <button
          type="button"
          id="login-sample-user-btn"
          className="cs-btn-primary cs-btn-lg full"
          onClick={onSignIn}
        >
          <span>Login Sample User</span>
          <ArrowRight size={18} />
        </button>
      </div>
    </main>
  );
}
