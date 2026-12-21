export interface ProbedVideoFile {
  blobUrl: string;
  durationS: number;
  posterDataUrl: string;
}

export function probeVideoFile(file: File): Promise<ProbedVideoFile> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('video/')) {
      reject(
        new Error(
          `Unsupported file type "${file.type || 'unknown'}" — select an MP4 or WebM video.`
        )
      );
      return;
    }

    const blobUrl = URL.createObjectURL(file);
    const probe = document.createElement('video');
    probe.preload = 'auto';
    probe.muted = true;
    probe.playsInline = true;

    let settled = false;
    const cleanup = () => {
      probe.onloadedmetadata = null;
      probe.onseeked = null;
      probe.onerror = null;
      probe.removeAttribute('src');
      probe.load();
    };

    probe.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      URL.revokeObjectURL(blobUrl);
      reject(
        new Error(
          `Browser could not decode "${file.name}". Verify it is a valid H.264/VP9 video.`
        )
      );
    };

    probe.onloadedmetadata = () => {
      if (!Number.isFinite(probe.duration) || probe.duration <= 0.2 || probe.videoWidth === 0) {
        if (settled) return;
        settled = true;
        cleanup();
        URL.revokeObjectURL(blobUrl);
        reject(new Error(`"${file.name}" contains no valid video frames or duration metadata.`));
        return;
      }
      probe.currentTime = Math.min(0.4, probe.duration * 0.2);
    };

    probe.onseeked = () => {
      if (settled) return;
      settled = true;
      const durationS = probe.duration;
      const targetW = 640;
      const targetH = Math.max(360, Math.round((probe.videoHeight / probe.videoWidth) * targetW));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        cleanup();
        URL.revokeObjectURL(blobUrl);
        reject(new Error('2D canvas context unavailable for video frame extraction.'));
        return;
      }
      ctx.drawImage(probe, 0, 0, targetW, targetH);
      const posterDataUrl = canvas.toDataURL('image/jpeg', 0.84);
      cleanup();
      resolve({ blobUrl, durationS, posterDataUrl });
    };

    probe.src = blobUrl;
  });
}
