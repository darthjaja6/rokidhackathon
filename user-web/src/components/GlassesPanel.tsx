import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, Unplug } from 'lucide-react';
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
      width: 200,
      margin: 1,
      color: { dark: '#07090d', light: '#ffffff' },
    }).then((url) => {
      if (active) setQrUrl(url);
    });
    return () => {
      active = false;
    };
  }, [payload]);

  return (
    <section
      className="single-panel"
      style={{ maxWidth: 520, margin: '0 auto' }}
      aria-labelledby="glasses-heading"
    >
      <div className="panel-header">
        <div>
          <h1 id="glasses-heading" className="panel-title">
            Rokid Glasses Link
          </h1>
          <p className="panel-guide">
            Scan this QR code once with your Rokid Glasses camera to link your headset.
          </p>
        </div>
      </div>

      <div className="qr-box">
        {qrUrl && <img src={qrUrl} alt="Rokid Glasses pairing QR code" />}
      </div>

      {user.glassesPaired ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'center' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              fontFamily: 'var(--font-mono)',
              fontSize: 13,
              color: 'var(--cp-green)',
            }}
          >
            <CheckCircle2 size={16} />
            <span>Connected: {user.glassesDevice}</span>
          </div>

          <button
            type="button"
            id="unpair-glasses-btn"
            className="btn-outline"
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
          className="btn-yellow"
          style={{ width: '100%' }}
          onClick={onPair}
        >
          Simulate Glasses QR Scan
        </button>
      )}
    </section>
  );
}
