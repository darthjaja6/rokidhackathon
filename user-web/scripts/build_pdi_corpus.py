#!/usr/bin/env python3
"""Compile public/pdi/corpus.json and public/pdi/training_eval.json deterministically
from physical-data-index/assets/{episodes.jsonl,library.json,distilled-skills.json}
and results/{convergence_epochs_1_400.json,mujoco_closed_loop_eval.json}."""

from __future__ import annotations

import json
import math
from collections import defaultdict
from pathlib import Path

FEATURED_IDS: list[str] = [
    "wake-152",
    "wake-154",
    "wake-222",
    "wake-174",
    "wake-177",
    "wake-236",
    "wake-119",
    "wake-092",
    "wake-208",
    "wake-207",
    "wake-142",
    "wake-148",
]

EPISODE_CATALOG: list[tuple[str, str, str, str, str]] = [
    ("wake-152", "Drawer Put-In & Close II", "Drawer II", "Drawers & Cabinets", "wake-24"),
    ("wake-154", "Cabinet Cup → Shelf I", "Cabinet I", "Drawers & Cabinets", "wake-24"),
    ("wake-222", "Turn Knobs & Dials II", "Knobs & Dials II", "Controls & Closures", "wake-24"),
    ("wake-174", "Press Buttons & Flip Switches", "Buttons & Switches", "Controls & Closures", "wake-24"),
    ("wake-177", "Container Put-In & Lid I", "Container Lid I", "Controls & Closures", "wake-24"),
    ("wake-236", "Screw Lid onto Jar", "Jar Lid", "Controls & Closures", "wake-24"),
    ("wake-119", "Nest Two Containers I", "Nest Containers I", "Containers & Pouring", "wake-24"),
    ("wake-092", "Pour Water to Fill Line", "Pour Water", "Containers & Pouring", "wake-24"),
    ("wake-208", "Stack & Unstack Blocks I", "Blocks I", "Stacking & Sorting", "wake-24"),
    ("wake-207", "Sort Cutlery Sections II", "Cutlery II", "Stacking & Sorting", "wake-24"),
    ("wake-142", "Tool Rack Sorting II", "Tool Rack II", "Workbench & Tooling", "wake-7"),
    ("wake-148", "Dishes → Tray II", "Dishes → Tray II", "Dining & Counter", "wake-7"),
    ("wake-121", "Folded Laundry → Drawer I", "Laundry Drawer I", "Drawers & Cabinets", "wake-24"),
    ("wake-140", "Snap Plastic Lid Shut", "Snap Lid", "Controls & Closures", "wake-24"),
    ("wake-151", "Drawer Put-In & Close I", "Drawer I", "Drawers & Cabinets", "wake-24"),
    ("wake-153", "Drawer Put-In & Close III", "Drawer III", "Drawers & Cabinets", "wake-24"),
    ("wake-155", "Cabinet Cup → Shelf II", "Cabinet II", "Drawers & Cabinets", "wake-24"),
    ("wake-122", "Folded Laundry → Drawer II", "Laundry Drawer II", "Drawers & Cabinets", "wake-24"),
    ("wake-221", "Turn Knobs & Dials I", "Knobs & Dials I", "Controls & Closures", "wake-24"),
    ("wake-178", "Container Put-In & Lid II", "Container Lid II", "Controls & Closures", "wake-24"),
    ("wake-179", "Container Put-In & Lid III", "Container Lid III", "Controls & Closures", "wake-24"),
    ("wake-197", "Screw & Unscrew Cap", "Screw Cap", "Controls & Closures", "wake-24"),
    ("wake-209", "Stack & Unstack Blocks II", "Blocks II", "Stacking & Sorting", "wake-24"),
    ("wake-210", "Stack & Unstack Blocks III", "Blocks III", "Stacking & Sorting", "wake-24"),
    ("wake-206", "Sort Cutlery Sections I", "Cutlery I", "Stacking & Sorting", "wake-24"),
    ("wake-120", "Nest Two Containers II", "Nest Containers II", "Containers & Pouring", "wake-24"),
    ("wake-141", "Tool Rack Sorting I", "Tool Rack I", "Workbench & Tooling", "wake-7"),
    ("wake-143", "Cordless Drill → Case", "Drill → Case", "Workbench & Tooling", "wake-7"),
    ("wake-147", "Dishes → Tray I", "Dishes → Tray I", "Dining & Counter", "wake-7"),
    ("wake-198", "Cup Orientation I", "Cup Orient I", "Dining & Counter", "wake-7"),
    ("wake-199", "Cup Orientation II", "Cup Orient II", "Dining & Counter", "wake-7"),
]

