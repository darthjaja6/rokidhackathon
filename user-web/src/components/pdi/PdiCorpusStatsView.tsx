import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { canonicalSkillColorStyle } from '../../data/pdiSkillPalette.ts';
import type {
  PdiCorpusBundle,
  PdiDistilledClaim,
  PdiDomainCategory,
} from '../../data/pdiTypes.ts';
import { PdiDistillationStage3D } from './PdiDistillationStage3D.tsx';
import { PdiFunnelBridge } from './PdiFunnelBridge.tsx';
import { PdiSankeyDiagram } from './PdiSankeyDiagram.tsx';
import type {
  PdiConsolidationGraph,
  PdiStatsCanonicalNode,
  PdiStatsDomainEdge,
  PdiStatsDomainNode,
  PdiStatsRawNode,
} from './PdiSankeyDiagram.tsx';
import './PdiCorpusStatsView.css';

interface PdiCorpusStatsViewProps {
  corpus: PdiCorpusBundle;
  onSelectEpisode: (episodeId: string, startS?: number, eventId?: string) => void;
  onTapSound: () => void;
}

type CorpusScope = 'all' | 'expansion' | 'featured';
type StatsVizMode = 'sankey' | 'stage3d' | 'funnel';
type InspectorTabKey = 'invariants' | 'constraints' | 'affordances' | 'variants' | 'verify';

const CANONICAL_DOMAINS: PdiDomainCategory[] = [
  'Drawers & Cabinets',
  'Controls & Closures',
  'Stacking & Sorting',
  'Containers & Pouring',
  'Workbench & Tooling',
  'Dining & Counter',
];

const INSPECTOR_TABS: Array<{
  key: InspectorTabKey;
  label: string;
  colorVar: string;
}> = [
  { key: 'invariants', label: 'INVARIANTS', colorVar: 'var(--phase-pre)' },
  { key: 'constraints', label: 'CONSTRAINTS', colorVar: 'var(--prop-constraint)' },
  { key: 'affordances', label: 'AFFORDANCES', colorVar: 'var(--prop-contact)' },
  { key: 'variants', label: 'VARIANTS', colorVar: 'var(--prop-affordance)' },
  { key: 'verify', label: 'VERIFY CUES', colorVar: 'var(--phase-post)' },
];

