#!/usr/bin/env python3
"""
Shared-GPU Citizenship & Continuous-Idle Verification Utilities.

Enforces two low-priority scheduling invariants on shared GPU hosts:
  1. Startup Idle Gate: before claiming a shared GPU, verify both zero active compute
     processes right now and continuous idle state for >= `min_idle_minutes` in the
     1-minute cron sample log (`gpu_idle_samples.jsonl`).
  2. Runtime Preemption Gate: detect any GPU compute PID outside our own downward
     process subtree so workers can immediately save/exit with `EXIT_PREEMPTED = 75`
     and release 100% of VRAM.
"""

import json
from pathlib import Path
import subprocess
import time


EXIT_PREEMPTED = 75
TRANSIENT_HF_STATUS_CODES = (429, 500, 502, 503, 504)


def hf_call(fn, *args, max_retries: int = 6, **kwargs):
    from huggingface_hub.errors import HfHubHTTPError
    import requests

    for attempt in range(1, max_retries + 1):
        try:
            return fn(*args, **kwargs)
        except HfHubHTTPError as exc:
            code = exc.response.status_code if exc.response is not None else None
            if code not in TRANSIENT_HF_STATUS_CODES or attempt >= max_retries:
                raise
            retry_hdr = exc.response.headers.get("Retry-After") if exc.response is not None else None
            wait_s = float(retry_hdr) + 5.0 if (retry_hdr and retry_hdr.isdigit()) else min(310.0, 65.0 * (2 ** (attempt - 1)))
            print(
                f"[HF Backoff] HTTP {code} in {getattr(fn, '__name__', str(fn))}; "
                f"waiting {wait_s:.0f}s before retry {attempt}/{max_retries - 1}...",
                flush=True,
            )
            time.sleep(wait_s)
        except (requests.exceptions.ConnectionError, requests.exceptions.Timeout) as exc:
            if attempt >= max_retries:
                raise
            wait_s = min(310.0, 30.0 * (2 ** (attempt - 1)))
            print(
                f"[HF Backoff] Network {type(exc).__name__} in {getattr(fn, '__name__', str(fn))}; "
                f"waiting {wait_s:.0f}s before retry {attempt}/{max_retries - 1}...",
                flush=True,
            )
            time.sleep(wait_s)


def list_gpu_compute_pids() -> set[int]:
    out = subprocess.run(
        ["nvidia-smi", "--query-compute-apps=pid", "--format=csv,noheader"],
        capture_output=True,
        text=True,
        check=True,
        timeout=15,
    )
    return {int(ln.strip()) for ln in out.stdout.splitlines() if ln.strip()}


def collect_descendant_pids(root_pid: int) -> set[int]:
    children_map: dict[int, list[int]] = {}
    proc_root = Path("/proc")
    if proc_root.is_dir():
        for entry in proc_root.iterdir():
            if not entry.name.isdigit():
                continue
            try:
                stat_txt = (entry / "stat").read_text()
                rparen = stat_txt.rfind(")")
                fields = stat_txt[rparen + 2 :].split()
                pid = int(entry.name)
                ppid = int(fields[1])
                children_map.setdefault(ppid, []).append(pid)
            except (FileNotFoundError, ProcessLookupError, PermissionError):
                continue

    owned = {root_pid}
    stack = [root_pid]
    while stack:
        cur = stack.pop()
        for child in children_map.get(cur, ()):
            if child not in owned:
                owned.add(child)
                stack.append(child)
    return owned


def find_external_gpu_pids(root_pid: int) -> list[int]:
    gpu_pids = list_gpu_compute_pids()
    if not gpu_pids:
        return []
    owned = collect_descendant_pids(root_pid)
    return sorted(gpu_pids - owned)


def verify_continuous_gpu_idle(
    samples_jsonl: Path,
    min_idle_minutes: float = 20.0,
    max_sample_gap_sec: float = 150.0,
) -> tuple[bool, str]:
    active_now = list_gpu_compute_pids()
    if active_now:
        return False, f"GPU currently busy with compute PIDs {sorted(active_now)}"

    if min_idle_minutes <= 0.0:
        return True, "GPU currently idle (min_idle_minutes=0)"

    if not samples_jsonl.is_file():
        return False, f"Missing GPU idle history file: {samples_jsonl}"

    records = [
        json.loads(ln)
        for ln in samples_jsonl.read_text().splitlines()
        if ln.strip()
    ]
    if not records:
        return False, f"Empty GPU idle history file: {samples_jsonl}"

    now = time.time()
    latest = records[-1]
    if now - float(latest["ts"]) > max_sample_gap_sec:
        return (
            False,
            f"Latest GPU idle sample is stale ({now - float(latest['ts']):.0f}s old > {max_sample_gap_sec:.0f}s)",
        )
    if latest["apps"]:
        return False, f"Latest cron sample still recorded active apps: {latest['apps']}"

    earliest_idle_ts = float(latest["ts"])
    contiguous_idle_samples = 1

    for idx in range(len(records) - 2, -1, -1):
        rec = records[idx]
        next_ts = float(records[idx + 1]["ts"])
        cur_ts = float(rec["ts"])
        if rec["apps"]:
            break
        if next_ts - cur_ts > max_sample_gap_sec:
            break
        earliest_idle_ts = cur_ts
        contiguous_idle_samples += 1

    idle_sec = now - earliest_idle_ts
    idle_min = idle_sec / 60.0
    if idle_min < min_idle_minutes or contiguous_idle_samples < int(min_idle_minutes):
        return (
            False,
            f"GPU idle for only {idle_min:.1f} min ({contiguous_idle_samples} samples < required {min_idle_minutes:.1f} min)",
        )

    return True, f"GPU continuously idle for {idle_min:.1f} min ({contiguous_idle_samples} consecutive samples)"
