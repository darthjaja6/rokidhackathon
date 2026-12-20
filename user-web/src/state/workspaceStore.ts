import { useCallback, useEffect, useRef, useState } from 'react';
import type { VerificationStage } from '../components/StatusPanel';
import {
  ADMIN_DIMENSION_GAPS,
  BOUNTY_LIST,
  INITIAL_SUBMISSIONS,
  INITIAL_USER,
} from '../data/mockData';
import type {
  AdminDimensionGap,
  BountyTask,
  CapturedSceneSetup,
  SceneId,
  TaskSubmission,
  UserSession,
} from '../types';

const STORAGE_KEY = 'rokid_bounty_workspace_v4';
const CHANNEL_NAME = 'rokid-bounty-workspace-v4';

export interface WorkspaceSnapshot {
  user: UserSession;
  bounties: BountyTask[];
  boostedTaskIds: string[];
  dimensions: AdminDimensionGap[];
  submissions: TaskSubmission[];
  sceneSetups: Partial<Record<SceneId, CapturedSceneSetup>>;
  retryingSubId: string | null;
  verifyStage: VerificationStage;
}

type WorkspaceChannelEvent =
  | { type: 'HELLO' }
  | { type: 'SYNC'; snapshot: WorkspaceSnapshot }
  | { type: 'RESET'; snapshot: WorkspaceSnapshot };

function createInitialSnapshot(): WorkspaceSnapshot {
  return {
    user: { ...INITIAL_USER, targetStepIndices: [...INITIAL_USER.targetStepIndices] },
    bounties: BOUNTY_LIST.map((b) => ({ ...b })),
    boostedTaskIds: [],
    dimensions: ADMIN_DIMENSION_GAPS.map((d) => ({ ...d, mappedTaskIds: [...d.mappedTaskIds] })),
    submissions: INITIAL_SUBMISSIONS.map((s) => ({
      ...s,
      stepChecks: s.stepChecks.map((c) => ({ ...c })),
    })),
    sceneSetups: {},
    retryingSubId: null,
    verifyStage: 'idle',
  };
}

function sanitizePersistedMedia(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
  return {
    ...snapshot,
    submissions: snapshot.submissions.map((sub) =>
      sub.videoUrl?.startsWith('blob:')
        ? { ...sub, videoUrl: undefined, videoDurationS: undefined }
        : sub
    ),
  };
}

// Task copy and media come from the current build. Only availability and boosts change locally.
function refreshCatalog(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
  const saved = new Map(snapshot.bounties.map((task) => [task.id, task]));
  return {
    ...snapshot,
    bounties: BOUNTY_LIST.map((task) => {
      const previous = saved.get(task.id);
      if (!previous) return task;
      return {
        ...task,
        slotsLeft: previous.slotsLeft,
        payout: snapshot.boostedTaskIds.includes(task.id) ? previous.payout : task.payout,
      };
    }),
    submissions: snapshot.submissions.map((sub) => {
      // A re-recording takes over the original submission ID.
      if (sub.isLiveCapture) return sub;
      return INITIAL_SUBMISSIONS.find((seed) => seed.id === sub.id) ?? sub;
    }),
  };
}

function loadPersistedSnapshot(): WorkspaceSnapshot {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return createInitialSnapshot();
  const parsed = refreshCatalog(JSON.parse(raw) as WorkspaceSnapshot);
  return {
    ...parsed,
    verifyStage: 'idle',
    submissions: parsed.submissions.filter((s) => s.dataStatus !== 'CHECKING'),
  };
}

function persistSettledSnapshot(snapshot: WorkspaceSnapshot): void {
  if (snapshot.verifyStage === 'framing' || snapshot.verifyStage === 'steps') {
    return;
  }
  const sanitized = sanitizePersistedMedia(snapshot);
  const clean: WorkspaceSnapshot = {
    ...sanitized,
    verifyStage: 'idle',
    submissions: sanitized.submissions.filter((s) => s.dataStatus !== 'CHECKING'),
  };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
}

export function useWorkspaceStore(onRemoteReset?: () => void): {
  workspace: WorkspaceSnapshot;
  updateWorkspace: (updater: (prev: WorkspaceSnapshot) => WorkspaceSnapshot) => void;
  resetWorkspace: () => void;
} {
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(() => loadPersistedSnapshot());
  const stateRef = useRef<WorkspaceSnapshot>(workspace);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const onRemoteResetRef = useRef<(() => void) | undefined>(onRemoteReset);

  useEffect(() => {
    stateRef.current = workspace;
  }, [workspace]);

  useEffect(() => {
    onRemoteResetRef.current = onRemoteReset;
  }, [onRemoteReset]);

  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channelRef.current = channel;

    channel.onmessage = (event: MessageEvent<WorkspaceChannelEvent>) => {
      const payload = event.data;
      if (!payload) return;

      if (payload.type === 'HELLO') {
        const hasLiveBlob = stateRef.current.submissions.some((s) =>
          s.videoUrl?.startsWith('blob:')
        );
        if (hasLiveBlob) {
          channel.postMessage({
            type: 'SYNC',
            snapshot: stateRef.current,
          } satisfies WorkspaceChannelEvent);
        }
        return;
      }

      if (!payload.snapshot) return;
      const incoming = refreshCatalog(payload.snapshot);
      if (payload.type === 'RESET') {
        onRemoteResetRef.current?.();
        stateRef.current = incoming;
        setWorkspace(incoming);
        return;
      }

      const localById = new Map(stateRef.current.submissions.map((s) => [s.id, s]));
      const merged: WorkspaceSnapshot = {
        ...incoming,
        submissions: incoming.submissions.map((sub) => {
          if (sub.videoUrl) return sub;
          const localSub = localById.get(sub.id);
          if (localSub?.videoUrl?.startsWith('blob:')) {
            return {
              ...sub,
              videoUrl: localSub.videoUrl,
              videoDurationS: localSub.videoDurationS,
              thumbnail: localSub.thumbnail,
            };
          }
          return sub;
        }),
      };
      stateRef.current = merged;
      setWorkspace(merged);
    };

    channel.postMessage({ type: 'HELLO' } satisfies WorkspaceChannelEvent);

    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, []);

  const updateWorkspace = useCallback(
    (updater: (prev: WorkspaceSnapshot) => WorkspaceSnapshot) => {
      const next = updater(stateRef.current);
      stateRef.current = next;
      setWorkspace(next);
      persistSettledSnapshot(next);
      channelRef.current?.postMessage({ type: 'SYNC', snapshot: next } satisfies WorkspaceChannelEvent);
    },
    []
  );

  const resetWorkspace = useCallback(() => {
    const fresh = createInitialSnapshot();
    stateRef.current = fresh;
    window.localStorage.removeItem(STORAGE_KEY);
    setWorkspace(fresh);
    channelRef.current?.postMessage({ type: 'RESET', snapshot: fresh } satisfies WorkspaceChannelEvent);
  }, []);

  return { workspace, updateWorkspace, resetWorkspace };
}
