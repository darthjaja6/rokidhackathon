#!/usr/bin/env python3
"""
Four-Metric Blind Monocular 3D Hand Action Evaluator on Apple EgoDex.

Evaluates monocular RGB predictions (.npz, convention: gravity-aligned +Z up, +X frame-0 horizontal
camera forward, +Y left, metric meters) against paired EgoDex ARKit/LiDAR ground truth (.hdf5,
convention: gravity-aligned +Y up, metric meters) with STRICTLY ZERO Procrustes scale or pitch/roll fitting:

  1. 16-Frame World-Space Metric Wrist Relative Pose Error:
       - ATE-16 (mm): canonical gravity-aligned world 16-step wrist displacement error [target: < 15-25 mm]
       - ARE-16 (deg): 16-step relative anatomical wrist/palm rotation error [target: < 8-12 deg]
       (Also logs Body_ATE_16_mm and Diag_Gravity_Tilt_deg)
  2. Wrist-Aligned 20-Joint Articulation & Pinch Aperture Error:
       - W-MPJPE (mm)     [target: < 15 mm]
       - Pinch Error (mm) [target: < 8-10 mm]
  3. World-Space Wrist Trajectory Smoothness:
       - Jerk Ratio (pred / GT) [target: 0.8x - 1.5x]
  4. Coverage & Single-GPU Throughput:
       - Valid Chunk Retention (%) over GT visible active hand frames [target: >= 75%-80%]
       - Processing throughput (sec / video-min and FPS)
"""

import argparse
import json
import os
from pathlib import Path
import h5py
import numpy as np


DEFAULT_FPS = 30.0
CHUNK_HORIZON = 16


def egodex_joint_names_21(side: str) -> list[str]:
    """21 joint names in OpenPose-21 order matching HaWoR MANO output."""
    return [
        f"{side}Hand",
        f"{side}ThumbKnuckle",
        f"{side}ThumbIntermediateBase",
        f"{side}ThumbIntermediateTip",
        f"{side}ThumbTip",
        f"{side}IndexFingerKnuckle",
        f"{side}IndexFingerIntermediateBase",
        f"{side}IndexFingerIntermediateTip",
        f"{side}IndexFingerTip",
        f"{side}MiddleFingerKnuckle",
        f"{side}MiddleFingerIntermediateBase",
        f"{side}MiddleFingerIntermediateTip",
        f"{side}MiddleFingerTip",
        f"{side}RingFingerKnuckle",
        f"{side}RingFingerIntermediateBase",
        f"{side}RingFingerIntermediateTip",
        f"{side}RingFingerTip",
        f"{side}LittleFingerKnuckle",
        f"{side}LittleFingerIntermediateBase",
        f"{side}LittleFingerIntermediateTip",
        f"{side}LittleFingerTip",
    ]


def build_palm_rotations(joints_w: np.ndarray, side: str) -> np.ndarray:
    """
    Construct convention-agnostic anatomical palm rotation matrices R_palm in SO(3)
    from 3D joint positions (N, 21, 3):
      0 = wrist, 5 = index_mcp, 9 = middle_mcp, 17 = little_mcp.
    """
    wrist = joints_w[:, 0]
    idx_mcp = joints_w[:, 5]
    mid_mcp = joints_w[:, 9]
    lit_mcp = joints_w[:, 17]

    ex = mid_mcp - wrist
    ex = ex / np.maximum(np.linalg.norm(ex, axis=-1, keepdims=True), 1e-8)

    lat = (idx_mcp - lit_mcp) if side == "right" else (lit_mcp - idx_mcp)
    ez = np.cross(ex, lat)
    ez = ez / np.maximum(np.linalg.norm(ez, axis=-1, keepdims=True), 1e-8)

    ey = np.cross(ez, ex)
    ey = ey / np.maximum(np.linalg.norm(ey, axis=-1, keepdims=True), 1e-8)

    return np.stack([ex, ey, ez], axis=-1)