export function PdiCorpusStatsView({
  corpus,
  onSelectEpisode,
  onTapSound,
}: PdiCorpusStatsViewProps) {
  const [scope, setScope] = useState<CorpusScope>('all');
  const [vizMode, setVizMode] = useState<StatsVizMode>('sankey');
  const [selectedCanonicalId, setSelectedCanonicalId] = useState<string>('reorient');
  const [inspectorTab, setInspectorTab] = useState<InspectorTabKey>('invariants');
  const [hoverReadout, setHoverReadout] = useState<string | null>(null);

  const scopeCounts = useMemo(() => {
    let expansion = 0;
    let featured = 0;
    for (const ep of corpus.episodes) {
      if (ep.batch === 'wake-24') expansion += 1;
      if (ep.featured) featured += 1;
    }
    return {
      all: corpus.episodes.length,
      expansion,
      featured,
    };
  }, [corpus.episodes]);

  // Pre-index all episodes & slices so every "wake-199/w000-e2" demo_ref resolves in O(1)
  const demoRefMap = useMemo(() => {
    const refMap = new Map<
      string,
      { episodeId: string; shortTitle: string; segmentId: string; startS: number }
    >();

    for (const ep of corpus.episodes) {
      for (const ev of ep.events) {
        refMap.set(`${ep.id}/${ev.id}`, {
          episodeId: ep.id,
          shortTitle: ep.shortTitle,
          segmentId: ev.id,
          startS: ev.startS,
        });
      }
    }

    return refMap;
  }, [corpus.episodes]);

  // Compute scoped KPIs & unified 3-stage Consolidation Graph
  const { kpis, graph, ruleTotals } = useMemo(() => {
    const scopedEpisodes =
      scope === 'all'
        ? corpus.episodes
        : scope === 'expansion'
          ? corpus.episodes.filter((ep) => ep.batch === 'wake-24')
          : corpus.episodes.filter((ep) => ep.featured);

    let totalDurationS = 0;
    let totalSlices = 0;
    let reuseSlices = 0;
    let createSlices = 0;
    let totalAssertions = 0;
    let observedAssertions = 0;

    const scopedRawCounts = new Map<string, number>();
    const scopedRawEpSets = new Map<string, Set<string>>();
    const scopedCanCounts = new Map<string, number>();
    const scopedCanEpSets = new Map<string, Set<string>>();
    const scopedDomSlices = new Map<PdiDomainCategory, number>();
    const scopedDomClips = new Map<PdiDomainCategory, number>();
    const scopedEdgeCounts = new Map<string, number>();
    const activeDomainSet = new Set<PdiDomainCategory>();

    for (const ep of scopedEpisodes) {
      totalDurationS += ep.durationS;
      if (ep.events.length > 0) {
        activeDomainSet.add(ep.category);
      }
      scopedDomClips.set(ep.category, (scopedDomClips.get(ep.category) ?? 0) + 1);
      scopedDomSlices.set(
        ep.category,
        (scopedDomSlices.get(ep.category) ?? 0) + ep.events.length
      );

      for (const ev of ep.events) {
        totalSlices += 1;
        if (ev.choice === 'REUSE') reuseSlices += 1;
        else createSlices += 1;

        scopedRawCounts.set(ev.skillId, (scopedRawCounts.get(ev.skillId) ?? 0) + 1);
        if (!scopedRawEpSets.has(ev.skillId)) scopedRawEpSets.set(ev.skillId, new Set());
        scopedRawEpSets.get(ev.skillId)!.add(ep.id);

        scopedCanCounts.set(
          ev.canonicalSkillId,
          (scopedCanCounts.get(ev.canonicalSkillId) ?? 0) + 1
        );
        if (!scopedCanEpSets.has(ev.canonicalSkillId)) {
          scopedCanEpSets.set(ev.canonicalSkillId, new Set());
        }
        scopedCanEpSets.get(ev.canonicalSkillId)!.add(ep.id);

        const edgeKey = `${ev.canonicalSkillId}::${ep.category}`;
        scopedEdgeCounts.set(edgeKey, (scopedEdgeCounts.get(edgeKey) ?? 0) + 1);

        for (const prop of ev.properties) {
          totalAssertions += 1;
          if (prop.epistemic === 'observed') observedAssertions += 1;
        }
      }
    }

    // Full-corpus baseline domain & edge counts so topology stays complete across scope filters
    const fullDomSlices = new Map<PdiDomainCategory, number>();
    const fullDomClips = new Map<PdiDomainCategory, number>();
    const fullEdgeCounts = new Map<string, number>();

    for (const ep of corpus.episodes) {
      fullDomClips.set(ep.category, (fullDomClips.get(ep.category) ?? 0) + 1);
      fullDomSlices.set(ep.category, (fullDomSlices.get(ep.category) ?? 0) + ep.events.length);
      for (const ev of ep.events) {
        const edgeKey = `${ev.canonicalSkillId}::${ep.category}`;
        fullEdgeCounts.set(edgeKey, (fullEdgeCounts.get(edgeKey) ?? 0) + 1);
      }
    }

    const skillDefMap = new Map(corpus.skills.map((s) => [s.id, s]));

    // Sort 22 canonical skills: multi-source merged funnels first (by demo count desc), then 1:1 atomic (by demo count desc)
    const sortedDistilled = [...corpus.distilledSkills].sort((a, b) => {
      const aMerged = a.sourceSkillIds.length > 1 ? 1 : 0;
      const bMerged = b.sourceSkillIds.length > 1 ? 1 : 0;
      if (aMerged !== bMerged) return bMerged - aMerged;
      return (
        b.demonstrationCount - a.demonstrationCount ||
        a.canonicalId.localeCompare(b.canonicalId)
      );
    });

    const orderedRawNodes: PdiStatsRawNode[] = [];
    const canonicalNodes: PdiStatsCanonicalNode[] = sortedDistilled.map((ds) => {
      const isMerged = ds.sourceSkillIds.length > 1;
      const rawGroup: PdiStatsRawNode[] = [...ds.sourceSkillIds]
        .map((sid) => {
          const def = skillDefMap.get(sid);
          if (!def) {
            throw new Error(`Distilled skill "${ds.canonicalId}" references missing raw skill "${sid}"`);
          }
          const scopedCnt =
            scope === 'all' ? def.eventCount : (scopedRawCounts.get(sid) ?? 0);
          const scopedEps =
            scope === 'all'
              ? def.episodeCount
              : (scopedRawEpSets.get(sid)?.size ?? 0);

          return {
            id: def.id,
            canonicalId: ds.canonicalId,
            origin: def.origin,
            description: def.description,
            scopedCount: scopedCnt,
            fullCount: def.eventCount,
            scopedEpisodes: scopedEps,
            isMerged,
            sampleEpisodeId: def.sampleEpisodeId,
            sampleEventId: def.sampleEventId,
            sampleStartS: def.sampleStartS,
          };
        })
        .sort((a, b) => b.fullCount - a.fullCount || a.id.localeCompare(b.id));

      orderedRawNodes.push(...rawGroup);

      return {
        canonicalId: ds.canonicalId,
        skill: ds,
        rawNodes: rawGroup,
        isMerged,
        mergeCount: rawGroup.length,
        scopedDemos:
          scope === 'all'
            ? ds.demonstrationCount
            : (scopedCanCounts.get(ds.canonicalId) ?? 0),
        fullDemos: ds.demonstrationCount,
        scopedVideos:
          scope === 'all'
            ? ds.episodeCount
            : (scopedCanEpSets.get(ds.canonicalId)?.size ?? 0),
        fullVideos: ds.episodeCount,
      };
    });

    const canonicalRank = new Map(
      canonicalNodes.map((c, idx) => [c.canonicalId, idx])
    );

    const domainEdges: PdiStatsDomainEdge[] = Array.from(fullEdgeCounts.entries()).map(
      ([key, fullCnt]) => {
        const sep = key.indexOf('::');
        const canonicalId = key.slice(0, sep);
        const domain = key.slice(sep + 2) as PdiDomainCategory;
        return {
          key,
          canonicalId,
          domain,
          scopedSlices: scope === 'all' ? fullCnt : (scopedEdgeCounts.get(key) ?? 0),
          fullSlices: fullCnt,
        };
      }
    );

    // Order the 6 physical scene domains by canonical skill barycenter so Stage 2 -> Stage 3 ribbons minimize crossings
    const domainNodes: PdiStatsDomainNode[] = CANONICAL_DOMAINS.map((domain, idx) => {
      const inEdges = domainEdges.filter((e) => e.domain === domain);
      let weightedRankSum = 0;
      let weightTotal = 0;
      let topCid = canonicalNodes[0]?.canonicalId ?? 'reorient';
      let topCnt = -1;

      for (const e of inEdges) {
        const w = e.fullSlices;
        const rank = canonicalRank.get(e.canonicalId) ?? 0;
        weightedRankSum += rank * w;
        weightTotal += w;

        const effectiveCnt = e.scopedSlices > 0 ? e.scopedSlices * 1000 + e.fullSlices : e.fullSlices;
        if (effectiveCnt > topCnt) {
          topCnt = effectiveCnt;
          topCid = e.canonicalId;
        }
      }

      return {
        domain,
        scopedSlices: scopedDomSlices.get(domain) ?? 0,
        fullSlices: fullDomSlices.get(domain) ?? 0,
        scopedClips: scopedDomClips.get(domain) ?? 0,
        fullClips: fullDomClips.get(domain) ?? 0,
        topCanonicalId: topCid,
        barycenter: weightTotal > 0 ? weightedRankSum / weightTotal : idx * 3,
      };
    }).sort((a, b) => a.barycenter - b.barycenter);

    const mergedGroups = canonicalNodes.filter((c) => c.isMerged);
    const mergedRawTotal = mergedGroups.reduce((acc, c) => acc + c.mergeCount, 0);
    const totalRawSkills = corpus.skills.length;
    const totalDistilledSkills = corpus.distilledSkills.length;
    const reductionPct = Math.round(
      ((totalRawSkills - totalDistilledSkills) / Math.max(1, totalRawSkills)) * 100
    );

    let totInv = 0;
    let totCon = 0;
    let totAff = 0;
    let totVar = 0;
    let totVer = 0;
    for (const ds of corpus.distilledSkills) {
      totInv += ds.invariants.length;
      totCon += ds.physicalConstraints.length;
      totAff += ds.affordancesAndContacts.length;
      totVar += ds.strategyVariants.length;
      totVer += ds.verificationCues.length;
    }

    const builtGraph: PdiConsolidationGraph = {
      isScopedSubset: scope !== 'all',
      rawNodes: orderedRawNodes,
      canonicalNodes,
      domainNodes,
      domainEdges,
    };

    return {
      kpis: {
        episodesCount: scopedEpisodes.length,
        totalMinutes: totalDurationS / 60,
        totalSeconds: Math.round(totalDurationS),
        activeDomains: activeDomainSet.size,
        totalSlices,
        reuseSlices,
        createSlices,
        reusePct: totalSlices > 0 ? (reuseSlices / totalSlices) * 100 : 0,
        totalAssertions,
        observedAssertions,
        inferredAssertions: totalAssertions - observedAssertions,
        observedPct: totalAssertions > 0 ? (observedAssertions / totalAssertions) * 100 : 0,
        totalRawSkills,
        totalDistilledSkills,
        reductionPct,
        mergedRawTotal,
        mergedGroupCount: mergedGroups.length,
        atomicGroupCount: totalDistilledSkills - mergedGroups.length,
        activeScopedRaw: scopedRawCounts.size,
        activeScopedCanonical: scopedCanCounts.size,
      },
      graph: builtGraph,
      ruleTotals: {
        invariants: totInv,
        constraints: totCon,
        affordances: totAff,
        variants: totVar,
        verify: totVer,
      },
    };
  }, [corpus, scope]);

  const activeCanonicalNode = useMemo<PdiStatsCanonicalNode>(() => {
    const hit = graph.canonicalNodes.find((c) => c.canonicalId === selectedCanonicalId);
    if (!hit) {
      throw new Error(`Unknown selectedCanonicalId "${selectedCanonicalId}" in PdiCorpusStatsView`);
    }
    return hit;
  }, [graph.canonicalNodes, selectedCanonicalId]);

  const maxCanonicalDemos = useMemo(
    () => Math.max(1, ...graph.canonicalNodes.map((c) => c.scopedDemos)),
    [graph.canonicalNodes]
  );

  function handleSelectCanonical(canonicalId: string) {
    if (canonicalId !== selectedCanonicalId) {
      onTapSound();
      setSelectedCanonicalId(canonicalId);
    }
  }

  function handleOpenDemoRef(demoRef: string) {
    const hit = demoRefMap.get(demoRef);
    if (!hit) {
      throw new Error(`Unresolved demo_ref "${demoRef}" in PdiCorpusStatsView`);
    }
    onTapSound();
    onSelectEpisode(hit.episodeId, hit.startS, hit.segmentId);
  }

  function renderDemoRefChips(refs: string[]) {
    const shown = refs.slice(0, 4);
    const extra = refs.length - shown.length;
    return (
      <>
        {shown.map((ref) => {
          const hit = demoRefMap.get(ref);
          if (!hit) {
            throw new Error(`Unresolved demo_ref "${ref}" in PdiCorpusStatsView`);
          }
          return (
            <button
              key={ref}
              type="button"
              className="pdi-demo-ref-chip"
              title={`${hit.shortTitle} @ ${hit.startS.toFixed(1)}s`}
              onClick={() => handleOpenDemoRef(ref)}
            >
              <span>{`${hit.episodeId}/${hit.segmentId}`}</span>
              <ArrowUpRight size={11} />
            </button>
          );
        })}
        {extra > 0 && <span className="mono-label soft">+{extra}</span>}
      </>
    );
  }

  function renderClaimCards(claims: PdiDistilledClaim[], accentVar: string) {
    return claims.map((claim, idx) => (
      <div
        key={`${inspectorTab}-${idx}`}
        className="pdi-rule-card"
        style={{ '--rule-c': accentVar } as CSSProperties}
      >
        <div className="pdi-rule-text">{claim.text}</div>
        <div className="pdi-rule-foot">
          <span
            className={`pdi-epistemic-badge ${
              claim.epistemic === 'observed' ? 'is-observed' : 'is-inferred'
            }`}
          >
            {claim.epistemic}
          </span>
          {renderDemoRefChips(claim.demoRefs)}
        </div>
      </div>
    ));
  }

  const activeSkill = activeCanonicalNode.skill;
  const tabCounts: Record<InspectorTabKey, number> = {
    invariants: activeSkill.invariants.length,
    constraints: activeSkill.physicalConstraints.length,
    affordances: activeSkill.affordancesAndContacts.length,
    variants: activeSkill.strategyVariants.length,
    verify: activeSkill.verificationCues.length,
  };

  const stageTitleByMode: Record<StatsVizMode, string> = {
    sankey: '01 · THREE-STAGE CONSOLIDATION SANKEY FLOW',
    stage3d: '02 · 3D SPATIAL DISTILLATION & CONVERGENCE STAGE',
    funnel: '03 · CLUSTERED MERGE FUNNELS & ATOMIC PRIMITIVES',
  };

  return (
    <div className="pdi-stats-root">
      {/* 1. Top Toolbar: Scope Filter (Left) & 3-Mode Visualization Switcher (Right) */}
      <div className="pdi-stats-toolbar">
        <div className="pdi-stats-scope-group" role="group" aria-label="Corpus scope filter">
          <span className="pdi-stats-toolbar-tag">SCOPE</span>
          <button
            type="button"
            id="pdi-stats-scope-all"
            className={`filter-tab ${scope === 'all' ? 'is-on' : ''}`}
            onClick={() => {
              onTapSound();
              setScope('all');
            }}
          >
            ALL CORPUS ({scopeCounts.all})
          </button>
          <button
            type="button"
            id="pdi-stats-scope-expansion"
            className={`filter-tab ${scope === 'expansion' ? 'is-on' : ''}`}
            onClick={() => {
              onTapSound();
              setScope('expansion');
            }}
          >
            EXPANSION ({scopeCounts.expansion})
          </button>
          <button
            type="button"
            id="pdi-stats-scope-featured"
            className={`filter-tab ${scope === 'featured' ? 'is-on' : ''}`}
            onClick={() => {
              onTapSound();
              setScope('featured');
            }}
          >
            FEATURED ({scopeCounts.featured})
          </button>
        </div>

        <div
          className="pdi-stats-viz-switcher"
          role="tablist"
          aria-label="Consolidation visualization mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={vizMode === 'sankey'}
            id="pdi-stats-mode-sankey"
            className={`pdi-stats-mode-btn ${vizMode === 'sankey' ? 'is-active' : ''}`}
            onClick={() => {
              onTapSound();
              setVizMode('sankey');
              setHoverReadout(null);
            }}
          >
            <i className="pdi-stats-mode-sq" />
            <span>01 · SANKEY FLOW</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={vizMode === 'stage3d'}
            id="pdi-stats-mode-3d"
            className={`pdi-stats-mode-btn ${vizMode === 'stage3d' ? 'is-active' : ''}`}
            onClick={() => {
              onTapSound();
              setVizMode('stage3d');
              setHoverReadout(null);
            }}
          >
            <i className="pdi-stats-mode-sq" />
            <span>02 · 3D CONVERGENCE</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={vizMode === 'funnel'}
            id="pdi-stats-mode-funnel"
            className={`pdi-stats-mode-btn ${vizMode === 'funnel' ? 'is-active' : ''}`}
            onClick={() => {
              onTapSound();
              setVizMode('funnel');
              setHoverReadout(null);
            }}
          >
            <i className="pdi-stats-mode-sq" />
            <span>03 · FUNNEL BRIDGE</span>
          </button>
        </div>
      </div>

      {/* 4-Card KPI Strip */}
      <div className="wf-kpi-strip">
        <div className="wf-kpi-cell">
          <span className="mono-label soft">CORPUS VOLUME</span>
          <b>
            {kpis.episodesCount} Eps · {kpis.totalMinutes.toFixed(2)}m
          </b>
          <span className="pdi-stats-kpi-sub">
            {kpis.totalSeconds}s @ 30fps · {kpis.activeDomains} scene domains
          </span>
        </div>

        <div className="wf-kpi-cell">
          <span className="mono-label soft">GROUNDED SLICES</span>
          <b>
            {kpis.totalSlices} · {kpis.reusePct.toFixed(1)}% REUSE
          </b>
          <span className="pdi-stats-kpi-sub">
            {kpis.reuseSlices} REUSE · {kpis.createSlices} CREATE
          </span>
        </div>

        <div className="wf-kpi-cell">
          <span className="mono-label soft">PHYSICAL ASSERTIONS</span>
          <b>
            {kpis.totalAssertions.toLocaleString()} · {kpis.observedPct.toFixed(1)}% OBS
          </b>
          <span className="pdi-stats-kpi-sub">
            {kpis.observedAssertions} observed · {kpis.inferredAssertions} inferred
          </span>
        </div>

        <div className="wf-kpi-cell">
          <span className="mono-label soft">CONSOLIDATION RATIO</span>
          <b>
            {kpis.totalRawSkills} Raw → {kpis.totalDistilledSkills} Distilled ·{' '}
            <span className="pdi-stats-kpi-accent">-{kpis.reductionPct}%</span>
          </b>
          <span className="pdi-stats-kpi-sub">
            {scope === 'all'
              ? `${kpis.mergedRawTotal} raw merged → ${kpis.mergedGroupCount} skills · ${kpis.atomicGroupCount} atomic 1:1`
              : `${kpis.activeScopedRaw} raw → ${kpis.activeScopedCanonical} canonical active in filter`}
          </span>
        </div>
      </div>

      {/* 2. Switchable Consolidation Visualization Stage */}
      <div className="pdi-stats-stage-shell">
        <div className="pdi-stats-stage-head">
          <div className="pdi-stats-stage-title">
            <span className="pdi-stats-stage-pill">
              {kpis.totalRawSkills} → {kpis.totalDistilledSkills}
            </span>
            <span>{stageTitleByMode[vizMode]}</span>
          </div>

          <div className="pdi-stats-stage-readout">
            {hoverReadout ? (
              <span>{hoverReadout}</span>
            ) : (
              <span>
                ACTIVE: {activeCanonicalNode.canonicalId} (
                {activeCanonicalNode.isMerged
                  ? `${activeCanonicalNode.mergeCount}→1 MERGE`
                  : '1:1 ATOMIC'}{' '}
                · ×{activeCanonicalNode.scopedDemos} DEMOS)
              </span>
            )}
          </div>
        </div>

        {vizMode === 'sankey' && (
          <PdiSankeyDiagram
            graph={graph}
            selectedCanonicalId={activeCanonicalNode.canonicalId}
            onSelectCanonical={handleSelectCanonical}
            onHoverReadout={setHoverReadout}
          />
        )}

        {vizMode === 'stage3d' && (
          <PdiDistillationStage3D
            graph={graph}
            selectedCanonicalId={activeCanonicalNode.canonicalId}
            onSelectCanonical={handleSelectCanonical}
            onHoverReadout={setHoverReadout}
          />
        )}

        {vizMode === 'funnel' && (
          <PdiFunnelBridge
            graph={graph}
            selectedCanonicalId={activeCanonicalNode.canonicalId}
            onSelectCanonical={handleSelectCanonical}
            onHoverReadout={setHoverReadout}
          />
        )}
      </div>

      {/* 3. Active Lineage Equation Bar */}
      <div
        className="pdi-lineage-bar"
        style={canonicalSkillColorStyle(activeCanonicalNode.canonicalId)}
      >
        <div className="pdi-lineage-eq-row">
          <span className="pdi-lineage-label">ACTIVE LINEAGE</span>

          {activeCanonicalNode.rawNodes.map((raw, idx) => (
            <span key={raw.id} className="pdi-lineage-eq-row">
              {idx > 0 && <span className="pdi-lineage-op">+</span>}
              <button
                type="button"
                className="pdi-lineage-raw-pill"
                style={canonicalSkillColorStyle(activeCanonicalNode.canonicalId)}
                title={`Jump to ${raw.id} sample (${raw.sampleEpisodeId})`}
                onClick={() => {
                  onTapSound();
                  onSelectEpisode(raw.sampleEpisodeId, raw.sampleStartS, raw.sampleEventId);
                }}
              >
                <span>{raw.id}</span>
                <span className="pdi-lineage-raw-cnt">×{raw.scopedCount}</span>
                <ArrowUpRight size={11} />
              </button>
            </span>
          ))}

          <span className="pdi-lineage-arrow">══▶</span>

          <span
            className="pdi-lineage-target-pill"
            style={canonicalSkillColorStyle(activeCanonicalNode.canonicalId)}
          >
            <i className="pdi-skill-dot" />
            <span>{activeCanonicalNode.canonicalId}</span>
            <span className="pdi-lineage-target-meta">
              · ×{activeCanonicalNode.scopedDemos} demos · {activeCanonicalNode.scopedVideos}{' '}
              videos
            </span>
          </span>

          <span className="pdi-lineage-merge-tag">
            {activeCanonicalNode.isMerged
              ? `${activeCanonicalNode.mergeCount}→1 MERGED`
              : '1:1 ATOMIC'}
          </span>
        </div>

        <div className="pdi-lineage-rationale">
          <span className="pdi-lineage-rationale-key">
            {activeCanonicalNode.isMerged ? 'RATIONALE' : 'PRIMITIVE'}
          </span>
          <span>{activeSkill.rationale}</span>
        </div>
      </div>

      {/* 4. Master-Detail: 2-Col Canonical Skill Grid (Left) + Tabbed Distilled Skill Inspector (Right) */}
      <div className="pdi-distill-master-detail">
        {/* Left: Compact 2-Column Selector Grid of the 22 Canonical Skills */}
        <div className="wf-panel">
          <div className="wf-panel-head">
            <span className="mono-label">
              CANONICAL DISTILLED SKILLS ({graph.canonicalNodes.length})
            </span>
            <span className="mono-label soft">
              {kpis.mergedGroupCount} MERGED · {kpis.atomicGroupCount} ATOMIC
            </span>
          </div>

          <div className="pdi-canonical-grid">
            {graph.canonicalNodes.map((node) => {
              const isSelected = node.canonicalId === activeCanonicalNode.canonicalId;
              const barPct =
                node.scopedDemos > 0
                  ? Math.max(5, (node.scopedDemos / maxCanonicalDemos) * 100)
                  : 0;

              return (
                <button
                  key={node.canonicalId}
                  type="button"
                  id={`pdi-canonical-card-${node.canonicalId}`}
                  className={`pdi-canonical-card ${isSelected ? 'is-selected' : ''}`}
                  style={canonicalSkillColorStyle(node.canonicalId)}
                  onClick={() => handleSelectCanonical(node.canonicalId)}
                >
                  <div className="pdi-canonical-card-top">
                    <span className="pdi-canonical-name-wrap">
                      <i className="pdi-skill-dot" />
                      <span className="pdi-canonical-name">{node.canonicalId}</span>
                    </span>
                    <span
                      className={`pdi-canonical-badge ${node.isMerged ? 'is-merged' : ''}`}
                    >
                      {node.isMerged ? `← ${node.mergeCount} RAW` : '1:1'}
                    </span>
                  </div>

                  <div className="pdi-canonical-meta">
                    <span>
                      ×{node.scopedDemos} · {node.scopedVideos} vids
                    </span>
                    <span>
                      {node.skill.invariants.length +
                        node.skill.physicalConstraints.length +
                        node.skill.affordancesAndContacts.length +
                        node.skill.strategyVariants.length +
                        node.skill.verificationCues.length}{' '}
                      rules
                    </span>
                  </div>

                  <div className="pdi-canonical-bar-track">
                    <div
                      className="pdi-canonical-bar-fill"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Low-Text 5-Tab Distilled Skill Inspector */}
        <div
          className="wf-panel pdi-inspector-panel"
          style={canonicalSkillColorStyle(activeCanonicalNode.canonicalId)}
        >
          <div className="wf-panel-head">
            <span className="mono-label">DISTILLED SKILL INSPECTOR</span>
            <span className="mono-label soft">
              {ruleTotals.invariants} INV · {ruleTotals.constraints} CON ·{' '}
              {ruleTotals.affordances} AFF · {ruleTotals.variants} VAR · {ruleTotals.verify} CUES
            </span>
          </div>

          <div className="pdi-inspector-header">
            <div className="pdi-inspector-title-group">
              <div className="pdi-inspector-title">
                <i className="pdi-skill-dot lg" />
                <span>{activeCanonicalNode.canonicalId}</span>
              </div>
              <div className="pdi-inspector-desc">{activeSkill.description}</div>
            </div>

            <div className="pdi-inspector-badges">
              <span className="pdi-inspector-stat-pill">
                ×{activeCanonicalNode.scopedDemos} DEMOS
              </span>
              <span className="pdi-inspector-stat-pill">
                {activeCanonicalNode.scopedVideos} VIDEOS
              </span>
              <span
                className={`pdi-canonical-badge ${
                  activeCanonicalNode.isMerged ? 'is-merged' : ''
                }`}
              >
                {activeCanonicalNode.isMerged
                  ? `← ${activeCanonicalNode.mergeCount} RAW`
                  : '1:1 ATOMIC'}
              </span>
            </div>
          </div>

          <div className="pdi-inspector-summary">{activeSkill.summary}</div>

          {/* 5-Tab Bar: Displays Only ONE Rule Category at a Time */}
          <div
            className="pdi-inspector-tabs"
            role="tablist"
            aria-label="Distilled physical knowledge categories"
          >
            {INSPECTOR_TABS.map((tab) => {
              const isTabActive = inspectorTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isTabActive}
                  className={`pdi-inspector-tab ${isTabActive ? 'is-active' : ''}`}
                  style={{ '--tab-c': tab.colorVar } as CSSProperties}
                  onClick={() => {
                    onTapSound();
                    setInspectorTab(tab.key);
                  }}
                >
                  <span>{tab.label}</span>
                  <span className="pdi-inspector-tab-count">{tabCounts[tab.key]}</span>
                </button>
              );
            })}
          </div>

          {/* Active Category Rules */}
          <div className="pdi-inspector-rules" role="tabpanel">
            {inspectorTab === 'invariants' &&
              renderClaimCards(activeSkill.invariants, 'var(--phase-pre)')}

            {inspectorTab === 'constraints' &&
              renderClaimCards(activeSkill.physicalConstraints, 'var(--prop-constraint)')}

            {inspectorTab === 'affordances' &&
              renderClaimCards(activeSkill.affordancesAndContacts, 'var(--prop-contact)')}

            {inspectorTab === 'verify' &&
              renderClaimCards(activeSkill.verificationCues, 'var(--phase-post)')}

            {inspectorTab === 'variants' &&
              activeSkill.strategyVariants.map((variant, idx) => (
                <div
                  key={`variant-${idx}`}
                  className="pdi-rule-card"
                  style={{ '--rule-c': 'var(--prop-affordance)' } as CSSProperties}
                >
                  <div className="pdi-rule-variant-head">
                    <span className="pdi-rule-variant-name">{variant.name}</span>
                    <span className="mono-label soft">VAR {idx + 1}</span>
                  </div>
                  <div className="pdi-rule-subtext">
                    <span className="pdi-rule-subkey">WHEN</span>
                    {variant.whenUsed}
                  </div>
                  <div className="pdi-rule-text">
                    <span className="pdi-rule-subkey">MECHANISM</span>
                    {variant.mechanism}
                  </div>
                  <div className="pdi-rule-foot">
                    {renderDemoRefChips(variant.demoRefs)}
                  </div>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
