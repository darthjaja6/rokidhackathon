import { useMemo, useState } from 'react';
import { getCanonicalSkillColorVar } from '../../data/pdiSkillPalette.ts';
import type { PdiDistilledSkill, PdiDomainCategory } from '../../data/pdiTypes.ts';

export interface PdiStatsRawNode {
  id: string;
  canonicalId: string;
  origin: 'seed' | 'vlm';
  description: string;
  scopedCount: number;
  fullCount: number;
  scopedEpisodes: number;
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
  fullDemos: number;
  scopedVideos: number;
  fullVideos: number;
}

export interface PdiStatsDomainNode {
  domain: PdiDomainCategory;
  scopedSlices: number;
  fullSlices: number;
  scopedClips: number;
  fullClips: number;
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
  isScopedSubset: boolean;
  rawNodes: PdiStatsRawNode[];
  canonicalNodes: PdiStatsCanonicalNode[];
  domainNodes: PdiStatsDomainNode[];
  domainEdges: PdiStatsDomainEdge[];
}

interface PdiSankeyDiagramProps {
  graph: PdiConsolidationGraph;
  selectedCanonicalId: string;
  onSelectCanonical: (canonicalId: string) => void;
  onHoverReadout?: (text: string | null) => void;
}

type HoverTarget =
  | { kind: 'raw'; rawId: string; canonicalId: string }
  | { kind: 'canonical'; canonicalId: string }
  | { kind: 'edge'; edgeKey: string; canonicalId: string; domain: PdiDomainCategory }
  | { kind: 'domain'; domain: PdiDomainCategory };

function ribbonPath(
  x1: number,
  y1Top: number,
  y1Bot: number,
  x2: number,
  y2Top: number,
  y2Bot: number
): string {
  const mx = (x1 + x2) * 0.5;
  return [
    `M ${x1.toFixed(1)} ${y1Top.toFixed(1)}`,
    `C ${mx.toFixed(1)} ${y1Top.toFixed(1)}, ${mx.toFixed(1)} ${y2Top.toFixed(1)}, ${x2.toFixed(1)} ${y2Top.toFixed(1)}`,
    `L ${x2.toFixed(1)} ${y2Bot.toFixed(1)}`,
    `C ${mx.toFixed(1)} ${y2Bot.toFixed(1)}, ${mx.toFixed(1)} ${y1Bot.toFixed(1)}, ${x1.toFixed(1)} ${y1Bot.toFixed(1)}`,
    'Z',
  ].join(' ');
}

function centerlinePath(x1: number, y1Mid: number, x2: number, y2Mid: number): string {
  const mx = (x1 + x2) * 0.5;
  return `M ${x1.toFixed(1)} ${y1Mid.toFixed(1)} C ${mx.toFixed(1)} ${y1Mid.toFixed(1)}, ${mx.toFixed(1)} ${y2Mid.toFixed(1)}, ${x2.toFixed(1)} ${y2Mid.toFixed(1)}`;
}