def canonical_gravity_basis(cam_c2w_0: np.ndarray, gravity_up_axis: np.ndarray) -> np.ndarray:
    """
    Build parameter-free canonical gravity-aligned world rotation R_canon in SO(3)
    mapping:
      gravity_up_axis              -> +Z_canon = [0, 0, 1]
      horiz_proj(cam_0 +Z forward) -> +X_canon = [1, 0, 0]
      +Z_canon x +X_canon          -> +Y_canon = [0, 1, 0]
    Does ZERO Procrustes fitting: preserves physical gravity tilt and physical metric scale.
    """
    z_w = gravity_up_axis / max(np.linalg.norm(gravity_up_axis), 1e-12)
    fwd0 = cam_c2w_0[:3, 2]
    fwd_h = fwd0 - np.dot(fwd0, z_w) * z_w
    if np.linalg.norm(fwd_h) < 1e-6:
        fwd_h = cam_c2w_0[:3, 0] - np.dot(cam_c2w_0[:3, 0], z_w) * z_w
    x_w = fwd_h / max(np.linalg.norm(fwd_h), 1e-12)
    y_w = np.cross(z_w, x_w)
    y_w = y_w / max(np.linalg.norm(y_w), 1e-12)
    return np.stack([x_w, y_w, z_w], axis=0)


def geodesic_angle_deg(R1: np.ndarray, R2: np.ndarray) -> np.ndarray:
    """Numerically exact geodesic angle in degrees between rotation matrices (..., 3, 3)."""
    R_diff = np.einsum("...ji,...jk->...ik", R1, R2)
    skew_norm = np.sqrt(
        (R_diff[..., 2, 1] - R_diff[..., 1, 2]) ** 2
        + (R_diff[..., 0, 2] - R_diff[..., 2, 0]) ** 2
        + (R_diff[..., 1, 0] - R_diff[..., 0, 1]) ** 2
    )
    sin_theta = 0.5 * skew_norm
    cos_theta = 0.5 * (R_diff[..., 0, 0] + R_diff[..., 1, 1] + R_diff[..., 2, 2] - 1.0)
    return np.degrees(np.arctan2(sin_theta, np.clip(cos_theta, -1.0, 1.0)))


def load_egodex_gt(hdf5_path: str) -> dict:
    """Load ground-truth camera, 21-joint 3D trajectories, and active-visibility masks."""
    with h5py.File(hdf5_path, "r") as f:
        K = f["camera/intrinsic"][:].astype(np.float64)
        img_w = float(round(K[0, 2] * 2.0)) if K[0, 2] > 0 else 1920.0
        img_h = float(round(K[1, 2] * 2.0)) if K[1, 2] > 0 else 1080.0

        cam_c2w = f["transforms/camera"][:].astype(np.float64)
        cam_w2c = np.linalg.inv(cam_c2w)
        T = len(cam_c2w)
        has_conf = "confidences" in f

        gt = {"K": K, "cam_c2w": cam_c2w, "cam_w2c": cam_w2c, "T": T}
        for side in ("left", "right"):
            names = egodex_joint_names_21(side)
            joints_w = np.stack(
                [f[f"transforms/{name}"][:, :3, 3].astype(np.float64) for name in names],
                axis=1,
            )
            joints_c = (
                np.einsum("tij,tkj->tki", cam_w2c[:, :3, :3], joints_w)
                + cam_w2c[:, None, :3, 3]
            )

            if has_conf:
                wrist_conf = f[f"confidences/{names[0]}"][:].astype(np.float64)
                joint_confs = np.stack(
                    [f[f"confidences/{n}"][:].astype(np.float64) for n in names], axis=1
                )
                conf_ok = (wrist_conf >= 0.5) & (joint_confs > 0.0).all(axis=1)
            else:
                conf_ok = np.ones(T, dtype=bool)

            anchor_c = 0.5 * (joints_c[:, 0] + joints_c[:, 9])
            z_ok = (anchor_c[:, 2] > 0.10) & (anchor_c[:, 2] < 1.50)
            uv = np.einsum("ij,tj->ti", K, anchor_c)
            u = uv[:, 0] / np.maximum(anchor_c[:, 2], 1e-6)
            v = uv[:, 1] / np.maximum(anchor_c[:, 2], 1e-6)
            in_img = (u >= 0.0) & (u <= img_w) & (v >= 0.0) & (v <= img_h)

            gt[f"{side}_joints_w"] = joints_w
            gt[f"{side}_joints_c"] = joints_c
            gt[f"{side}_active"] = conf_ok & z_ok & in_img
    return gt


