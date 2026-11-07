"""Run the research pipeline end to end, skipping steps whose outputs exist.

    uv run python scripts/pipeline.py            # phases 1-4
    uv run python scripts/pipeline.py --from 3   # re-run phases 3-4 only

Phase 1: download ShareGPT + QQP, build the trace, embed, redundancy gate.
Phase 2: Jev precompute (needs TYPESAFE_API_KEY, ~$0.57, resumable) + calibration gate.
Phase 3: queue check + baselines on the India fleet (also sets the joint policy's
         reference carbon/cost, see common/config.py).
Phase 4: joint policy, oracle, sweeps, gate 4.
Stops at the first failing step; a failing gate is reported but doesn't stop later phases.
"""

import argparse
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")
DATA = ROOT / "data"
RAW = DATA / "raw"
DOWNLOAD = ("from huggingface_hub import hf_hub_download as d; "
            "d('nyu-mll/glue','qqp/train-00000-of-00001.parquet',repo_type='dataset',local_dir='data/raw'); "
            "d('anon8231489123/ShareGPT_Vicuna_unfiltered','ShareGPT_V3_unfiltered_cleaned_split.json',"
            "repo_type='dataset',local_dir='data/raw')")

# (phase, label, command, done-if-exists, is_gate)
STEPS = [
    (1, "download datasets", ["-c", DOWNLOAD], RAW / "ShareGPT_V3_unfiltered_cleaned_split.json", False),
    (1, "build trace", ["-m", "workload.build_trace"], DATA / "trace.parquet", False),
    (1, "embed + candidates", ["-m", "workload.embed"], DATA / "candidates.parquet", False),
    (1, "gate 1 (redundancy)", ["-m", "analysis.redundancy"], None, True),
    (2, "Jev precompute", ["-m", "jev.precompute"], DATA / "jev_admit.parquet", False),
    (2, "gate 2 (calibration)", ["-m", "analysis.calibration"], None, True),
    (3, "phase 3 baselines", ["-m", "sim.run"], None, True),
    (4, "phase 4 joint + oracle + sweeps", ["-m", "sim.phase4"], None, True),
]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--from", dest="start", type=int, default=1, help="first phase to run")
    args = ap.parse_args()
    failed_gates = []
    for phase, label, cmd, done, gate in STEPS:
        if phase < args.start:
            continue
        if done is not None and done.exists():
            print(f"[phase {phase}] {label}: already done ({done.relative_to(ROOT).as_posix()})")
            continue
        if phase == 2 and not os.environ.get("TYPESAFE_API_KEY", "").strip():
            print("[phase 2] needs TYPESAFE_API_KEY in .env; stopping here.")
            return 2
        print(f"[phase {phase}] {label} …", flush=True)
        r = subprocess.run([sys.executable, *cmd], cwd=ROOT)
        if r.returncode != 0:
            if gate:
                print(f"[phase {phase}] {label}: GATE FAILED (exit {r.returncode}); continuing")
                failed_gates.append(label)
                continue
            print(f"[phase {phase}] {label}: failed (exit {r.returncode}); stopping")
            return r.returncode
    print("done." + (f" Failed gates: {', '.join(failed_gates)}" if failed_gates else " All gates passed."))
    return 1 if failed_gates else 0


if __name__ == "__main__":
    sys.exit(main())
