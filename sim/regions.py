"""Node specs and grid carbon traces.

Every number here is a modelling assumption, grouped in one place so a sweep can
override it. Carbon traces are synthetic: a daily shape anchored to published
annual means for each grid, plus AR(1) day-to-day noise. Real hourly data
(Electricity Maps CSV export: `datetime`, `carbon_intensity`) dropped at
data/raw/carbon/<NODE>.csv replaces the synthetic trace for that node.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from common import config as C


@dataclass(frozen=True)
class NodeSpec:
    name: str
    rtt_ms: float
    servers: int
    decode_tok_s: float  # output tokens/s per server
    prefill_tok_s: float  # prompt tokens/s per server
    j_per_out_token: float  # accelerator energy, joules
    j_per_in_token: float
    pue: float
    usd_per_1k_out: float
    usd_per_1k_in: float
    # Carbon shape (gCO2/kWh): mean, relative daily amplitude, local UTC offset,
    # and hour of the daily minimum (solar dip for TX, night for others).
    carbon_mean: float
    carbon_amp: float
    utc_offset_h: float
    carbon_min_hour: float


# Proposed regions from the build plan: every objective conflicts. Server counts
# are sized to the trace's load (~0.08 req/s, ~0.5 erlangs at 60 tok/s), not to a
# real fleet: clean FR capacity must be scarce at the daily peak, or routing
# collapses to "always FR" (the static argmin the plan warns about).
NODES = [
    NodeSpec("Edge", rtt_ms=10, servers=1, decode_tok_s=35, prefill_tok_s=2_500,
             j_per_out_token=4.0, j_per_in_token=0.30, pue=1.50, usd_per_1k_out=0.0040, usd_per_1k_in=0.0010,
             carbon_mean=500, carbon_amp=0.10, utc_offset_h=1, carbon_min_hour=3),
    NodeSpec("PL", rtt_ms=60, servers=2, decode_tok_s=60, prefill_tok_s=6_000,
             j_per_out_token=2.0, j_per_in_token=0.15, pue=1.20, usd_per_1k_out=0.0010, usd_per_1k_in=0.0003,
             carbon_mean=660, carbon_amp=0.08, utc_offset_h=1, carbon_min_hour=3),
    NodeSpec("FR", rtt_ms=120, servers=1, decode_tok_s=60, prefill_tok_s=6_000,
             j_per_out_token=2.0, j_per_in_token=0.15, pue=1.15, usd_per_1k_out=0.0030, usd_per_1k_in=0.0008,
             carbon_mean=55, carbon_amp=0.25, utc_offset_h=1, carbon_min_hour=4),
    NodeSpec("TX", rtt_ms=140, servers=1, decode_tok_s=60, prefill_tok_s=6_000,
             j_per_out_token=2.0, j_per_in_token=0.15, pue=1.20, usd_per_1k_out=0.0020, usd_per_1k_in=0.0005,
             carbon_mean=390, carbon_amp=0.35, utc_offset_h=-6, carbon_min_hour=13),
]
BY_NAME = {n.name: n for n in NODES}

# Cache path: lookup (embed + ANN search) runs at the edge proxy.
LOOKUP_MS = 8.0
LOOKUP_J = 1.0
# Jev's own carbon per call is unpublished: swept in phase 4.
JEV_G_PER_CALL = 0.01


def synthetic_carbon(spec: NodeSpec, hours: int, rng: np.random.Generator) -> np.ndarray:
    h = np.arange(hours)
    local = (h + spec.utc_offset_h) % 24
    shape = -np.cos(2 * np.pi * (local - spec.carbon_min_hour) / 24)  # -1 at min hour
    noise = np.zeros(hours)
    for i in range(1, hours):  # AR(1), ~day-long memory
        noise[i] = 0.96 * noise[i - 1] + rng.normal(0, 0.02)
    return np.clip(spec.carbon_mean * (1 + spec.carbon_amp * shape + noise), 5, None)


def carbon_table(days: int = C.SIM_DAYS) -> pd.DataFrame:
    """Hourly gCO2/kWh per node, indexed by hour since trace start (UTC)."""
    hours = days * 24 + 1
    rng = np.random.default_rng(C.SEED)
    cols, source = {}, {}
    for spec in NODES:
        path = C.RAW / "carbon" / f"{spec.name}.csv"
        if path.exists():
            real = pd.read_csv(path)["carbon_intensity"].to_numpy(float)
            cols[spec.name] = np.resize(real, hours)
            source[spec.name] = "electricitymaps"
        else:
            cols[spec.name] = synthetic_carbon(spec, hours, rng)
            source[spec.name] = "synthetic"
    df = pd.DataFrame(cols)
    df.attrs["source"] = source
    return df
