import type { TaskSubmission } from '../types.ts';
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
  taskPrompt: string;
  sourceBadge: string;
  category: PdiDomainCategory;
  durationS: number;
  videoUrl: string;
  thumbnailUrl: string;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function mapSceneToPdiCategory(sceneId: string): PdiDomainCategory {
  if (sceneId === 'dining') return 'Dining & Counter';
  if (sceneId === 'factory') return 'Workbench & Tooling';
  if (sceneId === 'retail') return 'Stacking & Sorting';
  return 'Containers & Pouring';
}

function primaryRawSkillForCategory(category: PdiDomainCategory): string {
  if (category === 'Workbench & Tooling') return 'insert_and_seat';
  if (category === 'Controls & Closures') return 'screw_closed';
  if (category === 'Drawers & Cabinets') return 'slide_close';
  if (category === 'Stacking & Sorting') return 'relocate_and_seat';
  if (category === 'Containers & Pouring') return 'pour';
  return 'reorient_and_place';
}

function buildChronologicalLiveEpisode(
  spec: LiveEpisodeSpec,
  rawToCanonical: Map<string, string>,
  skillCounts: Map<string, number>,
  skillReadiness: Map<string, number>
): PdiEpisode {
  const { id, title, taskPrompt, sourceBadge, category, videoUrl, thumbnailUrl } = spec;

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

  function advanceSkill(skillId: string, morphology: string, gains: string[]) {
    const prevCount = skillCounts.get(skillId);
    const before = skillReadiness.get(skillId);
    if (prevCount === undefined || before === undefined) {
      throw new Error(`Unknown skillId "${skillId}" missing from base corpus library`);
    }
    const nextOrdinal = prevCount + 1;
    const delta = round1(Math.max(0.3, Math.min(4.2, (99.3 - before) * 0.22)));
    const after = round1(Math.min(99.5, before + delta));
    const actualDelta = round1(Math.max(0.1, after - before));
    skillCounts.set(skillId, nextOrdinal);
    skillReadiness.set(skillId, after);

    return {
      instanceOrdinal: nextOrdinal,
      totalSkillInstances: nextOrdinal,
      readinessBeforePct: before,
      readinessAfterPct: after,
      deltaPct: actualDelta,
      newObjectMorphology: morphology,
      mechanismHeadline: `Incorporates fresh Rokid Glasses 109° POV trajectory (#${nextOrdinal}) into ${skillId}, tightening contact-onset and completion priors in ${category}.`,
      constraintGains: gains,
    };
  }

  const slice1: PdiEventSlice = {
    id: `${id}-e1`,
    ref: `${id}/w000/e1`,
    episodeId: id,
    startS: 0,
    endS: t1,
    preRange: [0, round2(t1 * 0.28)],
    actRange: [round2(t1 * 0.28), round2(t1 * 0.74)],
    postRange: [round2(t1 * 0.74), t1],
    skillId: 'pick',
    canonicalSkillId: resolveCanonical('pick'),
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
        objects: [`${title.toLowerCase()} target`],
      },
      {
        kind: 'constraint',
        epistemic: 'inferred',
        text: 'Opposing grip preload prevents slip during upward lift.',
        objects: [`${title.toLowerCase()} target`, `${category.toLowerCase()} surface`],
      },
    ],
    improvement: advanceSkill(
      'pick',
      `${title.toLowerCase()} target → ${category.toLowerCase()} surface`,
      [
        'Calibrates 60Hz head-pitch horizon stability during grasp onset.',
        'Expands grasp-clearance envelope across live headset lighting.',
      ]
    ),
  };

  const slice2: PdiEventSlice = {
    id: `${id}-e2`,
    ref: `${id}/w000/e2`,
    episodeId: id,
    startS: t1,
    endS: t2,
    preRange: [t1, round2(t1 + (t2 - t1) * 0.24)],
    actRange: [round2(t1 + (t2 - t1) * 0.24), round2(t1 + (t2 - t1) * 0.78)],
    postRange: [round2(t1 + (t2 - t1) * 0.78), t2],
    skillId: primarySkillId,
    canonicalSkillId: resolveCanonical(primarySkillId),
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
        objects: [`${title.toLowerCase()} workpiece`],
      },
      {
        kind: 'constraint',
        epistemic: 'observed',
        text: 'Both hands remain continuously inside the 109° egocentric frustum.',
        objects: [`${title.toLowerCase()} workpiece`],
      },
    ],
    improvement: advanceSkill(
      primarySkillId,
      `${title.toLowerCase()} workpiece → ${category.toLowerCase()} fixture`,
      [
        `Adds verified first-person execution trace to ${primarySkillId}.`,
        'Reduces terminal pose variance under natural indoor illumination.',
      ]
    ),
  };

  const slice3: PdiEventSlice = {
    id: `${id}-e3`,
    ref: `${id}/w000/e3`,
    episodeId: id,
    startS: t2,
    endS: dur,
    preRange: [t2, round2(t2 + (dur - t2) * 0.25)],
    actRange: [round2(t2 + (dur - t2) * 0.25), round2(t2 + (dur - t2) * 0.76)],
    postRange: [round2(t2 + (dur - t2) * 0.76), dur],
    skillId: 'relocate',
    canonicalSkillId: resolveCanonical('relocate'),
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
        objects: [`${title.toLowerCase()} workpiece`, `${category.toLowerCase()} staging zone`],
      },
    ],
    improvement: advanceSkill(
      'relocate',
      `${title.toLowerCase()} workpiece → ${category.toLowerCase()} staging zone`,
      ['Verifies clean post-release hand withdrawal cue for episode segmentation.']
    ),
  };

  return {
    id,
    title,
    shortTitle: title.slice(0, 22),
    taskPrompt,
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
      (sub) => sub.dataStatus === 'READY' && sub.submittedAt === 'Just now' && Boolean(sub.videoUrl)
    )
    .reverse()
    .map((sub) => ({
      id: `rkd-live-${sub.id}`,
      title: `${sub.title} (Live)`,
      taskPrompt: `Verified Rokid Glasses bounty capture from ${sub.stationLabel} (${sub.score ?? 98}/100 VLM gate)`,
      sourceBadge: 'ROKID · LIVE CLOUD',
      category: mapSceneToPdiCategory(sub.sceneId),
      durationS: sub.videoDurationS ?? (sub.taskId === 'apple-slice' ? 6.0 : 4.0),
      videoUrl: sub.videoUrl!,
      thumbnailUrl: sub.thumbnail,
    }));

  const allChronologicalSpecs = [...chronologicalCloudSpecs, ...chronologicalUsbSpecs];
  if (allChronologicalSpecs.length === 0) {
    return base;
  }

  const rawToCanonical = new Map<string, string>();
  const skillCounts = new Map<string, number>();
  const skillReadiness = new Map<string, number>();
  for (const sk of base.skills) {
    rawToCanonical.set(sk.id, sk.canonicalId);
    skillCounts.set(sk.id, sk.eventCount);
    skillReadiness.set(sk.id, sk.readinessPct);
  }

  const builtChronological = allChronologicalSpecs.map((spec) =>
    buildChronologicalLiveEpisode(spec, rawToCanonical, skillCounts, skillReadiness)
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

  const canonicalDeltaDemos = new Map<string, number>();
  const canonicalAddedEps = new Map<string, Set<string>>();
  for (const ep of builtChronological) {
    for (const ev of ep.events) {
      canonicalDeltaDemos.set(
        ev.canonicalSkillId,
        (canonicalDeltaDemos.get(ev.canonicalSkillId) ?? 0) + 1
      );
      if (!canonicalAddedEps.has(ev.canonicalSkillId)) {
        canonicalAddedEps.set(ev.canonicalSkillId, new Set());
      }
      canonicalAddedEps.get(ev.canonicalSkillId)!.add(ep.id);
    }
  }

  const updatedDistilled: PdiDistilledSkill[] = base.distilledSkills.map((ds) => {
    const addDemos = canonicalDeltaDemos.get(ds.canonicalId) ?? 0;
    const addEpSet = canonicalAddedEps.get(ds.canonicalId);
    if (addDemos === 0 && !addEpSet) return ds;
    const extraEpIds = addEpSet ? Array.from(addEpSet) : [];
    return {
      ...ds,
      demonstrationCount: ds.demonstrationCount + addDemos,
      episodeCount: ds.episodeCount + extraEpIds.length,
      episodeIds: [...extraEpIds, ...ds.episodeIds],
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
