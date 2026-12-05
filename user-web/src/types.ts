export type ActiveTab = 'bounties' | 'status' | 'glasses';

export type DataStatus = 'CHECKING' | 'READY' | 'REJECTED';

export interface BountyTask {
  id: string;
  title: string;
  summary: string;
  duration: string;
  payout: number;
  tag: 'HIGH REWARD' | 'HOT QUEST' | 'QUICK CLIP';
  slotsLeft: number;
  totalSlots: number;
  thumbnail: string;
  hudSteps: string[];
}

export interface TaskSubmission {
  id: string;
  taskId: string;
  title: string;
  submittedAt: string;
  payout: number;
  dataStatus: DataStatus;
  statusDetail: string;
  thumbnail: string;
}

export interface UserSession {
  signedIn: boolean;
  name: string;
  email: string;
  glassesPaired: boolean;
  glassesDevice: string;
  pairingToken: string;
  activeTaskId: string | null;
}
