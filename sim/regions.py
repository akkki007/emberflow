"""Node specs and grid carbon traces for the India fleet (common/india.py).

Every number here is a modelling assumption, grouped in one place so a sweep can
override it. Carbon per node is its zone's intensity: measured hourly history
(data/carbon/history.csv, written by the live server's sampler) where a zone
has at least MIN_HISTORY_H hours of it, else a synthetic daily shape around a
rough published mean plus AR(1) day-to-day noise. The source is recorded per
zone in `carbon_table().attrs["source"]`.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from common import config as C
from common.india import IST, SITES, ZONES, zone_shape

HISTORY = C.DATA / "carbon" / "history.csv"
MIN_HISTORY_H = 24


@dataclass(frozen=True)
class NodeSpec:
    name: str
    rtt_ms: float  # per user: engines replace it per request (common.india.rtt_ms)
    servers: int
    decode_tok_s: float  # output tokens/s per server
    prefill_tok_s: float  # prompt tokens/s per server
    j_per_out_token: float  # accelerator energy, joules
    j_per_in_token: float
    pue: float
    usd_per_1k_out: float
    usd_per_1k_in: float
    zone: str = ""
    city: str = ""
    lat: float = 0.0
    lon: float = 0.0


# Same accelerator energy model for every site; sites differ in capacity, speed,
# PUE and price. Server counts are a proposed fleet; NE's three single-server
# sites are the clean capacity that runs out first.
NODES = [
    NodeSpec(sid, rtt_ms=0.0, servers=srv, decode_tok_s=dec, prefill_tok_s=6_000,
             j_per_out_token=2.0, j_per_in_token=0.15, pue=pue, usd_per_1k_out=usd, usd_per_1k_in=usd / 4,
             zone=zone, city=city, lat=lat, lon=lon)
    for sid, zone, city, lat, lon, srv, dec, pue, usd in SITES
]
BY_NAME = {n.name: n for n in NODES}

# Cache path: lookup (embed + ANN search) runs at the user's edge node.
LOOKUP_MS = 8.0
LOOKUP_J = 1.0
# Jev's own carbon per call is unpublished: swept in phase 4.
JEV_G_PER_CALL = 0.01


def synthetic_zone(zone: str, hours: int, rng: np.random.Generator) -> np.ndarray:
    local = (np.arange(hours) + IST) % 24  # trace hour 0 = 00:00 UTC
    shape = np.array([zone_shape(zone, h) for h in local])
    noise = np.zeros(hours)
    for i in range(1, hours):  # AR(1), ~day-long memory
        noise[i] = 0.96 * noise[i - 1] + rng.normal(0, 0.02)
    return np.clip(shape * (1 + noise), 5, None)


def measured_zones() -> dict[str, np.ndarray]:
    """Hourly mean intensity per zone from the sampler's history, oldest first."""
    if not HISTORY.exists():
        return {}
    h = pd.read_csv(HISTORY, parse_dates=["datetime"])
    h = h[h.source == "electricitymaps"]
    out = {}
    for z, g in h.groupby("zone"):
        s = g.set_index("datetime").carbon_intensity.resample("1h").mean().interpolate(limit=3).dropna()
        if len(s) >= MIN_HISTORY_H:
            out[z] = s.to_numpy(float)
    return out


def carbon_table(days: int = C.SIM_DAYS) -> pd.DataFrame:
    """Hourly gCO2/kWh per node (its zone's), indexed by hour since trace start (UTC)."""
    hours = days * 24 + 1
    rng = np.random.default_rng(C.SEED)
    measured = measured_zones()
    zone_series, source = {}, {}
    for z in ZONES:
        if z in measured:
            zone_series[z] = np.resize(measured[z], hours)  # tiled if shorter than the trace
            source[z] = f"electricitymaps ({len(measured[z])} h)"
        else:
            zone_series[z] = synthetic_zone(z, hours, rng)
            source[z] = "synthetic"
    df = pd.DataFrame({n.name: zone_series[n.zone] for n in NODES})
    df.attrs["source"] = source
    df.attrs["zones"] = {z: s.round(1).tolist() for z, s in zone_series.items()}
    return df
