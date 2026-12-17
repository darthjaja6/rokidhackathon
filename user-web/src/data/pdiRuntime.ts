import type { SceneId, TaskSubmission } from '../types.ts';
import type {
  PdiCorpusBundle,
  PdiDistilledSkill,
  PdiDomainCategory,
  PdiEpisode,
  PdiEventSlice,
  PdiSkillDefinition,
} from './pdiTypes.ts';

export interface LiveEpisodeSpec {
  id: string;
  title: string;
  sourceBadge: string;
  category: PdiDomainCategory;
  durationS: number;
  capturedAtMs: number;
  videoUrl: string;
  thumbnailUrl: string;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function stepReadinessPct(prevReady: number, ordinal: number, isSeed: boolean): number {
  const base = isSeed ? 45.0 : 0.0;
  const val = isSeed
    ? 45.0 + 53.6 * (1.0 - Math.exp(-0.21 * ordinal))
    : 50.0 + 48.6 * (1.0 - Math.exp(-0.18 * (ordinal - 1)));
  const target = round1(Math.min(98.8, Math.max(base + 0.4, val)));
  const delta = round1(Math.max(0.2, target - prevReady));
  return round1(Math.min(99.2, prevReady + delta));
}

function mapSceneToPdiCategory(sceneId: SceneId): PdiDomainCategory {
  switch (sceneId) {
    case 'dining':
      return 'Dining & Counter';
    case 'factory':
      return 'Workbench & Tooling';
    case 'retail':
      return 'Stacking & Sorting';
    case 'home':
    case 'warehouse':
    case 'wetlab':
      return 'Containers & Pouring';
  }
}

function primaryRawSkillForCategory(category: PdiDomainCategory): string {
  switch (category) {
    case 'Workbench & Tooling':
      return 'insert_and_seat';
    case 'Controls & Closures':
      return 'screw_closed';
    case 'Drawers & Cabinets':
      return 'slide_close';
    case 'Stacking & Sorting':
      return 'relocate_and_seat';
    case 'Containers & Pouring':
      return 'pour';
    case 'Dining & Counter':
      return 'reorient_and_place';
  }
}

function buildChronologicalLiveEpisode(
  spec: LiveEpisodeSpec,
  rawToCanonical: Map<string, string>,
  skillIsSeed: Map<string, boolean>,
  skillCounts: Map<string, number>,
  skillReadiness: Map<string, number>,
  canonicalHasSeed: Map<string, boolean>,
  canonicalCounts: Map<string, number>,
  canonicalReadiness: Map<string, number>
): PdiEpisode {
  const { id, title, sourceBadge, category, videoUrl, thumbnailUrl } = spec;

  const dur = Math.max(1.2, round1(spec.durationS));
  const t1 = round2(dur * 0.3);
  const t2 = round2(dur * 0.72);
  const primarySkillId = primaryRawSkillForCategory(category);

  function resolveCanonical(rawSkillId: string): string {
    const cid = rawToCanonical.get(rawSkillId);
    if (!cid) {
      throw new Error(`Unknown raw skillId "${rawSkillId}" missing canonical lineage`);
    }
    return cid;
  }

  function advanceSkill(skillId: string, canonicalId: string, morphology: string, gains: string[]) {
    const prevCount = skillCounts.get(skillId);
    const before = skillReadiness.get(skillId);
    const isSeed = skillIsSeed.get(skillId);
    if (prevCount === undefined || before === undefined || isSeed === undefined) {
      throw new Error(`Unknown skillId "${skillId}" missing from base corpus library`);
    }
    const nextOrdinal = prevCount + 1;
    const after = stepReadinessPct(before, nextOrdinal, isSeed);
    const actualDelta = round1(after - before);
    skillCounts.set(skillId, nextOrdinal);
    skillReadiness.set(skillId, after);

    const prevCanCount = canonicalCounts.get(canonicalId);
    const prevCanReady = canonicalReadiness.get(canonicalId);
    const canIsSeed = canonicalHasSeed.get(canonicalId);
    if (prevCanCount === undefined || prevCanReady === undefined || canIsSeed === undefined) {
      throw new Error(`Unknown canonicalId "${canonicalId}" missing from base distilled skills`);
    }
    const nextCanCount = prevCanCount + 1;
    canonicalCounts.set(canonicalId, nextCanCount);
    canonicalReadiness.set(canonicalId, stepReadinessPct(prevCanReady, nextCanCount, canIsSeed));

    return {
      instanceOrdinal: nextOrdinal,
      totalSkillInstances: nextOrdinal,
      readinessBeforePct: before,
      readinessAfterPct: after,
      deltaPct: actualDelta,
      newObjectMorphology: morphology,
      constraintGains: gains,
    };
  }

  const pickCan = resolveCanonical('pick');
  const slice1: PdiEventSlice = {
    id: `${id}-e1`,
    episodeId: id,
    startS: 0,
    endS: t1,
    preRange: [0, round2(t1 * 0.28)],
    actRange: [round2(t1 * 0.28), round2(t1 * 0.74)],
    postRange: [round2(t1 * 0.74), t1],
    skillId: 'pick',
    canonicalSkillId: pickCan,
    choice: 'REUSE',
    summary: `Grasp and lift target object clear of ${category.toLowerCase()} surface.`,
    rationale: 'Grounds first-person grasp onset onto atomic pick primitive.',
    preStateText: 'Target object rests on the work surface inside the 109° first-person view.',
    actionText: 'Hand establishes opposing grasp contact and lifts the object clear of support.',
    postStateText: 'Object is held stably clear of the surface ready for active manipulation.',
    bindings: [
      { role: 'object', label: `${title.toLowerCase()} target` },
      { role: 'source', label: `${category.toLowerCase()} surface` },
    ],
    properties: [
      {
        kind: 'contact_region',
        epistemic: 'observed',
        text: 'Fingertips establish opposing grasp contact clear of camera occlusion.',
      },
      {
        kind: 'constraint',
        epistemic: 'inferred',
        text: 'Opposing grip preload prevents slip during upward lift.',
      },
    ],
    improvement: advanceSkill(
      'pick',
      pickCan,
      `${title.toLowerCase()} target → ${category.toLowerCase()} surface`,
      [
        'Calibrates 60Hz head-pitch horizon stability during grasp onset.',
        'Expands grasp-clearance envelope across live headset lighting.',
      ]
    ),
  };

  const primaryCan = resolveCanonical(primarySkillId);
  const slice2: PdiEventSlice = {
    id: `${id}-e2`,
    episodeId: id,
    startS: t1,
    endS: t2,
    preRange: [t1, round2(t1 + (t2 - t1) * 0.24)],
    actRange: [round2(t1 + (t2 - t1) * 0.24), round2(t1 + (t2 - t1) * 0.78)],
    postRange: [round2(t1 + (t2 - t1) * 0.78), t2],
    skillId: primarySkillId,
    canonicalSkillId: primaryCan,
    choice: 'REUSE',
    summary: `Execute primary ${primarySkillId} manipulation stroke on target workpiece.`,
    rationale: `Grounds live Rokid Glasses manipulation trajectory onto reusable ${primarySkillId} schema.`,
    preStateText: 'Held object or active instrument aligns with the destination contact datum.',
    actionText: `Controlled manipulation stroke completes ${primarySkillId} within full camera framing.`,
    postStateText: 'Primary physical state transition reaches verified terminal contact geometry.',
    bindings: [
      { role: 'object', label: `${title.toLowerCase()} workpiece` },
      { role: 'destination', label: `${category.toLowerCase()} fixture zone` },
    ],
    properties: [
      {
        kind: 'affordance',
        epistemic: 'observed',
        text: 'Active contact geometry guides alignment along the primary task axis.',
      },
      {
        kind: 'constraint',
        epistemic: 'observed',
        text: 'Both hands remain continuously inside the 109° egocentric frustum.',
      },
    ],
    improvement: advanceSkill(
      primarySkillId,
      primaryCan,
      `${title.toLowerCase()} workpiece → ${category.toLowerCase()} fixture`,
      [
        `Adds verified first-person execution trace to ${primarySkillId}.`,
        'Reduces terminal pose variance under natural indoor illumination.',
      ]
    ),
  };

  const relocateCan = resolveCanonical('relocate');
  const slice3: PdiEventSlice = {
    id: `${id}-e3`,
    episodeId: id,
    startS: t2,
    endS: dur,
    preRange: [t2, round2(t2 + (dur - t2) * 0.25)],
    actRange: [round2(t2 + (dur - t2) * 0.25), round2(t2 + (dur - t2) * 0.76)],
    postRange: [round2(t2 + (dur - t2) * 0.76), dur],
    skillId: 'relocate',
    canonicalSkillId: relocateCan,
    choice: 'REUSE',
    summary: 'Place completed workpiece stably onto terminal destination zone and release.',
    rationale: 'Matches transport and stable placement onto a destination support.',
    preStateText: 'Completed workpiece is held above the target resting zone.',
    actionText: 'Hand lowers workpiece smoothly to destination support and releases contact.',
    postStateText: 'Workpiece rests stably at destination with hands withdrawn clear.',
    bindings: [
      { role: 'object', label: `${title.toLowerCase()} workpiece` },
      { role: 'destination', label: `${category.toLowerCase()} staging zone` },
    ],
    properties: [
      {
        kind: 'relation',
        epistemic: 'observed',
        text: 'Workpiece rests stably inside the designated destination zone after release.',
      },
    ],
    improvement: advanceSkill(
      'relocate',
      relocateCan,
      `${title.toLowerCase()} workpiece → ${category.toLowerCase()} staging zone`,
      ['Verifies clean post-release hand withdrawal cue for episode segmentation.']
    ),
  };

  return {
    id,
    title,
    shortTitle: title.slice(0, 22),
    source: 'rokid_glasses',
    sourceBadge,
    batch: 'rokid-live',
    featured: true,
    category,
    durationS: dur,
    videoUrl,
    thumbnailUrl,
    events: [slice1, slice2, slice3],
  };
}

export function composeEffectiveCorpus(
  base: PdiCorpusBundle,
  submissions: TaskSubmission[],
  chronologicalUsbSpecs: LiveEpisodeSpec[]
): PdiCorpusBundle {
  const chronologicalCloudSpecs: LiveEpisodeSpec[] = submissions
    .filter(
      (sub) =>
        sub.dataStatus === 'READY' &&
        sub.isLiveCapture === true &&
        Boolean(sub.videoUrl)
    )
    .map((sub) => {
      if (sub.score === null) {
        throw new Error(`Ready live submission "${sub.id}" is missing verified score`);
      }
      if (typeof sub.videoDurationS !== 'number' || sub.videoDurationS <= 0) {
        throw new Error(`Ready live submission "${sub.id}" is missing positive videoDurationS`);
      }
      if (typeof sub.capturedAtMs !== 'number' || sub.capturedAtMs <= 0) {
        throw new Error(`Ready live submission "${sub.id}" is missing capturedAtMs`);
      }
      return {
        id: `rkd-live-${sub.id}`,
        title: `${sub.title} (Live)`,
        sourceBadge: 'ROKID · LIVE CLOUD',
        category: mapSceneToPdiCategory(sub.sceneId),
        durationS: sub.videoDurationS,
        capturedAtMs: sub.capturedAtMs,
        videoUrl: sub.videoUrl!,
        thumbnailUrl: sub.thumbnail,
      };
    });

  const allChronologicalSpecs = [...chronologicalCloudSpecs, ...chronologicalUsbSpecs].sort(
    (a, b) => a.capturedAtMs - b.capturedAtMs
  );
  if (allChronologicalSpecs.length === 0) {
    return base;
  }

  const rawToCanonical = new Map<string, string>();
  const skillIsSeed = new Map<string, boolean>();
  const skillCounts = new Map<string, number>();
  const skillReadiness = new Map<string, number>();
  for (const sk of base.skills) {
    rawToCanonical.set(sk.id, sk.canonicalId);
    skillIsSeed.set(sk.id, sk.origin === 'seed');
    skillCounts.set(sk.id, sk.eventCount);
    skillReadiness.set(sk.id, sk.readinessPct);
  }

  const canonicalHasSeed = new Map<string, boolean>();
  const canonicalCounts = new Map<string, number>();
  const canonicalReadiness = new Map<string, number>();
  for (const ds of base.distilledSkills) {
    canonicalHasSeed.set(
      ds.canonicalId,
      ds.sourceSkillIds.some((sid) => skillIsSeed.get(sid) === true)
    );
    canonicalCounts.set(ds.canonicalId, ds.demonstrationCount);
    canonicalReadiness.set(ds.canonicalId, ds.readinessPct);
  }

  const builtChronological = allChronologicalSpecs.map((spec) =>
    buildChronologicalLiveEpisode(
      spec,
      rawToCanonical,
      skillIsSeed,
      skillCounts,
      skillReadiness,
      canonicalHasSeed,
      canonicalCounts,
      canonicalReadiness
    )
  );

  const newestFirstLive = [...builtChronological].reverse();
  const combinedEpisodes = [...newestFirstLive, ...base.episodes];

  const extraSkillEpisodes = new Map<string, Set<string>>();
  for (const ep of builtChronological) {
    for (const ev of ep.events) {
      if (!extraSkillEpisodes.has(ev.skillId)) {
        extraSkillEpisodes.set(ev.skillId, new Set());
      }
      extraSkillEpisodes.get(ev.skillId)!.add(ep.id);
    }
  }

  const updatedSkills: PdiSkillDefinition[] = base.skills
    .map((sk) => {
      const nextCount = skillCounts.get(sk.id)!;
      const nextReadiness = skillReadiness.get(sk.id)!;
      const addedEps = extraSkillEpisodes.get(sk.id)?.size ?? 0;
      if (nextCount === sk.eventCount && nextReadiness === sk.readinessPct && addedEps === 0) {
        return sk;
      }
      return {
        ...sk,
        eventCount: nextCount,
        episodeCount: sk.episodeCount + addedEps,
        readinessPct: nextReadiness,
      };
    })
    .sort((a, b) => b.eventCount - a.eventCount || a.id.localeCompare(b.id));

  const canonicalAddedEps = new Map<string, Set<string>>();
  for (const ep of builtChronological) {
    for (const ev of ep.events) {
      if (!canonicalAddedEps.has(ev.canonicalSkillId)) {
        canonicalAddedEps.set(ev.canonicalSkillId, new Set());
      }
      canonicalAddedEps.get(ev.canonicalSkillId)!.add(ep.id);
    }
  }

  const updatedDistilled: PdiDistilledSkill[] = base.distilledSkills.map((ds) => {
    const nextDemos = canonicalCounts.get(ds.canonicalId)!;
    const nextReady = canonicalReadiness.get(ds.canonicalId)!;
    const extraEps = canonicalAddedEps.get(ds.canonicalId)?.size ?? 0;
    if (nextDemos === ds.demonstrationCount && extraEps === 0 && nextReady === ds.readinessPct) {
      return ds;
    }
    return {
      ...ds,
      demonstrationCount: nextDemos,
      episodeCount: ds.episodeCount + extraEps,
      readinessPct: nextReady,
    };
  });

  const normalizedEpisodes = combinedEpisodes.map((ep) => ({
    ...ep,
    events: ep.events.map((ev) => {
      const totalInstances = skillCounts.get(ev.skillId);
      if (totalInstances === undefined) {
        throw new Error(`Unknown skillId "${ev.skillId}" referenced by slice "${ev.id}"`);
      }
      return {
        ...ev,
        improvement: {
          ...ev.improvement,
          totalSkillInstances: totalInstances,
        },
      };
    }),
  }));

  return {
    ...base,
    featuredIds: [...newestFirstLive.map((e) => e.id), ...base.featuredIds],
    episodes: normalizedEpisodes,
    skills: updatedSkills,
    distilledSkills: updatedDistilled,
  };
}
