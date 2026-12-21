"""Cross-demonstration skill distillation inspired by Agentic WAM.

Consolidates fragmented candidate skills from streaming extraction into canonical skills,
then distills shared invariants, physical constraints, recurring affordances/contacts,
strategy variants, and verification cues across demonstrations.
"""
from collections import defaultdict
import json
import sys
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator

from .io import read_json, sha256, write_json
from .pipeline import load_episodes
from .schema import OBJECT_ROLES, Record
from .semantic import Gemini, checkpoint
from .skills import Library, digest


CONSOLIDATE_PROMPT = """Consolidate a streaming candidate skill library into a clean canonical skill taxonomy.

You are given candidate skills discovered sequentially across multiple egocentric manipulation
videos, along with their descriptions and demonstration counts. Streaming extraction often splits
the same underlying physical transformation into near-duplicate or overly composite skills.

Group candidate skills that share the same core physical transformation into one canonical skill,
while keeping genuinely distinct physical mechanisms separate (for example, sliding along a track
vs. rotating a threaded closure vs. pouring a substance). Every input candidate skill id must
appear in source_skill_ids of exactly one canonical skill, with no omissions or duplicates.
Choose clear snake_case canonical ids and concise, object-agnostic descriptions.
"""

DISTILL_PROMPT = """Distill generalizable physical manipulation knowledge for one canonical skill from
multiple grounded human demonstrations.

You are given a canonical skill definition and its supporting demonstrations collected across
different objects and scenes. Each demonstration provides a demo_ref ("<episode_id>/<segment_id>"),
task context, typed bindings, observed pre-state/action/post-state descriptions, and extracted
contact, affordance, constraint, and relation claims.

Synthesize cross-demonstration knowledge that generalizes beyond any single object or scene.
First, identify the invariants: preconditions, core manipulation mechanics, and observable
post-state completion criteria that hold consistently across demonstrations. Next, extract the
physical constraints governing successful execution, including geometric alignment, kinematic
paths, clearance, support, and stability. Then summarize recurring functional affordances and
grasp or contact patterns across objects. Where object geometry, weight, grip, or scene layout
leads to distinct execution strategies, document each strategy variant with when it is used and
how it works. Finally, capture observable post-state verification cues or failure indicators
grounded in the demonstrations.

Every claim and strategy variant must cite one or more demo_ref values from the provided input.
Mark statements directly evidenced by observed descriptions as observed, and broader physical
generalizations as inferred. Do not fabricate unobserved forces, metric measurements, or robot
control code. Keep every item concise and grounded strictly in the provided demonstrations.
"""


class CanonicalGroup(Record):
    canonical_id: str = Field(pattern=r"^[a-z][a-z0-9_]*$")
    description: str = Field(min_length=1)
    source_skill_ids: list[str] = Field(min_length=1)
    rationale: str = Field(min_length=1)


class ConsolidationPlan(Record):
    groups: list[CanonicalGroup] = Field(min_length=1)

    @model_validator(mode="after")
    def unique_ids(self):
        cids = [g.canonical_id for g in self.groups]
        if len(set(cids)) != len(cids):
            raise ValueError("Duplicate canonical_id in consolidation plan")
        seen = [sid for g in self.groups for sid in g.source_skill_ids]
        if len(set(seen)) != len(seen):
            raise ValueError("Candidate skill id assigned to multiple canonical groups")
        return self


class DistilledClaim(Record):
    text: str = Field(min_length=1)
    epistemic: Literal["observed", "inferred"]
    demo_refs: list[str] = Field(min_length=1)


class StrategyVariant(Record):
    name: str = Field(pattern=r"^[a-z][a-z0-9_]*$")
    when_used: str = Field(min_length=1)
    mechanism: str = Field(min_length=1)
    demo_refs: list[str] = Field(min_length=1)


