import { useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Activity, ArrowUpRight, Crosshair, RotateCcw, TrendingUp } from 'lucide-react';
import {
  getSkillColorVar,
  skillColorStyle,
} from '../../data/pdiSkillPalette.ts';
import type {
  PdiCorpusBundle,
  PdiDistilledSkill,
  PdiTrainingEvalBundle,
  PdiValidationEpochPoint,
} from '../../data/pdiTypes.ts';
import './PdiMetricGrowthView.css';

export interface PdiMetricGrowthViewProps {
  corpus: PdiCorpusBundle;
  trainingEval: PdiTrainingEvalBundle;
  onJumpToSkillSample: (episodeId: string, startS: number, eventId?: string) => void;
  onTapSound: () => void;
}

type ChartMode = 'pos' | 'rot' | 'acc' | 'mujoco';
type ToneKey = 'accent' | 'act' | 'post' | 'pre';
type EvalSliceKey = 'perArm' | 'right' | 'left' | 'both';

interface ModeTabSpec {
  key: ChartMode;
  label: string;
  panelTitle: string;
  tone: ToneKey;
}

interface ResolvedSampleTarget {
  episodeId: string;
  startS: number;
  eventId?: string;
}

interface DistilledSkillEntry {
  skill: PdiDistilledSkill;
  readinessPct: number;
  sample: ResolvedSampleTarget;
}

interface ClosedLoopRowSpec {
  key: EvalSliceKey;
  title: string;
  subLabel: string;
  totalTrials: number;
  reproPct: number;
  officialPct: number;
  reproHits: number;
  officialHits: number;
  reproCi: [number, number];
  officialCi: [number, number];
  deltaPct: number;
}

const MODE_SPEC_BY_KEY: Record<ChartMode, ModeTabSpec> = {
  pos: {
    key: 'pos',
    label: 'POSITION ERROR (MM)',
    panelTitle: '3D WRIST POSITION CONVERGENCE (EPOCHS 1–400)',
    tone: 'accent',
  },
  rot: {
    key: 'rot',
    label: 'ROTATION ERROR (°)',
    panelTitle: 'SO(3) GEODESIC ROTATION CONVERGENCE (EPOCHS 1–400)',
    tone: 'act',
  },
  acc: {
    key: 'acc',
    label: 'GRASP F1 & DONE (%)',
    panelTitle: 'GRASP STATE F1 & COMPLETION ACCURACY (EPOCHS 1–400)',
    tone: 'post',
  },
  mujoco: {
    key: 'mujoco',
    label: 'MUJOCO 64-ARM EVAL',
    panelTitle: 'BIMANUAL CLOSED-LOOP SUCCESS & 95% WILSON CI',
    tone: 'pre',
  },
};

const MODE_TABS: ModeTabSpec[] = [
  MODE_SPEC_BY_KEY.pos,
  MODE_SPEC_BY_KEY.rot,
  MODE_SPEC_BY_KEY.acc,
  MODE_SPEC_BY_KEY.mujoco,
];

const FAILURE_MODE_LABELS: Record<string, string> = {
  success: 'SUCCESS',
  dropped_in_transit: 'DROPPED IN TRANSIT',
  grasp_missed: 'GRASP MISSED',
  rim_or_edge: 'RIM / EDGE',
  timeout: 'TIMEOUT',
};

function fmt1(val: number): string {
  return (Math.round(val * 10) / 10).toFixed(1);
}

function fmt2(val: number): string {
  return (Math.round(val * 100) / 100).toFixed(2);
}

function fmt3(val: number): string {
  return (Math.round(val * 1000) / 1000).toFixed(3);
}

function fmtSignedPct1(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return `${rounded >= 0 ? '+' : ''}${rounded.toFixed(1)}%`;
}

function formatOutcomeLabel(modeKey: string): string {
  return FAILURE_MODE_LABELS[modeKey] ?? modeKey.replace(/_/g, ' ').toUpperCase();
}

interface UnifiedOutcomeEntry {
  modeKey: string;
  reproCount: number;
  offCount: number;
}

function buildUnifiedOutcomes(
  reproModes: Record<string, number>,
  officialModes: Record<string, number>
): UnifiedOutcomeEntry[] {
  const keys = new Set<string>([...Object.keys(reproModes), ...Object.keys(officialModes)]);
  const entries: UnifiedOutcomeEntry[] = [];
  for (const modeKey of keys) {
    const reproCount = reproModes[modeKey] ?? 0;
    const offCount = officialModes[modeKey] ?? 0;
    if (reproCount > 0 || offCount > 0) {
      entries.push({ modeKey, reproCount, offCount });
    }
  }
  return entries.sort((a, b) => {
    if (a.modeKey === 'success') return -1;
    if (b.modeKey === 'success') return 1;
    return (
      b.reproCount - a.reproCount ||
      b.offCount - a.offCount ||
      a.modeKey.localeCompare(b.modeKey)
    );
  });
}

function collectDemoRefs(ds: PdiDistilledSkill): string[] {
  const refs: string[] = [];
  for (const c of ds.invariants) refs.push(...c.demoRefs);
  for (const c of ds.physicalConstraints) refs.push(...c.demoRefs);
  for (const c of ds.affordancesAndContacts) refs.push(...c.demoRefs);
  for (const v of ds.strategyVariants) refs.push(...v.demoRefs);
  for (const c of ds.verificationCues) refs.push(...c.demoRefs);
  return refs;
}

