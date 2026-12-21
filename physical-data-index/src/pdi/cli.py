import argparse
import json
from pathlib import Path
from . import pipeline
from .distill import distill
from .io import write_json
from .sampling import prepare
from .schema import Episode
from .semantic import extract


def main():
    p = argparse.ArgumentParser(description="Physical Data Index — skill extraction and distillation CLI")
    sub = p.add_subparsers(dest="command", required=True)
    s = sub.add_parser("ingest")
    s.add_argument("--manifest", type=Path, required=True)
    s.add_argument("--config", type=Path, default=Path("configs/quality.json"))
    s.add_argument("--limit", type=int)
    s.add_argument("--output", type=Path, required=True)
    s = sub.add_parser("annotate")
    s.add_argument("--episodes", type=Path, required=True)
    s.add_argument("--annotations", type=Path, required=True)
    s.add_argument("--skills", type=Path, default=Path("configs/skills.json"))
    s.add_argument("--output", type=Path, required=True)
    s = sub.add_parser("prepare-semantics")
    s.add_argument("--episodes", type=Path, required=True)
    s.add_argument("--episode-ids", nargs="+")
    s.add_argument("--config", type=Path, default=Path("configs/semantic.json"))
    s.add_argument("--output", type=Path, required=True)
    s = sub.add_parser("extract")
    s.add_argument("--prepared", type=Path, required=True)
    s.add_argument("--library", type=Path, default=Path("configs/skill-seed.json"))
    s.add_argument("--model", required=True)
    s.add_argument("--output", type=Path, required=True)
    s.add_argument("--execute", action="store_true", help="Send images to Gemini; billable. Default: local plan only.")
    s.add_argument("--resume", action="store_true", help="Verify saved checkpoints and continue without repeating completed calls")
    s.add_argument("--max-calls", type=int, default=80)
    s.add_argument("--thinking-level", choices=["MINIMAL", "LOW", "MEDIUM", "HIGH", "XHIGH"], default="MEDIUM")
    s = sub.add_parser("distill")
    s.add_argument("--episodes", type=Path, nargs="+", required=True)
    s.add_argument("--library", type=Path, required=True)
    s.add_argument("--model", required=True)
    s.add_argument("--output", type=Path, required=True)
    s.add_argument("--execute", action="store_true", help="Call Gemini to consolidate and distill skills; billable.")
    s.add_argument("--resume", action="store_true", help="Verify saved checkpoints and continue without repeating completed calls")
    s.add_argument("--max-calls", type=int, default=40)
    s.add_argument("--max-demos-per-skill", type=int, default=30)
    s.add_argument("--thinking-level", choices=["MINIMAL", "LOW", "MEDIUM", "HIGH", "XHIGH"], default="MEDIUM")
    s = sub.add_parser("index")
    s.add_argument("--episodes", type=Path, required=True)
    s.add_argument("--skills", type=Path, default=Path("configs/skills.json"))
    s.add_argument("--output", type=Path, required=True)
    s = sub.add_parser("validate")
    s.add_argument("--episodes", type=Path, required=True)
    s = sub.add_parser("schema")
    s.add_argument("--output", type=Path, required=True)
    args = p.parse_args()
    if hasattr(args, "limit") and args.limit is not None and args.limit < 1:
        p.error("--limit must be positive")
    root = Path.cwd().resolve()
    match args.command:
        case "ingest":
            result = pipeline.ingest(args.manifest, root, args.output.resolve(), args.config, args.limit)
        case "annotate":
            result = pipeline.annotate(args.episodes, args.annotations, args.skills, args.output, root)
        case "prepare-semantics":
            result = prepare(args.episodes.resolve(), root, args.output.resolve(), args.config, args.episode_ids)
        case "extract":
            result = extract(args.prepared, args.library, args.model, root, args.output, args.execute, args.resume, args.max_calls,
                             thinking_level=args.thinking_level)
        case "distill":
            result = distill(args.episodes, args.library, args.model, root, args.output, args.execute, args.resume,
                             args.max_calls, args.max_demos_per_skill, thinking_level=args.thinking_level)
        case "index":
            result = pipeline.index(args.episodes, root, args.output, args.skills)
        case "validate":
            episodes = pipeline.load_episodes(args.episodes)
            for e in episodes:
                pipeline.validate_assets(e, root)
            result = {"valid_episodes": len(episodes)}
        case "schema":
            write_json(args.output, Episode.model_json_schema())
            result = {"schema": str(args.output)}
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
