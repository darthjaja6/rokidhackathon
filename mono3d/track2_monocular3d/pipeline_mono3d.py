#!/usr/bin/env python3
"""
First-Principles Monocular RGB -> Gravity-Aligned World-Space 3D Hand Action Pipeline.

Strict Blind-Inference Contract:
  Reads ONLY the monocular RGB video (.mp4) and 3x3 camera intrinsics K.
  Never accesses ground-truth depth or ground-truth camera extrinsics.

Four Physical Modules:
  1. 30.0 Hz timeline standardization + batched bimanual hand detection with cross-hand duplicate NMS
     and short occlusion-gap bridging.
  2. Intrinsics-rectified virtual perspective camera cropping (exact 3x3 pinhole rotation homography
     H = K_virt @ R_ray^T @ K^{-1}, eliminating wide-angle rectilinear corner keystoning and radial-to-plane
     Z_c = r * cos(theta) depth bias) + complementary SO(3) fusion of 16-frame temporal motion reconstruction
     (HaWoR) and high-resolution spatial sub-pixel refinement (WiLoR) with 6-DoF Perspective PnP and
     100% blind FOV + epistemic spatial-temporal agreement gating.
  3. Dynamic-foreground-masked Metric RGB-D SLAM (DROID-SLAM anchored directly to intrinsics-calibrated
     Metric3D v2-L depth on surviving keyframes across all keyframe regimes, with unmasked non-keyframe
     pose filling) + multi-keyframe planar horizontal-support gravity alignment (+Z up).
  4. World-space MANO lifting, temporal smoothing over contiguous valid segments,
     forward kinematics and mesh-based fingertip center extraction.
"""

import argparse
from contextlib import contextmanager
import os
import sys
import time
from pathlib import Path

import cv2
import numpy as np
from scipy.signal import savgol_filter
from scipy.sparse import csc_matrix, diags, eye as speye
from scipy.sparse.linalg import spsolve
from scipy.special import comb
import torch

TRACK2_ROOT = Path(os.environ.get("ROKID_TRACK2_ROOT", str(Path(__file__).resolve().parent))).resolve()
HAWOR_ROOT = TRACK2_ROOT / "HaWoR"
WILOR_ROOT = TRACK2_ROOT / "WiLoR"

sys.path.insert(0, str(HAWOR_ROOT))
sys.path.insert(0, str(HAWOR_ROOT / "thirdparty" / "DROID-SLAM" / "droid_slam"))
sys.path.insert(0, str(HAWOR_ROOT / "thirdparty" / "DROID-SLAM"))
sys.path.insert(0, str(HAWOR_ROOT / "thirdparty" / "Metric3D"))
sys.path.insert(0, str(WILOR_ROOT))

from ultralytics import YOLO
from hawor.configs import get_config as get_hawor_config
from hawor.utils.rotation import angle_axis_to_rotation_matrix, rotation_matrix_to_angle_axis
from lib.models.hawor import HAWOR
from lib.models.mano_wrapper import MANO
from droid import Droid
from metric import Metric3D
from wilor.configs import get_config as get_wilor_config
from wilor.models import WiLoR


TARGET_FPS = 30.0
EGODEX_DEFAULT_K = np.array(
    [[736.6339, 0.0, 960.0], [0.0, 736.6339, 540.0], [0.0, 0.0, 1.0]],
    dtype=np.float64,
)
IMG_NORM_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
IMG_NORM_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)
# Distal phalanx triplets: (OpenPose tip idx, OpenPose DIP idx, MANO 16-bone LBS index)
DISTAL_PHALANX_SPECS = [(4, 3, 15), (8, 7, 3), (12, 11, 6), (16, 15, 12), (20, 19, 9)]


@contextmanager
def pushd(target_dir: Path):
    prev = os.getcwd()
    os.chdir(target_dir)
    try:
        yield
    finally:
        os.chdir(prev)


def project_to_so3(M: torch.Tensor) -> torch.Tensor:
    """Project arbitrary (..., 3, 3) matrices onto SO(3) via exact SVD."""
    orig_shape = M.shape
    M_flat = M.reshape(-1, 3, 3).float()
    U, _, Vh = torch.linalg.svd(M_flat)
    det = torch.linalg.det(U @ Vh)
    D = torch.ones((M_flat.shape[0], 3), device=M.device, dtype=torch.float32)
    D[:, 2] = torch.where(det < 0, -1.0, 1.0)
    R = (U * D.unsqueeze(1)) @ Vh
    return R.reshape(orig_shape)


def quat_xyzw_to_rotmat(q_xyzw: np.ndarray) -> np.ndarray:
    """Convert quaternion array (..., 4) in [qx, qy, qz, qw] order to rotation matrices (..., 3, 3)."""
    qx, qy, qz, qw = np.moveaxis(q_xyzw, -1, 0)
    norm = np.maximum(np.sqrt(qx * qx + qy * qy + qz * qz + qw * qw), 1e-12)
    qx, qy, qz, qw = qx / norm, qy / norm, qz / norm, qw / norm
    R = np.stack(
        [
            1.0 - 2.0 * (qy * qy + qz * qz),
            2.0 * (qx * qy - qz * qw),
            2.0 * (qx * qz + qy * qw),
            2.0 * (qx * qy + qz * qw),
            1.0 - 2.0 * (qx * qx + qz * qz),
            2.0 * (qy * qz - qx * qw),
            2.0 * (qx * qz - qy * qw),
            2.0 * (qy * qz + qx * qw),
            1.0 - 2.0 * (qx * qx + qy * qy),
        ],
        axis=-1,
    )
    return R.reshape(q_xyzw.shape[:-1] + (3, 3))


def box_iou_single(box_a: np.ndarray, boxes_b: np.ndarray) -> np.ndarray:
    """IoU between one box [x1,y1,x2,y2] and N boxes (N, 4)."""
    x1 = np.maximum(box_a[0], boxes_b[:, 0])
    y1 = np.maximum(box_a[1], boxes_b[:, 1])
    x2 = np.minimum(box_a[2], boxes_b[:, 2])
    y2 = np.minimum(box_a[3], boxes_b[:, 3])
    inter = np.maximum(0.0, x2 - x1) * np.maximum(0.0, y2 - y1)
    area_a = max(0.0, (box_a[2] - box_a[0]) * (box_a[3] - box_a[1]))
    area_b = np.maximum(0.0, (boxes_b[:, 2] - boxes_b[:, 0]) * (boxes_b[:, 3] - boxes_b[:, 1]))
    return inter / np.maximum(area_a + area_b - inter, 1e-6)


def find_contiguous_segments(mask: np.ndarray, min_len: int = 1) -> list[tuple[int, int]]:
    """Return list of [start, end) contiguous True intervals with length >= min_len."""
    segs = []
    n = len(mask)
    i = 0
    while i < n:
        if mask[i]:
            j = i + 1
            while j < n and mask[j]:
                j += 1
            if (j - i) >= min_len:
                segs.append((i, j))
            i = j
        else:
            i += 1
    return segs


def _build_difference_operator(length: int, order: int) -> csc_matrix:
    """Build exact finite-difference matrix D_k of shape (max(0, L - k), L)."""
    if length <= order:
        return csc_matrix((0, length), dtype=np.float64)
    coeffs = [((-1) ** (order - k)) * comb(order, k, exact=True) for k in range(order + 1)]
    return diags(coeffs, offsets=list(range(order + 1)), shape=(length - order, length), format="csc", dtype=np.float64)


def _variational_reg_1d(
    length: int,
    cutoff_hz: float,
    fps: float = TARGET_FPS,
    accel_weight: float = 0.12,
) -> csc_matrix:
    """
    1D free-boundary variational differential operator matching an 8th-order zero-phase low-pass
    cutoff frequency `cutoff_hz` ((2*sin(pi*fc/fps))^-8 D_4^T D_4) plus 2nd-order boundary damping.
    """
    s_om = 2.0 * np.sin(np.pi * cutoff_hz / fps)
    lam4 = float(s_om ** (-8))
    lam2 = float(accel_weight * (s_om ** (-4)))
    d2 = _build_difference_operator(length, 2)
    d4 = _build_difference_operator(length, 4)
    return lam2 * (d2.T @ d2) + lam4 * (d4.T @ d4) + 1e-7 * speye(length, format="csc", dtype=np.float64)


