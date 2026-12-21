"""Provider-mocked integrity checks for event grounding and streaming skill assignment."""
from copy import deepcopy
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from PIL import Image
from pdi.io import read_json, sha256, write_json
from pdi.pipeline import load_episodes, save_episodes
from pdi.schema import Binding, Episode
from pdi.semantic import Gemini, extract
from pdi.skills import Decisions, Grounding, Library, apply_decisions, validate_grounding
from pdi.sampling import frame_select, prepare
from pdi.video import asset, probe, run
from test_contracts import episode


def grounding(n):
    a, b = f"f{n * 2}", f"f{n * 2 + 1}"
    def claim(text, ids):
        return {"text": text, "epistemic": "observed", "evidence_ids": ids}
    return Grounding.model_validate({"objects": [{"id": "item", "label": "item", "evidence_ids": [a, b]},
                                                {"id": "support", "label": "surface", "evidence_ids": [a, b]}],
        "events": [{"id": "e1", "transformation": "Rotate item",
                    "bindings": [{"role": "object", "value": "item"}, {"role": "destination", "value": "support"},
                                 {"role": "state", "value": "different orientation"}],
                    "pre_state": claim("Initial orientation.", [a]), "action": claim("Hand rotates item.", [a]),
                    "post_state": claim("Changed orientation.", [b]),
                    "properties": [{"kind": "contact_region", "object_ids": ["item"], "claim": claim("Hand touches the item.", [a])}]}], "uncertainties": []})


def decisions(choice):
    spec = {"id": "rotate", "description": "Change object orientation.",
            "parameters": [{"role": "object", "required": True}, {"role": "destination", "required": False}, {"role": "state", "required": False}],
            "precondition": "Object has an initial orientation.", "effect": "Object has a different orientation."}
    return Decisions.model_validate({"decisions": [{"event_id": "e1", "choice": choice,
        "skill_id": "rotate" if choice == "REUSE" else None, "new_skill": spec if choice == "CREATE" else None,
        "rationale": "Fixture decision."}]})


def fixture_episode(root):
    video = root / "fixture.mp4"
    video.write_bytes(b"unit test fixture; not a decoded video")
    image = root / "evidence.jpg"
    Image.new("RGB", (32, 32), "red").save(image)
    data = episode()
    data.update(raw_video=asset(video, root), normalized_video=asset(video, root), annotation=None,
                media={"source_duration_s": 3.0, "source_frame_count": 6, "source_frame_pts_s": [n / 2 for n in range(6)]},
                evidence=[{"id": f"f{n}", "source_frame": n, "timestamp_s": n / 2,
                           "image_path": "evidence.jpg", "sha256": sha256(image)} for n in range(6)])
    return Episode.model_validate(data)


