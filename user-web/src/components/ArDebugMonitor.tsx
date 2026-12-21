import { useState } from 'react';
import { Eye, Film, Pause, Play, Save, X } from 'lucide-react';
import type { BridgeDebugSnapshot } from '../api/liveBridge';

interface ArDebugMonitorProps {
  debug: BridgeDebugSnapshot;
  bridgeOnline: boolean;
  onUpdateDebug: (params: {
    enabled?: boolean;
    recording?: boolean;
    splitNow?: boolean;
  }) => void;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function ArDebugMonitor({
  debug,
  bridgeOnline,
  onUpdateDebug,
  onClose,
}: ArDebugMonitorProps) {
  const [selectedClipUrl, setSelectedClipUrl] = useState<string | null>(null);

  return (
    <aside className="nd-debug-dock" aria-label="AR Through-the-Lens Debug Recorder">
      <div className="nd-debug-head">
        <div>
          <div className="eyebrow-row">
            <i className="mark-sq sm" />
            <span className="mono-label">AR OVERLAY DEBUG · SHIFT+D</span>
          </div>
          <strong className="nd-debug-title">
            {debug.activeClip
              ? `● HD REC ${debug.activeClip.elapsedSec}s (${debug.activeClip.frameCount}f)`
              : debug.error || (debug.saving
                ? 'Saving HD video…'
                : debug.recording
                  ? 'Waiting for HD camera…'
                  : debug.enabled ? 'Live preview' : 'AR Mirror Disabled')}
          </strong>
        </div>

        <button
          type="button"
          className="icon-sq-btn sm"
          onClick={onClose}
          aria-label="Hide AR Debug Monitor"
        >
          <X size={14} />
        </button>
      </div>

      <div className="nd-qr-frame has-ticks nd-debug-screen">
        {selectedClipUrl ? (
          <video
            key={selectedClipUrl}
            src={selectedClipUrl}
            controls
            autoPlay
            playsInline
            className="nd-debug-img"
          />
        ) : bridgeOnline && debug.enabled && debug.seq > 0 ? (
          <img
            src={`/api/glasses/debug.svg?s=${debug.seq}`}
            alt="Rokid Glasses POV with waveguide HUD overlay"
            className="nd-debug-img"
          />
        ) : (
          <span className="mono-label soft nd-debug-empty">
            {!bridgeOnline
              ? 'BRIDGE OFFLINE'
              : !debug.enabled
                ? 'AR DEBUG STREAM PAUSED'
                : 'WAITING FOR GLASSES AR STREAM…'}
          </span>
        )}
      </div>

      {selectedClipUrl && (
        <button
          type="button"
          className="btn-outline-sharp full"
          onClick={() => setSelectedClipUrl(null)}
        >
          <Eye size={13} />
          <span>BACK TO LIVE AR VIEW</span>
        </button>
      )}

      <div className="nd-debug-actions">
        <button
          type="button"
          className="btn-outline-sharp"
          disabled={!bridgeOnline}
          onClick={() => onUpdateDebug({ enabled: !debug.enabled })}
        >
          <Eye size={13} />
          <span>{debug.enabled ? 'STREAM ON' : 'STREAM OFF'}</span>
        </button>

        <button
          type="button"
          className="btn-outline-sharp"
          disabled={!bridgeOnline || !debug.enabled}
          onClick={() => onUpdateDebug({ recording: !debug.recording })}
        >
          {debug.recording ? <Pause size={13} /> : <Play size={13} />}
          <span>{debug.recording ? 'AUTO-REC ON' : 'REC PAUSED'}</span>
        </button>

        <button
          type="button"
          className="btn-outline-sharp"
          disabled={!bridgeOnline || !debug.activeClip}
          onClick={() => onUpdateDebug({ splitNow: true })}
        >
          <Save size={13} />
          <span>SEAL MP4</span>
        </button>
      </div>

      {debug.clips.length > 0 && (
        <div className="nd-debug-clips">
          <span className="mono-label soft">SAVED AR MP4 (uploads/debug/)</span>
          {debug.clips.slice(0, 4).map((clip) => (
            <div key={clip.filename} className="nd-debug-clip-row">
              <button
                type="button"
                className="nd-debug-clip-btn"
                onClick={() => setSelectedClipUrl(clip.url)}
              >
                <Film size={12} />
                <span>{clip.filename.replace(/^ar_debug_/, '')}</span>
              </button>
              <a
                href={clip.url}
                download={clip.filename}
                className="mono-label soft nd-debug-dl"
              >
                {formatBytes(clip.bytes)}
              </a>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