export function PdiSankeyDiagram({
  graph,
  selectedCanonicalId,
  onSelectCanonical,
  onHoverReadout,
}: PdiSankeyDiagramProps) {
  const [hover, setHover] = useState<HoverTarget | null>(null);

  const layout = useMemo(() => {
    const svgW = 1280;
    const svgH = 776;
    const yTop = 38;
    const yBot = 764;
    const availH = yBot - yTop;

    const rawBarX = 202;
    const rawBarW = 12;
    const canX = 552;
    const canPortW = 8;
    const canW = 184;
    const domBarX = 1068;
    const domBarW = 14;

    // 1. Stage 1: 39 Raw Streaming Skills grouped cleanly by Canonical Target
    const innerRawGap = 3.2;
    const groupRawGap = 6.2;
    let totalRawGaps = 0;
    for (let i = 1; i < graph.rawNodes.length; i += 1) {
      totalRawGaps +=
        graph.rawNodes[i].canonicalId === graph.rawNodes[i - 1].canonicalId
          ? innerRawGap
          : groupRawGap;
    }
    const minRawH = 8.6;
    const extraRawBudget = Math.max(0, availH - totalRawGaps - graph.rawNodes.length * minRawH);
    const rawWeights = graph.rawNodes.map((r) =>
      r.scopedCount > 0 ? Math.sqrt(r.scopedCount) : 0.15
    );
    const totalRawWeight = Math.max(
      0.001,
      rawWeights.reduce((acc, w) => acc + w, 0)
    );

    let rCursorY = yTop;
    const rawBoxes: Array<{
      node: PdiStatsRawNode;
      x: number;
      y: number;
      w: number;
      h: number;
      midY: number;
    }> = [];
    for (let idx = 0; idx < graph.rawNodes.length; idx += 1) {
      const node = graph.rawNodes[idx];
      if (idx > 0) {
        rCursorY +=
          node.canonicalId === graph.rawNodes[idx - 1].canonicalId ? innerRawGap : groupRawGap;
      }
      const h = minRawH + (rawWeights[idx] / totalRawWeight) * extraRawBudget;
      rawBoxes.push({
        node,
        x: rawBarX,
        y: rCursorY,
        w: rawBarW,
        h,
        midY: rCursorY + h * 0.5,
      });
      rCursorY += h;
    }
    const rawBoxMap = new Map(rawBoxes.map((b) => [b.node.id, b]));

    // 2. Stage 2: 22 Canonical Distilled Skills
    const canGap = 7.6;
    const totalCanGaps = Math.max(0, graph.canonicalNodes.length - 1) * canGap;
    const minCanH = 16.5;
    const extraCanBudget = Math.max(
      0,
      availH - totalCanGaps - graph.canonicalNodes.length * minCanH
    );
    const canWeights = graph.canonicalNodes.map((c) =>
      c.scopedDemos > 0 ? Math.sqrt(c.scopedDemos) : 0.2
    );
    const totalCanWeight = Math.max(
      0.001,
      canWeights.reduce((acc, w) => acc + w, 0)
    );

    let cCursorY = yTop;
    const canonicalBoxes: Array<{
      node: PdiStatsCanonicalNode;
      x: number;
      y: number;
      w: number;
      portW: number;
      h: number;
      midY: number;
    }> = [];
    for (let idx = 0; idx < graph.canonicalNodes.length; idx += 1) {
      const node = graph.canonicalNodes[idx];
      if (idx > 0) cCursorY += canGap;
      const h = minCanH + (canWeights[idx] / totalCanWeight) * extraCanBudget;
      canonicalBoxes.push({
        node,
        x: canX,
        y: cCursorY,
        w: canW,
        portW: canPortW,
        h,
        midY: cCursorY + h * 0.5,
      });
      cCursorY += h;
    }
    const canBoxMap = new Map(canonicalBoxes.map((b) => [b.node.canonicalId, b]));

    // 3. Stage 3: 6 Physical Scene Domains
    const domGap = 18;
    const totalDomGaps = Math.max(0, graph.domainNodes.length - 1) * domGap;
    const minDomH = 44;
    const extraDomBudget = Math.max(
      0,
      availH - totalDomGaps - graph.domainNodes.length * minDomH
    );
    const domWeights = graph.domainNodes.map((d) =>
      d.scopedSlices > 0 ? d.scopedSlices : 0.35
    );
    const totalDomWeight = Math.max(
      0.001,
      domWeights.reduce((acc, w) => acc + w, 0)
    );

    let dCursorY = yTop;
    const domainBoxes: Array<{
      node: PdiStatsDomainNode;
      x: number;
      y: number;
      w: number;
      h: number;
      midY: number;
    }> = [];
    for (let idx = 0; idx < graph.domainNodes.length; idx += 1) {
      const node = graph.domainNodes[idx];
      if (idx > 0) dCursorY += domGap;
      const h = minDomH + (domWeights[idx] / totalDomWeight) * extraDomBudget;
      domainBoxes.push({
        node,
        x: domBarX,
        y: dCursorY,
        w: domBarW,
        h,
        midY: dCursorY + h * 0.5,
      });
      dCursorY += h;
    }
    const domBoxMap = new Map(domainBoxes.map((b) => [b.node.domain, b]));

    // 4. Stage 1 -> Stage 2 Ribbons (39 Raw -> 22 Canonical, strictly zero-crossing)
    const rawToCanRibbons: Array<{
      rawId: string;
      canonicalId: string;
      scopedCount: number;
      d: string;
      centerD: string;
    }> = [];

    for (const cBox of canonicalBoxes) {
      const raws = cBox.node.rawNodes;
      const weights = raws.map((r) => (r.scopedCount > 0 ? 0.55 + Math.sqrt(r.scopedCount) : 0.32));
      const sumW = Math.max(
        0.001,
        weights.reduce((acc, w) => acc + w, 0)
      );
      let portY = cBox.y;
      raws.forEach((raw, rIdx) => {
        const rBox = rawBoxMap.get(raw.id);
        if (!rBox) return;
        const portH = (weights[rIdx] / sumW) * cBox.h;
        const x1 = rBox.x + rBox.w;
        const x2 = cBox.x;
        rawToCanRibbons.push({
          rawId: raw.id,
          canonicalId: cBox.node.canonicalId,
          scopedCount: raw.scopedCount,
          d: ribbonPath(x1, rBox.y, rBox.y + rBox.h, x2, portY, portY + portH),
          centerD: centerlinePath(x1, rBox.midY, x2, portY + portH * 0.5),
        });
        portY += portH;
      });
    }

    // 5. Stage 2 -> Stage 3 Ribbons (22 Canonical -> 6 Scene Domains, sorted at ports)
    const edgeWeight = (e: PdiStatsDomainEdge): number =>
      e.scopedSlices > 0 ? 0.45 + Math.sqrt(e.scopedSlices) : 0.18;

    const canOutPorts = new Map<string, { yTop: number; yBot: number; yMid: number }>();
    for (const cBox of canonicalBoxes) {
      const outEdges = graph.domainEdges
        .filter((e) => e.canonicalId === cBox.node.canonicalId)
        .sort((a, b) => {
          const da = domBoxMap.get(a.domain)?.midY ?? 0;
          const db = domBoxMap.get(b.domain)?.midY ?? 0;
          return da - db;
        });
      const sumW = Math.max(
        0.001,
        outEdges.reduce((acc, e) => acc + edgeWeight(e), 0)
      );
      let portY = cBox.y;
      for (const e of outEdges) {
        const h = (edgeWeight(e) / sumW) * cBox.h;
        canOutPorts.set(e.key, { yTop: portY, yBot: portY + h, yMid: portY + h * 0.5 });
        portY += h;
      }
    }

    const domInPorts = new Map<string, { yTop: number; yBot: number; yMid: number }>();
    for (const dBox of domainBoxes) {
      const inEdges = graph.domainEdges
        .filter((e) => e.domain === dBox.node.domain)
        .sort((a, b) => {
          const ca = canBoxMap.get(a.canonicalId)?.midY ?? 0;
          const cb = canBoxMap.get(b.canonicalId)?.midY ?? 0;
          return ca - cb;
        });
      const sumW = Math.max(
        0.001,
        inEdges.reduce((acc, e) => acc + edgeWeight(e), 0)
      );
      let portY = dBox.y;
      for (const e of inEdges) {
        const h = (edgeWeight(e) / sumW) * dBox.h;
        domInPorts.set(e.key, { yTop: portY, yBot: portY + h, yMid: portY + h * 0.5 });
        portY += h;
      }
    }

    const canToDomRibbons = graph.domainEdges.flatMap((edge) => {
      const cBox = canBoxMap.get(edge.canonicalId);
      const dBox = domBoxMap.get(edge.domain);
      const outPort = canOutPorts.get(edge.key);
      const inPort = domInPorts.get(edge.key);
      if (!cBox || !dBox || !outPort || !inPort) return [];
      const x1 = cBox.x + cBox.w;
      const x2 = dBox.x;
      return [
        {
          edge,
          d: ribbonPath(x1, outPort.yTop, outPort.yBot, x2, inPort.yTop, inPort.yBot),
          centerD: centerlinePath(x1, outPort.yMid, x2, inPort.yMid),
        },
      ];
    });

    return {
      svgW,
      svgH,
      rawBarX,
      rawBarW,
      canX,
      canW,
      domBarX,
      domBarW,
      rawBoxes,
      canonicalBoxes,
      domainBoxes,
      rawToCanRibbons,
      canToDomRibbons,
    };
  }, [graph]);

  const activeCid = selectedCanonicalId;
  const hoveredDomain = hover?.kind === 'domain' ? hover.domain : null;
  const focusCid =
    hover?.kind === 'raw' || hover?.kind === 'canonical' || hover?.kind === 'edge'
      ? hover.canonicalId
      : activeCid;

  const domainActiveEdgeSlices = useMemo(() => {
    const map = new Map<PdiDomainCategory, number>();
    for (const e of graph.domainEdges) {
      if (e.canonicalId === focusCid && e.scopedSlices > 0) {
        map.set(e.domain, e.scopedSlices);
      }
    }
    return map;
  }, [graph.domainEdges, focusCid]);

  const hoveredDomainCanonicalSet = useMemo(() => {
    const set = new Set<string>();
    if (!hoveredDomain) return set;
    for (const e of graph.domainEdges) {
      if (e.domain === hoveredDomain && e.scopedSlices > 0) {
        set.add(e.canonicalId);
      }
    }
    return set;
  }, [graph.domainEdges, hoveredDomain]);

  function updateHover(next: HoverTarget | null, readout: string | null) {
    setHover(next);
    onHoverReadout?.(readout);
  }

  function handleSelectDomain(domain: PdiDomainCategory) {
    const candidates = graph.domainEdges
      .filter((e) => e.domain === domain && e.scopedSlices > 0)
      .sort((a, b) => b.scopedSlices - a.scopedSlices);
    if (candidates.length === 0) {
      const domNode = graph.domainNodes.find((d) => d.domain === domain);
      if (domNode) onSelectCanonical(domNode.topCanonicalId);
      return;
    }
    const curIdx = candidates.findIndex((c) => c.canonicalId === selectedCanonicalId);
    const nextIdx = curIdx >= 0 ? (curIdx + 1) % candidates.length : 0;
    onSelectCanonical(candidates[nextIdx].canonicalId);
  }

  return (
    <div
      className="pdi-sankey-wrap"
      onMouseLeave={() => updateHover(null, null)}
    >
      <svg
        className="pdi-sankey-svg"
        viewBox={`0 0 ${layout.svgW} ${layout.svgH}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Three-stage skill consolidation Sankey diagram from 39 raw streaming skills to 22 canonical distilled skills and 6 physical scene domains"
      >
        {/* Stage Headers */}
        <text
          x={12}
          y={20}
          fill="var(--ink-soft)"
          fontFamily="var(--font-mono)"
          fontSize="var(--text-2xs)"
          fontWeight="700"
          letterSpacing="0.1em"
        >
          STAGE 01 · {graph.rawNodes.length} RAW STREAMING SKILLS
        </text>
        <text
          x={layout.canX + layout.canW * 0.5}
          y={20}
          textAnchor="middle"
          fill="var(--accent)"
          fontFamily="var(--font-mono)"
          fontSize="var(--text-2xs)"
          fontWeight="700"
          letterSpacing="0.1em"
        >
          STAGE 02 · {graph.canonicalNodes.length} CANONICAL DISTILLED SKILLS
        </text>
        <text
          x={layout.svgW - 12}
          y={20}
          textAnchor="end"
          fill="var(--ink-soft)"
          fontFamily="var(--font-mono)"
          fontSize="var(--text-2xs)"
          fontWeight="700"
          letterSpacing="0.1em"
        >
          STAGE 03 · {graph.domainNodes.length} PHYSICAL SCENE DOMAINS
        </text>

        <line
          x1={12}
          y1={28}
          x2={layout.svgW - 12}
          y2={28}
          stroke="var(--hairline)"
          strokeWidth="1"
        />

        {/* Stage 1 -> Stage 2 Ribbons */}
        {layout.rawToCanRibbons.map((rib) => {
          const col = getCanonicalSkillColorVar(rib.canonicalId);
          const isExactRawHover = hover?.kind === 'raw' && hover.rawId === rib.rawId;
          const isFocused = hoveredDomain
            ? hoveredDomainCanonicalSet.has(rib.canonicalId)
            : rib.canonicalId === focusCid;
          const isEmptyScope = rib.scopedCount === 0;
          const fillOp = isExactRawHover
            ? 0.78
            : isFocused
              ? 0.52
              : isEmptyScope
                ? 0.05
                : 0.14;
          const strokeOp = isFocused ? 0.92 : isEmptyScope ? 0.08 : 0.24;

          return (
            <path
              key={`r2c-${rib.rawId}`}
              className="pdi-sankey-ribbon"
              d={rib.d}
              fill={col}
              fillOpacity={fillOp}
              stroke={col}
              strokeOpacity={strokeOp}
              strokeWidth={isFocused ? 1.1 : 0.5}
              onMouseEnter={() =>
                updateHover(
                  { kind: 'raw', rawId: rib.rawId, canonicalId: rib.canonicalId },
                  `${rib.rawId} (×${rib.scopedCount}) ──▶ ${rib.canonicalId}`
                )
              }
              onClick={() => onSelectCanonical(rib.canonicalId)}
            />
          );
        })}

        {/* Animated Dashed Flow Lines on Active Canonical Incoming Ribbons */}
        {layout.rawToCanRibbons
          .filter((rib) => rib.canonicalId === focusCid && rib.scopedCount > 0)
          .map((rib) => (
            <path
              key={`flow-in-${rib.rawId}`}
              className="pdi-sankey-flow-line"
              d={rib.centerD}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="1.5"
              strokeOpacity="0.92"
            />
          ))}

        {/* Stage 2 -> Stage 3 Ribbons */}
        {layout.canToDomRibbons.map(({ edge, d }) => {
          const col = getCanonicalSkillColorVar(edge.canonicalId);
          const isExactEdgeHover = hover?.kind === 'edge' && hover.edgeKey === edge.key;
          const isFocused = hoveredDomain
            ? edge.domain === hoveredDomain && edge.scopedSlices > 0
            : edge.canonicalId === focusCid;
          const isEmptyScope = edge.scopedSlices === 0;
          const fillOp = isExactEdgeHover
            ? 0.74
            : isFocused
              ? 0.46
              : isEmptyScope
                ? 0.04
                : 0.11;
          const strokeOp = isFocused ? 0.88 : isEmptyScope ? 0.06 : 0.2;

          return (
            <path
              key={`c2d-${edge.key}`}
              className="pdi-sankey-ribbon"
              d={d}
              fill={col}
              fillOpacity={fillOp}
              stroke={col}
              strokeOpacity={strokeOp}
              strokeWidth={isFocused ? 1.1 : 0.5}
              onMouseEnter={() =>
                updateHover(
                  {
                    kind: 'edge',
                    edgeKey: edge.key,
                    canonicalId: edge.canonicalId,
                    domain: edge.domain,
                  },
                  `${edge.canonicalId} ──▶ ${edge.domain} (×${edge.scopedSlices} slices)`
                )
              }
              onClick={() => onSelectCanonical(edge.canonicalId)}
            />
          );
        })}

        {/* Animated Dashed Flow Lines on Active Canonical Outgoing Ribbons */}
        {layout.canToDomRibbons
          .filter(({ edge }) => edge.canonicalId === focusCid && edge.scopedSlices > 0)
          .map(({ edge, centerD }) => (
            <path
              key={`flow-out-${edge.key}`}
              className="pdi-sankey-flow-line"
              d={centerD}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="1.5"
              strokeOpacity="0.88"
            />
          ))}

        {/* Stage 1 Nodes & Labels: 39 Raw Streaming Skills */}
        {layout.rawBoxes.map((b) => {
          const col = getCanonicalSkillColorVar(b.node.canonicalId);
          const isLinked = hoveredDomain
            ? hoveredDomainCanonicalSet.has(b.node.canonicalId)
            : b.node.canonicalId === focusCid;
          const isSelectedGroup = b.node.canonicalId === activeCid;

          return (
            <g
              key={`raw-${b.node.id}`}
              className="pdi-sankey-node"
              onMouseEnter={() =>
                updateHover(
                  { kind: 'raw', rawId: b.node.id, canonicalId: b.node.canonicalId },
                  `RAW: ${b.node.id} (${b.node.origin.toUpperCase()} · ×${b.node.scopedCount}) ──▶ ${b.node.canonicalId}`
                )
              }
              onClick={() => onSelectCanonical(b.node.canonicalId)}
            >
              <rect
                x={b.x}
                y={b.y}
                width={b.w}
                height={b.h}
                fill={col}
                fillOpacity={isLinked ? 0.96 : b.node.scopedCount === 0 ? 0.18 : 0.45}
                stroke={isSelectedGroup ? 'var(--accent)' : col}
                strokeWidth={isSelectedGroup ? 1.2 : 0.6}
              />
              <text
                x={b.x - 7}
                y={b.midY + 3.2}
                textAnchor="end"
                fill={isLinked ? 'var(--ink)' : 'var(--ink-soft)'}
                fillOpacity={isLinked ? 1 : b.node.scopedCount === 0 ? 0.35 : 0.72}
                fontFamily="var(--font-mono)"
                fontSize="var(--text-2xs)"
                fontWeight={isLinked ? '700' : '400'}
              >
                {b.node.id} ×{b.node.scopedCount}
              </text>
            </g>
          );
        })}

        {/* Stage 2 Nodes, N->1 Badges & Center Bus Plates: 22 Canonical Distilled Skills */}
        {layout.canonicalBoxes.map((b) => {
          const cid = b.node.canonicalId;
          const col = getCanonicalSkillColorVar(cid);
          const isSelected = cid === activeCid;
          const isFocused = hoveredDomain ? hoveredDomainCanonicalSet.has(cid) : cid === focusCid;
          const plateX = b.x + b.portW;
          const plateW = b.w - b.portW * 2;
          const badgeW = 32;
          const badgeH = 15;
          const badgeX = b.x - badgeW - 5;
          const badgeY = b.midY - badgeH * 0.5;

          return (
            <g
              key={`can-${cid}`}
              className="pdi-sankey-node"
              onMouseEnter={() =>
                updateHover(
                  { kind: 'canonical', canonicalId: cid },
                  `CANONICAL: ${cid} (${b.node.isMerged ? `${b.node.mergeCount}→1 MERGE` : '1:1 ATOMIC'} · ×${b.node.scopedDemos} demos · ${b.node.scopedVideos} videos)`
                )
              }
              onClick={() => onSelectCanonical(cid)}
            >
              {/* N->1 Merge Badge on Multi-Source Convergence Necks */}
              {b.node.isMerged && (
                <g>
                  <rect
                    x={badgeX}
                    y={badgeY}
                    width={badgeW}
                    height={badgeH}
                    fill="var(--ground)"
                    stroke={isSelected || isFocused ? 'var(--accent)' : col}
                    strokeWidth={isSelected ? 1.4 : 0.9}
                  />
                  <text
                    x={badgeX + badgeW * 0.5}
                    y={b.midY + 3.4}
                    textAnchor="middle"
                    fill={isSelected || isFocused ? 'var(--accent)' : col}
                    fontFamily="var(--font-mono)"
                    fontSize="var(--text-2xs)"
                    fontWeight="700"
                  >
                    {b.node.mergeCount}→1
                  </text>
                </g>
              )}

              {/* Left Incoming Color Port */}
              <rect
                x={b.x}
                y={b.y}
                width={b.portW}
                height={b.h}
                fill={col}
                fillOpacity={isFocused ? 1 : b.node.scopedDemos === 0 ? 0.2 : 0.58}
              />

              {/* Center Canonical Plate */}
              <rect
                x={plateX}
                y={b.y}
                width={plateW}
                height={b.h}
                fill={isSelected ? 'var(--ground-alt)' : 'var(--ground)'}
                stroke={isSelected ? 'var(--accent)' : isFocused ? col : 'var(--hairline)'}
                strokeWidth={isSelected ? 1.5 : 0.9}
              />

              {/* Right Outgoing Color Port */}
              <rect
                x={b.x + b.w - b.portW}
                y={b.y}
                width={b.portW}
                height={b.h}
                fill={col}
                fillOpacity={isFocused ? 1 : b.node.scopedDemos === 0 ? 0.2 : 0.58}
              />

              {/* Canonical Skill Label & Demo Count */}
              <text
                x={plateX + 7}
                y={b.midY + 3.5}
                fill={isSelected ? col : isFocused ? 'var(--ink)' : 'var(--ink-soft)'}
                fontFamily="var(--font-mono)"
                fontSize="var(--text-2xs)"
                fontWeight={isSelected || isFocused ? '700' : '500'}
              >
                {cid.length > 18 ? `${cid.slice(0, 17)}…` : cid}
              </text>
              <text
                x={plateX + plateW - 6}
                y={b.midY + 3.4}
                textAnchor="end"
                fill={isSelected ? 'var(--accent)' : 'var(--ink-soft)'}
                fontFamily="var(--font-mono)"
                fontSize="var(--text-2xs)"
                fontWeight={isSelected ? '700' : '400'}
              >
                ×{b.node.scopedDemos}
              </text>
            </g>
          );
        })}

        {/* Stage 3 Nodes & Labels: 6 Physical Scene Domains */}
        {layout.domainBoxes.map((b) => {
          const activeContrib = domainActiveEdgeSlices.get(b.node.domain) ?? 0;
          const isDomainHovered = hoveredDomain === b.node.domain;
          const isLinked = isDomainHovered || activeContrib > 0;
          const activeCol = getCanonicalSkillColorVar(focusCid);

          return (
            <g
              key={`dom-${b.node.domain}`}
              className="pdi-sankey-node"
              onMouseEnter={() =>
                updateHover(
                  { kind: 'domain', domain: b.node.domain },
                  `DOMAIN: ${b.node.domain} (${b.node.scopedSlices} slices across ${b.node.scopedClips} clips · click to cycle skills)`
                )
              }
              onClick={() => handleSelectDomain(b.node.domain)}
            >
              <rect
                x={b.x}
                y={b.y}
                width={b.w}
                height={b.h}
                fill={isDomainHovered ? 'var(--accent)' : isLinked ? activeCol : 'var(--ground-alt)'}
                fillOpacity={isDomainHovered ? 0.92 : isLinked ? 0.78 : 0.9}
                stroke={isDomainHovered ? 'var(--accent)' : isLinked ? activeCol : 'var(--hairline)'}
                strokeWidth={isLinked ? 1.4 : 1}
              />

              <text
                x={b.x + b.w + 10}
                y={b.midY - 3}
                fill={isLinked ? 'var(--ink)' : 'var(--ink-soft)'}
                fontFamily="var(--font-display)"
                fontSize="var(--text-xs)"
                fontWeight="700"
              >
                {b.node.domain}
              </text>
              <text
                x={b.x + b.w + 10}
                y={b.midY + 11}
                fill={activeContrib > 0 ? 'var(--accent)' : 'var(--ink-soft)'}
                fontFamily="var(--font-mono)"
                fontSize="var(--text-2xs)"
                fontWeight={activeContrib > 0 ? '700' : '400'}
              >
                {b.node.scopedSlices} slices · {b.node.scopedClips} clips
                {activeContrib > 0 ? ` (×${activeContrib})` : ''}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
