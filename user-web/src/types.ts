export type ActiveTab = 'scene3d' | 'list' | 'leaderboard' | 'assets' | 'status';

export type AvailabilityStatus = 'ACTIVE' | 'COMING_SOON';

export type SceneId = 'home' | 'dining' | 'retail' | 'factory' | 'warehouse' | 'wetlab';

export type AssetModelKey =
  | 'kitchen_island'
  | 'kitchen_sink'
  | 'kitchen_stove'
  | 'kitchen_laundry'
  | 'pos_counter'
  | 'espresso_bar'
  | 'dish_bay'
  | 'hot_prep'
  | 'retail_gondola'
  | 'retail_checkout'
  | 'apparel_table'
  | 'beverage_cooler'
  | 'factory_assembly'
  | 'factory_conveyor'
  | 'factory_rack'
  | 'factory_aoi'
  | 'sector_warehouse'
  | 'sector_wetlab';

type DataStatus = 'CHECKING' | 'READY' | 'NEEDS_REWORK';

export interface SceneStation {
  id: string;
  sceneId: SceneId;
  name: string;
  description: string;
  status: AvailabilityStatus;
  assetKey: AssetModelKey;
  localPos: [number, number, number];
  captureBox: [number, number, number];
}

interface SceneSetupPreset {
  id: string;
  label: string;
  photoUrl: string;
  detectedProps: string[];
}

export interface SceneSector {
  id: SceneId;
  name: string;
  summary: string;
  status: AvailabilityStatus;
  featuredDemo?: boolean;
  worldPos: [number, number, number];
  stations: SceneStation[];
  setupPresets?: SceneSetupPreset[];
  previewAssetKey?: AssetModelKey;
  captureBox?: [number, number, number];
}

interface StepEvalTemplate {
  passChecks: string[];
  reworkChecks: StepCheckResult[];
  reworkNote: string;
}

export interface BountyTask {
  id: string;
  sceneId: SceneId;
  stationId: string;
  title: string;
  duration: string;
  payout: number;
  slotsLeft: number;
  thumbnail: string;
  requiredProps: string[];
  hudSteps: string[];
  evalSpec: StepEvalTemplate;
}

interface StepCheckResult {
  label: string;
  passed: boolean;
}

export interface TaskSubmission {
  id: string;
  taskId: string;
  sceneId: SceneId;
  stationLabel: string;
  title: string;
  submittedAt: string;
  payout: number;
  dataStatus: DataStatus;
  score: number | null;
  stepChecks: StepCheckResult[];
  note: string | null;
  thumbnail: string;
  videoUrl?: string;
}

interface LeaderboardPerson {
  rank: number;
  handle: string;
  bestTask: string;
  avgScore: number;
  clipsCount: number;
  earned: number;
}

export interface SceneLeaderboard {
  sceneId: SceneId;
  championHandle: string;
  championTaskTitle: string;
  championScore: number;
  championVideoUrl: string;
  championPosterUrl: string;
  leaders: LeaderboardPerson[];
}

export interface AdminDimensionGap {
  id: string;
  axisCode: string;
  dimensionName: string;
  scaleSpec: string;
  collected: number;
  target: number;
  mappedTaskIds: string[];
}

export interface UserSession {
  authMode: 'signed_out' | 'preview' | 'signed_in';
  email: string;
  glassesPaired: boolean;
  glassesDevice: string;
  pairingToken: string;
  activeTaskId: string | null;
}