class DistilledSkillBody(Record):
    summary: str = Field(min_length=1)
    invariants: list[DistilledClaim] = Field(min_length=1)
    physical_constraints: list[DistilledClaim]
    affordances_and_contacts: list[DistilledClaim]
    strategy_variants: list[StrategyVariant]
    verification_cues: list[DistilledClaim]


class DistilledSkill(DistilledSkillBody):
    canonical_id: str
    source_skill_ids: list[str]
    description: str
    demonstration_count: int
    sampled_demonstration_count: int
    episode_count: int
    episode_ids: list[str]
    reviewed: bool = False


def collect_demonstrations(episode_paths: list[Path]) -> dict[str, list[dict]]:
    by_skill: dict[str, list[dict]] = defaultdict(list)
    seen_eps = set()
    for ep_path in episode_paths:
        for ep in load_episodes(ep_path):
            if ep.episode_id in seen_eps:
                raise ValueError(f"Duplicate episode_id across inputs: {ep.episode_id}")
            seen_eps.add(ep.episode_id)
            if not ep.annotation:
                continue
            obj_map = {o.id: o.label for o in ep.annotation.objects}
            exp_map = {x.segment_id: x for x in ep.annotation.experiences}
            for seg in ep.annotation.segments:
                exp = exp_map[seg.id]
                by_skill[seg.skill_id].append({
                    "demo_ref": f"{ep.episode_id}/{seg.id}",
                    "episode_id": ep.episode_id,
                    "source_skill_id": seg.skill_id,
                    "task": seg.task,
                    "bindings": [
                        {"role": b.role, "value": obj_map[b.value] if b.role in OBJECT_ROLES else b.value}
                        for b in seg.bindings
                    ],
                    "pre_state": exp.pre_state.text,
                    "action": exp.action.text,
                    "post_state": exp.post_state.text,
                    "properties": [
                        {
                            "kind": p.kind,
                            "objects": [obj_map[oid] for oid in p.object_ids],
                            "epistemic": p.claim.epistemic,
                            "text": p.claim.text,
                        }
                        for p in seg.properties
                    ],
                })
    return by_skill


def sample_demos_evenly(demos: list[dict], max_demos: int) -> list[dict]:
    if len(demos) <= max_demos:
        return demos
    # Round-robin across episodes for maximum cross-demonstration diversity.
    by_ep: dict[str, list[dict]] = defaultdict(list)
    for d in demos:
        by_ep[d["episode_id"]].append(d)
    buckets = [by_ep[eid] for eid in sorted(by_ep)]
    selected = []
    idx = 0
    while len(selected) < max_demos:
        added = False
        for b in buckets:
            if idx < len(b) and len(selected) < max_demos:
                selected.append(b[idx])
                added = True
        if not added:
            break
        idx += 1
    return selected


def validate_consolidation(plan: ConsolidationPlan, expected_skill_ids: set[str]) -> None:
    covered = {sid for g in plan.groups for sid in g.source_skill_ids}
    if covered != expected_skill_ids:
        missing = sorted(expected_skill_ids - covered)
        extra = sorted(covered - expected_skill_ids)
        raise ValueError(f"Consolidation mismatch: missing={missing}, extra={extra}")


def validate_distillation(body: DistilledSkillBody, valid_refs: set[str], canonical_id: str) -> None:
    for group_name, items in [
        ("invariants", body.invariants),
        ("physical_constraints", body.physical_constraints),
        ("affordances_and_contacts", body.affordances_and_contacts),
        ("strategy_variants", body.strategy_variants),
        ("verification_cues", body.verification_cues),
    ]:
        for item in items:
            bad = [ref for ref in item.demo_refs if ref not in valid_refs]
            if bad:
                raise ValueError(f"{canonical_id}.{group_name} cited unknown demo_refs: {bad}")