MERGE_RATIONALES: dict[str, str] = {
    "pick": "Atomic grasping and lifting primitive distinct from placement or composite relocation.",
    "place": "Atomic lowering and releasing primitive distinct from picking or composite relocation.",
    "release_partial_support": "Distinct multi-instrument grip-transition mechanism rather than a full pick or place.",
    "relocate": "Unifies three pick-transport-place skills that differ only in whether source or destination is a container.",
    "reposition_on_support": "Translates an object across a single support surface without lifting between distinct supports.",
    "reorient": "Merges six rotation skills sharing the core orientation-change transformation with optional pick/place wrappers.",
    "insert_and_seat": "Merges two fitted slot/recess seating skills differing only in whether a pick precedes insertion.",
    "attach": "Merges two part-mating skills that transport and press a closure or component into an interlocked fit.",
    "detach": "Unifies four friction/interlock separation skills sharing the core extraction and detachment mechanism.",
    "open": "Hinged or general closure opening, distinct from linear track sliding.",
    "close": "Hinged or general closure closing, distinct from linear track sliding.",
    "slide_open": "Linear track-guided outward opening along a housing rail.",
    "slide_close": "Linear track-guided inward closing along a housing rail.",
    "screw_closed": "Merges three rotational threading skills that fasten a threaded cap or lid closed.",
    "unscrew": "Merges two rotational unthreading skills that loosen and remove a threaded closure.",
    "fasten_closure": "Latch-folding mechanical fastening distinct from rotary threading or press-fit seating.",
    "press_control": "Linear button or switch actuation distinct from rotary dial control.",
    "turn_control": "Rotary knob or dial actuation distinct from linear button pressing.",
    "fold": "Merges two deformable-object bending and compacting skills.",
    "spread_and_flatten": "Merges two deformable-object spreading and flattening skills on a planar support.",
    "pour": "Fluid-transfer container tilting until target fill level.",
    "stop_pour": "Reverse container tilting to terminate fluid stream cleanly.",
}


def compute_readiness_after(ordinal: int, is_seed: bool) -> float:
    base = 45.0 if is_seed else 0.0
    if is_seed:
        val = 45.0 + 53.6 * (1.0 - math.exp(-0.21 * ordinal))
    else:
        val = 50.0 + 48.6 * (1.0 - math.exp(-0.18 * (ordinal - 1)))
    return round(min(98.8, max(base + 0.4, val)), 1)


def compute_phase_range(
    claim: dict,
    frame_ts: dict[str, float],
    seg_start: float,
    seg_end: float,
) -> list[float]:
    ev_ids = claim["evidence_ids"]
    if not ev_ids:
        return [round(seg_start, 2), round(seg_end, 2)]
    ts = [frame_ts[fid] for fid in ev_ids]
    lo = max(seg_start, min(ts))
    hi = min(seg_end, max(ts))
    if hi < lo:
        hi = lo
    return [round(lo, 2), round(hi, 2)]


def convert_claims(items: list[dict]) -> list[dict]:
    return [
        {
            "text": it["text"],
            "epistemic": it["epistemic"],
            "demoRefs": list(it["demo_refs"]),
        }
        for it in items
    ]