def evaluate_clip(hdf5_path: str, pred_data: dict, fps: float = DEFAULT_FPS) -> dict:
    """Evaluate one clip's prediction dictionary against its EgoDex HDF5 ground truth."""
    dt = 1.0 / fps
    gt = load_egodex_gt(hdf5_path)
    T = gt["T"]

    pred_c2w = pred_data["camera_c2w"].astype(np.float64)
    assert len(pred_c2w) == T, f"Frame count mismatch: pred {len(pred_c2w)} vs GT {T}"

    # Parameter-free canonical gravity-aligned world frames:
    #   ARKit GT uses +Y = [0, 1, 0] as anti-gravity up; predictions use +Z = [0, 0, 1] as anti-gravity up.
    R_canon_gt = canonical_gravity_basis(gt["cam_c2w"][0], np.array([0.0, 1.0, 0.0]))
    R_canon_pr = canonical_gravity_basis(pred_c2w[0], np.array([0.0, 0.0, 1.0]))

    # Diagnostic 1: Gravity vector tilt error in camera frame (tests physical gravity alignment directly!)
    g_cam_gt = np.einsum("tji,j->ti", gt["cam_c2w"][:, :3, :3], np.array([0.0, 1.0, 0.0]))
    g_cam_pr = np.einsum("tji,j->ti", pred_c2w[:, :3, :3], np.array([0.0, 0.0, 1.0]))
    grav_sin = np.linalg.norm(np.cross(g_cam_gt, g_cam_pr), axis=-1)
    grav_cos = np.sum(g_cam_gt * g_cam_pr, axis=-1)
    grav_tilt_deg = np.degrees(np.arctan2(grav_sin, np.clip(grav_cos, -1.0, 1.0)))

    # Diagnostic 2: Camera 16-frame metric relative SE(3) error (zero scale alignment)
    gt_cam_R = gt["cam_c2w"][:, :3, :3]
    gt_cam_p = gt["cam_c2w"][:, :3, 3]
    pr_cam_R = pred_c2w[:, :3, :3]
    pr_cam_p = pred_c2w[:, :3, 3]
    if T > CHUNK_HORIZON:
        d_gt_cam_p = (gt_cam_p[CHUNK_HORIZON:] - gt_cam_p[:-CHUNK_HORIZON]) @ R_canon_gt.T
        d_pr_cam_p = (pr_cam_p[CHUNK_HORIZON:] - pr_cam_p[:-CHUNK_HORIZON]) @ R_canon_pr.T
        cam_ate16_mm = np.linalg.norm(d_pr_cam_p - d_gt_cam_p, axis=-1) * 1000.0
        d_gt_cam_R = np.einsum("tji,tjk->tik", gt_cam_R[:-CHUNK_HORIZON], gt_cam_R[CHUNK_HORIZON:])
        d_pr_cam_R = np.einsum("tji,tjk->tik", pr_cam_R[:-CHUNK_HORIZON], pr_cam_R[CHUNK_HORIZON:])
        cam_are16_deg = geodesic_angle_deg(d_pr_cam_R, d_gt_cam_R)
    else:
        cam_ate16_mm = np.array([], dtype=np.float64)
        cam_are16_deg = np.array([], dtype=np.float64)

    ate16_list = []
    body_ate16_list = []
    ate_chunk_mean_list = []
    are16_list = []
    w_mpjpe_list = []
    pa_wrist_mpjpe_list = []
    pinch_err_list = []
    z_err_list = []
    pred_jerk_list = []
    gt_jerk_list = []

    gt_active_chunks = 0
    retained_valid_chunks = 0
    gt_active_frames = 0
    retained_active_frames = 0

    for side in ("left", "right"):
        gt_jw = gt[f"{side}_joints_w"]
        gt_jc = gt[f"{side}_joints_c"]
        gt_act = gt[f"{side}_active"]

        pr_valid = pred_data[f"{side}_valid"].astype(bool)
        pr_jw = pred_data[f"{side}_joints_w"].astype(np.float64)
        pr_jc = pred_data[f"{side}_joints_c"].astype(np.float64)
        if f"{side}_trans_w" in pred_data and pr_valid.any():
            pr_tw = pred_data[f"{side}_trans_w"].astype(np.float64)
            wrist_diff = float(np.max(np.linalg.norm(pr_tw[pr_valid] - pr_jw[pr_valid, 0], axis=-1)))
            assert wrist_diff < 1e-4, (
                f"Schema bug: {side}_trans_w differs from world wrist joints_w[:, 0] by {wrist_diff:.6f} m "
                f"(must be true world wrist root_w, not smplx root_w - j0!)"
            )

        gt_active_frames += int(gt_act.sum())
        both_valid = gt_act & pr_valid
        retained_active_frames += int(both_valid.sum())

        if both_valid.any():
            gt_rel = gt_jc[both_valid, 1:, :] - gt_jc[both_valid, 0:1, :]
            pr_rel = pr_jc[both_valid, 1:, :] - pr_jc[both_valid, 0:1, :]
            w_mpjpe = np.linalg.norm(pr_rel - gt_rel, axis=-1).mean(axis=-1) * 1000.0
            w_mpjpe_list.append(w_mpjpe)

            gt_R_c = build_palm_rotations(gt_jc[both_valid], side)
            pr_R_c = build_palm_rotations(pr_jc[both_valid], side)
            gt_palm_local = np.einsum("nji,nkj->nki", gt_R_c, gt_rel)
            pr_palm_local = np.einsum("nji,nkj->nki", pr_R_c, pr_rel)
            pa_w_mpjpe = np.linalg.norm(pr_palm_local - gt_palm_local, axis=-1).mean(axis=-1) * 1000.0
            pa_wrist_mpjpe_list.append(pa_w_mpjpe)

            gt_pinch = np.linalg.norm(gt_jw[both_valid, 4] - gt_jw[both_valid, 8], axis=-1)
            pr_pinch = np.linalg.norm(pr_jw[both_valid, 4] - pr_jw[both_valid, 8], axis=-1)
            pinch_err_list.append(np.abs(pr_pinch - gt_pinch) * 1000.0)

            z_err_list.append(np.abs(pr_jc[both_valid, 0, 2] - gt_jc[both_valid, 0, 2]) * 1000.0)

        gt_R_w = build_palm_rotations(gt_jw, side)
        pr_R_w = build_palm_rotations(pr_jw, side)
        gt_pw = gt_jw[:, 0]
        pr_pw = pr_jw[:, 0]
        gt_pw_canon = gt_pw @ R_canon_gt.T
        pr_pw_canon = pr_pw @ R_canon_pr.T

        for t in range(0, T - CHUNK_HORIZON):
            if not gt_act[t : t + CHUNK_HORIZON + 1].all():
                continue
            gt_active_chunks += 1
            if not pr_valid[t : t + CHUNK_HORIZON + 1].all():
                continue
            retained_valid_chunks += 1

            t_end = t + CHUNK_HORIZON
            # Primary ATE-16: canonical gravity-aligned world 16-step metric wrist displacement error
            gt_dp_w = gt_pw_canon[t_end] - gt_pw_canon[t]
            pr_dp_w = pr_pw_canon[t_end] - pr_pw_canon[t]
            ate16_list.append(np.linalg.norm(pr_dp_w - gt_dp_w) * 1000.0)

            gt_dps_w = gt_pw_canon[t + 1 : t_end + 1] - gt_pw_canon[t]
            pr_dps_w = pr_pw_canon[t + 1 : t_end + 1] - pr_pw_canon[t]
            ate_chunk_mean_list.append(np.linalg.norm(pr_dps_w - gt_dps_w, axis=-1).mean() * 1000.0)

            # Body-frame (palm-local) 16-step delta diagnostic
            gt_dp_b = gt_R_w[t].T @ (gt_pw[t_end] - gt_pw[t])
            pr_dp_b = pr_R_w[t].T @ (pr_pw[t_end] - pr_pw[t])
            body_ate16_list.append(np.linalg.norm(pr_dp_b - gt_dp_b) * 1000.0)

            # Relative 16-step wrist rotation error
            gt_dR = gt_R_w[t].T @ gt_R_w[t_end]
            pr_dR = pr_R_w[t].T @ pr_R_w[t_end]
            are16_list.append(float(geodesic_angle_deg(pr_dR, gt_dR)))

        if T >= 4:
            quad_valid = both_valid[:-3] & both_valid[1:-2] & both_valid[2:-1] & both_valid[3:]
            if quad_valid.any():
                gt_j = (
                    gt_pw[3:][quad_valid]
                    - 3.0 * gt_pw[2:-1][quad_valid]
                    + 3.0 * gt_pw[1:-2][quad_valid]
                    - gt_pw[:-3][quad_valid]
                ) / (dt ** 3)
                pr_j = (
                    pr_pw[3:][quad_valid]
                    - 3.0 * pr_pw[2:-1][quad_valid]
                    + 3.0 * pr_pw[1:-2][quad_valid]
                    - pr_pw[:-3][quad_valid]
                ) / (dt ** 3)
                gt_jerk_list.append(np.linalg.norm(gt_j, axis=-1))
                pred_jerk_list.append(np.linalg.norm(pr_j, axis=-1))

    proc_time = float(pred_data.get("proc_time_sec", 0.0))
    return {
        "num_frames": T,
        "fps": fps,
        "proc_time_sec": proc_time,
        "gt_active_chunks": gt_active_chunks,
        "retained_valid_chunks": retained_valid_chunks,
        "gt_active_frames": gt_active_frames,
        "retained_active_frames": retained_active_frames,
        "ate16_mm": np.array(ate16_list, dtype=np.float64),
        "body_ate16_mm": np.array(body_ate16_list, dtype=np.float64),
        "ate_chunk_mean_mm": np.array(ate_chunk_mean_list, dtype=np.float64),
        "are16_deg": np.array(are16_list, dtype=np.float64),
        "w_mpjpe_mm": np.concatenate(w_mpjpe_list) if w_mpjpe_list else np.array([], dtype=np.float64),
        "palm_mpjpe_mm": np.concatenate(pa_wrist_mpjpe_list) if pa_wrist_mpjpe_list else np.array([], dtype=np.float64),
        "pinch_err_mm": np.concatenate(pinch_err_list) if pinch_err_list else np.array([], dtype=np.float64),
        "z_err_mm": np.concatenate(z_err_list) if z_err_list else np.array([], dtype=np.float64),
        "pred_jerk": np.concatenate(pred_jerk_list) if pred_jerk_list else np.array([], dtype=np.float64),
        "gt_jerk": np.concatenate(gt_jerk_list) if gt_jerk_list else np.array([], dtype=np.float64),
        "cam_ate16_mm": cam_ate16_mm,
        "cam_are16_deg": cam_are16_deg,
        "grav_tilt_deg": grav_tilt_deg,
    }


