import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ScanLine, Unplug, Wifi, X } from 'lucide-react';
import { readDesignTokens } from '../three/assetLibrary';
import type { BountyTask, UserSession } from '../types';

interface GlassesModalProps {
  user: UserSession;
  serverUrl: string;
  bridgeOnline: boolean;
  claimToken: string;
  claimTask: BountyTask | null;
  activeTask: BountyTask | null;
  onClose: () => void;
  onSimulatePair?: () => void;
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
  onSimulatePair,
  onUnpair,
}: GlassesModalProps) {
  const [renderedQr, setRenderedQr] = useState<{
    payload: string;
    dataUrl: string;
    error: string | null;
  }>({ payload: '', dataUrl: '', error: null });

  const isPairedSession = !claimTask && user.glassesPaired && activeTask !== null;
  const isStandaloneDemo = !bridgeOnline;

  let payload = '';
  let payloadError: string | null = null;

  if (!isPairedSession) {
    try {
      if (bridgeOnline && claimTask !== null && serverUrl.trim() && claimToken.trim()) {
        payload = encodePairingPayload(serverUrl, claimToken);
      } else if (isStandaloneDemo && claimTask) {
        // Dev recognizes the QR locally. A short task ID keeps the modules large on phones.
        payload = claimTask.id.toUpperCase();
      } else if (isStandaloneDemo) {
        const rawToken = (claimToken || user.pairingToken).trim().toUpperCase();
        if (!rawToken) {
          throw new Error('Missing standalone pairing token');
        }
        payload = encodePairingPayload(window.location.origin, rawToken);
      }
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
    const { qrDarkCss, qrLightCss } = readDesignTokens();
    QRCode.toDataURL(payload, {
      width: 360,
      margin: 4,
      errorCorrectionLevel: 'L',
      color: { dark: qrDarkCss, light: qrLightCss },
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

  const headerTitle = isPairedSession
    ? activeTask.title
    : claimTask
      ? claimTask.title
      : user.glassesPaired
        ? 'Glass Linked'
        : 'Link Rokid Glasses';

  const headerEyebrow = isPairedSession
    ? 'Active on glasses'
    : claimTask
      ? `Scan to earn $${claimTask.payout.toFixed(2)}`
      : 'Rokid Glasses';

  return (
    <div className="cs-modal-backdrop" onClick={onClose}>
      <div
        className="cs-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="glasses-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cs-modal-top">
          <div>
            <span className="cs-modal-eyebrow">{headerEyebrow}</span>
            <h2 id="glasses-modal-title" className="cs-modal-title">
              {headerTitle}
            </h2>
          </div>

          <button
            type="button"
            id="close-glasses-modal-btn"
            className="cs-icon-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {isPairedSession ? (
          <>
            <div className="cs-device-card">
              <div>
                <span className="cs-meta-text">Connected headset</span>
                <strong className="cs-device-id">{user.glassesDevice}</strong>
              </div>
              <span className="cs-clip-badge is-paid">Claimed</span>
            </div>

            <p className="cs-modal-note">
              Tap the side of your glasses to start and stop recording. Cancel below to pick a
              different task.
            </p>

            <button
              type="button"
              id="unpair-glasses-btn"
              className="cs-btn-secondary full"
              onClick={onUnpair}
            >
              <Unplug size={15} />
              <span>Cancel task on glasses</span>
            </button>
          </>
        ) : (
          <>
            <p className="cs-modal-note">
              {claimTask
                ? bridgeOnline
                  ? 'Put on your Rokid Glasses, open Rokid Bounty Dev and scan this code.'
                  : claimTask.id === 'apple-slice'
                    ? 'Open Rokid Bounty Dev on your glasses and scan for the offline demo.'
                    : 'Use the local web app and Wi-Fi bridge to claim this task on your glasses.'
                : 'Pick any task in Feed, then scan its code with your Rokid Glasses.'}
            </p>

            <div className="cs-qr-box">
              {bridgeOnline && !claimTask ? (
                <span className="cs-meta-text" role="status">
                  Pick a task in Feed to show its QR code
                </span>
              ) : bridgeOnline && !serverUrl ? (
                <span className="cs-meta-text" role="alert">
                  No Wi-Fi address detected on host
                </span>
              ) : bridgeOnline && !claimToken ? (
                <span className="cs-meta-text" role="status">
                  Preparing QR code…
                </span>
              ) : qrError ? (
                <span className="cs-meta-text" role="alert">
                  QR error: {qrError}
                </span>
              ) : (
                qrUrl && (
                  <img
                    src={qrUrl}
                    alt="Rokid Glasses task claim QR code"
                    className="cs-qr-img"
                  />
                )
              )}
            </div>

            {bridgeOnline && (
              <div className="cs-device-card">
                <div>
                  <span className="cs-meta-text">Wi-Fi bridge</span>
                  <strong className="cs-device-id">
                    {serverUrl ? serverUrl.replace(/^https?:\/\//, '') : 'No Wi-Fi'}
                  </strong>
                </div>
                <span className={`cs-clip-badge ${serverUrl ? 'is-paid' : ''}`}>
                  <Wifi size={12} />
                  <span>{serverUrl ? 'Ready' : 'Offline'}</span>
                </span>
              </div>
            )}

            {isStandaloneDemo && onSimulatePair && (
              <details className="cs-sim-details">
                <summary className="cs-sim-summary">Web simulation</summary>
                <button
                  type="button"
                  id="simulate-pair-btn"
                  className="cs-btn-primary full"
                  onClick={onSimulatePair}
                >
                  <ScanLine size={16} />
                  <span>{claimTask ? 'Simulate scan & claim task' : 'Simulate glasses scan'}</span>
                </button>
              </details>
            )}
          </>
        )}
      </div>
    </div>
  );
}