def render_markdown(skills: list[DistilledSkill], consolidation: ConsolidationPlan) -> str:
    lines = [
        "# Cross-Demonstration Distilled Skill Library",
        "",
        f"- **Canonical skills**: {len(skills)} (consolidated from {sum(len(g.source_skill_ids) for g in consolidation.groups)} candidate skills)",
        f"- **Total demonstrations**: {sum(s.demonstration_count for s in skills)}",
        "- **Status**: `reviewed: false` (unreviewed candidate distillation; not robot-verified)",
        "",
    ]
    for s in sorted(skills, key=lambda x: (-x.demonstration_count, x.canonical_id)):
        merged_from = ", ".join(f"`{x}`" for x in s.source_skill_ids)
        lines.extend([
            f"## `{s.canonical_id}` ({s.demonstration_count} demos across {s.episode_count} episodes)",
            "",
            f"- **Consolidated from**: {merged_from}",
            f"- **Summary**: {s.summary}",
            "",
            "### Invariants",
        ])
        for c in s.invariants:
            lines.append(f"- [{c.epistemic}] {c.text} (`{', '.join(c.demo_refs[:4])}`)")
        if s.physical_constraints:
            lines.append("\n### Physical Constraints")
            for c in s.physical_constraints:
                lines.append(f"- [{c.epistemic}] {c.text} (`{', '.join(c.demo_refs[:4])}`)")
        if s.affordances_and_contacts:
            lines.append("\n### Affordances & Contact Patterns")
            for c in s.affordances_and_contacts:
                lines.append(f"- [{c.epistemic}] {c.text} (`{', '.join(c.demo_refs[:4])}`)")
        if s.strategy_variants:
            lines.append("\n### Strategy Variants")
            for v in s.strategy_variants:
                lines.append(f"- **`{v.name}`** (*when*: {v.when_used}): {v.mechanism} (`{', '.join(v.demo_refs[:4])}`)")
        if s.verification_cues:
            lines.append("\n### Verification Cues")
            for c in s.verification_cues:
                lines.append(f"- [{c.epistemic}] {c.text} (`{', '.join(c.demo_refs[:4])}`)")
        lines.append("")
    return "\n".join(lines)


