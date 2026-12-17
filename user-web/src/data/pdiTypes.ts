export type PdiSourceDataset = 'wake_egocentric_10h' | 'rokid_glasses';

export type PdiDomainCategory =
  | 'Drawers & Cabinets'
  | 'Controls & Closures'
  | 'Stacking & Sorting'
  | 'Containers & Pouring'
  | 'Workbench & Tooling'
  | 'Dining & Counter';

export type PdiBatchTag = 'wake-24' | 'wake-7' | 'rokid-live';

export type PdiChoice = 'CREATE' | 'REUSE';

export type PdiPhaseKey = 'pre' | 'act' | 'post';

export type PdiPropertyKind = 'contact_region' | 'relation' | 'affordance' | 'constraint';

export type PdiEpistemic = 'observed' | 'inferred';

export interface PdiRoleBinding {
  role: string;
  label: string;
}

export interface PdiPhysicalProperty {
  kind: PdiPropertyKind;
  epistemic: PdiEpistemic;
  text: string;
}

export interface PdiSkillImprovement {
  instanceOrdinal: number;
  totalSkillInstances: number;
  readinessBeforePct: number;
  readinessAfterPct: number;
  deltaPct: number;
  newObjectMorphology: string;
  constraintGains: string[];
}

export interface PdiEventSlice {
  id: string;
  episodeId: string;
  startS: number;
  endS: number;
  preRange: [number, number];
  actRange: [number, number];
  postRange: [number, number];
  skillId: string;
  canonicalSkillId: string;
  choice: PdiChoice;
  summary: string;
  rationale: string;
  preStateText: string;
  actionText: string;
  postStateText: string;
  bindings: PdiRoleBinding[];
  properties: PdiPhysicalProperty[];
  improvement: PdiSkillImprovement;
}

export interface PdiEpisode {
  id: string;
  title: string;
  shortTitle: string;
  source: PdiSourceDataset;
  sourceBadge: string;
  batch: PdiBatchTag;
  featured: boolean;
  category: PdiDomainCategory;
  durationS: number;
  videoUrl: string;
  thumbnailUrl: string;
  events: PdiEventSlice[];
}

export interface PdiSkillDefinition {
  id: string;
  canonicalId: string;
  origin: 'seed' | 'vlm';
  description: string;
  eventCount: number;
  episodeCount: number;
  readinessPct: number;
  sampleEpisodeId: string;
  sampleEventId: string;
  sampleStartS: number;
}

export interface PdiDistilledClaim {
  text: string;
  epistemic: PdiEpistemic;
  demoRefs: string[];
}

export interface PdiStrategyVariant {
  name: string;
  whenUsed: string;
  mechanism: string;
  demoRefs: string[];
}

export interface PdiDistilledSkill {
  canonicalId: string;
  description: string;
  summary: string;
  rationale: string;
  sourceSkillIds: string[];
  demonstrationCount: number;
  episodeCount: number;
  readinessPct: number;
  invariants: PdiDistilledClaim[];
  physicalConstraints: PdiDistilledClaim[];
  affordancesAndContacts: PdiDistilledClaim[];
  strategyVariants: PdiStrategyVariant[];
  verificationCues: PdiDistilledClaim[];
}

export interface PdiCorpusBundle {
  featuredIds: string[];
  episodes: PdiEpisode[];
  skills: PdiSkillDefinition[];
  distilledSkills: PdiDistilledSkill[];
}

export interface PdiValidationEpochPoint {
  epoch: number;
  posErrK1Mm: number;
  posErrHorizon50Mm: number;
  rotErrK1Deg: number;
  graspF1Pct: number;
  doneAccPct: number;
}

export interface PdiFlowLossPoint {
  epoch: number;
  flowLoss: number;
}

export interface PdiClosedLoopCheckpoint {
  scenes: number;
  bothArmsSucceededScenes: number;
  bothArmsRatePct: number;
  perArmRatePct: number;
  rightArmRatePct: number;
  leftArmRatePct: number;
  meanDistToPlateMm: number;
  failureModes: Record<string, number>;
  wilson95CiPct: {
    perArm: [number, number];
    right: [number, number];
    left: [number, number];
    both: [number, number];
  };
}

export interface PdiTrainingEvalBundle {
  experiment: string;
  paper: string;
  hardware: string;
  dataset: {
    trainRecordings: number;
    valRecordings: number;
    valRecordingId: string;
    trainFrames: number;
    valFrames: number;
    actionHorizon: number;
    odeSteps: number;
  };
  throughput: {
    baselineSecPerEpoch: number;
    optimizedSecPerEpoch: number;
    speedupFactor: number;
  };
  validationCurve: PdiValidationEpochPoint[];
  flowLossTail: PdiFlowLossPoint[];
  closedLoopEval: {
    benchmark: string;
    numScenes: number;
    totalArmTrials: number;
    seed: number;
    note: string;
    official: PdiClosedLoopCheckpoint;
    reproduced: PdiClosedLoopCheckpoint;
  };
}

export interface PdiStatsRawNode {
  id: string;
  canonicalId: string;
  origin: 'seed' | 'vlm';
  description: string;
  scopedCount: number;
  fullCount: number;
  isMerged: boolean;
  sampleEpisodeId: string;
  sampleEventId: string;
  sampleStartS: number;
}

export interface PdiStatsCanonicalNode {
  canonicalId: string;
  skill: PdiDistilledSkill;
  rawNodes: PdiStatsRawNode[];
  isMerged: boolean;
  mergeCount: number;
  scopedDemos: number;
  scopedVideos: number;
}

export interface PdiStatsDomainNode {
  domain: PdiDomainCategory;
  scopedSlices: number;
  fullSlices: number;
  scopedClips: number;
  topCanonicalId: string;
  barycenter: number;
}

export interface PdiStatsDomainEdge {
  key: string;
  canonicalId: string;
  domain: PdiDomainCategory;
  scopedSlices: number;
  fullSlices: number;
}

export interface PdiConsolidationGraph {
  rawNodes: PdiStatsRawNode[];
  canonicalNodes: PdiStatsCanonicalNode[];
  domainNodes: PdiStatsDomainNode[];
  domainEdges: PdiStatsDomainEdge[];
}
