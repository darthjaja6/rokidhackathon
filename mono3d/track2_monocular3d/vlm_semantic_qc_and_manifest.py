#!/usr/bin/env python3
"""
Dual-Gate Kinematic & VLM Semantic Quality Control -> Being-H0.5 LeRobot v3 Manifest Builder.

Screens reconstructed blind-monocular 3D trajectories through two complementary gates prior to
LeRobot v3 export:
  1. 3D Kinematic & Active-Embodiment Gate: verifies finite world-space trajectories, absence of
     unphysical frame-to-frame wrist teleports within valid segments, >= 24 valid 16-step future
     action chunks, and >= 6-8 cm active 3D wrist travel to assign 'bimanual', 'right', or 'left'.
  2. VLM Semantic Quality Control (InternVL3_5-2B on 8 uniformly sampled frames): filters out
     failed or noisy demonstrations (mid-task stalling/hesitation, missed grasps or drops, or
     heavy occlusion of core hand-object interactions) and grounds concise single-sentence
     compound multi-hop instructions and descriptions for raw tabletop clips.
"""

import argparse
from collections import defaultdict
import json
from pathlib import Path
import re

import cv2
import numpy as np
import torch
from transformers import AutoModel, AutoTokenizer


IMAGENET_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32).reshape(1, 3, 1, 1)
IMAGENET_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32).reshape(1, 3, 1, 1)


def compute_valid_horizon(valid_mask: np.ndarray) -> np.ndarray:
    T = len(valid_mask)
    horizon = np.full(T, -1, dtype=np.int64)
    for t in range(T - 1, -1, -1):
        if valid_mask[t]:
            if t == T - 1 or not valid_mask[t + 1]:
                horizon[t] = 0
            else:
                horizon[t] = horizon[t + 1] + 1
    return horizon


def active_wrist_span_and_max_step(trans_w: np.ndarray, valid_mask: np.ndarray) -> tuple[float, float]:
    idx = np.where(valid_mask)[0]
    if len(idx) < 8:
        return 0.0, 0.0
    pts = trans_w[idx]
    span = float(np.linalg.norm(pts.max(axis=0) - pts.min(axis=0)))
    adj = valid_mask[:-1] & valid_mask[1:]
    if not adj.any():
        return span, 0.0
    steps = np.linalg.norm(trans_w[1:][adj] - trans_w[:-1][adj], axis=-1)
    return span, float(steps.max())


def evaluate_kinematic_gate(npz_path: Path) -> dict:
    if not npz_path.exists():
        return {"pass": False, "reason": "missing_npz"}

    with np.load(npz_path) as d:
        c2w = d["camera_c2w"].astype(np.float64)
        T = int(len(c2w))
        lv = d["left_valid"].astype(bool)
        rv = d["right_valid"].astype(bool)
        lt = d["left_trans_w"].astype(np.float64)
        rt = d["right_trans_w"].astype(np.float64)
        l_rot = d["left_rot_aa_w"].astype(np.float64)
        r_rot = d["right_rot_aa_w"].astype(np.float64)
        l_th = d["left_theta"].astype(np.float64)
        r_th = d["right_theta"].astype(np.float64)
        l_bt = d["left_beta"].astype(np.float64)
        r_bt = d["right_beta"].astype(np.float64)

    if T <= 48:
        return {"pass": False, "reason": f"too_short_T={T}"}

    for arr_name, arr in (
        ("camera_c2w", c2w),
        ("left_trans_w", lt),
        ("right_trans_w", rt),
        ("left_rot_aa_w", l_rot),
        ("right_rot_aa_w", r_rot),
        ("left_theta", l_th),
        ("right_theta", r_th),
        ("left_beta", l_bt),
        ("right_beta", r_bt),
    ):
        if not np.isfinite(arr).all():
            return {"pass": False, "reason": f"non_finite_{arr_name}"}

    lh = compute_valid_horizon(lv)
    rh = compute_valid_horizon(rv)
    jh = compute_valid_horizon(lv & rv)

    l_chunks = int((lh[: T - 16] >= 16).sum())
    r_chunks = int((rh[: T - 16] >= 16).sum())
    j_chunks = int((jh[: T - 16] >= 16).sum())

    l_span, l_max_step = active_wrist_span_and_max_step(lt, lv)
    r_span, r_max_step = active_wrist_span_and_max_step(rt, rv)

    if j_chunks >= 24 and l_span >= 0.08 and r_span >= 0.08 and max(l_max_step, r_max_step) <= 0.35:
        emb = "bimanual"
        active_chunks = j_chunks
    elif (
        r_chunks >= 24
        and r_span >= 0.06
        and r_max_step <= 0.35
        and (r_span >= l_span or l_chunks < 24 or l_max_step > 0.35)
    ):
        emb = "right"
        active_chunks = r_chunks
    elif l_chunks >= 24 and l_span >= 0.06 and l_max_step <= 0.35:
        emb = "left"
        active_chunks = l_chunks
    else:
        return {
            "pass": False,
            "reason": (
                f"low_coverage_or_jump(j={j_chunks},r={r_chunks}/{r_span:.2f}m/step={r_max_step:.2f},"
                f"l={l_chunks}/{l_span:.2f}m/step={l_max_step:.2f})"
            ),
        }

    return {
        "pass": True,
        "num_frames": T,
        "embodiment": emb,
        "active_chunks": active_chunks,
        "left_span_m": round(l_span, 4),
        "right_span_m": round(r_span, 4),
    }


