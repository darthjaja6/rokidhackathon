import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ScanLine, Unplug, X } from 'lucide-react';
import { readDesignTokens } from '../three/assetLibrary';
import type { BountyTask, UserSession } from '../types';

interface GlassesModalProps {
  user: UserSession;
  pendingTask: BountyTask | null;
  onClose: () => void;
  onPair: () => void;
  onUnpair: () => void;
}

export function GlassesModal({
  user,
  pendingTask,
  onClose,
  onPair,
  onUnpair,
}: GlassesModalProps) {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string | null>(null);

  const payload = JSON.stringify({
    protocol: 'rokid-embodied-bounty/v1',
    email: user.email,
    pairingToken: user.pairingToken,
  });

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (user.glassesPaired) return;
    let active = true;
    const { groundCss, inkCss } = readDesignTokens();
    QRCode.toDataURL(payload, {
      width: 200,
      margin: 1,
      color: { dark: groundCss, light: inkCss },
    })
      .then((url) => {
        if (active) {
          setQrError(null);
          setQrUrl(url);
        }
      })
      .catch((err) => {
        if (active) {
          setQrError(err instanceof Error ? err.message : 'Failed to encode pairing QR code');
        }
      });
    return () => {
      active = false;
    };
  }, [payload, user.glassesPaired]);

  return (
    <div className="nd-modal-backdrop" onClick={onClose}>
      <div
        className="nd-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="glasses-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="nd-modal-top">
          <div>
            <div className="eyebrow-row">
              <i className="mark-sq sm" />
              <span className="mono-label">
                {user.glassesPaired ? 'HEADSET CONNECTED' : 'PAIR HEADSET'}
              </span>
            </div>
            <h2 id="glasses-modal-title" className="nd-modal-title">
              {user.glassesPaired
                ? 'Rokid Glasses Linked'
                : pendingTask
                  ? 'Pair Glasses to Start Task'
                  : 'Connect Rokid Glasses'}
            </h2>
          </div>

          <button
            type="button"
            id="close-glasses-modal-btn"
            className="icon-sq-btn sm"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={15} />
          </button>
        </div>

        {user.glassesPaired ? (
          <>
            <div className="nd-device-card">
              <div>
                <span className="mono-label soft">ACTIVE DEVICE</span>
                <strong className="nd-device-id">{user.glassesDevice}</strong>
              </div>
              <span className="nd-status-badge is-ready">READY</span>
            </div>

            <p className="nd-modal-note">
              Tasks you claim are sent directly to your glasses display for hands-free recording.
            </p>

            <button
              type="button"
              id="unpair-glasses-btn"
              className="btn-outline-sharp full"
              onClick={onUnpair}
            >
              <Unplug size={15} />
              <span>DISCONNECT GLASSES</span>
            </button>
          </>
        ) : (
          <>
            <p className="nd-modal-note">
              {pendingTask
                ? `Scan with your Rokid Glasses camera to link your headset and send "${pendingTask.title}".`
                : 'Scan this QR code with your Rokid Glasses camera to link your headset.'}
            </p>

            <div className="nd-qr-wrap">
              <div className="nd-qr-frame has-ticks">
                {qrError ? (
                  <span className="mono-label" role="alert">
                    QR ERROR: {qrError}
                  </span>
                ) : (
                  qrUrl && <img src={qrUrl} alt="Rokid Glasses pairing QR code" />
                )}
              </div>
            </div>

            <button
              type="button"
              id="simulate-pair-btn"
              className="btn-voltage full"
              onClick={onPair}
            >
              <ScanLine size={16} />
              <span>{pendingTask ? 'SIMULATE SCAN & SEND TASK' : 'SIMULATE QR SCAN'}</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