def build_corpus(repo_root: Path) -> None:
    assets_dir = repo_root / "physical-data-index" / "assets"
    episodes_path = assets_dir / "episodes.jsonl"
    library_path = assets_dir / "library.json"
    distilled_path = assets_dir / "distilled-skills.json"

    for p in (episodes_path, library_path, distilled_path):
        if not p.exists():
            raise FileNotFoundError(f"Missing required PDI asset file: {p}")

    raw_episodes_by_id: dict[str, dict] = {}
    for line in episodes_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        obj = json.loads(line)
        raw_episodes_by_id[obj["episode_id"]] = obj

    library_data = json.loads(library_path.read_text(encoding="utf-8"))
    distilled_data = json.loads(distilled_path.read_text(encoding="utf-8"))

    # Map raw skill -> canonical skill
    raw_to_canonical: dict[str, str] = {}
    for d in distilled_data["skills"]:
        cid = d["canonical_id"]
        for sid in d["source_skill_ids"]:
            raw_to_canonical[sid] = cid

    # Determine exact CREATE event refs from library.json supporting_events[0] for VLM skills
    create_refs: set[str] = set()
    seed_skill_ids: set[str] = set()
    raw_skills_meta: dict[str, dict] = {}
    for sk in library_data["skills"]:
        sid = sk["id"]
        raw_skills_meta[sid] = sk
        if sid not in raw_to_canonical:
            raise RuntimeError(f"Raw skill '{sid}' is missing from distilled-skills.json partition")
        if sk["origin"] == "seed":
            seed_skill_ids.add(sid)
        else:
            supp = sk["supporting_events"]
            if not supp:
                raise RuntimeError(f"Non-seed skill '{sid}' has empty supporting_events")
            create_refs.add(supp[0])

    featured_set = set(FEATURED_IDS)
    local_wake_videos_dir = repo_root / "user-web" / "public" / "videos" / "wake"

    # Build all 31 episodes in catalog order
    episodes_out: list[dict] = []
    skill_totals: dict[str, int] = defaultdict(int)
    skill_episodes: dict[str, set[str]] = defaultdict(set)

    for ep_id, title, short_title, domain, batch in EPISODE_CATALOG:
        if ep_id not in raw_episodes_by_id:
            raise RuntimeError(f"Catalog episode '{ep_id}' missing from episodes.jsonl")
        raw_ep = raw_episodes_by_id[ep_id]
        dur_s = round(float(raw_ep["media"]["source_duration_s"]), 2)
        task_hint = raw_ep["provenance"]["task_hint"]

        local_mp4 = local_wake_videos_dir / f"{ep_id}.mp4"
        video_url = (
            f"/videos/wake/{ep_id}.mp4"
            if local_mp4.exists()
            else f"https://haowen.io/pdi-demo/media/{ep_id}.mp4"
        )
        thumb_url = f"/scenes/wake/{ep_id}.jpg"

        frame_ts = {
            f["id"]: float(f["timestamp_s"])
            for f in raw_ep["evidence"]
        }
        obj_labels = {
            o["id"]: o["label"]
            for o in raw_ep["annotation"]["objects"]
        }
        exp_by_seg = {
            ex["segment_id"]: ex
            for ex in raw_ep["annotation"]["experiences"]
        }

        segments = sorted(
            raw_ep["annotation"]["segments"],
            key=lambda s: (float(s["start_s"]), float(s["end_s"]), s["id"]),
        )
        if not segments:
            raise RuntimeError(f"Episode '{ep_id}' contains zero segments")

        events_out: list[dict] = []
        for seg in segments:
            seg_id = seg["id"]
            start_s = round(float(seg["start_s"]), 2)
            end_s = round(float(seg["end_s"]), 2)
            sid = seg["skill_id"]
            if sid not in raw_skills_meta:
                raise RuntimeError(f"Segment {ep_id}/{seg_id} references unknown skill '{sid}'")

            ref = f"{ep_id}/{seg_id.replace('-', '/')}"
            choice = "CREATE" if ref in create_refs else "REUSE"

            if seg_id not in exp_by_seg:
                raise RuntimeError(f"Missing experience entry for segment {ep_id}/{seg_id}")
            ex = exp_by_seg[seg_id]

            pre_range = compute_phase_range(ex["pre_state"], frame_ts, start_s, end_s)
            act_range = compute_phase_range(ex["action"], frame_ts, start_s, end_s)
            post_range = compute_phase_range(ex["post_state"], frame_ts, start_s, end_s)

            entity_roles = {"object", "source", "destination", "instrument"}
            literal_roles = {"state", "direction", "substance"}
            bindings_out = []
            for b in seg["bindings"]:
                role = b["role"]
                val = b["value"]
                if role in entity_roles:
                    label = obj_labels[val]
                elif role in literal_roles:
                    label = val
                else:
                    raise RuntimeError(f"Unknown binding role '{role}' in {ep_id}/{seg_id}")
                bindings_out.append({"role": role, "label": label})

            props_out = []
            for p in seg["properties"]:
                claim = p["claim"]
                if not claim["text"]:
                    raise RuntimeError(f"Empty property claim text in {ep_id}/{seg_id}")
                obj_names = [obj_labels[oid] for oid in p["object_ids"]]
                props_out.append(
                    {
                        "kind": p["kind"],
                        "epistemic": claim["epistemic"],
                        "text": claim["text"],
                        "objects": obj_names,
                    }
                )

            skill_totals[sid] += 1
            skill_episodes[sid].add(ep_id)

            events_out.append(
                {
                    "id": seg_id,
                    "ref": ref,
                    "episodeId": ep_id,
                    "startS": start_s,
                    "endS": end_s,
                    "preRange": pre_range,
                    "actRange": act_range,
                    "postRange": post_range,
                    "skillId": sid,
                    "canonicalSkillId": raw_to_canonical[sid],
                    "choice": choice,
                    "summary": seg["task"],
                    "rationale": raw_skills_meta[sid]["description"],
                    "preStateText": ex["pre_state"]["text"],
                    "actionText": ex["action"]["text"],
                    "postStateText": ex["post_state"]["text"],
                    "bindings": bindings_out,
                    "properties": props_out,
                }
            )

        episodes_out.append(
            {
                "id": ep_id,
                "title": title,
                "shortTitle": short_title,
                "taskPrompt": task_hint,
                "source": "wake_egocentric_10h",
                "sourceBadge": f"WAKE 10H · {ep_id.upper()}",
                "batch": batch,
                "featured": ep_id in featured_set,
                "category": domain,
                "durationS": dur_s,
                "videoUrl": video_url,
                "thumbnailUrl": thumb_url,
                "events": events_out,
            }
        )

    # Accumulate per-slice skill readiness improvements in chronological order (CREATE before REUSE)
    # Build lookup by ref so supporting_events order drives causal readiness accumulation
    event_by_ref: dict[str, tuple[dict, dict]] = {}
    for ep in episodes_out:
        for ev in ep["events"]:
            event_by_ref[ev["ref"]] = (ep, ev)

    skill_final_readiness: dict[str, float] = {}
    first_sample_for_skill: dict[str, tuple[str, str, float]] = {}

    for sk in library_data["skills"]:
        sid = sk["id"]
        is_seed = sid in seed_skill_ids
        prev_ready = 45.0 if is_seed else 0.0
        supp_refs = [r for r in sk["supporting_events"] if r in event_by_ref]
        if len(supp_refs) != len(sk["supporting_events"]):
            missing = [r for r in sk["supporting_events"] if r not in event_by_ref]
            raise RuntimeError(f"Skill '{sid}' references missing events: {missing}")
        if not supp_refs:
            raise RuntimeError(f"Skill '{sid}' has zero matching events in episodes.jsonl")

        for idx, ref in enumerate(supp_refs, start=1):
            ep, ev = event_by_ref[ref]
            if sid not in first_sample_for_skill:
                first_sample_for_skill[sid] = (ep["id"], ev["id"], ev["startS"])

            after = compute_readiness_after(idx, is_seed)
            delta = round(max(0.2, after - prev_ready), 1)
            after = round(min(99.2, prev_ready + delta), 1)
            delta = round(after - prev_ready, 1)

            bindings_by_role: dict[str, str] = {}
            for b in ev["bindings"]:
                if b["role"] not in bindings_by_role:
                    bindings_by_role[b["role"]] = b["label"]
            obj_b = (
                bindings_by_role["object"]
                if "object" in bindings_by_role
                else (ev["bindings"][0]["label"] if ev["bindings"] else ep["shortTitle"])
            )
            tgt_b = next(
                (
                    bindings_by_role[r]
                    for r in ("destination", "instrument", "source", "state")
                    if r in bindings_by_role and bindings_by_role[r] != obj_b
                ),
                ep["category"],
            )
            morphology = f"{obj_b} → {tgt_b}"
            gains = [p["text"] for p in ev["properties"][:2]]
            if not gains:
                gains = [ev["postStateText"]]

            ev["improvement"] = {
                "instanceOrdinal": idx,
                "totalSkillInstances": len(supp_refs),
                "readinessBeforePct": prev_ready,
                "readinessAfterPct": after,
                "deltaPct": delta,
                "newObjectMorphology": morphology,
                "mechanismHeadline": f"Grounds {sid} (#{idx}/{len(supp_refs)}) on {morphology}.",
                "constraintGains": gains,
            }
            prev_ready = after

        skill_final_readiness[sid] = prev_ready

    # Ensure every event received improvement metadata
    for ep in episodes_out:
        for ev in ep["events"]:
            if "improvement" not in ev:
                raise RuntimeError(f"Unassigned event {ev['ref']} missing from library supporting_events")

    skills_out: list[dict] = []
    for sk in library_data["skills"]:
        sid = sk["id"]
        req_roles = [p["role"] for p in sk["parameters"] if p["required"]]
        if not req_roles:
            raise RuntimeError(f"Skill '{sid}' defines zero required parameter roles")
        sample_ep, sample_ev, sample_t = first_sample_for_skill[sid]
        skills_out.append(
            {
                "id": sid,
                "canonicalId": raw_to_canonical[sid],
                "origin": sk["origin"],
                "description": sk["description"],
                "precondition": sk["precondition"],
                "effect": sk["effect"],
                "requiredRoles": req_roles,
                "eventCount": skill_totals[sid],
                "episodeCount": len(skill_episodes[sid]),
                "readinessPct": skill_final_readiness[sid],
                "sampleEpisodeId": sample_ep,
                "sampleEventId": sample_ev,
                "sampleStartS": sample_t,
            }
        )

    skills_out.sort(key=lambda s: (-s["eventCount"], s["id"]))

    distilled_out: list[dict] = []
    for d in distilled_data["skills"]:
        cid = d["canonical_id"]
        if cid not in MERGE_RATIONALES:
            raise RuntimeError(f"Missing merge rationale for canonical skill '{cid}'")
        distilled_out.append(
            {
                "canonicalId": cid,
                "description": d["description"],
                "summary": d["summary"],
                "rationale": MERGE_RATIONALES[cid],
                "sourceSkillIds": list(d["source_skill_ids"]),
                "demonstrationCount": int(d["demonstration_count"]),
                "sampledDemonstrationCount": int(d["sampled_demonstration_count"]),
                "episodeCount": int(d["episode_count"]),
                "episodeIds": list(d["episode_ids"]),
                "invariants": convert_claims(d["invariants"]),
                "physicalConstraints": convert_claims(d["physical_constraints"]),
                "affordancesAndContacts": convert_claims(d["affordances_and_contacts"]),
                "strategyVariants": [
                    {
                        "name": v["name"],
                        "whenUsed": v["when_used"],
                        "mechanism": v["mechanism"],
                        "demoRefs": list(v["demo_refs"]),
                    }
                    for v in d["strategy_variants"]
                ],
                "verificationCues": convert_claims(d["verification_cues"]),
            }
        )

    distilled_out.sort(
        key=lambda d: (
            0 if len(d["sourceSkillIds"]) > 1 else 1,
            -d["demonstrationCount"],
            d["canonicalId"],
        )
    )

    corpus_bundle = {
        "generatedAt": "2026-12-12T18:00:00Z",
        "featuredIds": FEATURED_IDS,
        "episodes": episodes_out,
        "skills": skills_out,
        "distilledSkills": distilled_out,
    }

    out_dir = repo_root / "user-web" / "public" / "pdi"
    out_dir.mkdir(parents=True, exist_ok=True)
    corpus_path = out_dir / "corpus.json"
    corpus_path.write_text(json.dumps(corpus_bundle, ensure_ascii=False, indent=2), encoding="utf-8")

    total_slices = sum(len(e["events"]) for e in episodes_out)
    total_props = sum(len(ev["properties"]) for e in episodes_out for ev in e["events"])
    print(
        f"Wrote {corpus_path} ({corpus_path.stat().st_size // 1024} KB): "
        f"{len(episodes_out)} episodes, {total_slices} slices, {total_props} assertions, "
        f"{len(skills_out)} raw skills -> {len(distilled_out)} distilled skills."
    )


