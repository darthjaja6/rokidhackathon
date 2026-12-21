"""Data-integrity checks; no network, GPU, or provider account required."""
import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from pdi.io import sha256, write_json
from pdi.pipeline import index, ingest, save_episodes
from pdi.schema import Episode
from pdi.video import run


ROOT = Path(__file__).resolve().parents[1]


def episode():
    a = {"path": "fixture.mp4", "sha256": "0" * 64, "bytes": 1}
    claim = {"text": "An item is moved.", "epistemic": "observed", "evidence_ids": ["f0"]}
    return {"episode_id": "fixture", "provenance": {"dataset": "fixture", "source_url": "fixture",
            "media_uri": "fixture", "source_split": "train", "license": "fixture", "license_url": "fixture",
            "usage": "test only", "task_hint": "pick", "task_hint_origin": "user"},
            "raw_video": a, "normalized_video": a, "media": {"source_duration_s": 1.0,
            "source_frame_count": 2, "source_frame_pts_s": [0.0, 0.5]}, "quality": {"accepted": True},
            "evidence": [{"id": "f0", "source_frame": 0, "timestamp_s": 0.0, "image_path": "fixture.jpg", "sha256": "0"*64},
                         {"id": "f1", "source_frame": 1, "timestamp_s": 0.5, "image_path": "fixture.jpg", "sha256": "0"*64}],
            "annotation": {"episode_id": "fixture", "method": "frame_review", "annotator": "fixture", "reviewed": True,
            "objects": [{"id": "o", "label": "item", "evidence_ids": ["f0"]}],
            "segments": [{"id": "s", "start_s": 0.0, "end_s": 0.5, "skill_id": "pick", "task": "pick", "object_ids": ["o"], "claims": [claim]}],
            "experiences": [{"id": "x", "segment_id": "s", "object_ids": ["o"], "pre_state": claim, "action": claim,
                             "post_state": {"text": "Item placed.", "epistemic": "observed", "evidence_ids": ["f1"]}}]}}


class Contracts(unittest.TestCase):
    def test_invalid_grounding_rejected(self):
        Episode.model_validate(episode())
        for mutate in [
            lambda e: e["evidence"][0].update(source_frame=999999),
            lambda e: e["evidence"][0].update(timestamp_s=0.1),
            lambda e: e["annotation"]["segments"][0]["claims"][0].update(evidence_ids=["missing"]),
            lambda e: e["annotation"]["segments"][0].update(start_s=0.2),
            lambda e: e["annotation"]["experiences"][0]["post_state"].update(epistemic="inferred"),
        ]:
            e = copy.deepcopy(episode())
            mutate(e)
            with self.assertRaises(ValueError):
                Episode.model_validate(e)

    def test_dedup_coverage_and_split_leakage(self):
        reviewed = Episode.model_validate(episode())
        unreviewed = copy.deepcopy(reviewed)
        unreviewed.episode_id = "other"
        unreviewed.annotation = None
        with tempfile.TemporaryDirectory() as d, patch("pdi.pipeline.validate_assets"):
            d = Path(d)
            results = []
            for i, items in enumerate([[unreviewed, reviewed], [reviewed, unreviewed]]):
                path = d / f"{i}.jsonl"
                save_episodes(path, items)
                results.append(index(path, d, d / f"{i}.json", ROOT / "configs/skills.json"))
            self.assertEqual(results[0]["reviewed_skill_segments_after_exact_dedup"], results[1]["reviewed_skill_segments_after_exact_dedup"])
            self.assertEqual(results[0]["reviewed_skill_segments_after_exact_dedup"]["pick"], 1)
            unreviewed.provenance.source_split = "test"
            save_episodes(d / "leak.jsonl", [reviewed, unreviewed])
            with self.assertRaisesRegex(ValueError, "across source splits"):
                index(d / "leak.jsonl", d, d / "leak.json", ROOT / "configs/skills.json")

    def test_ingest_manifest_and_checksum_verification(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d).resolve()
            vid = root / "clips/sample.mp4"
            vid.parent.mkdir(parents=True)
            run(["ffmpeg", "-v", "error", "-nostdin", "-n", "-f", "lavfi", "-i",
                 "testsrc=size=320x180:rate=30:duration=1", "-c:v", "libx264", str(vid)])
            manifest_path = root / "manifest.json"
            write_json(manifest_path, {
                "dataset": "rokid",
                "source_url": "local",
                "license": "internal",
                "license_url": "local",
                "usage": "test",
                "episodes": [{
                    "episode_id": "rokid-001",
                    "video_path": "clips/sample.mp4",
                    "sha256": sha256(vid),
                    "task": "Slice an orange",
                    "task_hint_origin": "user",
                    "source_split": "train",
                    "media_uri": "clips/sample.mp4",
                }],
            })
            res = ingest(manifest_path, root, root / "out1", ROOT / "configs/quality.json")
            self.assertEqual(res, {"episodes": 1, "accepted": 1})

            vid.write_bytes(b"tampered")
            with self.assertRaisesRegex(ValueError, "checksum mismatch"):
                ingest(manifest_path, root, root / "out2", ROOT / "configs/quality.json")

    def test_outputs_never_overwrite(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "out.json"
            write_json(p, {"original": True})
            with self.assertRaises(FileExistsError):
                write_json(p, {"overwritten": True})
            self.assertEqual(json.loads(p.read_text()), {"original": True})


if __name__ == "__main__":
    unittest.main()
