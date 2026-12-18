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
    const { groundCss, inkCss } = readDesignTokens();
    QRCode.toDataURL(payload, {
      width: 360,
      margin: 4,
      errorCorrectionLevel: 'L',
      color: isStandaloneDemo
        ? { dark: '#000000', light: '#ffffff' }
        : { dark: groundCss, light: inkCss },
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
  }, [payload, isStandaloneDemo]);

  const qrError = payloadError ?? (renderedQr.payload === payload ? renderedQr.error : null);
  const qrUrl = !qrError && renderedQr.payload === payload ? renderedQr.dataUrl : '';

  const headerEyebrow = isPairedSession
    ? 'TASK ACTIVE ON GLASSES'
    : claimTask
      ? 'CLAIM TASK ON GLASSES'
      : 'ROKID GLASSES LINK';
  const headerTitle = isPairedSession
    ? activeTask.title
    : claimTask
      ? claimTask.title
      : user.glassesPaired
        ? 'Rokid Glasses Linked'
        : 'Connect Rokid Glasses';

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
              <span className="mono-label">{headerEyebrow}</span>
            </div>
            <h2 id="glasses-modal-title" className="nd-modal-title">
              {headerTitle}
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
              {claimTask
                ? `Put on your Rokid glasses, open Rokid Bounty and scan this code to claim the task.`
                : 'Select any bounty task from the feed or 3D scenes, then scan the QR code with Rokid Glasses.'}
            </p>

            <div className="nd-qr-frame has-ticks nd-qr-box">
              {bridgeOnline && !claimTask ? (
                <span className="mono-label" role="status">
                  SELECT A TASK IN FEED OR 3D TO GENERATE CLAIM QR
                </span>
              ) : bridgeOnline && !serverUrl ? (
                <span className="mono-label" role="alert">
                  NO LAN WI-FI DETECTED ON HOST
                </span>
              ) : bridgeOnline && !claimToken ? (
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

            {bridgeOnline && (
              <div className="nd-device-card">
                <div>
                  <span className="mono-label soft">WI-FI BRIDGE</span>
                  <strong className="nd-device-id">
                    {serverUrl ? serverUrl.replace(/^https?:\/\//, '') : 'No LAN IP'}
                  </strong>
                </div>
                <span className={`nd-status-badge ${serverUrl ? 'is-live' : ''}`}>
                  <Wifi size={12} />
                  <span>{serverUrl ? 'READY' : 'NO WI-FI'}</span>
                </span>
              </div>
            )}

            {isStandaloneDemo && onSimulatePair && (
              <details>
                <summary className="mono-label soft">Web simulation</summary>
                <button
                  type="button"
                  id="simulate-pair-btn"
                  className="btn-voltage full"
                  onClick={onSimulatePair}
                >
                  <ScanLine size={16} />
                  <span>{claimTask ? 'SIMULATE SCAN & CLAIM TASK' : 'SIMULATE GLASSES QR SCAN'}</span>
                </button>
              </details>
            )}
          </>
        )}
      </div>
    </div>
  );
}
