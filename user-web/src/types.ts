export type ActiveTab = 'bounties' | 'status' | 'glasses';

export type BountyViewMode = 'scene3d' | 'list' | 'assets';

export type AvailabilityStatus = 'ACTIVE' | 'COMING_SOON';

export type SceneId = 'dining' | 'retail' | 'factory' | 'home' | 'warehouse' | 'wetlab';

export type AssetModelKey =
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
  | 'sector_home'
  | 'sector_warehouse'
  | 'sector_wetlab';

export type DataStatus = 'CHECKING' | 'READY' | 'REJECTED';

export interface SceneStation {
  id: string;
  sceneId: SceneId;
  code: string;
  name: string;
  description: string;
  fovSpec: string;
  status: AvailabilityStatus;
  assetKey: AssetModelKey;
  localPos: [number, number, number];
  captureBox: [number, number, number];
}

export interface SceneSector {
  id: SceneId;
  code: string;
  shortName: string;
  name: string;
  summary: string;
  status: AvailabilityStatus;
  worldPos: [number, number, number];
  stations: SceneStation[];
  previewAssetKey?: AssetModelKey;
  captureBox?: [number, number, number];
  fovSpec?: string;
}

export interface BountyTask {
  id: string;
  sceneId: SceneId;
  stationId: string;
  title: string;
  duration: string;
  payout: number;
  slotsLeft: number;
  totalSlots: number;
  labDemandCount: number;
  thumbnail: string;
  hudSteps: string[];
}

export interface TaskSubmission {
  id: string;
  taskId: string;
  sceneId: SceneId;
  stationName: string;
  title: string;
  submittedAt: string;
  payout: number;
  dataStatus: DataStatus;
  gateSummary: string;
  thumbnail: string;
}

export interface UserSession {
  authMode: 'signed_out' | 'preview' | 'signed_in';
  email: string;
  glassesPaired: boolean;
  glassesDevice: string;
  pairingToken: string;
  activeTaskId: string | null;
}
