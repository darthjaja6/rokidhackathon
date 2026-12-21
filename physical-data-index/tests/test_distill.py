import tempfile
import unittest
from pathlib import Path

from pdi.distill import (
    CanonicalGroup,
    ConsolidationPlan,
    DistilledClaim,
    DistilledSkillBody,
    StrategyVariant,
    distill,
    validate_consolidation,
    validate_distillation,
)
from pdi.io import write_json
from pdi.pipeline import save_episodes
from pdi.schema import Episode


def _fixture_episode(eid: str, seg_id: str, skill_id: str) -> Episode:
    h = "0" * 64
    a = {"path": "x.mp4", "sha256": h, "bytes": 1}
    pre = {"text": "Cup inverted.", "epistemic": "observed", "evidence_ids": ["f0"]}
    act = {"text": "Hand rotates cup upright.", "epistemic": "observed", "evidence_ids": ["f0", "f1"]}
    post = {"text": "Cup upright on table.", "epistemic": "observed", "evidence_ids": ["f1"]}
    return Episode.model_validate({
        "episode_id": eid,
        "provenance": {
            "dataset": "rokid", "source_url": "https://example.com", "media_uri": "https://example.com/x.mp4",
            "source_split": "train", "license": "Apache-2.0", "license_url": "https://example.com",
            "usage": "test", "task_hint": "Reorient object", "task_hint_origin": "dataset_metadata",
        },
        "raw_video": a,
        "normalized_video": a,
        "media": {"source_duration_s": 1.0, "source_frame_count": 2, "source_frame_pts_s": [0.0, 0.5]},
        "quality": {"accepted": True},
        "evidence": [
            {"id": "f0", "source_frame": 0, "timestamp_s": 0.0, "image_path": "f0.jpg", "sha256": h},
            {"id": "f1", "source_frame": 1, "timestamp_s": 0.5, "image_path": "f1.jpg", "sha256": h},
        ],
        "annotation": {
            "episode_id": eid,
            "method": "vlm",
            "annotator": "test",
            "reviewed": False,
            "objects": [{"id": "cup", "label": "white cup", "evidence_ids": ["f0", "f1"]}],
            "segments": [{
                "id": seg_id,
                "skill_id": skill_id,
                "task": "Flip cup upright",
                "start_s": 0.0,
                "end_s": 0.5,
                "object_ids": ["cup"],
                "bindings": [{"role": "object", "value": "cup"}],
                "claims": [pre, act, post],
                "properties": [{
                    "kind": "constraint",
                    "object_ids": ["cup"],
                    "claim": {"text": "Base must sit flat on table.", "epistemic": "observed", "evidence_ids": ["f1"]},
                }],
            }],
            "experiences": [{
                "id": f"x-{seg_id}",
                "segment_id": seg_id,
                "object_ids": ["cup"],
                "pre_state": pre,
                "action": act,
                "post_state": post,
                "physical_inferences": [],
            }],
        },
    })


class MockDistillAPI:
    def __init__(self):
        self.calls = 0

    def ask(self, prompt, payload, evidence, result_type, directory, resume):
        p = directory / "mock.json"
        if p.exists():
            if not resume:
                raise FileExistsError(p)
            return result_type.model_validate_json(p.read_text())
        self.calls += 1
        if result_type is ConsolidationPlan:
            res = ConsolidationPlan(groups=[
                CanonicalGroup(
                    canonical_id="reorient_and_place",
                    description="Rotate an object to target orientation and place it.",
                    source_skill_ids=["reorient", "reorient_on_support"],
                    rationale="Both perform orientation alignment of a rigid object.",
                )
            ])
        else:
            refs = [d["demo_ref"] for d in payload["sampled_demonstrations"]]
            res = DistilledSkillBody(
                summary="Align object orientation before resting it stably.",
                invariants=[DistilledClaim(text="Object rotates to target orientation.", epistemic="observed", demo_refs=refs)],
                physical_constraints=[DistilledClaim(text="Base sits flat on support.", epistemic="observed", demo_refs=[refs[0]])],
                affordances_and_contacts=[],
                strategy_variants=[
                    StrategyVariant(name="in_hand_rotate", when_used="Small light objects", mechanism="Rotate mid-air", demo_refs=[refs[0]]),
                    StrategyVariant(name="support_rotate", when_used="Larger objects", mechanism="Pivot on table", demo_refs=[refs[-1]]),
                ],
                verification_cues=[DistilledClaim(text="Object rests stably without tipping.", epistemic="observed", demo_refs=refs)],
            )
        write_json(p, res.model_dump())
        return res


class DistillTest(unittest.TestCase):
    def test_validation_guards_coverage_and_citations(self):
        plan = ConsolidationPlan(groups=[
            CanonicalGroup(canonical_id="a", description="A", source_skill_ids=["s1"], rationale="r"),
        ])
        with self.assertRaises(ValueError):
            validate_consolidation(plan, {"s1", "s2"})

        body = DistilledSkillBody(
            summary="s",
            invariants=[DistilledClaim(text="t", epistemic="observed", demo_refs=["ep1/bad"])],
            physical_constraints=[],
            affordances_and_contacts=[],
            strategy_variants=[],
            verification_cues=[],
        )
        with self.assertRaises(ValueError):
            validate_distillation(body, {"ep1/w000-e1"}, "a")

    def test_distill_end_to_end_and_resume_no_replay(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            ep_path = root / "episodes.jsonl"
            save_episodes(ep_path, [
                _fixture_episode("ep1", "w000-e1", "reorient"),
                _fixture_episode("ep2", "w000-e1", "reorient_on_support"),
            ])
            lib_path = root / "library.json"
            write_json(lib_path, {
                "version": 2,
                "skills": [
                    {"id": "reorient", "description": "Rotate held object", "parameters": [{"role": "object", "required": True}],
                     "precondition": "held", "effect": "rotated", "origin": "vlm", "supporting_events": ["ep1:w000:e1"], "reviewed": False},
                    {"id": "reorient_on_support", "description": "Rotate on surface", "parameters": [{"role": "object", "required": True}],
                     "precondition": "resting", "effect": "rotated", "origin": "vlm", "supporting_events": ["ep2:w000:e1"], "reviewed": False},
                ],
            })
            out = root / "distilled"
            api = MockDistillAPI()
            summary = distill([ep_path], lib_path, "mock-model", root, out, execute=True, api=api)
            self.assertEqual(summary["candidate_skills"], 2)
            self.assertEqual(summary["canonical_skills"], 1)
            self.assertEqual(summary["total_strategy_variants"], 2)
            self.assertEqual(summary["reviewed_skills"], 0)
            self.assertEqual(api.calls, 2)
            self.assertTrue((out / "distilled-skills.md").is_file())

            # Resume should reuse cached results with 0 new API calls
            summary2 = distill([ep_path], lib_path, "mock-model", root, out, execute=True, resume=True, api=api)
            self.assertEqual(summary2["canonical_skills"], 1)
            self.assertEqual(api.calls, 2)


if __name__ == "__main__":
    unittest.main()