def variational_smooth_nd(
    arr: np.ndarray,
    cutoff_hz: float,
    observed: np.ndarray | None = None,
    fps: float = TARGET_FPS,
) -> np.ndarray:
    """Free-boundary zero-phase variational smoothing along axis=0 for arbitrary array shapes."""
    length = len(arr)
    if length <= 2:
        return arr.copy()
    orig_shape = arr.shape
    flat = arr.astype(np.float64).reshape(length, -1)
    # A short gap is part of the output timeline, but its rejected measurements
    # must not pull neighboring frames away from the observed trajectory.
    if observed is None:
        measured = speye(length, format="csc")
    else:
        measured = diags(observed.astype(np.float64), format="csc")
        flat[~observed] = 0.0
    lhs = measured + _variational_reg_1d(length, cutoff_hz=cutoff_hz, fps=fps)
    sol = spsolve(lhs, flat)
    return np.asarray(sol, dtype=np.float64).reshape(orig_shape).astype(arr.dtype)


def variational_smooth_so3(
    R_seq: np.ndarray,
    cutoff_hz: float,
    observed: np.ndarray | None = None,
    fps: float = TARGET_FPS,
) -> np.ndarray:
    """Free-boundary zero-phase variational smoothing on SO(3) via chordal space + SVD projection."""
    m_filt = variational_smooth_nd(R_seq.astype(np.float64), cutoff_hz=cutoff_hz, observed=observed, fps=fps)
    return project_to_so3(torch.from_numpy(m_filt.astype(np.float32))).numpy()


def virtual_perspective_crop(
    frame_bgr: np.ndarray,
    box_xyxy: np.ndarray,
    K_inv: np.ndarray,
    rescale: float,
    out_size: int = 256,
    do_flip: bool = False,
) -> tuple[torch.Tensor, np.ndarray, float]:
    """
    Exact intrinsics-rectified virtual perspective camera crop (H = K_virt @ R_ray^T @ K^{-1}).
    Rotates a virtual pinhole camera onto the hand's 3D viewing ray, eliminating wide-angle corner
    keystoning and radial-to-plane Z_c = r * cos(theta) depth bias.
    """
    x1, y1, x2, y2 = float(box_xyxy[0]), float(box_xyxy[1]), float(box_xyxy[2]), float(box_xyxy[3])
    cx, cy = 0.5 * (x1 + x2), 0.5 * (y1 + y2)

    ray_c = K_inv @ np.array([cx, cy, 1.0], dtype=np.float64)
    z_virt = ray_c / max(np.linalg.norm(ray_c), 1e-12)
    y_cam = np.array([0.0, 1.0, 0.0], dtype=np.float64)
    x_virt = np.cross(y_cam, z_virt)
    if np.linalg.norm(x_virt) < 1e-6:
        x_virt = np.array([1.0, 0.0, 0.0], dtype=np.float64)
    else:
        x_virt /= np.linalg.norm(x_virt)
    y_virt = np.cross(z_virt, x_virt)
    y_virt /= np.linalg.norm(y_virt)
    R_ray = np.stack([x_virt, y_virt, z_virt], axis=-1)

    pts_px = np.array(
        [
            [x1, y1, 1.0], [x2, y1, 1.0], [x2, y2, 1.0], [x1, y2, 1.0],
            [cx, y1, 1.0], [cx, y2, 1.0], [x1, cy, 1.0], [x2, cy, 1.0],
        ],
        dtype=np.float64,
    )
    q = (R_ray.T @ K_inv @ pts_px.T).T
    qz = np.maximum(q[:, 2], 1e-4)
    tx_max = float(np.max(np.abs(q[:, 0] / qz)))
    ty_max = float(np.max(np.abs(q[:, 1] / qz)))

    tan_half = rescale * max(ty_max, (256.0 / 192.0) * tx_max, 1e-3)
    f_virt = (0.5 * float(out_size)) / tan_half
    c_px = 0.5 * float(out_size - 1)

    K_virt = np.array(
        [
            [-f_virt if do_flip else f_virt, 0.0, c_px],
            [0.0, f_virt, c_px],
            [0.0, 0.0, 1.0],
        ],
        dtype=np.float64,
    )
    H_mat = (K_virt @ R_ray.T @ K_inv).astype(np.float32)

    patch_bgr = cv2.warpPerspective(
        frame_bgr,
        H_mat,
        (out_size, out_size),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(0, 0, 0),
    )
    patch_rgb = patch_bgr[:, :, ::-1].astype(np.float32) * (1.0 / 255.0)
    norm = (patch_rgb - IMG_NORM_MEAN) / IMG_NORM_STD
    return torch.from_numpy(norm.transpose(2, 0, 1)), R_ray.astype(np.float32), float(f_virt)


def compute_distal_cap_radii_m(mano_layer: MANO, beta: np.ndarray, device: torch.device) -> np.ndarray:
    """
    Analytically compute the 5 fingertip hemispherical mesh-cap cross-sectional radii (in meters)
    directly from the MANO mesh vertices skinned to each distal phalanx bone for shape `beta`.
    Converts exterior nail/skin tip vertices into interior 3D fingertip centers with zero learned parameters.
    """
    with torch.no_grad():
        eye1 = torch.eye(3, device=device).view(1, 1, 3, 3)
        eye15 = eye1.expand(1, 15, 3, 3).clone()
        b_t = torch.from_numpy(beta).to(device).view(1, 10)
        out = mano_layer(
            global_orient=eye1,
            hand_pose=eye15,
            betas=b_t,
            transl=torch.zeros((1, 3), device=device),
            pose2rot=False,
        )
        V = out.vertices[0].cpu().numpy()
        J = out.joints[0].cpu().numpy()
        W = mano_layer.lbs_weights.detach().cpu().numpy()

    bone_owner = W.argmax(axis=1)
    radii = np.zeros(5, dtype=np.float32)
    for idx, (tip_op, dip_op, mano_b) in enumerate(DISTAL_PHALANX_SPECS):
        verts_b = V[bone_owner == mano_b]
        axis = J[tip_op] - J[dip_op]
        L = max(float(np.linalg.norm(axis)), 1e-6)
        u = axis / L
        proj = (verts_b - J[dip_op]) @ u
        perp = np.linalg.norm((verts_b - J[dip_op]) - proj[:, None] * u[None, :], axis=-1)
        radii[idx] = float(np.median(perp))
    return radii


def surface_tips_to_interior_centers(joints_21: np.ndarray, cap_radii_m: np.ndarray) -> np.ndarray:
    """Retract the 5 exterior MANO surface tip vertices inward along each distal phalanx axis by its mesh radius."""
    out = joints_21.copy()
    for idx, (tip_op, dip_op, _) in enumerate(DISTAL_PHALANX_SPECS):
        vec = out[:, tip_op] - out[:, dip_op]
        norm = np.maximum(np.linalg.norm(vec, axis=-1, keepdims=True), 1e-6)
        # Clamp retraction to at most 45% of distal segment length for physical safety
        retract = np.minimum(cap_radii_m[idx], 0.45 * norm[:, 0])[:, None]
        out[:, tip_op] = out[:, tip_op] - retract * (vec / norm)
    return out


class DroidArgs:
    """Minimal configuration object for DROID-SLAM."""
    def __init__(self, weights_path: str, image_size: list[int], buffer_size: int = 512):
        self.weights = weights_path
        self.image_size = image_size
        self.buffer = buffer_size
        self.stereo = False
        self.upsample = True
        self.disable_vis = True
        self.beta = 0.3
        self.filter_thresh = 1.75
        self.warmup = 8
        self.keyframe_thresh = 3.5
        self.frontend_thresh = 16.0
        self.frontend_window = 25
        self.frontend_radius = 2
        self.frontend_nms = 1
        self.backend_thresh = 22.0
        self.backend_radius = 2
        self.backend_nms = 3