class Semantic(unittest.TestCase):
    def test_library_transaction_and_uncertain(self):
        seed = Library(version=0, skills=[])
        with self.assertRaisesRegex(ValueError, "unknown skill"):
            apply_decisions(seed, grounding(0), decisions("REUSE"), "fixture", "w0")
        self.assertEqual(seed.version, 0)
        self.assertEqual(seed.skills, [])
        created, _ = apply_decisions(seed, grounding(0), decisions("CREATE"), "fixture", "w0")
        uncertain, _ = apply_decisions(created, grounding(1), decisions("UNCERTAIN"), "fixture", "w1")
        self.assertEqual(created, uncertain)
        # Extra optional roles (including bimanual duplicate roles with distinct values) are allowed when required roles are satisfied.
        extra = grounding(1)
        extra.events[0].bindings.extend([Binding(role="instrument", value="support"), Binding(role="instrument", value="item")])
        reused, _ = apply_decisions(created, extra, decisions("REUSE"), "fixture", "w1")
        self.assertEqual(len(reused.skills[0].supporting_events), 2)
        # Missing a required role is still rejected.
        strict = deepcopy(created)
        strict.skills[0].parameters[1].required = True
        missing = grounding(2)
        missing.events[0].bindings = [b for b in missing.events[0].bindings if b.role != "destination"]
        with self.assertRaisesRegex(ValueError, "missing required roles"):
            apply_decisions(strict, missing, decisions("REUSE"), "fixture", "w2")
        with self.assertRaisesRegex(ValueError, "cannot overwrite"):
            apply_decisions(created, grounding(1), decisions("CREATE"), "fixture", "w1")

    def test_window_grounding_filters_owner_sorts_and_rejects_bad_citations(self):
        with tempfile.TemporaryDirectory() as d:
            e = fixture_episode(Path(d).resolve())
            w = {"owner_start_s": 0, "owner_end_s": 1, "evidence_ids": ["f0", "f1"]}
            self.assertEqual(len(validate_grounding(grounding(0), e.evidence, w).events), 1)
            # Out-of-owner context events are filtered out and orphan objects pruned.
            filtered = validate_grounding(grounding(0), e.evidence, {**w, "owner_start_s": 1, "owner_end_s": 2})
            self.assertEqual(filtered.events, [])
            self.assertEqual(filtered.objects, [])
            # Unsorted owned events are deterministically sorted by outcome anchor.
            later, earlier = grounding(1).events[0], grounding(0).events[0]
            later.id, earlier.id = "e_late", "e_early"
            mixed = Grounding(objects=grounding(0).objects, events=[later, earlier], uncertainties=[])
            ordered = validate_grounding(mixed, e.evidence, {"owner_start_s": 0, "owner_end_s": 3, "evidence_ids": ["f0", "f1", "f2", "f3"]})
            self.assertEqual([ev.id for ev in ordered.events], ["e_early", "e_late"])
            g = grounding(0)
            g.events[0].action.evidence_ids = ["f99"]
            with self.assertRaisesRegex(ValueError, "outside"):
                validate_grounding(g, e.evidence, w)
            g = grounding(0)
            g.events[0].pre_state.evidence_ids = ["f0", "f2"]
            with self.assertRaisesRegex(ValueError, "order"):
                validate_grounding(g, e.evidence, {**w, "evidence_ids": ["f0", "f1", "f2"]})

    def test_persistent_loop_export_and_no_paid_replay(self):
        from google.genai import types
        with tempfile.TemporaryDirectory() as d, patch.dict(os.environ, {"GEMINI_API_KEY": "fixture-not-a-real-key"}):
            root = Path(d).resolve()
            e = fixture_episode(root)
            prepared = root / "prepared"
            prepared.mkdir()
            save_episodes(prepared / "episodes.jsonl", [e])
            windows = [{"id": f"w{n}", "episode_id": "fixture", "owner_start_s": n, "owner_end_s": n + 1,
                        "evidence_ids": [f"f{n * 2}", f"f{n * 2 + 1}"]} for n in range(3)]
            write_json(prepared / "windows.json", windows)
            write_json(root / "seed.json", Library(version=0, skills=[]).model_dump())
            responses = []
            for n, choice in enumerate(["CREATE", "REUSE", "UNCERTAIN"]):
                g = grounding(n)
                if choice == "REUSE":
                    g.events[0].bindings.extend([Binding(role="instrument", value="support"), Binding(role="instrument", value="item")])
                for record in [g, decisions(choice)]:
                    responses.append(types.GenerateContentResponse(candidates=[types.Candidate(
                        finish_reason=types.FinishReason.STOP, content=types.Content(parts=[types.Part(text=record.model_dump_json())]))]))
            api = Gemini("fixture-model", root, 6)
            try:
                with patch.object(api.client.models, "generate_content", side_effect=responses) as network:
                    preview = extract(prepared, root / "seed.json", "fixture-model", root, root / "preview", False, False, 6, provider=api)
                    self.assertEqual(preview["status"], "dry_run")
                    self.assertEqual(len(read_json(root / "preview/grounding-request-preview.json")["evidence"]), 2)
                    self.assertEqual(network.call_count, 0)
                    out = root / "output"
                    result = extract(prepared, root / "seed.json", "fixture-model", root, out, True, False, 6, provider=api)
                    self.assertEqual(result["assigned_events"], 2)
                    self.assertEqual(result["decisions"], {"CREATE": 1, "REUSE": 1, "UNCERTAIN": 1, "grounding_uncertainties": 0})
                    library = Library.model_validate(read_json(out / "library.json"))
                    self.assertEqual(library.version, 2)
                    self.assertEqual(len(library.skills[0].supporting_events), 2)
                    self.assertFalse(load_episodes(out / "episodes.jsonl")[0].annotation.reviewed)
                    self.assertEqual(load_episodes(out / "episodes.jsonl")[0].annotation.segments[0].bindings[0].value, "w0-item")
                    exported = load_episodes(out / "episodes.jsonl")[0].annotation.segments[0]
                    self.assertEqual(exported.bindings[1].value, "w0-support")
                    self.assertEqual(exported.bindings[2].value, "different orientation")
                    self.assertEqual(exported.properties[0].object_ids, ["w0-item"])
                    # The later request actually receives the persisted earlier library.
                    request = read_json(out / "fixture/w1/assign/request.json")
                    self.assertEqual(request["payload"]["library"]["version"], 1)
                    again = extract(prepared, root / "seed.json", "fixture-model", root, out, True, True, 6, provider=api)
                    self.assertEqual(result, again)
                    self.assertEqual(network.call_count, 6)
            finally:
                api.close()

    def test_large_frame_selection(self):
        selected = frame_select(list(range(180)))
        data = run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=160x120:rate=30:duration=6",
                    "-vf", f"select='{selected}'", "-f", "framemd5", "-"])
        self.assertEqual(len([line for line in data.splitlines() if not line.startswith("#")]), 180)

    def test_dense_source_sampling(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d).resolve()
            source = root / "source.mp4"
            run(["ffmpeg", "-v", "error", "-nostdin", "-n", "-f", "lavfi", "-i",
                 "testsrc2=size=160x120:rate=30:duration=2", "-c:v", "libx264", str(source)])
            _, duration, pts = probe(source)
            data = episode()
            image = root / "initial.jpg"
            Image.new("RGB", (32, 32)).save(image)
            data.update(raw_video=asset(source, root), normalized_video=asset(source, root), annotation=None,
                media={"source_duration_s": duration, "source_frame_count": len(pts), "source_frame_pts_s": pts},
                evidence=[{"id": "f0", "source_frame": 0, "timestamp_s": 0, "image_path": "initial.jpg", "sha256": sha256(image)}])
            save_episodes(root / "input.jsonl", [Episode.model_validate(data)])
            write_json(root / "config.json", {"sample_fps": 2, "window_s": 1, "context_s": 0.5, "max_dimension": 160})
            result = prepare(root / "input.jsonl", root, root / "dense", root / "config.json", None)
            self.assertEqual(result, {"episodes": 1, "frames": 5, "windows": 2})
            dense = load_episodes(root / "dense/episodes.jsonl")[0]
            self.assertEqual([e.source_frame for e in dense.evidence], [0, 15, 30, 45, 59])
            self.assertEqual(read_json(root / "dense/windows.json")[1]["owner_start_s"], 1)


if __name__ == "__main__":
    unittest.main()