def aggregate_results(clip_results: list[dict]) -> dict:
    """Aggregate frame/chunk-weighted metrics across all evaluated clips."""
    def cat_mean(key: str) -> float:
        arrs = [r[key] for r in clip_results if len(r[key]) > 0]
        return float(np.concatenate(arrs).mean()) if arrs else float("nan")

    def cat_median(key: str) -> float:
        arrs = [r[key] for r in clip_results if len(r[key]) > 0]
        return float(np.median(np.concatenate(arrs))) if arrs else float("nan")

    tot_frames = sum(r["num_frames"] for r in clip_results)
    tot_video_sec = sum(r["num_frames"] / r["fps"] for r in clip_results)
    tot_time = sum(r["proc_time_sec"] for r in clip_results)
    gt_chunks = sum(r["gt_active_chunks"] for r in clip_results)
    ret_chunks = sum(r["retained_valid_chunks"] for r in clip_results)
    gt_aframes = sum(r["gt_active_frames"] for r in clip_results)
    ret_aframes = sum(r["retained_active_frames"] for r in clip_results)

    pred_jerk_mean = cat_mean("pred_jerk")
    gt_jerk_mean = cat_mean("gt_jerk")
    jerk_ratio = pred_jerk_mean / gt_jerk_mean if gt_jerk_mean > 0 else float("nan")

    video_minutes = tot_video_sec / 60.0
    sec_per_video_min = tot_time / video_minutes if video_minutes > 0 else 0.0
    proc_fps = tot_frames / tot_time if tot_time > 0 else 0.0

    summary = {
        "num_clips": len(clip_results),
        "total_frames": tot_frames,
        "ATE_16_mm": round(cat_mean("ate16_mm"), 2),
        "ATE_16_median_mm": round(cat_median("ate16_mm"), 2),
        "ATE_chunk_mean_mm": round(cat_mean("ate_chunk_mean_mm"), 2),
        "Body_ATE_16_mm": round(cat_mean("body_ate16_mm"), 2),
        "ARE_16_deg": round(cat_mean("are16_deg"), 2),
        "ARE_16_median_deg": round(cat_median("are16_deg"), 2),
        "W_MPJPE_mm": round(cat_mean("w_mpjpe_mm"), 2),
        "Palm_MPJPE_mm": round(cat_mean("palm_mpjpe_mm"), 2),
        "Pinch_Error_mm": round(cat_mean("pinch_err_mm"), 2),
        "Jerk_Ratio": round(jerk_ratio, 3),
        "Valid_Chunk_Retention_pct": round(100.0 * ret_chunks / max(gt_chunks, 1), 2),
        "Valid_Frame_Retention_pct": round(100.0 * ret_aframes / max(gt_aframes, 1), 2),
        "Diag_Gravity_Tilt_deg": round(cat_mean("grav_tilt_deg"), 2),
        "Diag_Cam_ATE_16_mm": round(cat_mean("cam_ate16_mm"), 2),
        "Diag_Cam_ARE_16_deg": round(cat_mean("cam_are16_deg"), 2),
        "Diag_Wrist_Z_Error_mm": round(cat_mean("z_err_mm"), 2),
        "Throughput_sec_per_video_min": round(sec_per_video_min, 2),
        "Throughput_FPS": round(proc_fps, 2),
    }
    summary["ALL_TARGETS_MET"] = bool(
        summary["ATE_16_mm"] < 25.0
        and summary["ARE_16_deg"] < 12.0
        and summary["W_MPJPE_mm"] < 15.0
        and summary["Pinch_Error_mm"] < 10.0
        and (0.8 <= summary["Jerk_Ratio"] <= 1.5)
        and summary["Valid_Chunk_Retention_pct"] >= 75.0
    )
    return summary