def sample_uniform_frames_tensor(mp4_path: str, num_frames: int = 8, image_size: int = 448) -> torch.Tensor:
    cap = cv2.VideoCapture(mp4_path)
    if not cap.isOpened():
        raise RuntimeError(f"Failed to open clip for VLM QC: {mp4_path}")
    frames = []
    while True:
        ok, bgr = cap.read()
        if not ok:
            break
        frames.append(bgr)
    cap.release()
    if len(frames) < num_frames:
        raise RuntimeError(f"Clip {mp4_path} has only {len(frames)} frames (< {num_frames})")

    indices = np.linspace(0, len(frames) - 1, num_frames).round().astype(int)
    rgb_batch = []
    for idx in indices:
        rgb = cv2.cvtColor(frames[int(idx)], cv2.COLOR_BGR2RGB)
        resized = cv2.resize(rgb, (image_size, image_size), interpolation=cv2.INTER_AREA)
        rgb_batch.append(resized.astype(np.float32) / 255.0)

    arr = np.stack(rgb_batch, axis=0).transpose(0, 3, 1, 2)  # (K, 3, H, W)
    arr = (arr - IMAGENET_MEAN) / IMAGENET_STD
    return torch.from_numpy(arr)


def build_vlm_qc_prompt(domain: str, seed_task_hint: str, num_frames: int = 8) -> str:
    frame_header = "\n".join([f"Frame {i + 1}: <image>" for i in range(num_frames)])
    domain_label = "home kitchen" if domain == "epic_kitchens" else "household tabletop"
    body = (
        f"You are reviewing a chronologically ordered {num_frames}-frame sequence sampled from a "
        f"first-person human manipulation video ({domain_label} setting; scene objects/context: \"{seed_task_hint}\"). "
        f"Our goal is to curate clean multi-step manipulation demonstrations for training a generalist "
        f"vision-language-action policy.\n\n"
        f"First describe objectively what the person's hands and objects do from the opening frames through "
        f"the final frames, then rate the demonstration quality on a 1 to 5 integer scale. Give 4 or 5 when "
        f"the person purposefully completes a coherent multi-step physical interaction with the active hands "
        f"clearly visible during the main contacts (brief natural occlusion when reaching inside an open "
        f"container or closing a door is normal). Give 1, 2, or 3 when execution stalls in prolonged mid-task "
        f"hesitation without finishing, fails due to a missed grasp or accidental object drop, or keeps the "
        f"key hand-object interactions mostly obscured or out of frame.\n\n"
        f"Respond with a single JSON object containing four keys in this exact order: \"observation\" (one "
        f"concise objective sentence of at most 25 words describing what happens across the frames), \"score\" "
        f"(integer from 1 to 5), \"instruction\" (one concise compound imperative sentence of at most 25 words "
        f"summarizing the 2 to 3 main actions actually observed in chronological order), and \"description\" "
        f"(one concise third-person sentence of at most 25 words starting with \"The person\" summarizing that "
        f"exact observed sequence)."
    )
    return f"{frame_header}\n{body}"


