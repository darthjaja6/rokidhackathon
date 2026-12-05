import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, RefreshCw, Unplug, Wifi, X } from 'lucide-react';
import type { GlassesSession, OperatorProfile } from '../types';

interface QrPairingModalProps {
  glasses: GlassesSession;
  operator: OperatorProfile;
  onClose: () => void;
  onCompletePairing: () => void;
  onUnpair: () => void;
  onRotateToken: () => void;
}

export function QrPairingModal({
  glasses,
  operator,
  onClose,
  onCompletePairing,
  onUnpair,
  onRotateToken,
}: QrPairingModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const payload = JSON.stringify({
    protocol: 'rokid-embodied-bounty/v1',
    operator: operator.handle,
    pairingToken: glasses.pairingToken,
    imuTargetHz: 200,
  });

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(payload, {
      width: 220,
      margin: 1,
      color: { dark: '#07090d', light: '#ffffff' },
    }).then((url) => {
      if (active) setQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [payload]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dossier-top" style={{ marginBottom: 14 }}>
          <div>
            <div className="dossier-serial">OPTICAL HANDSHAKE // YODAOS-SPRITE</div>
            <h2 id="qr-modal-title" className="dossier-title" style={{ fontSize: 24 }}>
              Rokid Glasses Pairing
            </h2>
          </div>
          <button
            type="button"
            id="close-qr-modal-btn"
            className="cp-btn-ghost"
            onClick={onClose}
            aria-label="Close pairing dialog"
          >
            <X size={16} />
          </button>
        </div>

        <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          Open the standalone collector APK on your Rokid Glasses and scan this QR code once. Your
          device session binds directly to{' '}
          <strong style={{ color: 'var(--text-primary)' }}>{operator.email}</strong>.
        </p>

        <div className="qr-reticle-frame">
          {qrDataUrl && <img src={qrDataUrl} alt="Scannable Rokid Glasses pairing QR code" />}
        </div>

        <div
          style={{
            background: 'var(--bg-surface-2)',
            padding: '10px 12px',
            fontFamily: 'var(--font-mono)',
            fontSize: 11,
            color: 'var(--text-secondary)',
            marginBottom: 16,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>TOKEN: {glasses.pairingToken}</span>
          <button
            type="button"
            id="rotate-qr-token-btn"
            onClick={onRotateToken}
            style={{
              color: 'var(--cp-cyan)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <RefreshCw size={12} />
            REFRESH
          </button>
        </div>

        {glasses.paired ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                padding: '11px 14px',
                background: 'var(--rokid-green-dim)',
                borderLeft: '3px solid var(--rokid-green)',
                fontFamily: 'var(--font-mono)',
                fontSize: 12,
                color: 'var(--rokid-green)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span>
                <CheckCircle2
                  size={14}
                  style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }}
                />
                LINKED: {glasses.deviceId} ({glasses.osVersion})
              </span>
              <span>
                <Wifi size={13} style={{ display: 'inline', verticalAlign: '-2px' }} /> Wi-Fi Ready
              </span>
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                id="confirm-paired-done-btn"
                className="cp-btn-primary"
                onClick={onClose}
              >
                RETURN TO TERMINAL
              </button>
              <button
                type="button"
                id="unpair-glasses-btn"
                className="cp-btn-ghost"
                onClick={onUnpair}
              >
                <Unplug size={15} />
                UNPAIR
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            id="simulate-glasses-scan-btn"
            className="cp-btn-primary"
            onClick={onCompletePairing}
          >
            SIMULATE GLASSES QR SCAN
          </button>
        )}
      </div>
    </div>
  );
}
