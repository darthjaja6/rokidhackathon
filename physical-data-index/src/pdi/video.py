import json
import subprocess
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from .io import sha256


def run(args):
    return subprocess.run(args, check=True, capture_output=True, text=True).stdout


def probe(path: Path):
    info = json.loads(run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                           "-show_streams", "-show_format", "-of", "json", str(path)]))
    frames = json.loads(run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_frames",
                             "-show_entries", "frame=best_effort_timestamp_time", "-of", "json", str(path)]))
    pts = [float(f["best_effort_timestamp_time"]) for f in frames["frames"]]
    if len(pts) < 2 or any(b <= a for a, b in zip(pts, pts[1:])):
        raise ValueError("Video requires strictly increasing frame timestamps")
    stream = info["streams"][0]
    duration = float(stream.get("duration", info["format"]["duration"]))
    return stream, duration, pts


def asset(path: Path, root: Path):
    return {"path": str(path.relative_to(root)), "sha256": sha256(path), "bytes": path.stat().st_size}


def process_video(path: Path, dest: Path, root: Path, config: dict):
    stream, duration, pts = probe(path)
    normalized = dest / "video.mp4"
    scale = f"scale={config['max_dimension']}:{config['max_dimension']}:force_original_aspect_ratio=decrease:force_divisible_by=2"
    run(["ffmpeg", "-v", "error", "-xerror", "-nostdin", "-n", "-i", str(path),
         "-map", "0:v:0", "-vf", f"setpts=PTS-STARTPTS,{scale},fps={config['normalized_fps']}",
         "-an", "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(normalized)])
    # Decode the entire output; input was fully decoded by normalization.
    run(["ffmpeg", "-v", "error", "-xerror", "-i", str(normalized), "-f", "null", "-"])
    ns, nd, _ = probe(normalized)
    indices = np.linspace(0, len(pts) - 1, min(len(pts), config["sample_frames"]), dtype=int).tolist()
    select = "+".join(f"eq(n\\,{i})" for i in indices)
    run(["ffmpeg", "-v", "error", "-nostdin", "-n", "-i", str(path), "-vf", f"select='{select}',{scale}",
         "-fps_mode", "vfr", "-q:v", "2", str(dest / "frame-%03d.jpg")])
    files = sorted(dest.glob("frame-*.jpg"))
    if len(files) != len(indices):
        raise ValueError("Evidence frame extraction count mismatch")
    evidence, stats = [], []
    sheet = Image.new("RGB", (4 * 320, ((len(files) + 3) // 4) * 208), "#ffffff")
    draw = ImageDraw.Draw(sheet)
    for j, (idx, file) in enumerate(zip(indices, files)):
        t = pts[idx] - pts[0]
        evidence.append({"id": f"f{idx}", "source_frame": idx, "timestamp_s": t,
                         "image_path": str(file.relative_to(root)), "sha256": sha256(file)})
        with Image.open(file) as im:
            gray = np.asarray(im.convert("L"), dtype=float)
            stats.append({"frame": idx, "mean": float(gray.mean()), "std": float(gray.std()),
                          "gradient_energy": float(np.mean(np.diff(gray, axis=0)**2) + np.mean(np.diff(gray, axis=1)**2))})
            im.thumbnail((320, 180))
            x, y = j % 4 * 320, j // 4 * 208
            sheet.paste(im, (x, y))
            draw.text((x + 4, y + 182), f"f{idx}  {t:.3f}s", fill="black")
    sheet.save(dest / "contact-sheet.jpg")
    dark = float(np.mean([s["mean"] < config["dark_mean"] for s in stats]))
    flat = float(np.mean([s["std"] < config["flat_std"] for s in stats]))
    reasons = []
    if duration < config["min_duration_s"]:
        reasons.append("short_video")
    if min(stream["width"], stream["height"]) < config["min_dimension"]:
        reasons.append("low_resolution")
    if dark > config["max_dark_fraction"]:
        reasons.append("mostly_dark_samples")
    if flat > config["max_flat_fraction"]:
        reasons.append("mostly_flat_samples")
    quality = {"accepted": not reasons, "rejection_reasons": reasons, "full_decode": "passed",
               "sampled_dark_fraction": dark, "sampled_flat_fraction": flat, "sample_metrics": stats,
               "limits": "Sample-based appearance checks; no hand/contact/blur correctness guarantee"}
    media = {"source_duration_s": duration, "source_frame_count": len(pts),
             "source_frame_pts_s": pts,
             "source_first_pts_s": pts[0], "source_width": stream["width"], "source_height": stream["height"],
             "source_avg_fps": stream["avg_frame_rate"], "normalized_duration_s": nd,
             "normalized_width": ns["width"], "normalized_height": ns["height"],
             "normalized_fps": ns["avg_frame_rate"], "timeline": "seconds relative to source first video PTS",
             "evidence_space": "source frame, resized for review; no metric geometry attached"}
    return normalized, media, quality, evidence
