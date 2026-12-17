import type { BountyTask, SceneSector, TaskSubmission } from '../types';
import { formatStationLabel } from '../data/mockData';

export interface GlassesRecordingState {
  taskId: string;
  elapsedSec: number;
}

export interface BridgeVerdictSummary {
  passed: boolean;
  score: number;
  payout: number;
}

export interface DebugActiveClip {
  filename: string;
  frameCount: number;
  elapsedSec: number;
}

export interface DebugClipEntry {
  filename: string;
  url: string;
  bytes: number;
  createdAtMs: number;
}

export interface BridgeDebugSnapshot {
  enabled: boolean;
  recording: boolean;
  seq: number;
  activeClip: DebugActiveClip | null;
  clips: DebugClipEntry[];
}

export type BridgeEvent =
  | {
      type: 'sync';
      serverUrl: string;
      pairingToken: string;
      paired: boolean;
      deviceLabel: string;
      activeTaskId: string | null;
      reworkSubmissionId: string | null;
      recording: GlassesRecordingState | null;
      debug: BridgeDebugSnapshot;
      catalog: BountyTask[];
      boostedTaskIds: string[];
      submissions: TaskSubmission[];
    }
  | {
      type: 'server_url';
      serverUrl: string;
    }
  | {
      type: 'catalog_updated';
      catalog: BountyTask[];
      boostedTaskIds: string[];
    }
  | {
      type: 'paired';
      deviceLabel: string;
      activeTaskId: string;
      reworkSubmissionId: string | null;
    }
  | {
      type: 'unpaired';
      pairingToken: string;
    }
  | {
      type: 'device_telemetry';
      deviceLabel: string;
    }
  | {
      type: 'recording_state';
      recording: GlassesRecordingState | null;
    }
  | {
      type: 'debug_frame';
      seq: number;
      activeClip: DebugActiveClip | null;
    }
  | {
      type: 'debug_state';
      debug: BridgeDebugSnapshot;
    }
  | {
      type: 'upload_stage';
      stage: 'framing' | 'steps';
      hasImuStream: boolean;
      submissionId: string;
      replacedReworkId?: string | null;
      placeholderSubmission?: TaskSubmission;
    }
  | {
      type: 'upload_complete';
      submissionId: string;
      replacedReworkId: string | null;
      paired: boolean;
      deviceLabel: string;
      pairingToken: string;
      activeTaskId: string | null;
      reworkSubmissionId: string | null;
      catalog: BountyTask[];
      submissions: TaskSubmission[];
      verdict: BridgeVerdictSummary;
    };

async function postJson<T = unknown>(path: string, payload: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Bridge ${path} failed (${res.status}): ${text}`);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

export async function initCatalogOnBridge(
  tasks: BountyTask[],
  sectors: SceneSector[],
  submissions: TaskSubmission[]
): Promise<void> {
  const enriched = tasks.map((t) => ({
    ...t,
    stationLabel: formatStationLabel(sectors, t.sceneId, t.stationId),
  }));
  await postJson('/api/tasks/init', { tasks: enriched, submissions });
}

export async function toggleBoostOnBridge(
  taskId: string
): Promise<{ boosted: boolean; payout: number; catalog: BountyTask[]; boostedTaskIds: string[] }> {
  return postJson('/api/tasks/boost', { taskId });
}

export interface PreparedTaskClaim {
  serverUrl: string;
  pairingToken: string;
  taskId: string;
}

export async function prepareTaskClaimOnBridge(params: {
  taskId: string;
  reworkSubmissionId?: string | null;
}): Promise<PreparedTaskClaim> {
  return postJson<PreparedTaskClaim>('/api/session/prepare_claim', {
    taskId: params.taskId,
    reworkSubmissionId: params.reworkSubmissionId ?? null,
  });
}

export async function cancelTaskClaimOnBridge(): Promise<{ ok: boolean; pairingToken: string }> {
  return postJson('/api/session/cancel_claim', {});
}

export async function unpairGlassesOnBridge(pairingToken: string): Promise<void> {
  await postJson('/api/glasses/unpair', { pairingToken });
}

export async function updateDebugStateOnBridge(params: {
  enabled?: boolean;
  recording?: boolean;
  splitNow?: boolean;
}): Promise<BridgeDebugSnapshot> {
  return postJson<BridgeDebugSnapshot>('/api/debug/state', params);
}

export async function uploadVideoFileToBridge(params: {
  taskId: string;
  file: File;
  durationMs: number;
}): Promise<void> {
  const form = new FormData();
  form.append('taskId', params.taskId);
  form.append('durationMs', String(Math.round(params.durationMs)));
  form.append('video', params.file, params.file.name || 'upload.mp4');
  const res = await fetch('/api/web/upload', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Upload failed (${res.status}): ${text}`);
  }
}

export function subscribeBridgeEvents(
  onEvent: (ev: BridgeEvent) => void,
  onConnectionChange: (connected: boolean) => void
): () => void {
  const es = new EventSource('/api/events');
  es.onopen = () => onConnectionChange(true);
  es.onerror = () => onConnectionChange(false);
  es.onmessage = (msg) => {
    const parsed = JSON.parse(msg.data) as BridgeEvent;
    onEvent(parsed);
  };
  return () => {
    es.close();
  };
}
