"""Experiment constants. Values marked (proposed) come from the build plan and
are expected to move once the redundancy plot and the simulator are in."""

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

# Joint drift-plus-penalty policy (phase 4). Per action:
#   V·(g CO2 + G_PER_USD·$) + Q·(1 − p)·hit + (Z / SLO)·(TTFT / SLO)
# Q is false-hit debt (+(1 − p) per hit, −ε per request), Z latency debt in ms.
JOINT_V = 10.0  # weight on carbon+cost vs the two debts (proposed; swept)
JOINT_V_SWEEP = [0.3, 1.0, 3.0, 10.0, 30.0, 100.0]
JOINT_G_PER_USD = 100.0  # 1 cent of cost counts as 1 g CO2 (proposed)
JOINT_P_MIN = 0.0  # simulator: pure formula. The live demo sets a safety floor.
LIVE_P_MIN = 0.5  # live demo: never reuse an answer Jev rates below this