def parse_vlm_json_response(raw_text: str) -> dict:
    cleaned = raw_text.strip()
    fence = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
    if fence is None:
        raise ValueError(f"VLM output did not contain a JSON object: {raw_text!r}")
    json_blob = re.sub(r",\s*\}", "}", fence.group(0))
    try:
        obj = json.loads(json_blob)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid VLM JSON ({exc}): {raw_text!r}") from exc
    for req_key in ("observation", "score", "instruction", "description"):
        if req_key not in obj:
            raise ValueError(f"VLM JSON missing required key '{req_key}': {obj!r}")
    key_order = list(obj.keys())
    if key_order.index("observation") > key_order.index("score"):
        raise ValueError(f"VLM JSON emitted 'score' before 'observation': {obj!r}")
    raw_score = obj["score"]
    if isinstance(raw_score, bool) or not isinstance(raw_score, int) or not (1 <= raw_score <= 5):
        raise ValueError(f"VLM JSON invalid integer 'score' in 1..5: {obj!r}")
    for str_key in ("observation", "instruction", "description"):
        if not isinstance(obj[str_key], str):
            raise ValueError(f"VLM JSON key '{str_key}' must be str: {obj!r}")
    obs = obj["observation"].strip()
    instr = obj["instruction"].strip()
    desc = obj["description"].strip()
    if not obs:
        raise ValueError(f"VLM JSON empty 'observation': {obj!r}")
    passed = raw_score >= 4
    if passed and (len(instr.split()) < 4 or len(desc.split()) < 4):
        raise ValueError(f"VLM passed clip with underspecified instruction/description: {obj!r}")
    return {
        "pass": passed,
        "score": raw_score,
        "reason": obs,
        "instruction": instr,
        "description": desc,
    }


def stratify_final_selection(passed_items: list[dict], max_target: int) -> list[dict]:
    buckets: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for item in passed_items:
        buckets[(item["domain"], item["category"])].append(item)
    for key in buckets:
        buckets[key].sort(
            key=lambda x: (-x["vlm_score"], -x["kinematics"]["active_chunks"], x["episode_id"])
        )

    selected = []
    round_idx = 0
    bucket_keys = sorted(buckets.keys())
    while len(selected) < max_target:
        added = False
        for bk in bucket_keys:
            if len(selected) >= max_target:
                break
            if round_idx < len(buckets[bk]):
                selected.append(buckets[bk][round_idx])
                added = True
        if not added:
            break
        round_idx += 1
    return selected


