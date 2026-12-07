export type ActiveTab = 'scene3d' | 'list' | 'assets' | 'status';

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
  name: string;
  description: string;
  status: AvailabilityStatus;
  assetKey: AssetModelKey;
  localPos: [number, number, number];
  captureBox: [number, number, number];
}

export interface SceneSector {
  id: SceneId;
  name: string;
  summary: string;
  status: AvailabilityStatus;
  worldPos: [number, number, number];
  stations: SceneStation[];
  previewAssetKey?: AssetModelKey;
  captureBox?: [number, number, number];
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
  hudSteps: string[];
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
  note: string | null;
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
