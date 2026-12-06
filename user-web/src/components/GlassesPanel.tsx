import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ScanLine, Unplug } from 'lucide-react';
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
      width: 220,
      margin: 1,
      color: { dark: '#080a0f', light: '#f1f5f9' },
    }).then((url) => {
      if (active) setQrUrl(url);
    });
    return () => {
      active = false;
    };
  }, [payload]);

  return (
    <section className="workspace-shell narrow" aria-labelledby="glasses-heading">
      <div className="blk-header">
        <div>
          <div className="eyebrow-row">
            <i className="mark-sq" />
            <span className="mono-label">OPTICAL HANDSHAKE · YODAOS-SPRITE</span>
          </div>
          <h1 id="glasses-heading" className="section-heading">
            Rokid Glasses Link
          </h1>
        </div>
        <span className="mono-label soft">480×640 HUD</span>
      </div>

      <div className="nd-glasses-box">
        <p className="nd-glasses-lead">
          Scan this optical matrix once through the Rokid Glasses camera to bind your headset and
          receive 3-step spatial bounty prompts hands-free.
        </p>

        <div className="nd-qr-frame has-ticks">
          <div className="nd-qr-scanline" />
          {qrUrl && <img src={qrUrl} alt="Rokid Glasses pairing QR code" />}
        </div>

        <div className="nd-step-pills center">
          <span className="nd-sp-pill">109° WIDE LENS</span>
          <span className="nd-sp-pill">200HZ 6-AXIS IMU</span>
          <span className="nd-sp-pill">SHUTTER ≤ 1/500S</span>
        </div>

        {user.glassesPaired ? (
          <div className="nd-paired-row">
            <span className="nd-status-badge is-live">
              <i className="mark-sq sm" />
              LINKED · {user.glassesDevice}
            </span>

            <button
              type="button"
              id="unpair-glasses-btn"
              className="btn-outline-sharp"
              onClick={onUnpair}
            >
              <Unplug size={14} />
              <span>DISCONNECT GLASSES</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            id="simulate-pair-btn"
            className="btn-voltage full"
            onClick={onPair}
          >
            <ScanLine size={16} />
            <span>SIMULATE GLASSES QR SCAN</span>
          </button>
        )}
      </div>
    </section>
  );
}