def main() -> None:
    parser = argparse.ArgumentParser(description="Run 3D kinematic + VLM semantic QC and build LeRobot v3 manifest.")
    parser.add_argument("--candidates_meta", type=str, required=True)
    parser.add_argument("--pred_dir", type=str, required=True)
    parser.add_argument("--vlm_path", type=str, required=True)
    parser.add_argument("--out_qc_json", type=str, required=True)
    parser.add_argument("--out_manifest", type=str, required=True)
    parser.add_argument("--min_target", type=int, default=250)
    parser.add_argument("--max_target", type=int, default=296)
    args = parser.parse_args()

    candidates = json.loads(Path(args.candidates_meta).read_text())
    pred_root = Path(args.pred_dir)
    out_qc_path = Path(args.out_qc_json)
    out_qc_path.parent.mkdir(parents=True, exist_ok=True)
    Path(args.out_manifest).parent.mkdir(parents=True, exist_ok=True)

    cached_qc: dict[str, dict] = {}
    if out_qc_path.exists():
        cached_qc = json.loads(out_qc_path.read_text())

    # Gate 1: Blind 3D Kinematic & Active-Embodiment Gate
    kin_passed = []
    kin_failed = 0
    for ep in candidates:
        ep_id = ep["episode_id"]
        kin = evaluate_kinematic_gate(pred_root / f"{ep_id}.npz")
        if kin["pass"]:
            ep_copy = dict(ep)
            ep_copy["kinematics"] = kin
            kin_passed.append(ep_copy)
        else:
            kin_failed += 1
            cached_qc[ep_id] = {"kinematic_gate": kin, "vlm_gate": None, "final_pass": False}

    print(
        f"[Gate 1: 3D Kinematics] {len(kin_passed)}/{len(candidates)} passed "
        f"(rejected={kin_failed}).",
        flush=True,
    )

    need_vlm = [
        ep for ep in kin_passed
        if ep["episode_id"] not in cached_qc or cached_qc[ep["episode_id"]]["vlm_gate"] is None
    ]

    if need_vlm:
        print(f"[Gate 2: VLM Semantic QC] Loading {args.vlm_path} for {len(need_vlm)} clips...", flush=True)
        tokenizer = AutoTokenizer.from_pretrained(args.vlm_path, trust_remote_code=True, use_fast=False)
        model = AutoModel.from_pretrained(
            args.vlm_path,
            torch_dtype=torch.bfloat16,
            low_cpu_mem_usage=True,
            trust_remote_code=True,
        ).eval().cuda()
        gen_cfg = {
            "max_new_tokens": 320,
            "do_sample": False,
            "no_repeat_ngram_size": 16,
        }

        for idx, ep in enumerate(need_vlm):
            ep_id = ep["episode_id"]
            pix = sample_uniform_frames_tensor(ep["clip_mp4"], num_frames=8).to(
                device="cuda", dtype=torch.bfloat16
            )
            prompt = build_vlm_qc_prompt(ep["domain"], ep["seed_task_hint"], num_frames=8)
            with torch.no_grad():
                raw_resp = model.chat(
                    tokenizer,
                    pix,
                    prompt,
                    dict(gen_cfg),
                    num_patches_list=[1] * 8,
                )
            vlm_res = parse_vlm_json_response(raw_resp)

            cached_qc[ep_id] = {
                "kinematic_gate": ep["kinematics"],
                "vlm_gate": vlm_res,
                "final_pass": bool(vlm_res["pass"]),
            }
            if (idx + 1) % 5 == 0 or (idx + 1) == len(need_vlm):
                out_qc_path.write_text(json.dumps(cached_qc, indent=2, ensure_ascii=False))
            if (idx + 1) % 20 == 0 or (idx + 1) == len(need_vlm):
                print(
                    f"  [VLM QC {idx + 1}/{len(need_vlm)}] {ep_id}: score={vlm_res['score']} "
                    f"(pass={vlm_res['pass']}) | {vlm_res['reason']}",
                    flush=True,
                )

        del model
        del tokenizer
        torch.cuda.empty_cache()

    out_qc_path.write_text(json.dumps(cached_qc, indent=2, ensure_ascii=False))

    dual_passed = []
    vlm_rejected = 0
    for ep in kin_passed:
        ep_id = ep["episode_id"]
        qc_entry = cached_qc[ep_id]
        vlm_gate = qc_entry["vlm_gate"]
        if vlm_gate is None:
            raise RuntimeError(f"Missing vlm_gate after VLM QC completion for {ep_id}")
        if vlm_gate["pass"]:
            instr = ep["draft_instruction"].strip() or vlm_gate["instruction"]
            desc = ep["draft_description"].strip() or vlm_gate["description"]
            ep_out = dict(ep)
            ep_out["vlm_score"] = int(vlm_gate["score"])
            ep_out["final_instruction"] = instr
            ep_out["final_description"] = desc
            dual_passed.append(ep_out)
        else:
            vlm_rejected += 1

    print(
        f"[Gate 2: VLM Semantic QC] {len(dual_passed)}/{len(kin_passed)} passed "
        f"(vlm_rejected={vlm_rejected}).",
        flush=True,
    )
    if len(dual_passed) < args.min_target:
        raise RuntimeError(
            f"Only {len(dual_passed)} episodes passed dual QC (< min_target={args.min_target}); "
            f"expand candidate clip pool before exporting."
        )

    selected_final = stratify_final_selection(dual_passed, args.max_target)
    emb_counts: dict[str, int] = defaultdict(int)
    bucket_counts: dict[str, int] = defaultdict(int)

    with open(args.out_manifest, "w") as mf:
        for ep in selected_final:
            ep_id = ep["episode_id"]
            kin = ep["kinematics"]
            emb = kin["embodiment"]
            emb_counts[emb] += 1
            bucket_counts[f"{ep['domain']}::{ep['category']}"] += 1
            rec = {
                "video_path": ep["clip_mp4"],
                "npz_path": str(pred_root / f"{ep_id}.npz"),
                "episodes": [
                    {
                        "start_timestep": 0,
                        "end_timestep": int(kin["num_frames"]),
                        "embodiment": emb,
                        "instruction": ep["final_instruction"],
                        "description": ep["final_description"],
                    }
                ],
            }
            mf.write(json.dumps(rec, ensure_ascii=False) + "\n")

    print(
        f"[Manifest Ready] Wrote {len(selected_final)} doubly-verified episodes -> {args.out_manifest}\n"
        f"  Embodiments: {dict(emb_counts)}\n"
        f"  Domain x Category: {dict(bucket_counts)}",
        flush=True,
    )


if __name__ == "__main__":
    main()
