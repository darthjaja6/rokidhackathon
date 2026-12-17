import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { ScanLine, Unplug, X } from 'lucide-react';
import type { QrPairingPayload } from '../api/contract';
import { readDesignTokens } from '../three/assetLibrary';
import type { BountyTask, SceneId, UserSession } from '../types';

interface GlassesModalProps {
  user: UserSession;
  currentSceneId: SceneId | null;
  pendingTask: BountyTask | null;
  onClose: () => void;
  onPair: () => void;
  onUnpair: () => void;
}

export function GlassesModal({
  user,
  currentSceneId,
  pendingTask,
  onClose,
  onPair,
  onUnpair,
}: GlassesModalProps) {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string | null>(null);

  const payload = useMemo(() => {
    const qrData: QrPairingPayload = {
      protocol: 'rokid-bounty/v1',
      apiBase: window.location.origin,
      sessionId: user.sessionId,
      pairingToken: user.pairingToken,
      contributorEmail: user.email,
      activeSceneId: pendingTask?.sceneId ?? currentSceneId ?? user.activeSceneId,
      activeTaskId: pendingTask?.id ?? user.activeTaskId,
    };
    return JSON.stringify(qrData);
  }, [currentSceneId, pendingTask, user]);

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
      width: 204,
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

  const linkModeLabel =
    user.connectionMode === 'aiui_https' ? 'AIUI HTTPS · DIRECT CLOUD' : 'WI-FI APK · DIRECT CLOUD';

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
                {user.glassesPaired ? 'HEADSET CONNECTED' : 'DIRECT CLOUD PAIRING'}
              </span>
            </div>
            <h2 id="glasses-modal-title" className="nd-modal-title">
              {user.glassesPaired
                ? 'Rokid Glasses Linked'
                : pendingTask
                  ? 'Scan QR on Rokid Glasses'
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
                <span className="mono-label soft">{linkModeLabel}</span>
                <strong className="nd-device-id">{user.glassesDevice}</strong>
              </div>
              <span className="nd-status-badge is-ready">ONLINE</span>
            </div>

            <p className="nd-modal-note">
              Your headset uploads counter photos and segmented step clips directly to the cloud
              server. No custom phone relay app is needed.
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
                ? `Scan once with Rokid Glasses to link direct cloud upload and start "${pendingTask.title}".`
                : 'Scan once with Rokid Glasses to link your headset directly to the cloud server.'}
            </p>

            <div className="nd-qr-wrap">
              <div className="nd-qr-frame has-ticks">
                {qrError ? (
                  <span className="mono-label" role="alert">
                    QR ERROR: {qrError}
                  </span>
                ) : (
                  qrUrl && <img src={qrUrl} alt="Rokid Glasses direct-cloud pairing QR code" />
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
              <span>{pendingTask ? 'SIMULATE SCAN & START TASK' : 'SIMULATE GLASSES QR SCAN'}</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
