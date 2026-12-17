import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Unplug, Wifi, X } from 'lucide-react';
import type { BountyTask, UserSession } from '../types';

interface GlassesModalProps {
  user: UserSession;
  serverUrl: string;
  bridgeOnline: boolean;
  claimToken: string;
  claimTask: BountyTask | null;
  activeTask: BountyTask | null;
  onClose: () => void;
  onUnpair: () => void;
}

function encodePairingPayload(serverUrl: string, token: string): string {
  const trimmedUrl = serverUrl.trim();
  const trimmedTok = token.trim();
  if (!trimmedUrl || !trimmedTok) return '';
  const parsed = new URL(trimmedUrl);
  const octets = parsed.hostname.split('.');
  const isCleanRoot =
    (parsed.pathname === '/' || parsed.pathname === '') && !parsed.search && !parsed.hash;
  const isIpv4 =
    parsed.protocol === 'http:' &&
    isCleanRoot &&
    octets.length === 4 &&
    octets.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
  if (isIpv4 && /^[0-9A-Z]{1,8}$/.test(trimmedTok)) {
    const ipHex = octets
      .map((p) => Number(p).toString(16).padStart(2, '0').toUpperCase())
      .join('');
    const portNum = parsed.port ? Number(parsed.port) : 80;
    if (portNum >= 1 && portNum <= 65535) {
      const portHex = portNum.toString(16).padStart(4, '0').toUpperCase();
      return `RB1/${ipHex}${portHex}/${trimmedTok}`;
    }
  }
  return `RB2/${trimmedUrl.replace(/\/+$/, '')}/${trimmedTok}`;
}

export function GlassesModal({
  user,
  serverUrl,
  bridgeOnline,
  claimToken,
  claimTask,
  activeTask,
  onClose,
  onUnpair,
}: GlassesModalProps) {
  const [renderedQr, setRenderedQr] = useState<{
    payload: string;
    dataUrl: string;
    error: string | null;
  }>({ payload: '', dataUrl: '', error: null });

  const isPairedSession = user.glassesPaired && activeTask !== null;
  let payload = '';
  let payloadError: string | null = null;
  if (!isPairedSession && claimTask !== null && serverUrl.trim() && claimToken.trim()) {
    try {
      payload = encodePairingPayload(serverUrl, claimToken);
    } catch (err) {
      payloadError = err instanceof Error ? err.message : 'Invalid bridge server URL';
    }
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!payload) return;
    let active = true;
    QRCode.toDataURL(payload, {
      width: 360,
      margin: 2,
      errorCorrectionLevel: 'L',
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then((url) => {
        if (active) {
          setRenderedQr({ payload, dataUrl: url, error: null });
        }
      })
      .catch((err) => {
        if (active) {
          setRenderedQr({
            payload,
            dataUrl: '',
            error: err instanceof Error ? err.message : 'Failed to encode pairing QR code',
          });
        }
      });
    return () => {
      active = false;
    };
  }, [payload]);

  const qrError = payloadError ?? (renderedQr.payload === payload ? renderedQr.error : null);
  const qrUrl = !qrError && renderedQr.payload === payload ? renderedQr.dataUrl : '';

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
                {isPairedSession ? 'TASK ACTIVE ON GLASSES' : 'CLAIM TASK ON GLASSES'}
              </span>
            </div>
            <h2 id="glasses-modal-title" className="nd-modal-title">
              {isPairedSession ? activeTask!.title : claimTask!.title}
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

        {isPairedSession ? (
          <>
            <div className="nd-device-card">
              <div>
                <span className="mono-label soft">ACTIVE HEADSET</span>
                <strong className="nd-device-id">{user.glassesDevice}</strong>
              </div>
              <span className="nd-status-badge is-ready">CLAIMED</span>
            </div>

            <p className="nd-modal-note">
              This task is currently loaded on your Rokid Glasses display. Tap the temple touchpad
              to start and stop recording, or release it below to claim a different task.
            </p>

            <button
              type="button"
              id="unpair-glasses-btn"
              className="btn-outline-sharp full"
              onClick={onUnpair}
            >
              <Unplug size={15} />
              <span>CANCEL TASK ON GLASSES</span>
            </button>
          </>
        ) : (
          <>
            <p className="nd-modal-note">
              {`Scan with Rokid Bounty on your glasses to claim ($${claimTask!.payout.toFixed(2)} · ${claimTask!.duration}) and start recording.`}
            </p>

            <div className="nd-qr-frame has-ticks nd-qr-box">
              {!bridgeOnline ? (
                <span className="mono-label" role="alert">
                  BRIDGE OFFLINE — RUN `npm run bridge`
                </span>
              ) : !serverUrl ? (
                <span className="mono-label" role="alert">
                  NO LAN WI-FI DETECTED ON HOST
                </span>
              ) : !claimToken ? (
                <span className="mono-label" role="status">
                  PREPARING TASK CLAIM QR…
                </span>
              ) : qrError ? (
                <span className="mono-label" role="alert">
                  QR ERROR: {qrError}
                </span>
              ) : (
                qrUrl && (
                  <img
                    src={qrUrl}
                    alt="Rokid Glasses task claim QR code"
                    className="nd-qr-img"
                  />
                )
              )}
            </div>

            <div className="nd-device-card">
              <div>
                <span className="mono-label soft">WI-FI BRIDGE</span>
                <strong className="nd-device-id">
                  {serverUrl ? serverUrl.replace(/^https?:\/\//, '') : 'No LAN IP'}
                </strong>
              </div>
              <span className={`nd-status-badge ${bridgeOnline && serverUrl ? 'is-live' : ''}`}>
                <Wifi size={12} />
                <span>{!bridgeOnline ? 'OFFLINE' : !serverUrl ? 'NO WI-FI' : 'READY'}</span>
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
