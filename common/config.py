"""Experiment constants. Values marked (proposed) come from the build plan and
are expected to move once the redundancy plot and the simulator are in."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
RAW = DATA / "raw"
RESULTS = ROOT / "results"
FIGURES = ROOT / "figures"

SEED = 7

# Trace (phase 1)
N_REQUESTS = 20_000
PARAPHRASE_SHARE = 0.20  # fraction of requests drawn from QQP pairs
SIM_DAYS = 3  # spread so grid carbon actually varies
MAX_PROMPT_CHARS = 2_000

EMBED_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
TOP_K = 5

# Grey zone (proposed): above -> auto-hit, below -> miss, inside -> ask Jev.
GREY_LO = 0.70
GREY_HI = 0.95
FIXED_COSINE = 0.83  # the README's current semantic cache threshold

# Gate 1: is there enough redundancy for a cache to matter?
GATE1_MIN_ABOVE_LO = 0.15  # share of requests with a prior neighbour >= GREY_LO
GATE1_MIN_GREY = 0.05  # share landing in the grey zone, i.e. work for Jev

JEV_MODEL = "jev-1.13.0"  # pinned, never jev-latest
JEV_PRICE_PER_MTOK = 0.042  # input tokens only

# Gate 2: calibration error δ on held-out labelled pairs (best of raw / isotonic).
GATE2_MAX_ECE = 0.05

# Simulator (phase 3)
L_SLO_MS = 400.0  # mean time-to-first-token target
EPSILON = 0.05  # long-run false-hit budget
CACHE_CAPACITY = 5_000  # entries, LRU
JEV_TAU = 0.80  # jev_fixed baseline: serve if calibrated p >= tau

# Gate 3: simulated queue waits vs theory.
GATE3_MMC_TOL = 0.05  # relative error vs Erlang C
GATE3_MGC_TOL = 0.15  # vs Allen–Cunneen (itself an approximation)

# Joint policy (phase 4). Objective per request, unit-free:
#   V·(carbon/CARBON_REF_G + COST_WEIGHT·usd/USD_REF) + Q·(1−p)·hit + Z·(TTFT/L_SLO)
# The refs are latency_only's per-request means from phase 3, so 1.0 ≈ "as bad as
# the fastest-only router".
EPSILON_JOINT = 0.01  # ≤1% of all answers may be wrong cached answers
V_DEFAULT = 100.0
JOINT_ADMISSION = "all"  # admit every answer; Jev runs only in the grey zone (plan rule)
COST_WEIGHT = 0.25


def _latency_only_refs() -> tuple[float, float] | None:
    """latency_only's per-request carbon and cost from the last phase-3 run, if that
    run used the India fleet (its config lists node zones). sim.run writes it."""
    try:
        s = json.loads((RESULTS / "phase3" / "summary.json").read_text())
        if "zone" not in s["config"]["nodes"][0]:
            return None
        r = s["runs"]["latency_only"]
        return r["carbon_g_per_1k"] / 1000, r["cost_usd_per_1k"] / 1000
    except (OSError, KeyError, IndexError, ValueError):
        return None


# Fallbacks are the old Edge/PL/FR/TX fleet's values; re-running sim.run replaces them.
CARBON_REF_G, USD_REF = _latency_only_refs() or (0.1915, 0.000854)
LIVE_P_MIN = 0.5  # live demo only: never reuse an answer Jev rates below this

# Gate 4.
GATE4_MIN_CARBON_CUT = 0.0  # joint must beat every SLO-meeting baseline on carbon
