export type DifficultyTier = 'S' | 'A' | 'B';

export type ActiveTab = 'board' | 'audit' | 'payouts';

export interface BountyTask {
  id: string;
  code: string;
  title: string;
  description: string;
  buyerLab: string;
  tier: DifficultyTier;
  basePayout: number;
  xpReward: number;
  urgent: boolean;
  episodesCollected: number;
  episodesTarget: number;
  handMode: 'BIMANUAL';
  estDurationSec: number;
  minHandCoveragePct: number;
  maxShutter: string;
  thumbnail: string;
  hudSteps: string[];
}

export interface ClipSubmission {
  id: string;
  taskId: string;
  taskCode: string;
  taskTitle: string;
  recordedAt: string;
  durationSec: number;
  imuHz: number;
  sharpnessScore: number;
  handCoveragePct: number;
  vlmStepsVerified: number | null;
  totalSteps: number;
  status: 'PASSED' | 'FAILED';
  grade: 'S-RANK' | 'REJECTED';
  payoutEarned: number;
  xpEarned: number;
  failureReason?: string;
  thumbnail: string;
}

export interface GlassesSession {
  paired: boolean;
  deviceId: string;
  osVersion: string;
  batteryPct: number;
  imuHz: number;
  pairingToken: string;
  activeTaskId: string | null;
}

export interface OperatorProfile {
  signedIn: boolean;
  handle: string;
  displayName: string;
  email: string;
  level: number;
  xp: number;
  nextLevelXp: number;
  streakCount: number;
  walletBalance: number;
  lifetimeEarned: number;
  totalApprovedClips: number;
}

export interface LeaderboardEntry {
  handle: string;
  rankLabel: string;
  approvedClips: number;
  cleanStreak: number;
  totalEarned: number;
  isCurrentUser?: boolean;
}