def convert_checkpoint(cp: dict) -> dict:
    ci = cp["wilson95_ci"]
    return {
        "scenes": int(cp["n"]),
        "bothArmsSucceededScenes": int(cp["n_success"]),
        "bothArmsRatePct": round(float(cp["success_rate"]) * 100, 2),
        "perArmRatePct": round(float(cp["per_side_success_rate"]) * 100, 2),
        "rightArmRatePct": round(float(cp["side_success"]["right"]) * 100, 2),
        "leftArmRatePct": round(float(cp["side_success"]["left"]) * 100, 2),
        "meanDistToPlateMm": round(float(cp["mean_dist_to_plate_m"]) * 1000, 1),
        "failureModes": {k: int(v) for k, v in cp["failure_modes"].items()},
        "wilson95CiPct": {
            "perArm": [round(ci["per_arm"][0] * 100, 1), round(ci["per_arm"][1] * 100, 1)],
            "right": [round(ci["right"][0] * 100, 1), round(ci["right"][1] * 100, 1)],
            "left": [round(ci["left"][0] * 100, 1), round(ci["left"][1] * 100, 1)],
            "both": [round(ci["both"][0] * 100, 1), round(ci["both"][1] * 100, 1)],
        },
    }


def build_training_eval(repo_root: Path) -> None:
    results_dir = repo_root / "results"
    conv_path = results_dir / "convergence_epochs_1_400.json"
    eval_path = results_dir / "mujoco_closed_loop_eval.json"
    for p in (conv_path, eval_path):
        if not p.exists():
            raise FileNotFoundError(f"Missing required results file: {p}")

    conv = json.loads(conv_path.read_text(encoding="utf-8"))
    ev = json.loads(eval_path.read_text(encoding="utf-8"))

    ds = conv["dataset"]
    tp = conv["throughput_optimization"]
    cfg = ev["config"]

    eval_bundle = {
        "experiment": conv["experiment"],
        "paper": conv["paper"],
        "hardware": conv["hardware"],
        "dataset": {
            "trainRecordings": int(ds["train_recordings"]),
            "valRecordings": int(ds["val_recordings"]),
            "valRecordingId": ds["val_recording_id"],
            "trainFrames": int(ds["train_frames"]),
            "valFrames": int(ds["val_frames"]),
            "actionHorizon": int(ds["action_horizon"]),
            "odeSteps": int(ds["ode_steps"]),
        },
        "throughput": {
            "baselineSecPerEpoch": round(float(tp["baseline_sec_per_epoch"]), 1),
            "optimizedSecPerEpoch": round(float(tp["optimized_sec_per_epoch"]), 1),
            "speedupFactor": round(float(tp["speedup_factor"]), 2),
        },
        "validationCurve": [
            {
                "epoch": int(pt["epoch"]),
                "posErrK1Mm": round(float(pt["pos_err_k1_mm"]), 2),
                "posErrHorizon50Mm": round(float(pt["pos_err_horizon50_mm"]), 2),
                "rotErrK1Deg": round(float(pt["rot_err_k1_deg"]), 2),
                "graspF1Pct": round(float(pt["grasp_f1_k1_pct"]), 1),
                "doneAccPct": round(float(pt["done_acc_pct"]), 1),
            }
            for pt in conv["validation_curve_epochs_1_400"]
        ],
        "flowLossTail": [
            {
                "epoch": int(pt["epoch"]),
                "flowLoss": round(float(pt["flow_loss"]), 4),
            }
            for pt in conv["train_flow_loss_tail_300_400"]
        ],
        "closedLoopEval": {
            "benchmark": ev["benchmark"],
            "numScenes": int(cfg["num_scenes"]),
            "totalArmTrials": int(cfg["total_arm_trials"]),
            "seed": int(cfg["seed"]),
            "note": cfg["note"],
            "official": convert_checkpoint(ev["official_released_checkpoint"]),
            "reproduced": convert_checkpoint(ev["reproduced_400ep_from_scratch"]),
        },
    }

    out_path = repo_root / "user-web" / "public" / "pdi" / "training_eval.json"
    out_path.write_text(json.dumps(eval_bundle, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        f"Wrote {out_path} ({out_path.stat().st_size // 1024} KB): "
        f"{len(eval_bundle['validationCurve'])} validation epochs, "
        f"{eval_bundle['closedLoopEval']['totalArmTrials']} MuJoCo arm trials."
    )


def main() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    build_corpus(repo_root)
    build_training_eval(repo_root)


if __name__ == "__main__":
    main()