class Monocular3DPipeline:
    def __init__(self, hawor_root: Path = HAWOR_ROOT, wilor_root: Path = WILOR_ROOT, device: str = "cuda:0"):
        self.root = Path(hawor_root).resolve()
        self.wilor_root = Path(wilor_root).resolve()
        self.device = torch.device(device)

        with pushd(self.root):
            self.detector = YOLO(str(self.root / "weights/external/detector.pt"))

            ckpt_path = self.root / "weights/hawor/checkpoints/hawor.ckpt"
            cfg_path = self.root / "weights/hawor/model_config.yaml"
            model_cfg = get_hawor_config(str(cfg_path), update_cachedir=True)
            if (model_cfg.MODEL.BACKBONE.TYPE == "vit") and ("BBOX_SHAPE" not in model_cfg.MODEL):
                model_cfg.defrost()
                model_cfg.MODEL.BBOX_SHAPE = [192, 256]
                model_cfg.freeze()
            self.hawor = HAWOR.load_from_checkpoint(str(ckpt_path), strict=False, cfg=model_cfg)
            self.hawor = self.hawor.to(self.device).eval()

            self.mano_right = MANO(
                data_dir=str(self.root / "_DATA/data/"),
                model_path=str(self.root / "_DATA/data/mano"),
                gender="neutral",
                num_hand_joints=15,
                create_body_pose=False,
            ).to(self.device).eval()

            self.mano_left = MANO(
                data_dir=str(self.root / "_DATA/data_left/"),
                model_path=str(self.root / "_DATA/data_left/mano_left"),
                gender="neutral",
                num_hand_joints=15,
                create_body_pose=False,
                is_rhand=False,
            ).to(self.device).eval()
            self.mano_left.shapedirs[:, 0, :] *= -1.0

            self.metric3d = Metric3D(
                str(self.root / "thirdparty/Metric3D/weights/metric_depth_vit_large_800k.pth")
            )
            self.droid_weights = str(self.root / "weights/external/droid.pth")

        with pushd(self.wilor_root):
            w_cfg = get_wilor_config(str(self.wilor_root / "pretrained_models/model_config.yaml"), update_cachedir=True)
            w_cfg.defrost()
            w_cfg.MODEL.BBOX_SHAPE = [192, 256]
            if "PRETRAINED_WEIGHTS" in w_cfg.MODEL.BACKBONE:
                w_cfg.MODEL.BACKBONE.pop("PRETRAINED_WEIGHTS")
            w_cfg.MANO.DATA_DIR = "./mano_data/"
            w_cfg.MANO.MODEL_PATH = "./mano_data/"
            w_cfg.MANO.MEAN_PARAMS = "./mano_data/mano_mean_params.npz"
            w_cfg.freeze()
            self.wilor = WiLoR.load_from_checkpoint(
                str(self.wilor_root / "pretrained_models/wilor_final.ckpt"),
                strict=False,
                cfg=w_cfg,
                init_renderer=False,
            ).to(self.device).eval()

    @staticmethod
    def read_video_bgr_30fps(mp4_path: str) -> np.ndarray:
        """Read input RGB video and standardize onto an exact 30.0 Hz frame timeline."""
        cap = cv2.VideoCapture(mp4_path)
        if not cap.isOpened():
            raise RuntimeError(f"Failed to open video: {mp4_path}")
        src_fps = float(cap.get(cv2.CAP_PROP_FPS))
        if not np.isfinite(src_fps) or src_fps <= 1.0:
            cap.release()
            raise RuntimeError(f"Invalid source video FPS ({src_fps}) in {mp4_path}")

        frames = []
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            frames.append(frame)
        cap.release()
        if not frames:
            raise RuntimeError(f"Video contains 0 frames: {mp4_path}")

        if abs(src_fps - TARGET_FPS) > 0.5:
            n_src = len(frames)
            n_out = max(1, int(round(n_src * (TARGET_FPS / src_fps))))
            src_idx = np.clip(np.round(np.arange(n_out) * (src_fps / TARGET_FPS)).astype(int), 0, n_src - 1)
            frames = [frames[i] for i in src_idx]
        out = np.empty((len(frames), *frames[0].shape), dtype=frames[0].dtype)
        for i in range(len(frames)):
            out[i] = frames[i]
            frames[i] = None
        return out

    def detect_and_associate_hands(
        self,
        frames_bgr: np.ndarray,
        det_conf: float = 0.42,
        max_gap_frames: int = 6,
        min_seg_frames: int = 10,
    ) -> dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]]:
        """
        Batched YOLO hand detection with cross-handedness duplicate NMS (preventing opposite-class
        ghost boxes on the same physical hand) and short occlusion-gap bridging.
        Returns {side: (boxes_xyxyc (T, 5), track_valid (T,), raw_detected (T,))}.
        """
        T = len(frames_bgr)
        raw_boxes = {"left": np.zeros((T, 5), dtype=np.float32), "right": np.zeros((T, 5), dtype=np.float32)}
        raw_det = {"left": np.zeros(T, dtype=bool), "right": np.zeros(T, dtype=bool)}

        prev_box = {"left": None, "right": None}
        prev_t = {"left": -1000, "right": -1000}

        for start in range(0, T, 32):
            batch_imgs = [frames_bgr[i] for i in range(start, min(T, start + 32))]
            with torch.no_grad(), torch.amp.autocast("cuda", enabled=True):
                preds = self.detector.predict(batch_imgs, conf=det_conf, imgsz=640, verbose=False)

            for local_i, res in enumerate(preds):
                t = start + local_i
                if res.boxes is None or len(res.boxes) == 0:
                    continue
                xyxy = res.boxes.xyxy.cpu().numpy()
                conf = res.boxes.conf.cpu().numpy()
                cls = res.boxes.cls.cpu().numpy()

                chosen_side = {}
                for side, target_cls in (("left", 0), ("right", 1)):
                    cand_idx = np.where((cls > 0.5) if target_cls == 1 else (cls <= 0.5))[0]
                    if len(cand_idx) == 0:
                        continue
                    c_boxes = xyxy[cand_idx]
                    c_confs = conf[cand_idx]
                    if prev_box[side] is not None and (t - prev_t[side]) <= max_gap_frames and len(cand_idx) > 1:
                        ious = box_iou_single(prev_box[side], c_boxes)
                        scores = c_confs + 0.30 * ious
                    else:
                        scores = c_confs
                    best = int(np.argmax(scores))
                    chosen_side[side] = (c_boxes[best], float(c_confs[best]))

                if "left" in chosen_side and "right" in chosen_side:
                    bL, cL = chosen_side["left"]
                    bR, cR = chosen_side["right"]
                    if float(box_iou_single(bL, bR[None, :])[0]) > 0.65:
                        if cR >= cL + 0.15:
                            chosen_side.pop("left")
                        elif cL >= cR + 0.15:
                            chosen_side.pop("right")

                for side, (b_best, c_best) in chosen_side.items():
                    raw_boxes[side][t] = np.concatenate([b_best, [c_best]]).astype(np.float32)
                    raw_det[side][t] = True
                    prev_box[side] = b_best
                    prev_t[side] = t

        out = {}
        for side in ("left", "right"):
            boxes = raw_boxes[side].copy()
            det = raw_det[side].copy()
            det_orig = raw_det[side].copy()
            det_indices = np.where(det)[0]
            if len(det_indices) < min_seg_frames:
                out[side] = (boxes, np.zeros(T, dtype=bool), det_orig)
                continue

            for k in range(len(det_indices) - 1):
                i0, i1 = int(det_indices[k]), int(det_indices[k + 1])
                gap = i1 - i0 - 1
                if 0 < gap <= max_gap_frames:
                    for g in range(i0 + 1, i1):
                        alpha = (g - i0) / float(i1 - i0)
                        boxes[g] = (1.0 - alpha) * boxes[i0] + alpha * boxes[i1]
                        det[g] = True

            clean_valid = np.zeros(T, dtype=bool)
            for s0, s1 in find_contiguous_segments(det, min_len=min_seg_frames):
                if (s1 - s0) >= 5:
                    win = min(7, (s1 - s0) if (s1 - s0) % 2 == 1 else (s1 - s0 - 1))
                    if win >= 5:
                        boxes[s0:s1, :4] = savgol_filter(
                            boxes[s0:s1, :4], window_length=win, polyorder=2, axis=0, mode="interp"
                        )
                clean_valid[s0:s1] = True
            out[side] = (boxes, clean_valid, det_orig)

        return out

    @torch.no_grad()
    def _run_hawor_virtual_cam(
        self,
        frames_bgr: np.ndarray,
        tracks: dict,
        K_inv: np.ndarray,
        rescale: float = 1.25,
    ) -> dict:
        """Overlapping 16-frame sliding-window HaWoR inference on virtual-camera homography crops."""
        T = len(frames_bgr)
        tau = np.arange(16, dtype=np.float32)
        hann_w = (np.sin(np.pi * (tau + 0.5) / 16.0) ** 2 + 0.05).astype(np.float32)
        virt_center = np.array([127.5, 127.5], dtype=np.float32)
        virt_scale = 256.0 / 200.0

        hw_res = {}
        for side in ("left", "right"):
            do_flip = side == "left"
            boxes, valid, _ = tracks[side]
            segments = find_contiguous_segments(valid, min_len=10)
            trans_c = np.zeros((T, 3), dtype=np.float32)
            rotmats_c = np.tile(np.eye(3, dtype=np.float32), (T, 16, 1, 1))
            betas_frame = np.zeros((T, 10), dtype=np.float32)

            if not segments:
                hw_res[side] = {
                    "valid": np.zeros(T, dtype=bool),
                    "root_c": np.zeros((T, 3), dtype=np.float32),
                    "root_rot_c": rotmats_c[:, 0],
                    "pose_rot_c": rotmats_c[:, 1:],
                    "beta": np.zeros(10, dtype=np.float32),
                    "joints_c": np.zeros((T, 21, 3), dtype=np.float32),
                }
                continue

            mano_layer = self.mano_left if do_flip else self.mano_right
            for s0, s1 in segments:
                L = s1 - s0
                crop_tensors, R_rays, f_virts = [], [], []
                for i in range(L):
                    ct, R_r, fv = virtual_perspective_crop(
                        frames_bgr[s0 + i], boxes[s0 + i, :4], K_inv, rescale, 256, do_flip
                    )
                    crop_tensors.append(ct)
                    R_rays.append(R_r)
                    f_virts.append(fv)

                crop_tensors = torch.stack(crop_tensors, dim=0)
                R_rays_np = np.stack(R_rays, axis=0)
                f_virts_t = torch.tensor(f_virts, dtype=torch.float32)

                win_starts = [0] if L <= 16 else (list(range(0, L - 16, 8)) + [L - 16])
                b_imgs, b_fv, valid_lens = [], [], []
                for ws in win_starts:
                    we = min(L, ws + 16)
                    vlen = we - ws
                    valid_lens.append(vlen)
                    idx = list(range(ws, we)) + [we - 1] * (16 - vlen)
                    b_imgs.append(crop_tensors[idx])
                    b_fv.append(f_virts_t[idx])

                N_win = len(win_starts)
                b_imgs = torch.stack(b_imgs, dim=0)
                b_fv = torch.stack(b_fv, dim=0)

                acc_trans_v = np.zeros((L, 3), dtype=np.float32)
                acc_rot_v = np.zeros((L, 16, 3, 3), dtype=np.float32)
                acc_beta = np.zeros((L, 10), dtype=np.float32)
                acc_w = np.zeros((L, 1), dtype=np.float32)

                for wb in range(0, N_win, 16):
                    we_b = min(N_win, wb + 16)
                    B_cur = we_b - wb
                    c_virt_t = torch.from_numpy(virt_center).to(self.device).view(1, 1, 2).expand(B_cur, 16, 2).clone()
                    batch_dict = {
                        "img": b_imgs[wb:we_b].to(self.device),
                        "center": c_virt_t.clone(),
                        "scale": torch.full((B_cur, 16), virt_scale, device=self.device, dtype=torch.float32),
                        "img_focal": b_fv[wb:we_b].to(self.device),
                        "img_center": c_virt_t.clone(),
                    }
                    with torch.amp.autocast("cuda", enabled=True):
                        out = self.hawor(batch_dict)["out"]
                    w_rot = out["pred_rotmat"].float().reshape(B_cur, 16, 16, 3, 3).cpu().numpy()
                    w_trs = out["trans_full"].float().reshape(B_cur, 16, 3).cpu().numpy()
                    if do_flip:
                        w_trs[..., 0] *= -1.0
                    w_shp = out["pred_shape"].float().reshape(B_cur, 16, 10).cpu().numpy()
                    for lw in range(B_cur):
                        ws = win_starts[wb + lw]
                        vlen = valid_lens[wb + lw]
                        wv = hann_w[:vlen] if N_win > 1 else np.ones(vlen, dtype=np.float32)
                        acc_trans_v[ws : ws + vlen] += w_trs[lw, :vlen] * wv[:, None]
                        acc_rot_v[ws : ws + vlen] += w_rot[lw, :vlen] * wv[:, None, None, None]
                        acc_beta[ws : ws + vlen] += w_shp[lw, :vlen] * wv[:, None]
                        acc_w[ws : ws + vlen, 0] += wv

                denom = np.maximum(acc_w, 1e-8)
                seg_trans_v = acc_trans_v / denom
                seg_beta = acc_beta / denom
                seg_rot_t = project_to_so3(torch.from_numpy(acc_rot_v / denom[:, :, None, None]))
                if do_flip:
                    aa = rotation_matrix_to_angle_axis(seg_rot_t.reshape(-1, 3, 3)).reshape(L, 16, 3)
                    aa[..., 1] *= -1.0
                    aa[..., 2] *= -1.0
                    seg_rot_t = angle_axis_to_rotation_matrix(aa.reshape(-1, 3)).reshape(L, 16, 3, 3)
                seg_rot_np = seg_rot_t.numpy()

                eye1 = torch.eye(3, device=self.device).view(1, 1, 3, 3)
                eye15 = eye1.expand(1, 15, 3, 3).clone()
                b_seg = np.median(seg_beta, axis=0).astype(np.float32)
                j0 = mano_layer(
                    global_orient=eye1,
                    hand_pose=eye15,
                    betas=torch.from_numpy(b_seg).to(self.device).view(1, 10),
                    transl=torch.zeros((1, 3), device=self.device),
                    pose2rot=False,
                ).joints[0, 0].cpu().numpy()

                seg_root_real = np.einsum("nij,nj->ni", R_rays_np, seg_trans_v + j0[None, :])
                seg_rot_np[:, 0] = np.einsum("nij,njk->nik", R_rays_np, seg_rot_np[:, 0])

                trans_c[s0:s1] = seg_root_real - j0[None, :]
                betas_frame[s0:s1] = seg_beta
                rotmats_c[s0:s1] = seg_rot_np

            v_idx = np.where(valid)[0]
            beta_const = np.median(betas_frame[v_idx], axis=0).astype(np.float32)
            Nv = len(v_idx)
            b_t = torch.from_numpy(beta_const).to(self.device).view(1, 10)
            mo = mano_layer(
                global_orient=torch.from_numpy(rotmats_c[v_idx, 0:1]).to(self.device),
                hand_pose=torch.from_numpy(rotmats_c[v_idx, 1:]).to(self.device),
                betas=b_t.expand(Nv, 10),
                transl=torch.from_numpy(trans_c[v_idx]).to(self.device),
                pose2rot=False,
            )
            joints_c = np.zeros((T, 21, 3), dtype=np.float32)
            joints_c[v_idx] = mo.joints.cpu().numpy()
            root_c = np.zeros((T, 3), dtype=np.float32)
            root_c[v_idx] = joints_c[v_idx, 0]
            hw_res[side] = {
                "valid": valid,
                "root_c": root_c,
                "root_rot_c": rotmats_c[:, 0],
                "pose_rot_c": rotmats_c[:, 1:],
                "beta": beta_const,
                "joints_c": joints_c,
            }
        return hw_res

    @torch.no_grad()
    def reconstruct_hands_camera_space(
        self,
        frames_bgr: np.ndarray,
        tracks: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
        K: np.ndarray,
    ) -> dict:
        """
        Virtual-camera spatial-temporal 3D MANO reconstruction:
          1. Run 16-frame temporal HaWoR and sub-pixel spatial WiLoR on homography-rectified crops.
          2. Solve 6-DoF Perspective PnP in virtual camera on WiLoR's 21 2D keypoints under true K_virt.
          3. Fuse temporal & spatial wrist/finger rotations on SO(3) and radial wrist distance along the PnP ray.
          4. Gate unobservable frames via 100% blind FOV bounds + epistemic spatial-temporal agreement.
        """
        T, H, W, _ = frames_bgr.shape
        K_f64 = K.astype(np.float64)
        K_inv = np.linalg.inv(K_f64)

        hw_res = self._run_hawor_virtual_cam(frames_bgr, tracks, K_inv, rescale=1.25)

        cam_res = {}
        for side in ("left", "right"):
            do_flip = side == "left"
            boxes, trk_valid, raw_det = tracks[side]
            valid = trk_valid & hw_res[side]["valid"]
            v_idx = np.where(valid)[0]

            if len(v_idx) == 0:
                cam_res[side] = {
                    "valid": np.zeros(T, dtype=bool),
                    "observed": np.zeros(T, dtype=bool),
                    "export_valid": np.zeros(T, dtype=bool),
                    "root_c": np.zeros((T, 3), dtype=np.float32),
                    "root_rot_c": np.tile(np.eye(3, dtype=np.float32), (T, 1, 1)),
                    "pose_rot_c": np.tile(np.eye(3, dtype=np.float32), (T, 15, 1, 1)),
                    "beta": np.zeros(10, dtype=np.float32),
                    "cap_radii_m": np.zeros(5, dtype=np.float32),
                    "joints_c": np.zeros((T, 21, 3), dtype=np.float32),
                    "valid_indices": v_idx,
                    "verts_valid_c": None,
                }
                continue

            Nv = len(v_idx)
            crops, R_rays, f_virts = [], [], []
            for t in v_idx:
                ct, R_r, fv = virtual_perspective_crop(
                    frames_bgr[t], boxes[t, :4], K_inv, rescale=1.65, out_size=256, do_flip=do_flip
                )
                crops.append(ct)
                R_rays.append(R_r)
                f_virts.append(fv)

            crops_t = torch.stack(crops, dim=0)
            R_rays_np = np.stack(R_rays, axis=0)
            fv_np = np.array(f_virts, dtype=np.float32)

            all_go, all_hp, all_betas, all_cam, all_kp2d = [], [], [], [], []
            for s in range(0, Nv, 64):
                e = min(Nv, s + 64)
                with torch.amp.autocast("cuda", enabled=True):
                    out = self.wilor({"img": crops_t[s:e].to(self.device)})
                mp_out = out["pred_mano_params"]
                all_go.append(mp_out["global_orient"].float().cpu())
                all_hp.append(mp_out["hand_pose"].float().cpu())
                all_betas.append(mp_out["betas"].float().cpu())
                all_cam.append(out["pred_cam"].float().cpu())
                all_kp2d.append(out["pred_keypoints_2d"].float().cpu())

            go = torch.cat(all_go, dim=0)
            hp = torch.cat(all_hp, dim=0)
            betas_w = torch.cat(all_betas, dim=0)
            pcam = torch.cat(all_cam, dim=0).numpy()
            kp2d = torch.cat(all_kp2d, dim=0).numpy()

            rot16_w = torch.cat([go, hp], dim=1)
            if do_flip:
                pcam[:, 1] *= -1.0
                kp2d[:, :, 0] *= -1.0
                aa = rotation_matrix_to_angle_axis(rot16_w.reshape(-1, 3, 3)).reshape(Nv, 16, 3)
                aa[..., 1] *= -1.0
                aa[..., 2] *= -1.0
                rot16_w = angle_axis_to_rotation_matrix(aa.reshape(-1, 3)).reshape(Nv, 16, 3, 3)

            rot16_w_np = rot16_w.numpy()
            mano_layer = self.mano_left if do_flip else self.mano_right
            beta_w_med = np.median(betas_w.numpy(), axis=0).astype(np.float32)
            # In MANO, negative beta[0] enlarges the palm; WiLoR's beta is closer to true human hand scale (~91-94mm)
            beta_const = (0.75 * beta_w_med + 0.25 * hw_res[side]["beta"]).astype(np.float32)
            cap_radii_m = compute_distal_cap_radii_m(mano_layer, beta_const, self.device)

            eye1 = torch.eye(3, device=self.device).view(1, 1, 3, 3)
            eye15 = eye1.expand(1, 15, 3, 3).clone()
            b_t = torch.from_numpy(beta_const).to(self.device).view(1, 10)
            j0 = mano_layer(
                global_orient=eye1,
                hand_pose=eye15,
                betas=b_t,
                transl=torch.zeros((1, 3), device=self.device),
                pose2rot=False,
            ).joints[0, 0].cpu().numpy()

            # Solve 6-DoF Perspective PnP on WiLoR's self-consistent (rel_loc_w, uv_virt) pair under K_virt
            joints_zero_w = mano_layer(
                global_orient=eye1.expand(Nv, 1, 3, 3),
                hand_pose=torch.from_numpy(rot16_w_np[:, 1:]).to(self.device),
                betas=b_t.expand(Nv, 10),
                transl=torch.zeros((Nv, 3), device=self.device),
                pose2rot=False,
            ).joints.cpu().numpy()
            rel_loc_w = (joints_zero_w - j0[None, None, :]).astype(np.float64)

            tz_v = 2.0 * fv_np / (256.0 * pcam[:, 0] + 1e-9)
            t_virt_wp = np.stack([pcam[:, 1], pcam[:, 2], tz_v], axis=-1).astype(np.float32)
            uv_virt = (127.5 + 256.0 * kp2d).astype(np.float64)

            R_w_pnp_c = np.zeros((Nv, 3, 3), dtype=np.float32)
            pw_w_pnp_c = np.zeros((Nv, 3), dtype=np.float32)
            pnp_ok = np.zeros(Nv, dtype=bool)
            dist_z = np.zeros((4, 1), dtype=np.float64)

            for i in range(Nv):
                fv = float(fv_np[i])
                Kv = np.array([[fv, 0.0, 127.5], [0.0, fv, 127.5], [0.0, 0.0, 1.0]], dtype=np.float64)
                R0 = rot16_w_np[i, 0].astype(np.float64)
                pw0 = (t_virt_wp[i] + j0).astype(np.float64)
                rvec0, _ = cv2.Rodrigues(R0)
                ok, rvec, tvec = cv2.solvePnP(
                    rel_loc_w[i], uv_virt[i], Kv, dist_z, rvec0, pw0.reshape(3, 1), True, cv2.SOLVEPNP_ITERATIVE
                )
                if ok and 0.10 <= float(tvec[2, 0]) <= 2.0:
                    R_opt, _ = cv2.Rodrigues(rvec)
                    if 0.5 * (np.trace(R0.T @ R_opt) - 1.0) >= np.cos(np.radians(35.0)):
                        R_w_pnp_c[i] = R_rays_np[i] @ R_opt.astype(np.float32)
                        pw_w_pnp_c[i] = R_rays_np[i] @ tvec[:, 0].astype(np.float32)
                        pnp_ok[i] = True
                if not pnp_ok[i]:
                    R_w_pnp_c[i] = hw_res[side]["root_rot_c"][v_idx[i]]
                    pw_w_pnp_c[i] = hw_res[side]["root_c"][v_idx[i]]

            # Blind epistemic 3D articulation disagreement (mm) between spatial WiLoR-PnP and temporal HaWoR
            jw_c_only = mano_layer(
                global_orient=torch.from_numpy(R_w_pnp_c).unsqueeze(1).to(self.device),
                hand_pose=torch.from_numpy(rot16_w_np[:, 1:]).to(self.device),
                betas=b_t.expand(Nv, 10),
                transl=torch.zeros((Nv, 3), device=self.device),
                pose2rot=False,
            ).joints.cpu().numpy()
            jw_rel = jw_c_only[:, 1:] - jw_c_only[:, 0:1]
            jh_c = hw_res[side]["joints_c"][v_idx]
            jh_rel = jh_c[:, 1:] - jh_c[:, 0:1]
            disagree_mm = np.linalg.norm(jw_rel - jh_rel, axis=-1).mean(axis=-1) * 1000.0

            # Complementary SO(3) wrist/finger rotation & radial ray fusion
            root_R_fused = project_to_so3(
                torch.from_numpy(0.55 * R_w_pnp_c + 0.45 * hw_res[side]["root_rot_c"][v_idx])
            ).numpy()
            pose_R_fused = project_to_so3(
                torch.from_numpy(0.45 * rot16_w_np[:, 1:] + 0.55 * hw_res[side]["pose_rot_c"][v_idx])
            ).numpy()

            pw_hw_c = hw_res[side]["root_c"][v_idx]
            norm_w = np.maximum(np.linalg.norm(pw_w_pnp_c, axis=-1, keepdims=True), 1e-6)
            norm_h = np.linalg.norm(pw_hw_c, axis=-1, keepdims=True)
            pw_fused_c = (pw_w_pnp_c / norm_w) * (0.60 * norm_h + 0.40 * norm_w)

            root_c_all = np.zeros((T, 3), dtype=np.float32)
            rm_root = np.tile(np.eye(3, dtype=np.float32), (T, 1, 1))
            rm_pose = np.tile(np.eye(3, dtype=np.float32), (T, 15, 1, 1))
            root_c_all[v_idx] = pw_fused_c
            rm_root[v_idx] = root_R_fused
            rm_pose[v_idx] = pose_R_fused

            mo = mano_layer(
                global_orient=torch.from_numpy(rm_root[v_idx]).unsqueeze(1).to(self.device),
                hand_pose=torch.from_numpy(rm_pose[v_idx]).to(self.device),
                betas=b_t.expand(Nv, 10),
                transl=torch.from_numpy(pw_fused_c - j0[None, :]).to(self.device),
                pose2rot=False,
            )
            jc_raw = mo.joints.cpu().numpy()
            jc_anat = surface_tips_to_interior_centers(jc_raw, cap_radii_m)
            joints_c = np.zeros((T, 21, 3), dtype=np.float32)
            joints_c[v_idx] = jc_anat

            # 100% blind resolution-proportional FOV + PnP convergence + epistemic agreement gate
            z = jc_anat[:, :, 2]
            z_ok = (z[:, 0] >= 0.14) & (z[:, 0] <= 1.15) & (z > 0.08).all(axis=1)
            u = float(K[0, 0]) * jc_anat[:, :, 0] / np.maximum(z, 1e-4) + float(K[0, 2])
            v = float(K[1, 1]) * jc_anat[:, :, 1] / np.maximum(z, 1e-4) + float(K[1, 2])
            min_dim = float(min(H, W))
            fov_pad = 0.010 * min_dim
            edge_pad = 0.004 * min_dim
            fingers_in = (
                (u[:, 1:] >= fov_pad).all(axis=1)
                & (u[:, 1:] <= W - fov_pad).all(axis=1)
                & (v[:, 1:] >= fov_pad).all(axis=1)
                & (v[:, 1:] <= H - fov_pad).all(axis=1)
            )
            wrist_in = (
                (u[:, 0] >= edge_pad)
                & (u[:, 0] <= W - edge_pad)
                & (v[:, 0] >= edge_pad)
                & (v[:, 0] <= H + 0.015 * min_dim)
            )
            conf_ok = raw_det[v_idx] & (boxes[v_idx, 4] >= 0.48)
            epist_ok = disagree_mm <= 29.0

            observed = np.zeros(T, dtype=bool)
            observed[v_idx] = pnp_ok & z_ok & fingers_in & wrist_in & conf_ok & epist_ok
            pnp_valid_mask = np.zeros(T, dtype=bool)
            pnp_valid_mask[v_idx] = pnp_ok

            export_valid = np.zeros(T, dtype=bool)
            g_idx = np.where(observed)[0]
            if len(g_idx) >= 17:
                bridged = observed.copy()
                for k in range(len(g_idx) - 1):
                    i0, i1 = int(g_idx[k]), int(g_idx[k + 1])
                    if 0 < (i1 - i0 - 1) <= 4 and pnp_valid_mask[i0 + 1 : i1].all():
                        bridged[i0 + 1 : i1] = True
                for s0, s1 in find_contiguous_segments(bridged, min_len=17):
                    export_valid[s0:s1] = True

            cam_res[side] = {
                "valid": valid,
                "observed": observed & valid,
                "export_valid": export_valid & valid,
                "root_c": root_c_all,
                "root_rot_c": rm_root,
                "pose_rot_c": rm_pose,
                "beta": beta_const,
                "cap_radii_m": cap_radii_m,
                "joints_c": joints_c,
                "valid_indices": v_idx,
                "verts_valid_c": mo.vertices.cpu().numpy(),
            }

        return cam_res

    def build_dynamic_hand_masks(
        self,
        cam_res: dict,
        intr_slam: np.ndarray,
        slam_hw: tuple[int, int],
    ) -> np.ndarray:
        """Project 3D MANO hand meshes into 2D at SLAM resolution, dilating to mask moving hands & held objects."""
        Hs, Ws = slam_hw
        fx_s, fy_s, cx_s, cy_s = intr_slam

        T = len(cam_res["right"]["valid"])
        masks = np.zeros((T, Hs, Ws), dtype=np.uint8)
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19))

        for side in ("left", "right"):
            if not cam_res[side]["valid"].any():
                continue
            v_idx = cam_res[side]["valid_indices"]
            verts_all = cam_res[side]["verts_valid_c"]
            for k, t in enumerate(v_idx):
                pts = verts_all[k]
                z = pts[:, 2]
                good = z > 0.05
                if good.sum() < 8:
                    continue
                u = (fx_s * pts[good, 0] / z[good] + cx_s).astype(np.int32)
                v = (fy_s * pts[good, 1] / z[good] + cy_s).astype(np.int32)
                uv = np.stack([np.clip(u, 0, Ws - 1), np.clip(v, 0, Hs - 1)], axis=-1)
                hull = cv2.convexHull(uv)
                cv2.fillConvexPoly(masks[t], hull, 1)

        for t in range(T):
            if masks[t].any():
                masks[t] = cv2.dilate(masks[t], kernel, iterations=1)

        return masks

    @torch.no_grad()
    def estimate_metric_camera_and_gravity(
        self,
        frames_bgr: np.ndarray,
        K: np.ndarray,
        cam_res: dict,
    ) -> np.ndarray:
        """
        Masked Metric RGB-D DROID-SLAM + Multi-Keyframe Horizontal Support Gravity Alignment:
          1. Masked frontend tracking with zeroed disps_sens across keyframe pruning.
          2. Metric3D v2-L depth evaluation with exact K on surviving keyframes (+ reference frames).
          3. Metric depth anchoring across all keyframe regimes, RGB-D global BA, and unmasked PoseTrajectoryFiller.
          4. Multi-keyframe static background 3D plane normal mode alignment (+Z anti-gravity).
        """
        T, H0, W0, _ = frames_bgr.shape
        scale_slam = np.sqrt((384.0 * 512.0) / float(H0 * W0))
        h1, w1 = int(H0 * scale_slam), int(W0 * scale_slam)
        Hs, Ws = h1 - (h1 % 8), w1 - (w1 % 8)

        calib_orig = np.array([K[0, 0], K[1, 1], K[0, 2], K[1, 2]], dtype=np.float32)
        intr_slam_np = np.array(
            [K[0, 0] * (w1 / W0), K[1, 1] * (h1 / H0), K[0, 2] * (w1 / W0), K[1, 2] * (h1 / H0)],
            dtype=np.float32,
        )
        intr_slam = torch.from_numpy(intr_slam_np)

        hand_masks = self.build_dynamic_hand_masks(cam_res, intr_slam_np, (Hs, Ws))

        slam_imgs_raw = []
        slam_imgs_masked = []
        conf_msks = []
        gh, gw = Hs // 8, Ws // 8
        for t in range(T):
            im_r = cv2.resize(frames_bgr[t], (w1, h1))[:Hs, :Ws]
            im_t = torch.from_numpy(im_r).permute(2, 0, 1)
            m_t = torch.from_numpy(hand_masks[t])
            slam_imgs_raw.append(im_t.unsqueeze(0))
            slam_imgs_masked.append((im_t * (m_t == 0).unsqueeze(0)).unsqueeze(0))
            cm = cv2.resize(hand_masks[t].astype(np.float32), (gw, gh), interpolation=cv2.INTER_AREA)
            conf_msks.append(torch.from_numpy(cm).float())

        d_args = DroidArgs(self.droid_weights, [Hs, Ws], buffer_size=max(512, T + 64))
        droid = Droid(d_args)
        for t in range(T):
            droid.track(t, slam_imgs_masked[t], depth=None, intrinsics=intr_slam, mask=conf_msks[t])

        n_kf = int(droid.video.counter.value)
        if n_kf < 1:
            raise RuntimeError("DROID-SLAM produced 0 surviving keyframes")
        kf_tstamps = [int(x) for x in droid.video.tstamp[:n_kf].cpu().numpy().round().astype(int)]
        grav_extra = [0, T // 2, T - 1] if T >= 3 else [0]
        eval_depth_frames = sorted(set(kf_tstamps + grav_extra))

        raw_depths_slam: dict[int, np.ndarray] = {}
        for t_d in eval_depth_frames:
            rgb_t = frames_bgr[t_d, :, :, ::-1]
            d_full = self.metric3d(rgb_t, calib_orig.copy())
            if d_full.shape[:2] != (H0, W0):
                d_full = cv2.resize(d_full, (W0, H0), interpolation=cv2.INTER_LINEAR)
            d_res = cv2.resize(d_full, (w1, h1), interpolation=cv2.INTER_AREA)[:Hs, :Ws].astype(np.float32)
            raw_depths_slam[t_d] = d_res

        droid.video.disps_sens[:] = 0.0
        for k, t_kf in enumerate(kf_tstamps):
            d_clean = raw_depths_slam[t_kf].copy()
            invalid = (hand_masks[t_kf] > 0) | (d_clean < 0.20) | (d_clean > 5.0) | (~np.isfinite(d_clean))
            d_clean[invalid] = 0.0
            d_sub = torch.from_numpy(d_clean[3::8, 3::8]).to(droid.video.disps_sens.device)
            sens_k = torch.where(d_sub > 0, 1.0 / d_sub, torch.zeros_like(d_sub))
            droid.video.disps_sens[k] = sens_k

        if n_kf < d_args.warmup:
            for k in range(n_kf):
                sens_k = droid.video.disps_sens[k]
                pos_vals = sens_k[sens_k > 0]
                if len(pos_vals) == 0:
                    raise RuntimeError(f"Zero valid background metric depth pixels on keyframe {k}")
                droid.video.disps[k] = torch.where(sens_k > 0, sens_k, pos_vals.median())
        else:
            sens_all = droid.video.disps_sens[:n_kf]
            disp_all = droid.video.disps[:n_kf]
            valid_g = (sens_all > 0) & (disp_all > 1e-3)
            if valid_g.sum() < 16:
                raise RuntimeError(f"Insufficient metric depth correspondences ({int(valid_g.sum())}) to anchor SLAM scale")
            alpha = (sens_all[valid_g] / disp_all[valid_g]).median()
            droid.video.disps[:n_kf] *= alpha
            droid.video.poses[:n_kf, :3] /= alpha

        raw_stream = ((t, slam_imgs_raw[t], intr_slam) for t in range(T))
        traj = droid.terminate(raw_stream, backend=(n_kf >= 2))

        del droid
        torch.cuda.empty_cache()

        c2w = np.tile(np.eye(4, dtype=np.float64), (T, 1, 1))
        c2w[:, :3, 3] = traj[:, :3].astype(np.float64)
        c2w[:, :3, :3] = quat_xyzw_to_rotmat(traj[:, 3:].astype(np.float64))

        T_grav = self._compute_gravity_alignment(c2w, raw_depths_slam, hand_masks, intr_slam_np)
        c2w_aligned = T_grav[None] @ c2w
        return c2w_aligned.astype(np.float32)

    @staticmethod
    def _compute_gravity_alignment(
        c2w: np.ndarray,
        depths_by_frame: dict[int, np.ndarray],
        hand_masks: np.ndarray,
        intr_slam: np.ndarray,
    ) -> np.ndarray:
        """
        Estimate gravity-aligned static world frame (+X frame-0 horizontal forward, +Y left, +Z up)
        by pooling static background 3D surface normals across keyframes in SLAM world space.
        """
        fx, fy, cx, cy = intr_slam
        pooled_normals = []
        for t_d, depth_t in depths_by_frame.items():
            Hs, Ws = depth_t.shape
            d_sub = cv2.GaussianBlur(depth_t, (5, 5), 0.8)[::4, ::4]
            m_sub = hand_masks[t_d][::4, ::4]
            vv, uu = np.meshgrid(np.arange(0, Hs, 4), np.arange(0, Ws, 4), indexing="ij")
            P = np.stack([(uu - cx) * d_sub / fx, (vv - cy) * d_sub / fy, d_sub], axis=-1)
            valid = (m_sub == 0) & (d_sub > 0.25) & (d_sub < 3.6) & np.isfinite(d_sub)

            v_quad = valid[:-1, :-1] & valid[1:, :-1] & valid[:-1, 1:]
            if v_quad.sum() < 20:
                continue
            dx = P[:-1, 1:][v_quad] - P[:-1, :-1][v_quad]
            dy = P[1:, :-1][v_quad] - P[:-1, :-1][v_quad]
            n_cam = np.cross(dy, dx)
            n_len = np.linalg.norm(n_cam, axis=-1, keepdims=True)
            good_n = (n_len[:, 0] > 1e-6) & (np.linalg.norm(dx, axis=-1) < 0.08) & (np.linalg.norm(dy, axis=-1) < 0.08)
            if good_n.sum() < 10:
                continue
            nc = n_cam[good_n] / n_len[good_n]
            # Physical head-posture support filter in camera space:
            # excludes vertical walls facing camera (where nc[:, 1] >= +sin(pitch) >= 0) while covering [-15, +81] deg head pitch!
            upward_cam = (np.abs(nc[:, 0]) < 0.45) & (nc[:, 1] < -0.15) & (nc[:, 2] < 0.25)
            if upward_cam.sum() < 8:
                continue
            n_world = nc[upward_cam] @ c2w[t_d, :3, :3].T
            pooled_normals.append(n_world)

        if not pooled_normals:
            raise RuntimeError("No valid horizontal support-plane surface normals found across video keyframes")

        all_n = np.concatenate(pooled_normals, axis=0)
        if len(all_n) < 30:
            raise RuntimeError(f"Insufficient horizontal support-plane surface normals ({len(all_n)} < 30)")

        step = max(1, len(all_n) // 200)
        hyps = all_n[::step]
        inliers = (hyps @ all_n.T) > np.cos(np.radians(9.0))
        best_h = int(np.argmax(inliers.sum(axis=1)))
        if inliers[best_h].sum() < 20:
            raise RuntimeError("Failed to find coherent horizontal support-plane normal mode for gravity alignment")

        refined = all_n[inliers[best_h]].mean(axis=0)
        g_up = refined / max(np.linalg.norm(refined), 1e-8)

        fwd0 = c2w[0, :3, 2]
        fwd_horiz = fwd0 - np.dot(fwd0, g_up) * g_up
        if np.linalg.norm(fwd_horiz) < 1e-4:
            fwd_horiz = c2w[0, :3, 0] - np.dot(c2w[0, :3, 0], g_up) * g_up
        x_w = fwd_horiz / max(np.linalg.norm(fwd_horiz), 1e-8)
        z_w = g_up
        y_w = np.cross(z_w, x_w)
        y_w = y_w / max(np.linalg.norm(y_w), 1e-8)

        T_grav = np.eye(4, dtype=np.float64)
        T_grav[:3, :3] = np.stack([x_w, y_w, z_w], axis=0)
        T_grav[:3, 3] = -(T_grav[:3, :3] @ c2w[0, :3, 3])
        return T_grav

    @torch.no_grad()
    def lift_and_smooth_world_hands(
        self,
        cam_res: dict,
        camera_c2w: np.ndarray,
        wrist_fc_hz: float = 4.0,
        wrist_rot_fc_hz: float = 3.8,
        finger_fc_hz: float = 4.8,
        cam_fc_hz: float = 6.0,
    ) -> dict:
        """Smooth world-space hand tracks independently across valid segments before MANO evaluation."""
        T = len(camera_c2w)
        c2w_sm = camera_c2w.copy().astype(np.float64)
        c2w_sm[:, :3, 3] = variational_smooth_nd(c2w_sm[:, :3, 3], cutoff_hz=cam_fc_hz, fps=TARGET_FPS)
        c2w_sm[:, :3, :3] = variational_smooth_so3(c2w_sm[:, :3, :3].astype(np.float32), cutoff_hz=cam_fc_hz, fps=TARGET_FPS)
        c2w_sm = c2w_sm.astype(np.float32)

        R_c2w = c2w_sm[:, :3, :3]
        t_c2w = c2w_sm[:, :3, 3]
        w2c = np.linalg.inv(c2w_sm.astype(np.float64)).astype(np.float32)
        R_w2c = w2c[:, :3, :3]
        t_w2c = w2c[:, :3, 3]

        out = {"camera_c2w": c2w_sm}
        for side in ("left", "right"):
            mano_layer = self.mano_left if side == "left" else self.mano_right
            track_valid = cam_res[side]["valid"]
            export_valid = cam_res[side]["export_valid"]
            beta = cam_res[side]["beta"]
            cap_radii_m = cam_res[side]["cap_radii_m"]

            # Note: Per UniHand_Preview Human_Data.md Sec. 7, `{side}.trans_w` is the true 3D wrist translation
            # in world frame (`root_w`), NOT smplx's internal `transl = root_w - j0`!
            trans_w = np.zeros((T, 3), dtype=np.float32)
            rot_aa_w = np.zeros((T, 3), dtype=np.float32)
            theta = np.zeros((T, 45), dtype=np.float32)
            beta_seq = np.zeros((T, 10), dtype=np.float32)
            joints_w = np.zeros((T, 21, 3), dtype=np.float32)
            joints_c = np.zeros((T, 21, 3), dtype=np.float32)

            if track_valid.any() and export_valid.any():
                eye1 = torch.eye(3, device=self.device).view(1, 1, 3, 3)
                eye15 = eye1.expand(1, 15, 3, 3).clone()
                b_t = torch.from_numpy(beta).to(self.device).view(1, 10)
                j0 = mano_layer(
                    global_orient=eye1,
                    hand_pose=eye15,
                    betas=b_t,
                    transl=torch.zeros((1, 3), device=self.device),
                    pose2rot=False,
                ).joints[0, 0].cpu().numpy()

                ev_idx = np.where(export_valid)[0]
                root_c = cam_res[side]["root_c"]
                root_w_all = np.zeros((T, 3), dtype=np.float32)
                root_w_all[ev_idx] = np.einsum("nij,nj->ni", R_c2w[ev_idx], root_c[ev_idx]) + t_c2w[ev_idx]

                full_root_rot_w = np.tile(np.eye(3, dtype=np.float32), (T, 1, 1))
                full_root_rot_w[ev_idx] = np.einsum("nij,njk->nik", R_c2w[ev_idx], cam_res[side]["root_rot_c"][ev_idx])
                pose_rot = cam_res[side]["pose_rot_c"].copy()

                for s0, s1 in find_contiguous_segments(export_valid, min_len=17):
                    observed = cam_res[side]["observed"][s0:s1]
                    root_w_all[s0:s1] = variational_smooth_nd(root_w_all[s0:s1], wrist_fc_hz, observed)
                    full_root_rot_w[s0:s1] = variational_smooth_so3(full_root_rot_w[s0:s1], wrist_rot_fc_hz, observed)
                    pose_rot[s0:s1] = variational_smooth_so3(pose_rot[s0:s1], finger_fc_hz, observed)

                Nev = len(ev_idx)
                v_root_t = torch.from_numpy(full_root_rot_w[ev_idx]).to(self.device)
                v_pose_t = torch.from_numpy(pose_rot[ev_idx]).to(self.device)
                v_transl_smplx = torch.from_numpy(root_w_all[ev_idx] - j0[None, :]).to(self.device)

                mano_w = mano_layer(
                    global_orient=v_root_t.unsqueeze(1),
                    hand_pose=v_pose_t,
                    betas=b_t.expand(Nev, 10),
                    transl=v_transl_smplx,
                    pose2rot=False,
                )
                jw_surf = mano_w.joints.cpu().numpy()
                jw_valid = surface_tips_to_interior_centers(jw_surf, cap_radii_m)

                # Populate ONLY valid exported frames (invalid frames remain clean zeros matching UniHand_Preview)
                trans_w[ev_idx] = root_w_all[ev_idx]
                beta_seq[ev_idx] = beta[None, :]
                joints_w[ev_idx] = jw_valid
                joints_c[ev_idx] = np.einsum("nij,nkj->nki", R_w2c[ev_idx], jw_valid) + t_w2c[ev_idx, None, :]

                rot_aa_w[ev_idx] = rotation_matrix_to_angle_axis(v_root_t).cpu().numpy()
                theta[ev_idx] = (
                    rotation_matrix_to_angle_axis(v_pose_t.reshape(-1, 3, 3))
                    .reshape(Nev, 45)
                    .cpu()
                    .numpy()
                )

            out[f"{side}_valid"] = export_valid
            out[f"{side}_trans_w"] = trans_w
            out[f"{side}_rot_aa_w"] = rot_aa_w
            out[f"{side}_theta"] = theta
            out[f"{side}_beta"] = beta_seq
            out[f"{side}_joints_w"] = joints_w
            out[f"{side}_joints_c"] = joints_c

        return out

    def process_video(self, mp4_path: str, K: np.ndarray) -> dict:
        """End-to-end strictly blind monocular inference on a single .mp4 video."""
        t0 = time.perf_counter()
        np.random.seed(0)
        torch.manual_seed(0)
        frames_bgr = self.read_video_bgr_30fps(mp4_path)
        num_frames = len(frames_bgr)
        _, H, W, _ = frames_bgr.shape
        if not (0.25 * W <= float(K[0, 2]) <= 0.75 * W and 0.25 * H <= float(K[1, 2]) <= 0.75 * H):
            raise ValueError(
                f"Camera intrinsics principal point ({K[0, 2]:.1f}, {K[1, 2]:.1f}) is incompatible "
                f"with video resolution ({W}x{H}) for {mp4_path}; pass explicit --fx/--fy/--cx/--cy."
            )
        tracks = self.detect_and_associate_hands(frames_bgr)
        cam_res = self.reconstruct_hands_camera_space(frames_bgr, tracks, K)
        camera_c2w = self.estimate_metric_camera_and_gravity(frames_bgr, K, cam_res)
        del frames_bgr
        world_out = self.lift_and_smooth_world_hands(cam_res, camera_c2w)
        world_out["proc_time_sec"] = np.float32(time.perf_counter() - t0)
        world_out["num_frames"] = np.int32(num_frames)
        return world_out


def main() -> None:
    parser = argparse.ArgumentParser(description="Run blind monocular 3D hand reconstruction.")
    parser.add_argument("--video_dir", type=str, required=True, help="Root directory containing .mp4 files")
    parser.add_argument("--out_dir", type=str, required=True, help="Output directory for .npz predictions")
    parser.add_argument("--split_file", type=str, default=None, help="Optional file of relative clip stems")
    parser.add_argument("--fx", type=float, default=None, help="Optional focal length fx (defaults to EgoDex K)")
    parser.add_argument("--fy", type=float, default=None, help="Optional focal length fy")
    parser.add_argument("--cx", type=float, default=None, help="Optional principal point cx")
    parser.add_argument("--cy", type=float, default=None, help="Optional principal point cy")
    parser.add_argument("--overwrite", action="store_true", help="Recompute existing .npz outputs")
    args = parser.parse_args()

    video_root = Path(args.video_dir).resolve()
    out_root = Path(args.out_dir).resolve()

    if args.split_file:
        with open(args.split_file, "r") as f:
            stems = [line.strip() for line in f if line.strip()]
        mp4_paths = [video_root / f"{s}.mp4" for s in stems]
    else:
        mp4_paths = sorted(video_root.rglob("*.mp4"))

    K = EGODEX_DEFAULT_K.copy()
    if args.fx is not None:
        K[0, 0] = args.fx
        K[1, 1] = args.fy if args.fy is not None else args.fx
    elif args.fy is not None:
        K[1, 1] = args.fy
    if args.cx is not None:
        K[0, 2] = args.cx
    if args.cy is not None:
        K[1, 2] = args.cy

    print(f"Initializing Monocular3DPipeline for {len(mp4_paths)} videos...", flush=True)
    pipeline = Monocular3DPipeline()

    t_batch0 = time.perf_counter()
    tot_frames = 0
    for idx, mp4_path in enumerate(mp4_paths):
        rel_npz = mp4_path.relative_to(video_root).with_suffix(".npz")
        out_npz = out_root / rel_npz
        if out_npz.exists() and not args.overwrite:
            continue
        os.makedirs(out_npz.parent, exist_ok=True)
        res = pipeline.process_video(str(mp4_path), K)
        np.savez_compressed(out_npz, **res)
        tot_frames += int(res["num_frames"])
        print(
            f"[{idx+1}/{len(mp4_paths)}] {rel_npz}: {int(res['num_frames'])} frames in {float(res['proc_time_sec']):.2f}s "
            f"(L_valid={int(res['left_valid'].sum())}, R_valid={int(res['right_valid'].sum())})",
            flush=True,
        )

    elapsed = time.perf_counter() - t_batch0
    print(f"Completed {len(mp4_paths)} videos ({tot_frames} new frames) in {elapsed:.1f}s. Releasing GPU VRAM...", flush=True)
    del pipeline
    torch.cuda.empty_cache()


if __name__ == "__main__":
    main()
