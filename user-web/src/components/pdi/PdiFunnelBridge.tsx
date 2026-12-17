import { useMemo, useState } from 'react';
import {
  getSkillColorVar,
  skillColorStyle,
} from '../../data/pdiSkillPalette.ts';
import type {
  PdiConsolidationGraph,
  PdiStatsCanonicalNode,
  PdiStatsRawNode,
} from '../../data/pdiTypes.ts';

interface PdiFunnelBridgeProps {
  graph: PdiConsolidationGraph;
  selectedCanonicalId: string;
  onSelectCanonical: (canonicalId: string) => void;
  onHoverReadout?: (text: string | null) => void;
}

type FunnelFilter = 'all' | 'merged' | 'atomic';

export function PdiFunnelBridge({
  graph,
  selectedCanonicalId,
  onSelectCanonical,
  onHoverReadout,
}: PdiFunnelBridgeProps) {
  const [filter, setFilter] = useState<FunnelFilter>('all');
  const [hoveredCid, setHoveredCid] = useState<string | null>(null);
  const [hoveredRawId, setHoveredRawId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const mergedGroups = graph.canonicalNodes.filter((c) => c.isMerged);
    const atomicGroups = graph.canonicalNodes.filter((c) => !c.isMerged);
    const mergedRaw = mergedGroups.reduce((acc, c) => acc + c.rawNodes.length, 0);
    return {
      totalRaw: graph.rawNodes.length,
      totalCan: graph.canonicalNodes.length,
      mergedRaw,
      mergedCan: mergedGroups.length,
      atomicCan: atomicGroups.length,
    };
  }, [graph]);

  const visibleGroups = useMemo<PdiStatsCanonicalNode[]>(() => {
    if (filter === 'merged') return graph.canonicalNodes.filter((c) => c.isMerged);
    if (filter === 'atomic') return graph.canonicalNodes.filter((c) => !c.isMerged);
    return graph.canonicalNodes;
  }, [graph.canonicalNodes, filter]);

  const funnelLayout = useMemo(() => {
    const svgW = 1260;
    const svgH = 232;
    const padX = 48;
    const grpGap = filter === 'all' ? 9.5 : 14;
    const innerGap = 2.6;
    const yTop = 46;
    const topH = 14;
    const yBot = 168;
    const botH = 18;

    const nGroups = visibleGroups.length;
    const totalInnerGaps = visibleGroups.reduce(
      (acc, g) => acc + Math.max(0, g.rawNodes.length - 1) * innerGap,
      0
    );
    const totalGroupGaps = Math.max(0, nGroups - 1) * grpGap + (filter === 'all' ? 14 : 0);
    const availW = Math.max(200, svgW - padX * 2 - totalInnerGaps - totalGroupGaps);

    const rawWeight = (scopedCount: number, fullCount: number): number => {
      const basis = scopedCount > 0 ? scopedCount : Math.max(1, fullCount) * 0.35;
      return 0.72 + Math.sqrt(basis) * 0.28;
    };

    const totalWeight = Math.max(
      0.001,
      visibleGroups.reduce(
        (acc, g) =>
          acc +
          g.rawNodes.reduce((s, r) => s + rawWeight(r.scopedCount, r.fullCount), 0),
        0
      )
    );

    let curX = padX;
    let dividerX: number | null = null;

    const groups: Array<{
      node: PdiStatsCanonicalNode;
      grpIndex: number;
      grpStartX: number;
      grpW: number;
      botX: number;
      botW: number;
      centerX: number;
      ribbons: Array<{
        slot: {
          raw: PdiStatsRawNode;
          x: number;
          w: number;
          midX: number;
          weight: number;
        };
        dPath: string;
        pulseD: string;
      }>;
    }> = [];

    for (let gi = 0; gi < visibleGroups.length; gi += 1) {
      const g = visibleGroups[gi];
      if (
        filter === 'all' &&
        gi > 0 &&
        !g.isMerged &&
        visibleGroups[gi - 1].isMerged
      ) {
        dividerX = curX + 2;
        curX += 14;
      }

      const grpStartX = curX;
      const rawSlots: Array<{
        raw: PdiStatsRawNode;
        x: number;
        w: number;
        midX: number;
        weight: number;
      }> = [];

      for (let si = 0; si < g.rawNodes.length; si += 1) {
        const r = g.rawNodes[si];
        const weight = rawWeight(r.scopedCount, r.fullCount);
        const w = (weight / totalWeight) * availW;
        rawSlots.push({
          raw: r,
          x: curX,
          w,
          midX: curX + w * 0.5,
          weight,
        });
        curX += w + (si < g.rawNodes.length - 1 ? innerGap : 0);
      }

      const grpEndX = curX;
      const grpW = Math.max(8, grpEndX - grpStartX);

      const taper = g.isMerged ? Math.min(grpW * 0.14, 15) : 0;
      const botX = grpStartX + taper;
      const botW = Math.max(8, grpW - taper * 2);
      const grpWeight = Math.max(
        0.001,
        rawSlots.reduce((acc, s) => acc + s.weight, 0)
      );

      let bCursor = botX;
      const ribbons: Array<{
        slot: (typeof rawSlots)[number];
        dPath: string;
        pulseD: string;
      }> = [];

      for (const slot of rawSlots) {
        const bw = (slot.weight / grpWeight) * botW;
        const x1t = slot.x;
        const x2t = slot.x + slot.w;
        const x1b = bCursor;
        const x2b = bCursor + bw;
        const y1 = yTop + topH;
        const y2 = yBot;
        const midY = (y1 + y2) * 0.5;
        const dPath = [
          `M ${x1t.toFixed(1)},${y1}`,
          `C ${x1t.toFixed(1)},${midY} ${x1b.toFixed(1)},${midY} ${x1b.toFixed(1)},${y2}`,
          `L ${x2b.toFixed(1)},${y2}`,
          `C ${x2b.toFixed(1)},${midY} ${x2t.toFixed(1)},${midY} ${x2t.toFixed(1)},${y1}`,
          'Z',
        ].join(' ');
        const cxt = (x1t + x2t) * 0.5;
        const cxb = (x1b + x2b) * 0.5;
        const pulseD = `M ${cxt.toFixed(1)},${y1} C ${cxt.toFixed(1)},${midY} ${cxb.toFixed(1)},${midY} ${cxb.toFixed(1)},${y2}`;
        bCursor += bw;
        ribbons.push({
          slot,
          dPath,
          pulseD,
        });
      }

      curX += grpGap;

      groups.push({
        node: g,
        grpIndex: gi,
        grpStartX,
        grpW,
        botX,
        botW,
        centerX: botX + botW * 0.5,
        ribbons,
      });
    }

    return {
      svgW,
      svgH,
      padX,
      yTop,
      topH,
      yBot,
      botH,
      dividerX,
      groups,
    };
  }, [visibleGroups, filter]);

  const focusCid = hoveredCid ?? selectedCanonicalId;
  const visibleRawChips = useMemo(
    () => visibleGroups.flatMap((g) => g.rawNodes),
    [visibleGroups]
  );

  // Greedy two-row X-interval label allocator (y=203 and y=219) so bottom labels never collide
  const bottomLabelPlacements = useMemo(() => {
    const placements = new Map<string, { x: number; y: number; text: string }>();
    const rowY = [203, 219] as const;
    const occupied: Array<Array<[number, number]>> = [[], []];

    const fitsRow = (r: number, left: number, right: number): boolean =>
      occupied[r].every(([a, b]) => right < a || left > b);

    const ordered = [...funnelLayout.groups].sort((a, b) => {
      const aPri =
        a.node.canonicalId === selectedCanonicalId
          ? 2
          : a.node.canonicalId === focusCid
            ? 1
            : 0;
      const bPri =
        b.node.canonicalId === selectedCanonicalId
          ? 2
          : b.node.canonicalId === focusCid
            ? 1
            : 0;
      if (aPri !== bPri) return bPri - aPri;
      return a.grpIndex - b.grpIndex;
    });

    for (const grp of ordered) {
      const cid = grp.node.canonicalId;
      const isPriority = cid === selectedCanonicalId || cid === focusCid;
      const text = !isPriority && cid.length > 13 ? `${cid.slice(0, 12)}…` : cid;
      const charW = isPriority ? 6.2 : 5.4;
      const halfW = (text.length * charW) * 0.5 + 7;
      const clampedX = Math.max(
        halfW + 8,
        Math.min(funnelLayout.svgW - halfW - 8, grp.centerX)
      );
      const left = clampedX - halfW;
      const right = clampedX + halfW;

      const preferredRow = grp.node.isMerged ? 0 : grp.grpIndex % 2;
      const altRow = 1 - preferredRow;

      if (fitsRow(preferredRow, left, right)) {
        occupied[preferredRow].push([left, right]);
        placements.set(cid, { x: clampedX, y: rowY[preferredRow], text });
      } else if (fitsRow(altRow, left, right)) {
        occupied[altRow].push([left, right]);
        placements.set(cid, { x: clampedX, y: rowY[altRow], text });
      } else if (isPriority) {
        occupied[0].push([left, right]);
        placements.set(cid, { x: clampedX, y: rowY[0], text });
      }
    }

    return placements;
  }, [funnelLayout.groups, funnelLayout.svgW, selectedCanonicalId, focusCid]);

  return (
    <div
      className="pdi-funnel-wrap"
      onMouseLeave={() => {
        setHoveredCid(null);
        setHoveredRawId(null);
        onHoverReadout?.(null);
      }}
    >
      {/* Funnel Sub-Filter Strip */}
      <div className="pdi-funnel-subbar">
        <div className="filter-strip" role="group" aria-label="Funnel cluster filter">
          <button
            type="button"
            className={`filter-tab ${filter === 'all' ? 'is-on' : ''}`}
            onClick={() => setFilter('all')}
          >
            ALL ({counts.totalRaw}→{counts.totalCan})
          </button>
          <button
            type="button"
            className={`filter-tab ${filter === 'merged' ? 'is-on' : ''}`}
            onClick={() => setFilter('merged')}
          >
            MERGED FUNNELS ({counts.mergedRaw}→{counts.mergedCan})
          </button>
          <button
            type="button"
            className={`filter-tab ${filter === 'atomic' ? 'is-on' : ''}`}
            onClick={() => setFilter('atomic')}
          >
            1:1 ATOMIC ({counts.atomicCan})
          </button>
        </div>

        <span className="mono-label soft">
          ZERO-CROSSING CLUSTERED BEZIER FUNNELS · WAIST MERGE RATIOS
        </span>
      </div>

      {/* Responsive Non-Clipping Clustered Bezier Funnel SVG */}
      <div className="pdi-funnel-svg-frame">
        <svg
          className="pdi-funnel-svg"
          viewBox={`0 0 ${funnelLayout.svgW} ${funnelLayout.svgH}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={`Clustered vertical Bezier funnel diagram showing ${counts.mergedRaw} raw skills merging into ${counts.mergedCan} canonical skills alongside ${counts.atomicCan} atomic 1:1 primitives`}
        >
          {/* Top Structural Divider & Headers */}
          {funnelLayout.dividerX !== null ? (
            <>
              <line
                x1={funnelLayout.dividerX}
                y1={8}
                x2={funnelLayout.dividerX}
                y2={funnelLayout.svgH - 10}
                stroke="var(--hairline)"
                strokeDasharray="4 4"
                strokeWidth="1.2"
              />
              <text
                x={funnelLayout.dividerX - 10}
                y={16}
                textAnchor="end"
                fill="var(--accent)"
                fontFamily="var(--font-mono)"
                fontSize="var(--text-2xs)"
                fontWeight="var(--weight-display)"
                letterSpacing="var(--tracking-label)"
              >
                ← {counts.mergedCan} MERGED FUNNELS ({counts.mergedRaw} RAW → {counts.mergedCan})
              </text>
              <text
                x={funnelLayout.dividerX + 10}
                y={16}
                textAnchor="start"
                fill="var(--ink-soft)"
                fontFamily="var(--font-mono)"
                fontSize="var(--text-2xs)"
                fontWeight="var(--weight-semibold)"
                letterSpacing="var(--tracking-label)"
              >
                {counts.atomicCan} ATOMIC 1:1 PRIMITIVES →
              </text>
            </>
          ) : (
            <text
              x={funnelLayout.padX}
              y={16}
              fill="var(--ink-soft)"
              fontFamily="var(--font-mono)"
              fontSize="var(--text-2xs)"
              fontWeight="var(--weight-display)"
              letterSpacing="var(--tracking-label)"
            >
              TOP: {visibleRawChips.length} RAW STREAMING SLOTS ↓ BOTTOM: {visibleGroups.length}{' '}
              CANONICAL DISTILLED SKILLS
            </text>
          )}

          {/* Clustered Funnel Groups */}
          {funnelLayout.groups.map((grp) => {
            const cid = grp.node.canonicalId;
            const col = getSkillColorVar(cid);
            const isSelected = cid === selectedCanonicalId;
            const isFocused = cid === focusCid;
            const clampedHeaderX = Math.max(
              110,
              Math.min(funnelLayout.svgW - 110, grp.grpStartX + grp.grpW * 0.5)
            );
            const labelPlacement = bottomLabelPlacements.get(cid) ?? null;

            return (
              <g key={`funnel-${cid}`}>
                {/* Active Group Top Lineage Callout (Clamped, Non-Clipping) */}
                {isFocused && (
                  <text
                    x={clampedHeaderX}
                    y={36}
                    textAnchor="middle"
                    fill={col}
                    fontFamily="var(--font-mono)"
                    fontSize="var(--text-2xs)"
                    fontWeight="var(--weight-display)"
                  >
                    {hoveredRawId && grp.node.rawNodes.some((r) => r.id === hoveredRawId)
                      ? `${hoveredRawId} → ${cid}`
                      : grp.node.isMerged
                        ? `${grp.node.mergeCount} RAW SOURCES → ${cid}`
                        : `1:1 ATOMIC: ${cid}`}
                  </text>
                )}

                {/* Vertical Bezier Ribbons + Top Raw Slot Bars */}
                {grp.ribbons.map(({ slot, dPath, pulseD }) => {
                  const isRawExact = hoveredRawId === slot.raw.id;
                  const isEmpty = slot.raw.scopedCount === 0;
                  const fillOp = isRawExact
                    ? 0.78
                    : isFocused
                      ? 0.56
                      : isEmpty
                        ? 0.05
                        : grp.node.isMerged
                          ? 0.2
                          : 0.11;

                  return (
                    <g key={`slot-${slot.raw.id}`}>
                      <path
                        className="pdi-sankey-ribbon"
                        d={dPath}
                        fill={col}
                        fillOpacity={fillOp}
                        stroke={col}
                        strokeOpacity={isFocused ? 0.94 : 0.26}
                        strokeWidth={isFocused ? 1.15 : 0.55}
                        onMouseEnter={() => {
                          setHoveredCid(cid);
                          setHoveredRawId(slot.raw.id);
                          onHoverReadout?.(
                            `${slot.raw.id} (×${slot.raw.scopedCount}) ──▶ ${cid} (×${grp.node.scopedDemos})`
                          );
                        }}
                        onClick={() => onSelectCanonical(cid)}
                      />

                      {isFocused && slot.raw.scopedCount > 0 && (
                        <path
                          className="pdi-sankey-flow-line"
                          d={pulseD}
                          fill="none"
                          stroke="var(--accent)"
                          strokeWidth="1.6"
                          strokeOpacity="0.92"
                        />
                      )}

                      <rect
                        className="pdi-sankey-node"
                        x={slot.x}
                        y={funnelLayout.yTop}
                        width={slot.w}
                        height={funnelLayout.topH}
                        fill={col}
                        fillOpacity={isFocused ? 0.96 : isEmpty ? 0.18 : 0.5}
                        stroke={isSelected ? 'var(--accent)' : 'var(--ground)'}
                        strokeWidth={isSelected ? 1.1 : 0.6}
                        onMouseEnter={() => {
                          setHoveredCid(cid);
                          setHoveredRawId(slot.raw.id);
                          onHoverReadout?.(
                            `RAW SLOT: ${slot.raw.id} (${slot.raw.origin.toUpperCase()} · ×${slot.raw.scopedCount}) → ${cid}`
                          );
                        }}
                        onClick={() => onSelectCanonical(cid)}
                      />
                    </g>
                  );
                })}

                {/* Bottom Canonical Bar */}
                <rect
                  className="pdi-sankey-node"
                  x={grp.botX}
                  y={funnelLayout.yBot}
                  width={grp.botW}
                  height={funnelLayout.botH}
                  fill={col}
                  fillOpacity={isFocused ? 1 : grp.node.scopedDemos === 0 ? 0.2 : 0.62}
                  stroke={isSelected ? 'var(--accent)' : 'var(--ground)'}
                  strokeWidth={isSelected ? 1.6 : 0.8}
                  onMouseEnter={() => {
                    setHoveredCid(cid);
                    setHoveredRawId(null);
                    onHoverReadout?.(
                      `DISTILLED: ${cid} (×${grp.node.scopedDemos} demos · ${grp.node.isMerged ? `${grp.node.mergeCount}→1 MERGE` : '1:1 ATOMIC'})`
                    );
                  }}
                  onClick={() => onSelectCanonical(cid)}
                />

                {/* Waist Merge Ratio Badge (6->1, 4->1, 3->1, 2->1) */}
                {grp.node.isMerged && (
                  <g
                    className="pdi-sankey-node"
                    onMouseEnter={() => {
                      setHoveredCid(cid);
                      setHoveredRawId(null);
                      onHoverReadout?.(
                        `${grp.node.mergeCount}→1 MERGE: ${grp.node.rawNodes.map((r) => r.id).join(' + ')} ══▶ ${cid}`
                      );
                    }}
                    onClick={() => onSelectCanonical(cid)}
                  >
                    <rect
                      x={grp.centerX - 16}
                      y={106}
                      width={32}
                      height={16}
                      fill="var(--ground)"
                      stroke={isSelected || isFocused ? 'var(--accent)' : col}
                      strokeWidth={isSelected ? 1.4 : 0.9}
                    />
                    <text
                      x={grp.centerX}
                      y={117.4}
                      textAnchor="middle"
                      fill={isSelected || isFocused ? 'var(--accent)' : col}
                      fontFamily="var(--font-mono)"
                      fontSize="var(--text-2xs)"
                      fontWeight="var(--weight-display)"
                    >
                      {grp.node.mergeCount}→1
                    </text>
                  </g>
                )}

                {/* Bottom Non-Clipping & Non-Overlapping Canonical Label */}
                {labelPlacement && (
                  <g
                    className="pdi-sankey-node"
                    onClick={() => onSelectCanonical(cid)}
                  >
                    <line
                      x1={grp.centerX}
                      y1={funnelLayout.yBot + funnelLayout.botH}
                      x2={labelPlacement.x}
                      y2={labelPlacement.y - 9}
                      stroke={isSelected ? 'var(--accent)' : 'var(--hairline)'}
                      strokeWidth={isSelected ? 1.1 : 0.7}
                    />
                    <text
                      x={labelPlacement.x}
                      y={labelPlacement.y}
                      textAnchor="middle"
                      fill={
                        isSelected
                          ? 'var(--accent)'
                          : isFocused
                            ? 'var(--ink)'
                            : 'var(--ink-soft)'
                      }
                      fontFamily="var(--font-mono)"
                      fontSize="var(--text-2xs)"
                      fontWeight={isSelected || isFocused ? 'var(--weight-display)' : 'var(--weight-medium)'}
                    >
                      {labelPlacement.text}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Compact 39 Raw Streaming Skills Matrix synchronized with Funnel Selection */}
      <div className="pdi-funnel-raw-grid">
        {visibleRawChips.map((raw) => {
          const isLinked = raw.canonicalId === focusCid;
          return (
            <button
              key={raw.id}
              type="button"
              className={`pdi-funnel-raw-chip ${isLinked ? 'is-linked' : 'is-dim'}`}
              style={skillColorStyle(raw.canonicalId)}
              onMouseEnter={() => {
                setHoveredCid(raw.canonicalId);
                setHoveredRawId(raw.id);
                onHoverReadout?.(
                  `RAW: ${raw.id} (${raw.origin.toUpperCase()} · ×${raw.scopedCount}) ──▶ ${raw.canonicalId}`
                );
              }}
              onClick={() => onSelectCanonical(raw.canonicalId)}
            >
              <div className="pdi-funnel-raw-top">
                <span className="pdi-funnel-raw-name">{raw.id}</span>
                <span className="mono-label soft">×{raw.scopedCount}</span>
              </div>
              <div className="pdi-funnel-raw-meta">
                <span>{raw.origin.toUpperCase()}</span>
                <span className="pdi-funnel-raw-target">
                  {raw.isMerged ? `→ ${raw.canonicalId}` : '＝ 1:1'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
