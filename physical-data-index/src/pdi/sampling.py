"""Dense sampling from source frames, preserving their exact PTS mapping."""
from bisect import bisect_left
from pathlib import Path
import numpy as np
from .io import local_path, read_json, sha256, write_json
from .pipeline import load_episodes, save_episodes, validate_assets
from .schema import Episode, Evidence
from .video import run


def frame_select(indices: list[int]) -> str:
    # FFmpeg's expression parser has a depth limit; keep large selections balanced.
    terms = [f"eq(n\\,{i})" for i in indices]
    def add(items):
        if len(items) == 1:
            return items[0]
        middle = len(items) // 2
        return "(" + add(items[:middle]) + "+" + add(items[middle:]) + ")"
    return add(terms)


def prepare(episodes_path: Path, root: Path, output: Path, config_path: Path, episode_ids: list[str] | None):
    config = read_json(config_path)
    if config["sample_fps"] <= 0 or config["window_s"] <= 0 or config["context_s"] < 0:
        raise ValueError("Invalid sampling configuration")
    episodes = load_episodes(episodes_path)
    if episode_ids is not None:
        if len(set(episode_ids)) != len(episode_ids) or not set(episode_ids) <= {e.episode_id for e in episodes}:
            raise ValueError("Duplicate or unknown episode ids")
        episodes = [e for e in episodes if e.episode_id in episode_ids]
    if not episodes:
        raise ValueError("No episodes selected")
    if len({e.episode_id for e in episodes}) != len(episodes):
        raise ValueError("Duplicate episode ids")
    output.mkdir(parents=True, exist_ok=False)
    write_json(output / "config.json", config)
    write_json(output / "input.json", {"episodes_path": str(episodes_path.relative_to(root)),
                                       "episodes_sha256": sha256(episodes_path), "episode_order": [e.episode_id for e in episodes]})
    windows, result = [], []
    for e in episodes:
        validate_assets(e, root)
        if not e.quality["accepted"]:
            raise ValueError(f"Episode rejected by QC: {e.episode_id}")
        dest = output / e.episode_id
        dest.mkdir()
        pts = np.asarray(e.media["source_frame_pts_s"])
        times = pts - pts[0]
        duration = e.media["source_duration_s"]
        indices = sorted({min(bisect_left(times, t), len(times) - 1) for t in np.arange(0, duration, 1 / config["sample_fps"])} | {len(times) - 1})
        select = frame_select(indices)
        dim = config["max_dimension"]
        run(["ffmpeg", "-v", "error", "-nostdin", "-n", "-i", str(local_path(root, e.raw_video.path)),
             "-vf", f"select='{select}',scale={dim}:{dim}:force_original_aspect_ratio=decrease:force_divisible_by=2",
             "-fps_mode", "vfr", "-q:v", "3", str(dest / "frame-%05d.jpg")])
        files = sorted(dest.glob("frame-*.jpg"))
        if len(files) != len(indices):
            raise ValueError("Dense sample count mismatch")
        e.evidence = [Evidence(id=f"f{i}", source_frame=i, timestamp_s=float(times[i]),
                              image_path=str(p.relative_to(root)), sha256=sha256(p)) for i, p in zip(indices, files)]
        e.annotation = None
        e = Episode.model_validate(e.model_dump())
        for n, start in enumerate(np.arange(0, duration, config["window_s"])):
            end = min(float(start) + config["window_s"], duration)
            low, high = max(0, float(start) - config["context_s"]), min(duration, end + config["context_s"])
            windows.append({"episode_id": e.episode_id, "id": f"w{n:03d}", "owner_start_s": float(start),
                            "owner_end_s": end, "context_start_s": low, "context_end_s": high,
                            "evidence_ids": [f.id for f in e.evidence if low <= f.timestamp_s < high]})
        result.append(e)
    save_episodes(output / "episodes.jsonl", result)
    write_json(output / "windows.json", windows)
    return {"episodes": len(result), "frames": sum(len(e.evidence) for e in result), "windows": len(windows)}
