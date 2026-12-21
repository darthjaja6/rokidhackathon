from collections import Counter, defaultdict
from pathlib import Path
import importlib.metadata
import sys
from .io import local_path, read_json, sha256, write_json
from .schema import Annotation, Episode
from .video import asset, process_video, run


def load_episodes(path: Path):
    return [Episode.model_validate_json(line) for line in path.read_text().splitlines() if line.strip()]


def save_episodes(path: Path, episodes):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x") as f:
        for episode in episodes:
            f.write(episode.model_dump_json() + "\n")


def ingest(manifest_path: Path, root: Path, output: Path, config_path: Path, limit=None):
    manifest, config = read_json(manifest_path), read_json(config_path)
    output.mkdir(parents=True, exist_ok=False)
    write_json(output / "input-manifest.json", manifest)
    write_json(output / "quality-config.json", config)
    write_json(output / "software.json", {
        "pipeline": "pdi-0.1.0", "python": sys.version,
        "ffmpeg": run(["ffmpeg", "-version"]).splitlines()[0],
        "packages": {p: importlib.metadata.version(p) for p in ["numpy", "Pillow", "pydantic"]},
        "source_sha256": {p.name: sha256(p) for p in Path(__file__).parent.glob("*.py")},
        "manifest_sha256": sha256(manifest_path), "quality_config_sha256": sha256(config_path)})
    episodes = []
    items = manifest["episodes"] if limit is None else manifest["episodes"][:limit]
    for item in items:
        eid = item["episode_id"]
        if Path(eid).name != eid or eid in {e.episode_id for e in episodes}:
            raise ValueError("Episode id must be unique and a single path component")
        video = local_path(root, item["video_path"])
        media_uri = item["media_uri"]
        if sha256(video) != item["sha256"]:
            raise ValueError(f"Raw video checksum mismatch: {video}")
        dest = output / eid
        dest.mkdir()
        metadata = []
        for a in item.get("source_metadata", []):
            file = local_path(root, a["path"])
            if sha256(file) != a["sha256"]:
                raise ValueError(f"Source metadata checksum mismatch: {file}")
            metadata.append(asset(file, root))
        norm, media, quality, evidence = process_video(video, dest, root, config)
        if "expected_frames" in item and item["expected_frames"] != media["source_frame_count"]:
            raise ValueError("Manifest expected_frames does not match video frame count")
        record = Episode(
            episode_id=eid,
            provenance={"dataset": manifest["dataset"], "source_url": manifest["source_url"],
                        "media_uri": media_uri, "source_split": item["source_split"],
                        "license": manifest["license"], "license_url": manifest["license_url"],
                        "usage": manifest["usage"], "task_hint": item["task"],
                        "task_hint_origin": item.get("task_hint_origin", "dataset_metadata")},
            raw_video=asset(video, root), source_metadata=metadata,
            normalized_video=asset(norm, root), media=media, quality=quality, evidence=evidence)
        write_json(dest / "episode.json", record.model_dump())
        episodes.append(record)
    save_episodes(output / "episodes.jsonl", episodes)
    return {"episodes": len(episodes), "accepted": sum(e.quality["accepted"] for e in episodes)}


def validate_assets(episode: Episode, root: Path):
    for a in [episode.raw_video, episode.normalized_video, *episode.source_metadata]:
        p = local_path(root, a.path)
        if p.stat().st_size != a.bytes or sha256(p) != a.sha256:
            raise ValueError(f"Asset checksum mismatch: {p}")
    for e in episode.evidence:
        if sha256(local_path(root, e.image_path)) != e.sha256:
            raise ValueError(f"Evidence checksum mismatch: {e.image_path}")


def annotate(episodes_path: Path, annotations_path: Path, skills_path: Path, output: Path, root: Path):
    episodes = load_episodes(episodes_path)
    annotations = [Annotation.model_validate(a) for a in read_json(annotations_path)]
    mapping = {a.episode_id: a for a in annotations}
    if len(mapping) != len(annotations) or not mapping.keys() <= {e.episode_id for e in episodes}:
        raise ValueError("Duplicate or unknown annotation episode")
    skills = {s["id"] for s in read_json(skills_path)["skills"]}
    for e in episodes:
        validate_assets(e, root)
        if e.episode_id in mapping:
            if not e.quality["accepted"]:
                raise ValueError("Cannot annotate rejected episode")
            a = mapping[e.episode_id]
            if any(s.skill_id not in skills for s in a.segments):
                raise ValueError("Unknown skill; explicitly add to skill library before importing")
            e.annotation = a
            Episode.model_validate(e.model_dump())
    save_episodes(output, episodes)
    return {"episodes": len(episodes), "annotated": sum(e.annotation is not None for e in episodes)}


def index(episodes_path: Path, root: Path, output: Path, skills_path: Path):
    episodes = load_episodes(episodes_path)
    if len({e.episode_id for e in episodes}) != len(episodes):
        raise ValueError("Duplicate episode ids")
    groups, coverage = defaultdict(list), Counter()
    for e in episodes:
        validate_assets(e, root)
        groups[e.raw_video.sha256].append(e)
    duplicate_groups = [[e.episode_id for e in group] for group in groups.values() if len(group) > 1]
    leakage = [ids for ids in duplicate_groups if len({e.provenance.source_split for e in episodes if e.episode_id in ids}) > 1]
    if leakage:
        raise ValueError(f"Exact duplicate across source splits: {leakage}")
    # Choose a reviewed accepted representative deterministically for each hash.
    for group in groups.values():
        eligible = sorted((e for e in group if e.quality["accepted"] and e.annotation and e.annotation.reviewed), key=lambda e: e.episode_id)
        if eligible:
            e = eligible[0]
            for s in e.annotation.segments:
                coverage[s.skill_id] += 1
    skills = [s["id"] for s in read_json(skills_path)["skills"]]
    result = {"episodes": len(episodes), "accepted": sum(e.quality["accepted"] for e in episodes),
              "annotated": sum(e.annotation is not None for e in episodes),
              "reviewed": sum(e.annotation is not None and e.annotation.reviewed for e in episodes),
              "exact_duplicate_groups": duplicate_groups, "unique_raw_videos": len(groups),
              "reviewed_skill_segments_after_exact_dedup": {s: coverage[s] for s in skills},
              "uncovered_seed_skills": [s for s in skills if coverage[s] == 0],
              "dedup_scope": "SHA256 exact raw bytes only; no perceptual dedup",
              "training_eligible": sum(e.provenance.training_eligible for e in episodes)}
    write_json(output, result)
    return result