def run_self_test(sample_hdf5: str) -> None:
    """Verify identity, compass-yaw invariance, gravity-tilt sensitivity, and scale sensitivity."""
    gt = load_egodex_gt(sample_hdf5)
    # Express oracle ARKit (+Y up) GT in our +Z-up gravity-aligned convention
    R_arkit_to_zup = canonical_gravity_basis(gt["cam_c2w"][0], np.array([0.0, 1.0, 0.0]))
    T_arkit_to_zup = np.eye(4)
    T_arkit_to_zup[:3, :3] = R_arkit_to_zup

    oracle_pred = {
        "camera_c2w": (T_arkit_to_zup[None] @ gt["cam_c2w"]).astype(np.float32),
        "left_valid": gt["left_active"],
        "left_joints_w": (gt["left_joints_w"] @ R_arkit_to_zup.T).astype(np.float32),
        "left_joints_c": gt["left_joints_c"].astype(np.float32),
        "right_valid": gt["right_active"],
        "right_joints_w": (gt["right_joints_w"] @ R_arkit_to_zup.T).astype(np.float32),
        "right_joints_c": gt["right_joints_c"].astype(np.float32),
        "proc_time_sec": 1.0,
    }
    res_id = aggregate_results([evaluate_clip(sample_hdf5, oracle_pred)])
    assert res_id["ATE_16_mm"] < 1e-3 and res_id["ARE_16_deg"] < 1e-2, f"Identity failed: {res_id}"
    assert res_id["Diag_Gravity_Tilt_deg"] < 1e-2, f"Gravity check failed: {res_id}"

    # 2. Compass yaw around +Z gravity + 3D origin shift MUST stay invariant
    yaw = np.radians(73.0)
    R_yaw = np.array([[np.cos(yaw), -np.sin(yaw), 0.0], [np.sin(yaw), np.cos(yaw), 0.0], [0.0, 0.0, 1.0]])
    t_shift = np.array([1.8, -2.4, 0.9])
    T_yaw = np.eye(4)
    T_yaw[:3, :3] = R_yaw
    T_yaw[:3, 3] = t_shift
    yaw_pred = dict(oracle_pred)
    yaw_pred["camera_c2w"] = (T_yaw[None] @ oracle_pred["camera_c2w"]).astype(np.float32)
    for side in ("left", "right"):
        yaw_pred[f"{side}_joints_w"] = (oracle_pred[f"{side}_joints_w"] @ R_yaw.T + t_shift).astype(np.float32)
    res_yaw = aggregate_results([evaluate_clip(sample_hdf5, yaw_pred)])
    assert res_yaw["ATE_16_mm"] < 1e-3 and res_yaw["Diag_Gravity_Tilt_deg"] < 1e-2, f"Yaw invariance failed: {res_yaw}"

    # 3. 30-deg gravity pitch tilt MUST be caught!
    pitch = np.radians(30.0)
    R_tilt = np.array([[np.cos(pitch), 0.0, np.sin(pitch)], [0.0, 1.0, 0.0], [-np.sin(pitch), 0.0, np.cos(pitch)]])
    T_tilt = np.eye(4)
    T_tilt[:3, :3] = R_tilt
    tilt_pred = dict(oracle_pred)
    tilt_pred["camera_c2w"] = (T_tilt[None] @ oracle_pred["camera_c2w"]).astype(np.float32)
    for side in ("left", "right"):
        tilt_pred[f"{side}_joints_w"] = (oracle_pred[f"{side}_joints_w"] @ R_tilt.T).astype(np.float32)
    res_tilt = aggregate_results([evaluate_clip(sample_hdf5, tilt_pred)])
    assert abs(res_tilt["Diag_Gravity_Tilt_deg"] - 30.0) < 0.1 and res_tilt["ATE_16_mm"] > 2.0, (
        f"Gravity tilt was not caught: {res_tilt}"
    )

    # 4. +25% metric scale error MUST be caught (NO Procrustes scaling!)
    bad_scale_pred = dict(oracle_pred)
    for side in ("left", "right"):
        bad_scale_pred[f"{side}_joints_w"] = (1.25 * oracle_pred[f"{side}_joints_w"]).astype(np.float32)
    res_scale = aggregate_results([evaluate_clip(sample_hdf5, bad_scale_pred)])
    assert res_scale["ATE_16_mm"] > 5.0, f"Scale error was not caught: {res_scale}"
    print("[SELF-TEST PASSED] Identity, yaw invariance, 30-deg gravity-tilt detection, and scale sensitivity verified.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate monocular 3D predictions on Apple EgoDex.")
    parser.add_argument("--gt_dir", type=str, help="Root directory containing EgoDex .hdf5 files")
    parser.add_argument("--pred_dir", type=str, help="Root directory containing predicted .npz files")
    parser.add_argument("--split_file", type=str, default=None, help="Optional text file of relative clip stems")
    parser.add_argument("--fps", type=float, default=DEFAULT_FPS, help="Video frame rate (default: 30.0)")
    parser.add_argument("--out_json", type=str, default=None, help="Optional path to save summary JSON")
    parser.add_argument("--self_test", type=str, default=None, help="Run unit self-tests on a sample .hdf5 path")
    args = parser.parse_args()

    if args.self_test:
        run_self_test(args.self_test)
        return

    assert args.gt_dir and args.pred_dir, "--gt_dir and --pred_dir are required"
    gt_root = Path(args.gt_dir)
    pred_root = Path(args.pred_dir)

    if args.split_file:
        with open(args.split_file, "r") as f:
            stems = [line.strip() for line in f if line.strip()]
        hdf5_paths = [gt_root / f"{s}.hdf5" for s in stems]
    else:
        hdf5_paths = sorted(gt_root.rglob("*.hdf5"))

    clip_results = []
    missing = 0
    for hpath in hdf5_paths:
        rel = hpath.relative_to(gt_root).with_suffix(".npz")
        ppath = pred_root / rel
        if not ppath.exists():
            missing += 1
            continue
        with np.load(ppath) as pdata:
            pred_dict = {k: pdata[k] for k in pdata.files}
        clip_results.append(evaluate_clip(str(hpath), pred_dict, fps=args.fps))

    if not clip_results:
        raise RuntimeError(f"No matching .npz predictions found in {pred_root} (missing={missing})")

    summary = aggregate_results(clip_results)
    summary["missing_clips"] = missing
    print(json.dumps(summary, indent=2))
    if args.out_json:
        os.makedirs(os.path.dirname(os.path.abspath(args.out_json)), exist_ok=True)
        with open(args.out_json, "w") as f:
            json.dump(summary, f, indent=2)


if __name__ == "__main__":
    main()
