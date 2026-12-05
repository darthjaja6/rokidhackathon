import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, ScanLine, Unplug } from 'lucide-react';
import type { UserSession } from '../types';

interface GlassesPanelProps {
  user: UserSession;
  onPair: () => void;
  onUnpair: () => void;
}

export function GlassesPanel({ user, onPair, onUnpair }: GlassesPanelProps) {
  const [qrUrl, setQrUrl] = useState<string>('');

  const payload = JSON.stringify({
    protocol: 'rokid-embodied-bounty/v1',
    email: user.email,
    pairingToken: user.pairingToken,
  });

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(payload, {
      width: 210,
      margin: 1,
      color: { dark: '#05070b', light: '#ffffff' },
    }).then((url) => {
      if (active) setQrUrl(url);
    });
    return () => {
      active = false;
    };
  }, [payload]);

  return (
    <section
      className="board-shell"
      style={{ maxWidth: 520, margin: '0 auto', textAlign: 'center' }}
      aria-labelledby="glasses-heading"
    >
      <div className="board-header" style={{ justifyContent: 'center', textAlign: 'center' }}>
        <div>
          <div className="board-kicker">OPTICAL HANDSHAKE // YODAOS-SPRITE</div>
          <h1 id="glasses-heading" className="board-title">
            Rokid Glasses Link
          </h1>
          <p className="board-sub">
            Scan this optical matrix once with the Rokid Glasses camera to bind your headset.
          </p>
        </div>
      </div>

      <div className="scanner-frame">
        <div className="scanner-laser" />
        {qrUrl && <img src={qrUrl} alt="Rokid Glasses pairing QR code" />}
      </div>

      <div className="telemetry-pills">
        <span className="telemetry-pill">480×640 HUD</span>
        <span className="telemetry-pill">109° Lens</span>
        <span className="telemetry-pill">200Hz 6-Axis IMU</span>
      </div>

      {user.glassesPaired ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'center' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '7px 14px',
              borderRadius: 99,
              background: 'var(--cp-green-tint)',
              border: '1px solid rgba(25, 245, 140, 0.3)',
              fontFamily: 'var(--font-mono)',
              fontSize: 12.5,
              color: 'var(--cp-green)',
            }}
          >
            <CheckCircle2 size={15} />
            <span>{user.glassesDevice} · Battery 92%</span>
          </div>

          <button
            type="button"
            id="unpair-glasses-btn"
            className="btn-secondary"
            onClick={onUnpair}
          >
            <Unplug size={15} />
            <span>Disconnect Glasses</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          id="simulate-pair-btn"
          className="btn-cyber"
          style={{ width: '100%' }}
          onClick={onPair}
        >
          <ScanLine size={17} />
          <span>Simulate Glasses QR Scan</span>
        </button>
      )}
    </section>
  );
}