def distill(
    episode_paths: list[Path],
    library_path: Path,
    model: str,
    root: Path,
    output: Path,
    execute: bool = False,
    resume: bool = False,
    max_calls: int = 40,
    max_demos_per_skill: int = 30,
    thinking_level: str = "MEDIUM",
    api=None,
) -> dict:
    if max_calls < 1 or max_demos_per_skill < 1:
        raise ValueError("max_calls and max_demos_per_skill must be positive")
    if output.exists() and not resume:
        raise FileExistsError(output)
    lib = Library.model_validate(read_json(library_path))
    by_skill = collect_demonstrations(episode_paths)
    known_ids = {s.id for s in lib.skills}
    unknown = sorted(set(by_skill) - known_ids)
    if unknown:
        raise ValueError(f"Episode demonstrations reference unknown skills absent from library: {unknown}")
    active_skills = [s for s in lib.skills if by_skill.get(s.id)]
    if not active_skills:
        raise ValueError("No candidate skills have supporting demonstrations in provided episodes")

    src_dir = Path(__file__).resolve().parent
    code_hash = digest([(src_dir / name).read_text() for name in ("distill.py", "semantic.py", "skills.py", "schema.py")])
    run_meta = {
        "model": model,
        "execute": execute,
        "thinking_level": thinking_level,
        "episodes": [{"path": str(p), "sha256": sha256(p)} for p in episode_paths],
        "library": str(library_path),
        "library_hash": digest(lib.model_dump()),
        "code_hash": code_hash,
        "max_demos_per_skill": max_demos_per_skill,
    }
    meta_path = output / "run.json"
    if resume:
        if not meta_path.exists() or read_json(meta_path) != run_meta:
            raise ValueError("Resume inputs/code/model differ from saved distillation run")
    else:
        write_json(meta_path, run_meta)

    candidate_payload = {
        "candidate_skills": [
            {
                "id": s.id,
                "origin": s.origin,
                "demonstration_count": len(by_skill[s.id]),
                "description": s.description,
                "precondition": s.precondition,
                "effect": s.effect,
            }
            for s in sorted(active_skills, key=lambda x: (-len(by_skill[x.id]), x.id))
        ]
    }
    if not execute:
        plan_info = {
            "status": "dry_run",
            "candidate_skills": len(active_skills),
            "total_demonstrations": sum(len(by_skill[s.id]) for s in active_skills),
            "estimated_max_calls": 1 + len(active_skills),
            "output": str(output),
        }
        checkpoint(output / "plan.json", plan_info)
        return plan_info

    own_api = api is None
    api = Gemini(model, root, max_calls, thinking_level=thinking_level) if own_api else api
    try:
        plan = api.ask(CONSOLIDATE_PROMPT, candidate_payload, [], ConsolidationPlan, output / "consolidate", resume)
        validate_consolidation(plan, {s.id for s in active_skills})
        checkpoint(output / "consolidation.json", plan.model_dump())
        print(
            json.dumps({
                "stage": "consolidate",
                "candidate_skills": len(active_skills),
                "canonical_skills": len(plan.groups),
            }),
            file=sys.stderr,
            flush=True,
        )

        distilled: list[DistilledSkill] = []
        for idx, group in enumerate(plan.groups, 1):
            all_demos = [d for sid in group.source_skill_ids for d in by_skill[sid]]
            sampled = sample_demos_evenly(all_demos, max_demos_per_skill)
            valid_refs = {d["demo_ref"] for d in sampled}
            ep_ids = sorted({d["episode_id"] for d in all_demos})
            payload = {
                "canonical_skill": group.model_dump(),
                "total_demonstrations": len(all_demos),
                "sampled_demonstrations": sampled,
            }
            body = api.ask(
                DISTILL_PROMPT,
                payload,
                [],
                DistilledSkillBody,
                output / "skills" / group.canonical_id,
                resume,
            )
            validate_distillation(body, valid_refs, group.canonical_id)
            record = DistilledSkill(
                canonical_id=group.canonical_id,
                source_skill_ids=group.source_skill_ids,
                description=group.description,
                demonstration_count=len(all_demos),
                sampled_demonstration_count=len(sampled),
                episode_count=len(ep_ids),
                episode_ids=ep_ids,
                reviewed=False,
                **body.model_dump(),
            )
            checkpoint(output / "skills" / group.canonical_id / "distilled.json", record.model_dump())
            distilled.append(record)
            print(
                json.dumps({
                    "stage": "distill",
                    "skill": idx,
                    "of": len(plan.groups),
                    "canonical_id": group.canonical_id,
                    "demos": len(all_demos),
                    "constraints": len(body.physical_constraints),
                    "variants": len(body.strategy_variants),
                }),
                file=sys.stderr,
                flush=True,
            )

        checkpoint(output / "distilled-skills.json", {
            "version": 1,
            "reviewed": False,
            "skills": [s.model_dump() for s in distilled],
        })
        md_path = output / "distilled-skills.md"
        md_text = render_markdown(distilled, plan)
        if md_path.exists():
            if md_path.read_text(encoding="utf-8") != md_text:
                raise ValueError(f"Checkpoint differs: {md_path}")
        else:
            md_path.write_text(md_text, encoding="utf-8")
        summary = {
            "status": "unreviewed_distillation",
            "candidate_skills": len(active_skills),
            "canonical_skills": len(distilled),
            "total_demonstrations": sum(s.demonstration_count for s in distilled),
            "total_invariants": sum(len(s.invariants) for s in distilled),
            "total_physical_constraints": sum(len(s.physical_constraints) for s in distilled),
            "total_affordances_and_contacts": sum(len(s.affordances_and_contacts) for s in distilled),
            "total_strategy_variants": sum(len(s.strategy_variants) for s in distilled),
            "total_verification_cues": sum(len(s.verification_cues) for s in distilled),
            "reviewed_skills": 0,
            "output": str(output),
        }
        checkpoint(output / "summary.json", summary)
        return summary
    finally:
        if own_api:
            api.close()