export function PdiMetricGrowthView({
  corpus,
  trainingEval,
  onJumpToSkillSample,
  onTapSound,
}: PdiMetricGrowthViewProps) {
  const { validationCurve, flowLossTail, throughput, dataset, closedLoopEval } = trainingEval;
  if (validationCurve.length === 0) {
    throw new Error('PdiMetricGrowthView requires at least one validationCurve checkpoint');
  }
  if (corpus.distilledSkills.length === 0) {
    throw new Error('PdiMetricGrowthView requires non-empty corpus.distilledSkills');
  }

  const [mode, setMode] = useState<ChartMode>('pos');
  const [pinnedIdx, setPinnedIdx] = useState<number>(validationCurve.length - 1);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [selectedEvalKey, setSelectedEvalKey] = useState<EvalSliceKey>('left');
  const [hoveredOutcomeMode, setHoveredOutcomeMode] = useState<string | null>(null);
  const [showAllSkills, setShowAllSkills] = useState<boolean>(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const isDraggingRef = useRef<boolean>(false);

  const safePinnedIdx = Math.min(Math.max(0, pinnedIdx), validationCurve.length - 1);
  const activeIdx =
    hoverIdx !== null ? Math.min(Math.max(0, hoverIdx), validationCurve.length - 1) : safePinnedIdx;

  const firstPt = validationCurve[0];
  const lastPt = validationCurve[validationCurve.length - 1];
  const activePt = validationCurve[activeIdx];

  const milestones = useMemo(() => {
    let minPosIdx = 0;
    let minRotIdx = 0;
    let maxF1Idx = 0;
    let maxDoneIdx = 0;
    for (let i = 1; i < validationCurve.length; i += 1) {
      if (validationCurve[i].posErrK1Mm < validationCurve[minPosIdx].posErrK1Mm) minPosIdx = i;
      if (validationCurve[i].rotErrK1Deg < validationCurve[minRotIdx].rotErrK1Deg) minRotIdx = i;
      if (validationCurve[i].graspF1Pct > validationCurve[maxF1Idx].graspF1Pct) maxF1Idx = i;
      if (validationCurve[i].doneAccPct > validationCurve[maxDoneIdx].doneAccPct) maxDoneIdx = i;
    }
    return {
      minPosIdx,
      minPosPt: validationCurve[minPosIdx],
      minRotIdx,
      minRotPt: validationCurve[minRotIdx],
      maxF1Idx,
      maxF1Pt: validationCurve[maxF1Idx],
      maxDoneIdx,
      maxDonePt: validationCurve[maxDoneIdx],
    };
  }, [validationCurve]);

  const posDropPct = ((lastPt.posErrK1Mm - firstPt.posErrK1Mm) / firstPt.posErrK1Mm) * 100;
  const rotDropPct = ((lastPt.rotErrK1Deg - firstPt.rotErrK1Deg) / firstPt.rotErrK1Deg) * 100;

  const { official, reproduced, numScenes, totalArmTrials } = closedLoopEval;
  const leftMirrorLiftPct = reproduced.leftArmRatePct - official.leftArmRatePct;

  const closedLoopRowMap = useMemo<Record<EvalSliceKey, ClosedLoopRowSpec>>(() => {
    return {
      perArm: {
        key: 'perArm',
        title: 'PER-ARM OVERALL',
        subLabel: `${totalArmTrials} ARM TRIALS`,
        totalTrials: totalArmTrials,
        reproPct: reproduced.perArmRatePct,
        officialPct: official.perArmRatePct,
        reproHits: Math.round((reproduced.perArmRatePct / 100) * totalArmTrials),
        officialHits: Math.round((official.perArmRatePct / 100) * totalArmTrials),
        reproCi: reproduced.wilson95CiPct.perArm,
        officialCi: official.wilson95CiPct.perArm,
        deltaPct: reproduced.perArmRatePct - official.perArmRatePct,
      },
      right: {
        key: 'right',
        title: 'RIGHT ARM · NATIVE',
        subLabel: `${numScenes} DEMO-SIDE TRIALS`,
        totalTrials: numScenes,
        reproPct: reproduced.rightArmRatePct,
        officialPct: official.rightArmRatePct,
        reproHits: Math.round((reproduced.rightArmRatePct / 100) * numScenes),
        officialHits: Math.round((official.rightArmRatePct / 100) * numScenes),
        reproCi: reproduced.wilson95CiPct.right,
        officialCi: official.wilson95CiPct.right,
        deltaPct: reproduced.rightArmRatePct - official.rightArmRatePct,
      },
      left: {
        key: 'left',
        title: 'LEFT ARM · 0-SHOT SE(3)',
        subLabel: `${numScenes} MIRRORED · ${fmtSignedPct1(reproduced.leftArmRatePct - official.leftArmRatePct)} LIFT`,
        totalTrials: numScenes,
        reproPct: reproduced.leftArmRatePct,
        officialPct: official.leftArmRatePct,
        reproHits: Math.round((reproduced.leftArmRatePct / 100) * numScenes),
        officialHits: Math.round((official.leftArmRatePct / 100) * numScenes),
        reproCi: reproduced.wilson95CiPct.left,
        officialCi: official.wilson95CiPct.left,
        deltaPct: reproduced.leftArmRatePct - official.leftArmRatePct,
      },
      both: {
        key: 'both',
        title: 'BOTH ARMS · BIMANUAL',
        subLabel: `${numScenes} PAIRED SCENES`,
        totalTrials: numScenes,
        reproPct: reproduced.bothArmsRatePct,
        officialPct: official.bothArmsRatePct,
        reproHits: reproduced.bothArmsSucceededScenes,
        officialHits: official.bothArmsSucceededScenes,
        reproCi: reproduced.wilson95CiPct.both,
        officialCi: official.wilson95CiPct.both,
        deltaPct: reproduced.bothArmsRatePct - official.bothArmsRatePct,
      },
    };
  }, [numScenes, official, reproduced, totalArmTrials]);

  const closedLoopRows = useMemo<ClosedLoopRowSpec[]>(
    () => [
      closedLoopRowMap.perArm,
      closedLoopRowMap.right,
      closedLoopRowMap.left,
      closedLoopRowMap.both,
    ],
    [closedLoopRowMap]
  );

  const activeEvalRow = closedLoopRowMap[selectedEvalKey];

  const unifiedOutcomes = useMemo(
    () => buildUnifiedOutcomes(reproduced.failureModes, official.failureModes),
    [official.failureModes, reproduced.failureModes]
  );

  // Epoch preset quick-jump checkpoints
  const presetIndices = useMemo(() => {
    const findEpochIdx = (targetEp: number) => {
      let best = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < validationCurve.length; i += 1) {
        const d = Math.abs(validationCurve[i].epoch - targetEp);
        if (d < bestDiff) {
          bestDiff = d;
          best = i;
        }
      }
      return best;
    };
    const candidates = [
      { idx: 0, tag: `EP ${firstPt.epoch} · INIT` },
      { idx: findEpochIdx(40), tag: 'EP 40 · KNEE' },
      { idx: findEpochIdx(160), tag: 'EP 160 · MID' },
      { idx: milestones.maxF1Idx, tag: `EP ${milestones.maxF1Pt.epoch} · PEAK F1` },
      { idx: milestones.minPosIdx, tag: `EP ${milestones.minPosPt.epoch} · MIN ERR` },
      { idx: validationCurve.length - 1, tag: `EP ${lastPt.epoch} · FINAL` },
    ];
    const seen = new Set<number>();
    return candidates.filter((c) => {
      if (seen.has(c.idx)) return false;
      seen.add(c.idx);
      return true;
    });
  }, [firstPt.epoch, lastPt.epoch, milestones, validationCurve]);

  // SVG Coordinate Geometry for Modes 1–3 (Epochs 1–400)
  const svgW = 780;
  const svgH = 334;
  const padL = 56;
  const padR = 24;
  const padT = 22;
  const padB = 40;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const minEpoch = firstPt.epoch;
  const maxEpoch = lastPt.epoch;
  const epochSpan = Math.max(1, maxEpoch - minEpoch);

  function xForEpoch(ep: number): number {
    return padL + ((ep - minEpoch) / epochSpan) * plotW;
  }

  const axisConfig = useMemo(() => {
    if (mode === 'pos') {
      const peak = Math.max(
        ...validationCurve.map((p) => Math.max(p.posErrK1Mm, p.posErrHorizon50Mm))
      );
      const yMax = Math.max(80, Math.ceil(peak / 20) * 20);
      const step = yMax / 4;
      return {
        yMin: 0,
        yMax,
        ticks: [0, step, step * 2, step * 3, yMax],
        formatTick: (v: number) => `${Math.round(v)}`,
      };
    }
    if (mode === 'rot') {
      const peak = Math.max(...validationCurve.map((p) => p.rotErrK1Deg));
      const yMax = Math.max(17.2, Math.ceil(peak) + 0.8);
      return {
        yMin: 0,
        yMax,
        ticks: [0, 4, 8, 12, 16],
        formatTick: (v: number) => `${v}°`,
      };
    }
    const minAcc = Math.min(
      ...validationCurve.map((p) => Math.min(p.graspF1Pct, p.doneAccPct))
    );
    const yMin = Math.min(80, Math.floor(minAcc / 5) * 5);
    const yMax = 100;
    const step = (yMax - yMin) / 4;
    return {
      yMin,
      yMax,
      ticks: [yMin, yMin + step, yMin + step * 2, yMin + step * 3, yMax],
      formatTick: (v: number) => `${Math.round(v)}%`,
    };
  }, [mode, validationCurve]);

  function yForVal(val: number): number {
    const span = Math.max(1e-6, axisConfig.yMax - axisConfig.yMin);
    const ratio = Math.max(0, Math.min(1, (val - axisConfig.yMin) / span));
    return padT + plotH - ratio * plotH;
  }

  const curveGeometry = useMemo(() => {
    const xAt = (ep: number) => padL + ((ep - minEpoch) / epochSpan) * plotW;
    const ySpan = Math.max(1e-6, axisConfig.yMax - axisConfig.yMin);
    const yAt = (val: number) => {
      const ratio = Math.max(0, Math.min(1, (val - axisConfig.yMin) / ySpan));
      return padT + plotH - ratio * plotH;
    };

    const toPoints = (getter: (p: PdiValidationEpochPoint) => number) =>
      validationCurve
        .map((p) => `${xAt(p.epoch).toFixed(1)},${yAt(getter(p)).toFixed(1)}`)
        .join(' ');

    const toArea = (getter: (p: PdiValidationEpochPoint) => number) => {
      const baseY = (padT + plotH).toFixed(1);
      const x0 = xAt(validationCurve[0].epoch).toFixed(1);
      const xN = xAt(validationCurve[validationCurve.length - 1].epoch).toFixed(1);
      const body = validationCurve
        .map((p) => `L ${xAt(p.epoch).toFixed(1)} ${yAt(getter(p)).toFixed(1)}`)
        .join(' ');
      return `M ${x0} ${baseY} ${body} L ${xN} ${baseY} Z`;
    };

    return {
      posK1Line: toPoints((p) => p.posErrK1Mm),
      posK1Area: toArea((p) => p.posErrK1Mm),
      posH50Line: toPoints((p) => p.posErrHorizon50Mm),
      rotK1Line: toPoints((p) => p.rotErrK1Deg),
      rotK1Area: toArea((p) => p.rotErrK1Deg),
      doneAccLine: toPoints((p) => p.doneAccPct),
      doneAccArea: toArea((p) => p.doneAccPct),
      graspF1Line: toPoints((p) => p.graspF1Pct),
    };
  }, [axisConfig, epochSpan, minEpoch, plotH, plotW, validationCurve]);

  // Late-stage inset zoom (Epochs 100-400) for Position & Rotation modes
  const tailZoomGeometry = useMemo(() => {
    const tailPts = validationCurve.filter((p) => p.epoch >= 100);
    if (tailPts.length < 2) return null;
    const ix = 422;
    const iy = 30;
    const iw = 320;
    const ih = 104;
    const pxL = ix + 34;
    const pxR = ix + iw - 12;
    const pyT = iy + 24;
    const pyB = iy + ih - 16;
    const pw = pxR - pxL;
    const ph = pyB - pyT;
    const ep0 = tailPts[0].epoch;
    const ep1 = tailPts[tailPts.length - 1].epoch;
    const spanEp = Math.max(1, ep1 - ep0);

    const xIn = (ep: number) => pxL + ((ep - ep0) / spanEp) * pw;

    if (mode === 'pos') {
      const vals = tailPts.map((p) => p.posErrK1Mm);
      const vMin = Math.max(0, Math.floor(Math.min(...vals) * 2) / 2 - 0.3);
      const vMax = Math.ceil(Math.max(...vals) * 2) / 2 + 0.2;
      const yIn = (v: number) =>
        pyB - Math.max(0, Math.min(1, (v - vMin) / Math.max(0.1, vMax - vMin))) * ph;
      const poly = tailPts.map((p) => `${xIn(p.epoch).toFixed(1)},${yIn(p.posErrK1Mm).toFixed(1)}`).join(' ');
      return {
        ix,
        iy,
        iw,
        ih,
        pxL,
        pxR,
        pyT,
        pyB,
        title: 'TAIL ZOOM · EP 100–400 (k=1 MM)',
        topTickLabel: fmt1(vMax),
        botTickLabel: fmt1(vMin),
        poly,
        strokeVar: 'var(--accent)',
        refLineY: null as number | null,
        refLabel: '',
        activeMarker:
          activePt.epoch >= 100
            ? { x: xIn(activePt.epoch), y: yIn(activePt.posErrK1Mm) }
            : null,
      };
    }

    if (mode === 'rot') {
      const vals = tailPts.map((p) => p.rotErrK1Deg);
      const vMin = Math.max(0, Math.floor(Math.min(...vals) * 10) / 10 - 0.1);
      const vMax = Math.max(1.2, Math.ceil(Math.max(...vals) * 10) / 10 + 0.1);
      const yIn = (v: number) =>
        pyB - Math.max(0, Math.min(1, (v - vMin) / Math.max(0.1, vMax - vMin))) * ph;
      const poly = tailPts.map((p) => `${xIn(p.epoch).toFixed(1)},${yIn(p.rotErrK1Deg).toFixed(1)}`).join(' ');
      return {
        ix,
        iy,
        iw,
        ih,
        pxL,
        pxR,
        pyT,
        pyB,
        title: 'SUB-DEGREE TAIL · EP 100–400 (k=1 °)',
        topTickLabel: `${fmt1(vMax)}°`,
        botTickLabel: `${fmt1(vMin)}°`,
        poly,
        strokeVar: 'var(--phase-act)',
        refLineY: yIn(1.0),
        refLabel: '1.0°',
        activeMarker:
          activePt.epoch >= 100
            ? { x: xIn(activePt.epoch), y: yIn(activePt.rotErrK1Deg) }
            : null,
      };
    }

    return null;
  }, [activePt, mode, validationCurve]);

  function resolveNearestIdxFromPointer(e: ReactPointerEvent<SVGSVGElement>): number {
    const el = svgRef.current;
    if (!el) return activeIdx;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return activeIdx;
    const svgX = ((e.clientX - rect.left) / rect.width) * svgW;
    const ratio = Math.max(0, Math.min(1, (svgX - padL) / plotW));
    const targetEpoch = minEpoch + ratio * epochSpan;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < validationCurve.length; i += 1) {
      const dist = Math.abs(validationCurve[i].epoch - targetEpoch);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function handleChartPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    const idx = resolveNearestIdxFromPointer(e);
    isDraggingRef.current = true;
    onTapSound();
    setPinnedIdx(idx);
    setHoverIdx(idx);
  }

  function handleChartPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const idx = resolveNearestIdxFromPointer(e);
    setHoverIdx(idx);
    if (isDraggingRef.current) {
      setPinnedIdx(idx);
    }
  }

  function handleChartPointerUp() {
    isDraggingRef.current = false;
  }

  function handleChartPointerLeave() {
    isDraggingRef.current = false;
    setHoverIdx(null);
  }

  // Flow Matching Loss Tail (Epochs 300-400) geometry for Mode 2
  const flowLossGeometry = useMemo(() => {
    if (flowLossTail.length === 0) return null;
    const fw = 760;
    const fh = 64;
    const fPadL = 44;
    const fPadR = 24;
    const fPadT = 8;
    const fPadB = 18;
    const fPlotW = fw - fPadL - fPadR;
    const fPlotH = fh - fPadT - fPadB;
    const epStart = flowLossTail[0].epoch;
    const epEnd = flowLossTail[flowLossTail.length - 1].epoch;
    const epRange = Math.max(1, epEnd - epStart);
    const losses = flowLossTail.map((f) => f.flowLoss);
    const minLoss = Math.min(...losses);
    const maxLoss = Math.max(...losses);
    const yLo = Math.max(0, minLoss - 0.002);
    const yHi = maxLoss + 0.002;

    const coords = flowLossTail.map((pt) => {
      const x = fPadL + ((pt.epoch - epStart) / epRange) * fPlotW;
      const ratio = (pt.flowLoss - yLo) / Math.max(1e-6, yHi - yLo);
      const y = fPadT + fPlotH - ratio * fPlotH;
      return { ...pt, x, y };
    });

    const poly = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const area =
      coords.length > 1
        ? `M ${coords[0].x.toFixed(1)} ${(fPadT + fPlotH).toFixed(1)} ` +
          coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ') +
          ` L ${coords[coords.length - 1].x.toFixed(1)} ${(fPadT + fPlotH).toFixed(1)} Z`
        : '';

    let activeFlowIdx = -1;
    if (activePt.epoch >= epStart) {
      let minD = Infinity;
      for (let i = 0; i < coords.length; i += 1) {
        const d = Math.abs(coords[i].epoch - activePt.epoch);
        if (d < minD) {
          minD = d;
          activeFlowIdx = i;
        }
      }
    }

    return {
      fw,
      fh,
      fPadL,
      fPadR,
      fPadT,
      fPlotW,
      fPlotH,
      minLoss,
      maxLoss,
      firstLoss: flowLossTail[0].flowLoss,
      lastLoss: flowLossTail[flowLossTail.length - 1].flowLoss,
      coords,
      poly,
      area,
      activeFlowIdx,
    };
  }, [activePt.epoch, flowLossTail]);

  // Distilled Canonical Skills with sample resolution
  const distilledEntries = useMemo<DistilledSkillEntry[]>(() => {
    const sliceLookup = new Map<string, ResolvedSampleTarget>();

    for (const ep of corpus.episodes) {
      for (const ev of ep.events) {
        sliceLookup.set(`${ep.id}/${ev.id}`, {
          episodeId: ep.id,
          startS: ev.startS,
          eventId: ev.id,
        });
      }
    }

    const sortedDistilled = [...corpus.distilledSkills].sort(
      (a, b) =>
        b.demonstrationCount - a.demonstrationCount ||
        b.episodeCount - a.episodeCount ||
        a.canonicalId.localeCompare(b.canonicalId)
    );

    return sortedDistilled.map((ds) => {
      const refs = collectDemoRefs(ds);
      if (refs.length === 0) {
        throw new Error(`Distilled skill "${ds.canonicalId}" contains zero demoRefs`);
      }
      const resolvedSample = sliceLookup.get(refs[0]);
      if (!resolvedSample) {
        throw new Error(
          `Unresolved demoRef "${refs[0]}" on distilled skill "${ds.canonicalId}"`
        );
      }

      return {
        skill: ds,
        readinessPct: ds.readinessPct,
        sample: resolvedSample,
      };
    });
  }, [corpus]);

  const totalDistilledDemos = useMemo(
    () => distilledEntries.reduce((sum, e) => sum + e.skill.demonstrationCount, 0),
    [distilledEntries]
  );

  const visibleSkills = showAllSkills ? distilledEntries : distilledEntries.slice(0, 12);
  const activeModeSpec = MODE_SPEC_BY_KEY[mode];

  const activeX = xForEpoch(activePt.epoch);
  const badgeW = 176;
  const badgeH = 44;
  const badgeX = Math.min(
    padL + plotW - badgeW - 6,
    Math.max(padL + 6, activeX < 232 ? activeX + 12 : activeX - badgeW - 12)
  );
  const badgeY =
    mode === 'acc' ? padT + plotH - badgeH - 8 : activeX < 232 ? padT + 12 : 148;

  const epochTicks = [1, 100, 200, 300, 400];

  return (
    <div className="pdi-growth-root">
      {/* 1 · 4-Card Experimental Milestone KPI Strip */}
      <div className="pdi-growth-kpi-grid">
        <button
          type="button"
          id="pdi-growth-kpi-pos"
          data-tone="accent"
          className={`pdi-growth-kpi-card ${mode === 'pos' ? 'is-active' : ''}`}
          onClick={() => {
            onTapSound();
            setMode('pos');
          }}
        >
          <div className="pdi-growth-kpi-top">
            <span className="mono-label soft">POS ERROR (k=1)</span>
            <span className="pdi-growth-kpi-badge">{fmtSignedPct1(posDropPct)}</span>
          </div>
          <b className="pdi-growth-kpi-val">{fmt2(lastPt.posErrK1Mm)} mm</b>
          <span className="pdi-growth-kpi-sub">
            FROM {fmt2(firstPt.posErrK1Mm)} MM · BEST {fmt2(milestones.minPosPt.posErrK1Mm)} MM
          </span>
        </button>

        <button
          type="button"
          id="pdi-growth-kpi-rot"
          data-tone="act"
          className={`pdi-growth-kpi-card ${mode === 'rot' ? 'is-active' : ''}`}
          onClick={() => {
            onTapSound();
            setMode('rot');
          }}
        >
          <div className="pdi-growth-kpi-top">
            <span className="mono-label soft">ROTATION ERROR (k=1)</span>
            <span className="pdi-growth-kpi-badge">{fmtSignedPct1(rotDropPct)}</span>
          </div>
          <b className="pdi-growth-kpi-val">{fmt2(lastPt.rotErrK1Deg)}°</b>
          <span className="pdi-growth-kpi-sub">
            FROM {fmt2(firstPt.rotErrK1Deg)}° · BEST {fmt2(milestones.minRotPt.rotErrK1Deg)}°
          </span>
        </button>

        <button
          type="button"
          id="pdi-growth-kpi-acc"
          data-tone="post"
          className={`pdi-growth-kpi-card ${mode === 'acc' ? 'is-active' : ''}`}
          onClick={() => {
            onTapSound();
            setMode('acc');
          }}
        >
          <div className="pdi-growth-kpi-top">
            <span className="mono-label soft">GRASP F1 · DONE ACC</span>
            <span className="pdi-growth-kpi-badge">{fmt1(throughput.speedupFactor)}× RTX 4090</span>
          </div>
          <b className="pdi-growth-kpi-val">
            {fmt1(lastPt.graspF1Pct)}% · {fmt1(lastPt.doneAccPct)}%
          </b>
          <span className="pdi-growth-kpi-sub">
            {lastPt.epoch} EPOCHS · {fmt1(throughput.optimizedSecPerEpoch)}S/EP (FROM{' '}
            {fmt1(throughput.baselineSecPerEpoch)}S)
          </span>
        </button>

        <button
          type="button"
          id="pdi-growth-kpi-mujoco"
          data-tone="pre"
          className={`pdi-growth-kpi-card ${mode === 'mujoco' ? 'is-active' : ''}`}
          onClick={() => {
            onTapSound();
            setMode('mujoco');
          }}
        >
          <div className="pdi-growth-kpi-top">
            <span className="mono-label soft">MUJOCO 64-ARM EVAL</span>
            <span className="pdi-growth-kpi-badge">
              {fmt1(reproduced.leftArmRatePct)}% 0-SHOT LEFT
            </span>
          </div>
          <b className="pdi-growth-kpi-val">{fmt1(reproduced.perArmRatePct)}%</b>
          <span className="pdi-growth-kpi-sub">
            {closedLoopRowMap.perArm.reproHits}/{totalArmTrials} ARMS · {fmtSignedPct1(leftMirrorLiftPct)} SE(3) MIRROR
          </span>
        </button>
      </div>

      {/* 2 · 4-Mode Interactive Switcher Toolbar */}
      <div className="pdi-growth-toolbar">
        <div className="pdi-growth-mode-tabs" role="tablist" aria-label="Training and evaluation view modes">
          {MODE_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              id={`pdi-growth-tab-${tab.key}`}
              aria-selected={mode === tab.key}
              className={`pdi-growth-mode-tab ${mode === tab.key ? 'is-on' : ''}`}
              onClick={() => {
                onTapSound();
                setMode(tab.key);
              }}
            >
              <i className="pdi-mode-dot" data-tone={tab.tone} />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <span className="pdi-growth-protocol-tag">
          {mode === 'mujoco'
            ? `${numScenes} SCENES · ${totalArmTrials} BIMANUAL TRIALS · SEED ${closedLoopEval.seed}`
            : `${validationCurve.length} VAL CHECKPOINTS · H=${dataset.actionHorizon} · ${dataset.odeSteps} ODE STEPS`}
        </span>
      </div>

      {/* 3 · Main 2-Column Visual Stage & Concise Checkpoint Inspector */}
      <div className="pdi-growth-stage">
        <div className="wf-panel pdi-growth-chart-card">
          <div className="wf-panel-head">
            <div className="eyebrow-row">
              {mode === 'mujoco' ? <Crosshair size={14} /> : <TrendingUp size={14} />}
              <span className="mono-label">{activeModeSpec.panelTitle}</span>
            </div>

            <div className="pdi-growth-legend">
              {mode === 'pos' && (
                <>
                  <span className="pdi-growth-legend-item">
                    <i className="pdi-legend-swatch is-accent" />
                    <span>SINGLE-STEP (k=1)</span>
                  </span>
                  <span className="pdi-growth-legend-item is-soft">
                    <i className="pdi-legend-swatch is-pre-dashed" />
                    <span>50-STEP HORIZON (H=50)</span>
                  </span>
                </>
              )}
              {mode === 'rot' && (
                <span className="pdi-growth-legend-item">
                  <i className="pdi-legend-swatch is-act" />
                  <span>GEODESIC ROTATION (k=1 °)</span>
                </span>
              )}
              {mode === 'acc' && (
                <>
                  <span className="pdi-growth-legend-item">
                    <i className="pdi-legend-swatch is-post" />
                    <span>DONE ACCURACY (%)</span>
                  </span>
                  <span className="pdi-growth-legend-item">
                    <i className="pdi-legend-swatch is-pre" />
                    <span>GRASP F1 (%)</span>
                  </span>
                </>
              )}
              {mode === 'mujoco' && (
                <>
                  <span className="pdi-growth-legend-item">
                    <i className="pdi-legend-swatch is-accent" />
                    <span>REPRODUCED (400EP)</span>
                  </span>
                  <span className="pdi-growth-legend-item is-soft">
                    <i className="pdi-legend-swatch is-official" />
                    <span>OFFICIAL</span>
                  </span>
                  <span className="pdi-growth-legend-item is-soft">
                    <i className="pdi-legend-whisker" />
                    <span>95% WILSON CI</span>
                  </span>
                </>
              )}
            </div>
          </div>

          {mode !== 'mujoco' ? (
            <>
              <div className="pdi-growth-canvas-box">
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  className="pdi-growth-svg-main is-scrubbable"
                  role="img"
                  aria-label={activeModeSpec.panelTitle}
                  onPointerDown={handleChartPointerDown}
                  onPointerMove={handleChartPointerMove}
                  onPointerUp={handleChartPointerUp}
                  onPointerLeave={handleChartPointerLeave}
                >
                  {/* Horizontal Y-Axis Gridlines */}
                  {axisConfig.ticks.map((tickVal) => {
                    const y = yForVal(tickVal);
                    return (
                      <g key={`yt-${tickVal}`}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={padL + plotW}
                          y2={y}
                          stroke="var(--hairline)"
                          strokeWidth="1"
                        />
                        <text
                          x={padL - 8}
                          y={y + 3.5}
                          textAnchor="end"
                          className="pdi-chart-axis-label"
                        >
                          {axisConfig.formatTick(tickVal)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Vertical Epoch Ticks */}
                  {epochTicks.map((epTick) => {
                    const x = xForEpoch(epTick);
                    const isNearActive = Math.abs(activePt.epoch - epTick) <= 8;
                    return (
                      <g key={`xt-${epTick}`}>
                        <line
                          x1={x}
                          y1={padT}
                          x2={x}
                          y2={padT + plotH}
                          stroke="var(--hairline)"
                          strokeWidth="1"
                          strokeDasharray="2 4"
                        />
                        <text
                          x={x}
                          y={padT + plotH + 22}
                          textAnchor="middle"
                          className={`pdi-chart-axis-label ${isNearActive ? 'is-strong' : ''}`}
                        >
                          EP {epTick}
                        </text>
                      </g>
                    );
                  })}

                  {/* Mode 1: Position Error Dual Convergence Curve */}
                  {mode === 'pos' && (
                    <>
                      <path d={curveGeometry.posK1Area} fill="var(--accent)" fillOpacity="0.08" />
                      <polyline
                        fill="none"
                        stroke="var(--phase-pre)"
                        strokeWidth="1.9"
                        strokeDasharray="6 4"
                        points={curveGeometry.posH50Line}
                      />
                      <polyline
                        fill="none"
                        stroke="var(--accent)"
                        strokeWidth="2.4"
                        points={curveGeometry.posK1Line}
                      />
                    </>
                  )}

                  {/* Mode 2: Rotation Error Convergence Curve */}
                  {mode === 'rot' && (
                    <>
                      <line
                        x1={padL}
                        y1={yForVal(1.0)}
                        x2={padL + plotW}
                        y2={yForVal(1.0)}
                        stroke="var(--ink-soft)"
                        strokeWidth="1"
                        strokeDasharray="4 4"
                      />
                      <path d={curveGeometry.rotK1Area} fill="var(--phase-act)" fillOpacity="0.08" />
                      <polyline
                        fill="none"
                        stroke="var(--phase-act)"
                        strokeWidth="2.4"
                        points={curveGeometry.rotK1Line}
                      />
                    </>
                  )}

                  {/* Mode 3: Grasp F1 & Completion Accuracy Dual Curve */}
                  {mode === 'acc' && (
                    <>
                      <path d={curveGeometry.doneAccArea} fill="var(--phase-post)" fillOpacity="0.07" />
                      <polyline
                        fill="none"
                        stroke="var(--phase-pre)"
                        strokeWidth="2.1"
                        points={curveGeometry.graspF1Line}
                      />
                      <polyline
                        fill="none"
                        stroke="var(--phase-post)"
                        strokeWidth="2.4"
                        points={curveGeometry.doneAccLine}
                      />
                    </>
                  )}

                  {/* Upper-Right Late-Stage Convergence Zoom Inset (Modes 1 & 2) */}
                  {tailZoomGeometry && (
                    <g>
                      <rect
                        x={tailZoomGeometry.ix}
                        y={tailZoomGeometry.iy}
                        width={tailZoomGeometry.iw}
                        height={tailZoomGeometry.ih}
                        fill="var(--ground-alt)"
                        stroke="var(--hairline)"
                        strokeWidth="1"
                      />
                      <text
                        x={tailZoomGeometry.ix + 10}
                        y={tailZoomGeometry.iy + 15}
                        className="pdi-chart-hud-label"
                      >
                        {tailZoomGeometry.title}
                      </text>
                      <line
                        x1={tailZoomGeometry.pxL}
                        y1={tailZoomGeometry.pyT}
                        x2={tailZoomGeometry.pxR}
                        y2={tailZoomGeometry.pyT}
                        stroke="var(--hairline)"
                        strokeWidth="1"
                      />
                      <line
                        x1={tailZoomGeometry.pxL}
                        y1={tailZoomGeometry.pyB}
                        x2={tailZoomGeometry.pxR}
                        y2={tailZoomGeometry.pyB}
                        stroke="var(--hairline)"
                        strokeWidth="1"
                      />
                      <text
                        x={tailZoomGeometry.pxL - 5}
                        y={tailZoomGeometry.pyT + 4}
                        textAnchor="end"
                        className="pdi-chart-hud-label"
                      >
                        {tailZoomGeometry.topTickLabel}
                      </text>
                      <text
                        x={tailZoomGeometry.pxL - 5}
                        y={tailZoomGeometry.pyB + 3}
                        textAnchor="end"
                        className="pdi-chart-hud-label"
                      >
                        {tailZoomGeometry.botTickLabel}
                      </text>
                      {tailZoomGeometry.refLineY !== null && (
                        <>
                          <line
                            x1={tailZoomGeometry.pxL}
                            y1={tailZoomGeometry.refLineY}
                            x2={tailZoomGeometry.pxR}
                            y2={tailZoomGeometry.refLineY}
                            stroke="var(--ink-soft)"
                            strokeWidth="1"
                            strokeDasharray="3 3"
                          />
                          <text
                            x={tailZoomGeometry.pxR - 3}
                            y={tailZoomGeometry.refLineY - 3}
                            textAnchor="end"
                            className="pdi-chart-hud-label"
                          >
                            {tailZoomGeometry.refLabel}
                          </text>
                        </>
                      )}
                      <polyline
                        fill="none"
                        stroke={tailZoomGeometry.strokeVar}
                        strokeWidth="1.8"
                        points={tailZoomGeometry.poly}
                      />
                      {tailZoomGeometry.activeMarker && (
                        <>
                          <line
                            x1={tailZoomGeometry.activeMarker.x}
                            y1={tailZoomGeometry.pyT}
                            x2={tailZoomGeometry.activeMarker.x}
                            y2={tailZoomGeometry.pyB}
                            stroke="var(--ink-soft)"
                            strokeWidth="1"
                            strokeDasharray="2 2"
                          />
                          <rect
                            x={tailZoomGeometry.activeMarker.x - 3.5}
                            y={tailZoomGeometry.activeMarker.y - 3.5}
                            width="7"
                            height="7"
                            fill={tailZoomGeometry.strokeVar}
                            stroke="var(--ink)"
                            strokeWidth="1.2"
                          />
                        </>
                      )}
                    </g>
                  )}

                  {/* Active Scrubber Crosshair & Sharp Night Deck Node Markers */}
                  <line
                    x1={activeX}
                    y1={padT}
                    x2={activeX}
                    y2={padT + plotH}
                    stroke="var(--ink)"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />

                  {mode === 'pos' && (
                    <>
                      <rect
                        x={activeX - 4}
                        y={yForVal(activePt.posErrHorizon50Mm) - 4}
                        width="8"
                        height="8"
                        fill="var(--ground)"
                        stroke="var(--phase-pre)"
                        strokeWidth="2"
                      />
                      <rect
                        x={activeX - 5}
                        y={yForVal(activePt.posErrK1Mm) - 5}
                        width="10"
                        height="10"
                        fill="var(--accent)"
                        stroke="var(--ink)"
                        strokeWidth="1.8"
                      />
                    </>
                  )}

                  {mode === 'rot' && (
                    <rect
                      x={activeX - 5}
                      y={yForVal(activePt.rotErrK1Deg) - 5}
                      width="10"
                      height="10"
                      fill="var(--phase-act)"
                      stroke="var(--ink)"
                      strokeWidth="1.8"
                    />
                  )}

                  {mode === 'acc' && (
                    <>
                      <rect
                        x={activeX - 4.5}
                        y={yForVal(activePt.graspF1Pct) - 4.5}
                        width="9"
                        height="9"
                        fill="var(--phase-pre)"
                        stroke="var(--ink)"
                        strokeWidth="1.6"
                      />
                      <rect
                        x={activeX - 5}
                        y={yForVal(activePt.doneAccPct) - 5}
                        width="10"
                        height="10"
                        fill="var(--phase-post)"
                        stroke="var(--ink)"
                        strokeWidth="1.8"
                      />
                    </>
                  )}

                  {/* Synchronized Scrubber Telemetry Callout */}
                  <g>
                    <rect
                      x={badgeX}
                      y={badgeY}
                      width={badgeW}
                      height={badgeH}
                      fill="var(--ground-alt)"
                      stroke="var(--ink)"
                      strokeWidth="1"
                    />
                    <text x={badgeX + 8} y={badgeY + 16} className="pdi-chart-hud-label">
                      EPOCH {activePt.epoch} / {lastPt.epoch}
                    </text>
                    {mode === 'pos' && (
                      <text x={badgeX + 8} y={badgeY + 34} className="pdi-chart-hud-val is-accent">
                        {fmt2(activePt.posErrK1Mm)} · H50 {fmt1(activePt.posErrHorizon50Mm)} mm
                      </text>
                    )}
                    {mode === 'rot' && (
                      <text x={badgeX + 8} y={badgeY + 34} className="pdi-chart-hud-val is-act">
                        k=1 {fmt2(activePt.rotErrK1Deg)}°
                      </text>
                    )}
                    {mode === 'acc' && (
                      <text x={badgeX + 8} y={badgeY + 34} className="pdi-chart-hud-val is-post">
                        DONE {fmt1(activePt.doneAccPct)}% · F1 {fmt1(activePt.graspF1Pct)}%
                      </text>
                    )}
                  </g>
                </svg>
              </div>

              {/* Compact Late-Stage Flow Matching Loss Strip (Mode 2: Epochs 300–400) */}
              {mode === 'rot' && flowLossGeometry && (
                <div className="pdi-flow-tail-strip">
                  <div className="pdi-flow-tail-head">
                    <span className="mono-label">
                      FLOW MATCHING VELOCITY LOSS TAIL (EP 300–400)
                    </span>
                    <span className="mono-label soft">
                      {fmt3(flowLossGeometry.firstLoss)} → {fmt3(flowLossGeometry.lastLoss)} · MIN{' '}
                      {fmt3(flowLossGeometry.minLoss)}
                    </span>
                  </div>
                  <svg
                    viewBox={`0 0 ${flowLossGeometry.fw} ${flowLossGeometry.fh}`}
                    className="pdi-flow-tail-svg"
                    role="img"
                    aria-label="Late-stage Flow Matching loss across Epochs 300 to 400"
                  >
                    <line
                      x1={flowLossGeometry.fPadL}
                      y1={flowLossGeometry.fPadT}
                      x2={flowLossGeometry.fw - flowLossGeometry.fPadR}
                      y2={flowLossGeometry.fPadT}
                      stroke="var(--hairline)"
                      strokeWidth="1"
                    />
                    <line
                      x1={flowLossGeometry.fPadL}
                      y1={flowLossGeometry.fPadT + flowLossGeometry.fPlotH}
                      x2={flowLossGeometry.fw - flowLossGeometry.fPadR}
                      y2={flowLossGeometry.fPadT + flowLossGeometry.fPlotH}
                      stroke="var(--hairline)"
                      strokeWidth="1"
                    />
                    <text
                      x={flowLossGeometry.fPadL - 6}
                      y={flowLossGeometry.fPadT + 7}
                      textAnchor="end"
                      className="pdi-chart-hud-label"
                    >
                      {fmt3(flowLossGeometry.maxLoss)}
                    </text>
                    <text
                      x={flowLossGeometry.fPadL - 6}
                      y={flowLossGeometry.fPadT + flowLossGeometry.fPlotH + 3}
                      textAnchor="end"
                      className="pdi-chart-hud-label"
                    >
                      {fmt3(flowLossGeometry.minLoss)}
                    </text>

                    {flowLossGeometry.area && (
                      <path
                        d={flowLossGeometry.area}
                        fill="var(--phase-act)"
                        fillOpacity="0.1"
                      />
                    )}
                    <polyline
                      fill="none"
                      stroke="var(--phase-act)"
                      strokeWidth="1.9"
                      points={flowLossGeometry.poly}
                    />

                    {flowLossGeometry.coords.map((pt, idx) => {
                      const isLit = idx === flowLossGeometry.activeFlowIdx;
                      const showEpTick = pt.epoch % 25 === 0;
                      return (
                        <g
                          key={`fl-${pt.epoch}`}
                          className="pdi-flow-node"
                          onClick={() => {
                            let nearestValIdx = validationCurve.length - 1;
                            let minD = Infinity;
                            for (let i = 0; i < validationCurve.length; i += 1) {
                              const d = Math.abs(validationCurve[i].epoch - pt.epoch);
                              if (d < minD) {
                                minD = d;
                                nearestValIdx = i;
                              }
                            }
                            onTapSound();
                            setPinnedIdx(nearestValIdx);
                          }}
                        >
                          <rect
                            x={pt.x - 10}
                            y={0}
                            width="20"
                            height={flowLossGeometry.fh}
                            fill="var(--ground)"
                            fillOpacity="0"
                          />
                          <rect
                            x={pt.x - (isLit ? 4 : 2.5)}
                            y={pt.y - (isLit ? 4 : 2.5)}
                            width={isLit ? 8 : 5}
                            height={isLit ? 8 : 5}
                            fill={isLit ? 'var(--phase-act)' : 'var(--ground)'}
                            stroke={isLit ? 'var(--ink)' : 'var(--phase-act)'}
                            strokeWidth={isLit ? 1.5 : 1.2}
                          />
                          {showEpTick && (
                            <text
                              x={pt.x}
                              y={flowLossGeometry.fh - 2}
                              textAnchor="middle"
                              className="pdi-chart-hud-label"
                            >
                              EP {pt.epoch}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}

              {/* Quick Milestone Epoch Presets */}
              <div className="pdi-epoch-preset-bar">
                <div className="pdi-epoch-presets">
                  {presetIndices.map((p) => (
                    <button
                      key={`preset-${p.idx}`}
                      type="button"
                      id={`pdi-epoch-preset-${validationCurve[p.idx].epoch}`}
                      className={`pdi-epoch-pill ${activeIdx === p.idx ? 'is-on' : ''}`}
                      onClick={() => {
                        onTapSound();
                        setPinnedIdx(p.idx);
                      }}
                    >
                      {p.tag}
                    </button>
                  ))}
                </div>
                <span className="pdi-scrub-hint">HOVER OR CLICK PLOT TO SCRUB</span>
              </div>
            </>
          ) : (
            /* Mode 4: MuJoCo 64-Arm Closed-Loop Paired Bar + 95% Wilson CI Whisker Chart */
            <>
              <div className="pdi-growth-canvas-box">
                <svg
                  viewBox="0 0 780 282"
                  className="pdi-growth-svg-main"
                  role="img"
                  aria-label="MuJoCo 64-arm closed-loop evaluation with 95% Wilson confidence intervals"
                >
                  {closedLoopRows.map((row, rIdx) => {
                    const y0 = 28 + rIdx * 61;
                    const isSel = selectedEvalKey === row.key;
                    return (
                      <g
                        key={`bg-${row.key}`}
                        className="pdi-eval-row-group"
                        onPointerEnter={() => setSelectedEvalKey(row.key)}
                        onClick={() => {
                          onTapSound();
                          setSelectedEvalKey(row.key);
                        }}
                      >
                        <rect
                          x={4}
                          y={y0}
                          width={772}
                          height={56}
                          fill={isSel ? 'var(--ground-alt)' : 'var(--ground)'}
                          stroke={isSel ? 'var(--ink-soft)' : 'var(--hairline)'}
                          strokeWidth="1"
                        />
                        {isSel && (
                          <rect
                            x={4}
                            y={y0}
                            width={3}
                            height={56}
                            fill="var(--accent)"
                          />
                        )}
                      </g>
                    );
                  })}

                  <g style={{ pointerEvents: 'none' }}>
                    {[0, 25, 50, 75, 100].map((pct) => {
                      const x = 214 + (pct / 100) * 432;
                      return (
                        <g key={`ci-grid-${pct}`}>
                          <line
                            x1={x}
                            y1={24}
                            x2={x}
                            y2={272}
                            stroke="var(--hairline)"
                            strokeWidth="1"
                            strokeDasharray={pct === 0 || pct === 100 ? undefined : '2 4'}
                          />
                          <text
                            x={x}
                            y={16}
                            textAnchor="middle"
                            className="pdi-chart-axis-label"
                          >
                            {pct}%
                          </text>
                        </g>
                      );
                    })}
                  </g>

                  {closedLoopRows.map((row, rIdx) => {
                    const y0 = 28 + rIdx * 61;
                    const barX0 = 214;
                    const barSpan = 432;

                    const reproW = Math.max(2, (row.reproPct / 100) * barSpan);
                    const offW = Math.max(2, (row.officialPct / 100) * barSpan);

                    const reproCiX1 = barX0 + (row.reproCi[0] / 100) * barSpan;
                    const reproCiX2 = barX0 + (row.reproCi[1] / 100) * barSpan;
                    const offCiX1 = barX0 + (row.officialCi[0] / 100) * barSpan;
                    const offCiX2 = barX0 + (row.officialCi[1] / 100) * barSpan;

                    return (
                      <g
                        key={row.key}
                        className="pdi-eval-row-group"
                        onPointerEnter={() => setSelectedEvalKey(row.key)}
                        onClick={() => {
                          onTapSound();
                          setSelectedEvalKey(row.key);
                        }}
                      >
                        <text x={16} y={y0 + 23} className="pdi-chart-hud-val">
                          {row.title}
                        </text>
                        <text
                          x={16}
                          y={y0 + 42}
                          className={
                            row.key === 'left'
                              ? 'pdi-chart-hud-val is-post'
                              : 'pdi-chart-hud-label'
                          }
                        >
                          {row.subLabel}
                        </text>

                        {/* Reproduced (400-Epoch From Scratch) Bar + 95% Wilson CI Whisker */}
                        <rect
                          x={barX0}
                          y={y0 + 10}
                          width={reproW}
                          height={15}
                          fill="var(--accent)"
                          fillOpacity="0.3"
                          stroke="var(--accent)"
                          strokeWidth="1"
                        />
                        <rect
                          x={barX0 + reproW - 2.5}
                          y={y0 + 10}
                          width={2.5}
                          height={15}
                          fill="var(--accent)"
                        />
                        <line
                          x1={reproCiX1}
                          y1={y0 + 17.5}
                          x2={reproCiX2}
                          y2={y0 + 17.5}
                          stroke="var(--ink)"
                          strokeWidth="1.6"
                        />
                        <line
                          x1={reproCiX1}
                          y1={y0 + 13}
                          x2={reproCiX1}
                          y2={y0 + 22}
                          stroke="var(--ink)"
                          strokeWidth="1.8"
                        />
                        <line
                          x1={reproCiX2}
                          y1={y0 + 13}
                          x2={reproCiX2}
                          y2={y0 + 22}
                          stroke="var(--ink)"
                          strokeWidth="1.8"
                        />

                        {/* Official Reference Checkpoint Bar + 95% Wilson CI Whisker */}
                        <rect
                          x={barX0}
                          y={y0 + 31}
                          width={offW}
                          height={13}
                          fill="var(--ink-soft)"
                          fillOpacity="0.22"
                          stroke="var(--ink-soft)"
                          strokeWidth="1"
                        />
                        <rect
                          x={barX0 + offW - 2}
                          y={y0 + 31}
                          width={2}
                          height={13}
                          fill="var(--ink-soft)"
                        />
                        <line
                          x1={offCiX1}
                          y1={y0 + 37.5}
                          x2={offCiX2}
                          y2={y0 + 37.5}
                          stroke="var(--ink-soft)"
                          strokeWidth="1.4"
                        />
                        <line
                          x1={offCiX1}
                          y1={y0 + 33.5}
                          x2={offCiX1}
                          y2={y0 + 41.5}
                          stroke="var(--ink-soft)"
                          strokeWidth="1.5"
                        />
                        <line
                          x1={offCiX2}
                          y1={y0 + 33.5}
                          x2={offCiX2}
                          y2={y0 + 41.5}
                          stroke="var(--ink-soft)"
                          strokeWidth="1.5"
                        />

                        {/* Right-Aligned Tabular Values */}
                        <text
                          x={764}
                          y={y0 + 22}
                          textAnchor="end"
                          className="pdi-chart-hud-val is-accent"
                        >
                          {fmt1(row.reproPct)}% ({row.reproHits}/{row.totalTrials})
                        </text>
                        <text
                          x={764}
                          y={y0 + 42}
                          textAnchor="end"
                          className="pdi-chart-hud-label"
                        >
                          {fmt1(row.officialPct)}% ({row.officialHits}/{row.totalTrials})
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Stacked Visual Outcome Bar for the 64 Arm Trials (failureModes) */}
              <div className="pdi-outcome-strip">
                <div className="pdi-outcome-head">
                  <span className="mono-label">
                    64-ARM TRIAL OUTCOME BREAKDOWN (FAILURE MODES)
                  </span>
                  <span className="mono-label soft">
                    {closedLoopRowMap.perArm.reproHits}/{totalArmTrials} SUCCEEDED · {numScenes} SCENES
                  </span>
                </div>

                <div className="pdi-outcome-rows">
                  <div className="pdi-outcome-bar-row">
                    <span className="mono-label">REPRO 400EP</span>
                    <div className="pdi-outcome-stacked-track">
                      {unifiedOutcomes
                        .filter((o) => o.reproCount > 0)
                        .map(({ modeKey, reproCount }) => (
                          <div
                            key={`repro-out-${modeKey}`}
                            data-mode={modeKey}
                            className={`pdi-outcome-seg ${
                              hoveredOutcomeMode && hoveredOutcomeMode !== modeKey ? 'is-dim' : ''
                            }`}
                            style={{ width: `${(reproCount / totalArmTrials) * 100}%` }}
                            title={`${formatOutcomeLabel(modeKey)}: ${reproCount}/${totalArmTrials} (${fmt1((reproCount / totalArmTrials) * 100)}%)`}
                            onPointerEnter={() => setHoveredOutcomeMode(modeKey)}
                            onPointerLeave={() => setHoveredOutcomeMode(null)}
                          />
                        ))}
                    </div>
                    <span className="mono-label">{fmt1(reproduced.perArmRatePct)}%</span>
                  </div>

                  <div className="pdi-outcome-bar-row">
                    <span className="mono-label soft">OFFICIAL</span>
                    <div className="pdi-outcome-stacked-track is-ref">
                      {unifiedOutcomes
                        .filter((o) => o.offCount > 0)
                        .map(({ modeKey, offCount }) => (
                          <div
                            key={`off-out-${modeKey}`}
                            data-mode={modeKey}
                            className={`pdi-outcome-seg ${
                              hoveredOutcomeMode && hoveredOutcomeMode !== modeKey ? 'is-dim' : ''
                            }`}
                            style={{ width: `${(offCount / totalArmTrials) * 100}%` }}
                            title={`Official ${formatOutcomeLabel(modeKey)}: ${offCount}/${totalArmTrials} (${fmt1((offCount / totalArmTrials) * 100)}%)`}
                            onPointerEnter={() => setHoveredOutcomeMode(modeKey)}
                            onPointerLeave={() => setHoveredOutcomeMode(null)}
                          />
                        ))}
                    </div>
                    <span className="mono-label soft">{fmt1(official.perArmRatePct)}%</span>
                  </div>
                </div>

                <div className="pdi-outcome-legend">
                  {unifiedOutcomes.map(({ modeKey, reproCount, offCount }) => (
                    <button
                      key={`out-chip-${modeKey}`}
                      type="button"
                      className={`pdi-outcome-chip ${
                        hoveredOutcomeMode === modeKey ? 'is-lit' : ''
                      }`}
                      onPointerEnter={() => setHoveredOutcomeMode(modeKey)}
                      onPointerLeave={() => setHoveredOutcomeMode(null)}
                      onClick={() => {
                        onTapSound();
                        setHoveredOutcomeMode((prev) => (prev === modeKey ? null : modeKey));
                      }}
                    >
                      <i className="pdi-outcome-dot" data-mode={modeKey} />
                      <span>
                        {formatOutcomeLabel(modeKey)} {reproCount} (
                        {fmt1((reproCount / totalArmTrials) * 100)}%)
                      </span>
                      <span className="mono-label soft">vs {offCount}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Concise Right-Hand Checkpoint Inspector */}
        <div className="wf-panel pdi-inspector-card">
          {mode !== 'mujoco' ? (
            <>
              <div className="wf-panel-head">
                <div className="eyebrow-row">
                  <Activity size={13} />
                  <span className="mono-label">CHECKPOINT INSPECTOR</span>
                </div>
                {safePinnedIdx !== validationCurve.length - 1 && hoverIdx === null ? (
                  <button
                    type="button"
                    id="pdi-reset-epoch-btn"
                    className="pdi-epoch-pill"
                    onClick={() => {
                      onTapSound();
                      setPinnedIdx(validationCurve.length - 1);
                    }}
                  >
                    <RotateCcw size={10} />
                    <span>EP {lastPt.epoch}</span>
                  </button>
                ) : (
                  <span className="mono-label soft">
                    EP {activePt.epoch} / {lastPt.epoch}
                  </span>
                )}
              </div>

              <div className="pdi-inspector-callout" data-tone={activeModeSpec.tone}>
                <span className="mono-label soft">
                  EPOCH {activePt.epoch} ·{' '}
                  {hoverIdx !== null
                    ? 'SCRUBBING'
                    : activeIdx === validationCurve.length - 1
                      ? 'FINAL CHECKPOINT'
                      : 'PINNED CHECKPOINT'}
                </span>
                {mode === 'pos' && (
                  <>
                    <strong className="pdi-inspector-big">
                      {fmt2(activePt.posErrK1Mm)} mm
                    </strong>
                    <span className="pdi-inspector-delta">
                      {fmtSignedPct1(
                        ((activePt.posErrK1Mm - firstPt.posErrK1Mm) / firstPt.posErrK1Mm) * 100
                      )}{' '}
                      VS EP 1 · BEST {fmt2(milestones.minPosPt.posErrK1Mm)} MM (EP{' '}
                      {milestones.minPosPt.epoch})
                    </span>
                  </>
                )}
                {mode === 'rot' && (
                  <>
                    <strong className="pdi-inspector-big">
                      {fmt2(activePt.rotErrK1Deg)}°
                    </strong>
                    <span className="pdi-inspector-delta">
                      {fmtSignedPct1(
                        ((activePt.rotErrK1Deg - firstPt.rotErrK1Deg) / firstPt.rotErrK1Deg) * 100
                      )}{' '}
                      VS EP 1 · BEST {fmt2(milestones.minRotPt.rotErrK1Deg)}° (EP{' '}
                      {milestones.minRotPt.epoch})
                    </span>
                  </>
                )}
                {mode === 'acc' && (
                  <>
                    <strong className="pdi-inspector-big">
                      {fmt1(activePt.graspF1Pct)}% · {fmt1(activePt.doneAccPct)}%
                    </strong>
                    <span className="pdi-inspector-delta">
                      PEAK F1 {fmt1(milestones.maxF1Pt.graspF1Pct)}% (EP{' '}
                      {milestones.maxF1Pt.epoch}) · PEAK DONE{' '}
                      {fmt1(milestones.maxDonePt.doneAccPct)}%
                    </span>
                  </>
                )}
              </div>

              <div className="pdi-inspector-grid">
                <div className={`pdi-inspector-cell ${mode === 'pos' ? 'is-focus' : ''}`}>
                  <span className="mono-label soft">POS k=1</span>
                  <b>{fmt2(activePt.posErrK1Mm)} mm</b>
                </div>
                <div className={`pdi-inspector-cell ${mode === 'pos' ? 'is-focus' : ''}`}>
                  <span className="mono-label soft">HORIZON H=50</span>
                  <b>{fmt2(activePt.posErrHorizon50Mm)} mm</b>
                </div>
                <div className={`pdi-inspector-cell ${mode === 'rot' ? 'is-focus' : ''}`}>
                  <span className="mono-label soft">ROTATION k=1</span>
                  <b>{fmt2(activePt.rotErrK1Deg)}°</b>
                </div>
                <div className={`pdi-inspector-cell ${mode === 'acc' ? 'is-focus' : ''}`}>
                  <span className="mono-label soft">GRASP F1 · DONE</span>
                  <b>
                    {fmt1(activePt.graspF1Pct)}% · {fmt1(activePt.doneAccPct)}%
                  </b>
                </div>
              </div>

              <div className="pdi-inspector-specs">
                <div className="pdi-inspector-spec-row">
                  <span className="pdi-inspector-spec-key">THROUGHPUT</span>
                  <span className="pdi-inspector-spec-val">
                    {fmt1(throughput.optimizedSecPerEpoch)}s/ep ({fmt1(throughput.speedupFactor)}×)
                  </span>
                </div>
                <div className="pdi-inspector-spec-row">
                  <span className="pdi-inspector-spec-key">TRAIN / VAL</span>
                  <span className="pdi-inspector-spec-val">
                    {dataset.trainRecordings} rec ({dataset.trainFrames.toLocaleString()}f) /{' '}
                    {dataset.valFrames}f
                  </span>
                </div>
                <div className="pdi-inspector-spec-row">
                  <span className="pdi-inspector-spec-key">FLOW SOLVER</span>
                  <span className="pdi-inspector-spec-val">
                    H={dataset.actionHorizon} · {dataset.odeSteps} ODE STEPS
                  </span>
                </div>
                <div className="pdi-inspector-spec-row">
                  <span className="pdi-inspector-spec-key">REFERENCE</span>
                  <span className="pdi-inspector-spec-val">{trainingEval.paper}</span>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="wf-panel-head">
                <div className="eyebrow-row">
                  <Crosshair size={13} />
                  <span className="mono-label">CLOSED-LOOP INSPECTOR</span>
                </div>
                <span className="mono-label soft">SEED {closedLoopEval.seed}</span>
              </div>

              <div className="pdi-inspector-callout" data-tone="pre">
                <span className="mono-label soft">{activeEvalRow.title}</span>
                <strong className="pdi-inspector-big">
                  {fmt1(activeEvalRow.reproPct)}% ({activeEvalRow.reproHits}/
                  {activeEvalRow.totalTrials})
                </strong>
                <span className="pdi-inspector-delta">
                  95% CI [{fmt1(activeEvalRow.reproCi[0])}%, {fmt1(activeEvalRow.reproCi[1])}%] ·{' '}
                  {fmtSignedPct1(activeEvalRow.deltaPct)} VS OFFICIAL
                </span>
              </div>

              <div className="pdi-inspector-grid">
                <div className="pdi-inspector-cell is-focus">
                  <span className="mono-label soft">REPRODUCED CI</span>
                  <b>
                    {fmt1(activeEvalRow.reproCi[0])}–{fmt1(activeEvalRow.reproCi[1])}%
                  </b>
                </div>
                <div className="pdi-inspector-cell">
                  <span className="mono-label soft">OFFICIAL CI</span>
                  <b>
                    {fmt1(activeEvalRow.officialCi[0])}–{fmt1(activeEvalRow.officialCi[1])}%
                  </b>
                </div>
                <div className="pdi-inspector-cell">
                  <span className="mono-label soft">LEFT 0-SHOT LIFT</span>
                  <b>{fmtSignedPct1(leftMirrorLiftPct)}</b>
                </div>
                <div className="pdi-inspector-cell">
                  <span className="mono-label soft">PLATE DIST (MM)</span>
                  <b>
                    {fmt1(reproduced.meanDistToPlateMm)} vs {fmt1(official.meanDistToPlateMm)}
                  </b>
                </div>
              </div>

              <div className="pdi-inspector-specs">
                <div className="pdi-inspector-spec-row">
                  <span className="pdi-inspector-spec-key">DEMO HANDEDNESS</span>
                  <span className="pdi-inspector-spec-val">100% RIGHT-HAND HUMAN</span>
                </div>
                <div className="pdi-inspector-spec-row">
                  <span className="pdi-inspector-spec-key">LEFT TRANSFER</span>
                  <span className="pdi-inspector-spec-val">CAMERA + SE(3) MIRROR</span>
                </div>
                <div className="pdi-inspector-spec-row">
                  <span className="pdi-inspector-spec-key">BOTH ARMS</span>
                  <span className="pdi-inspector-spec-val">
                    {reproduced.bothArmsSucceededScenes}/{numScenes} SCENES (
                    {fmt1(reproduced.bothArmsRatePct)}%)
                  </span>
                </div>
                <div className="pdi-inspector-spec-row">
                  <span className="pdi-inspector-spec-key">HARDWARE</span>
                  <span className="pdi-inspector-spec-val">
                    {trainingEval.hardware.split(',')[0]}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 4 · Compact Multi-Color Distilled Skill Readiness Strip */}
      <div className="wf-panel pdi-distilled-panel">
        <div className="wf-panel-head">
          <div className="eyebrow-row">
            <span className="mono-label">
              DISTILLED SKILL READINESS ({visibleSkills.length} / {distilledEntries.length} CANONICAL)
            </span>
          </div>

          {distilledEntries.length > 12 && (
            <button
              type="button"
              id="pdi-distilled-toggle-btn"
              className="btn-outline-sharp sm"
              onClick={() => {
                onTapSound();
                setShowAllSkills((prev) => !prev);
              }}
            >
              {showAllSkills ? 'TOP 12' : `ALL ${distilledEntries.length}`}
            </button>
          )}
        </div>

        {/* Proportional 22-Skill Multi-Color Spectrum Strip */}
        <div className="pdi-distilled-spectrum" aria-label="Canonical skill demonstration share">
          {distilledEntries.map((entry) => (
            <button
              key={`spec-${entry.skill.canonicalId}`}
              type="button"
              className="pdi-distilled-spectrum-seg"
              style={{
                ...skillColorStyle(entry.skill.canonicalId),
                width: `${(entry.skill.demonstrationCount / Math.max(1, totalDistilledDemos)) * 100}%`,
              }}
              title={`${entry.skill.canonicalId} · ×${entry.skill.demonstrationCount} demos (${fmt1(entry.readinessPct)}%)`}
              onClick={() => {
                onTapSound();
                onJumpToSkillSample(
                  entry.sample.episodeId,
                  entry.sample.startS,
                  entry.sample.eventId
                );
              }}
            />
          ))}
        </div>

        <div className="pdi-distilled-grid">
          {visibleSkills.map((entry) => {
            const { skill, readinessPct, sample } = entry;
            const mergeCount = skill.sourceSkillIds.length;
            return (
              <button
                key={skill.canonicalId}
                type="button"
                id={`pdi-distilled-skill-${skill.canonicalId}`}
                className="pdi-distilled-card"
                style={skillColorStyle(skill.canonicalId)}
                onClick={() => {
                  onTapSound();
                  onJumpToSkillSample(sample.episodeId, sample.startS, sample.eventId);
                }}
              >
                <div className="pdi-distilled-card-top">
                  <span className="pdi-distilled-name">
                    <i className="pdi-skill-dot" />
                    <code>{skill.canonicalId}</code>
                  </span>
                  <ArrowUpRight size={13} className="pdi-distilled-jump" />
                </div>

                <div className="pdi-distilled-bar-track">
                  <div
                    className="pdi-distilled-bar-fill"
                    style={{
                      width: `${Math.min(100, readinessPct)}%`,
                      background: getSkillColorVar(skill.canonicalId),
                    }}
                  />
                </div>

                <div className="pdi-distilled-meta">
                  <span>
                    ×{skill.demonstrationCount} · {skill.episodeCount} EP
                  </span>
                  {mergeCount > 1 && (
                    <span className="pdi-distilled-merge-tag">{mergeCount}→1</span>
                  )}
                  <span className="pdi-distilled-ready-pct">{readinessPct.toFixed(0)}%</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
