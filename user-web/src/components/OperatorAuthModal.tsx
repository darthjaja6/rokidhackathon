import { LogOut, ShieldCheck, X } from 'lucide-react';
import type { OperatorProfile } from '../types';

interface OperatorAuthModalProps {
  operator: OperatorProfile;
  onClose: () => void;
  onSignInGoogle: () => void;
  onSignOut: () => void;
}

export function OperatorAuthModal({
  operator,
  onClose,
  onSignInGoogle,
  onSignOut,
}: OperatorAuthModalProps) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dossier-top" style={{ marginBottom: 16 }}>
          <div>
            <div className="dossier-serial">CONTRIBUTOR IDENTITY // OAUTH 2.0</div>
            <h2 id="auth-modal-title" className="dossier-title" style={{ fontSize: 24 }}>
              {operator.signedIn ? 'Operator Session' : 'Contributor Sign-In'}
            </h2>
          </div>
          <button
            type="button"
            id="close-auth-modal-btn"
            className="cp-btn-ghost"
            onClick={onClose}
            aria-label="Close session dialog"
          >
            <X size={16} />
          </button>
        </div>

        {operator.signedIn ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              style={{
                background: 'var(--bg-surface-2)',
                padding: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 22,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                }}
              >
                {operator.displayName} ({operator.handle})
              </div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--cp-cyan)' }}>
                {operator.email} · Verified via Google OAuth
              </div>
              <div
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                  marginTop: 4,
                }}
              >
                Approved Episodes: <strong>{operator.totalApprovedClips}</strong> · Clean Streak:{' '}
                <strong>{operator.streakCount}x</strong>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                id="keep-session-btn"
                className="cp-btn-primary"
                onClick={onClose}
              >
                CONTINUE AS {operator.handle}
              </button>
              <button
                type="button"
                id="sign-out-operator-btn"
                className="cp-btn-ghost"
                onClick={onSignOut}
              >
                <LogOut size={15} />
                SIGN OUT
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
              Sign in with Google to claim embodied AI manipulation bounties, pair your Rokid
              Glasses via QR code, and receive instant quality-approved payouts.
            </p>

            <button
              type="button"
              id="google-oauth-signin-btn"
              className="cp-btn-primary"
              onClick={onSignInGoogle}
            >
              <ShieldCheck size={18} />
              CONTINUE WITH GOOGLE (CHLOE CHEN)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
