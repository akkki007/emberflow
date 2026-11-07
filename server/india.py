"""Live-server view of the India fleet (data in common/india.py, specs in sim/regions.py).

Answers still come from one LLM endpoint; a node adds its network delay, its
queue and its zone's grid intensity. Background load is simulated
(`BackgroundLoad`) so queues fill and drain the way a shared fleet would; the
UI labels it as simulated.
"""

from __future__ import annotations

import math
import random
import time
from dataclasses import dataclass

import numpy as np

from common.india import CITY, IST, ZONES, km, rtt_ms as _rtt, zone_shape
from sim.regions import BY_NAME, NODES as SPECS, NodeSpec


# Re-exported for the server: `india.CITY`, `india.km`, `india.ZONES`.
__all__ = ["CITY", "ZONES", "NODES", "IndiaNode", "BackgroundLoad", "km", "rtt_ms", "synthetic_intensity"]


@dataclass(frozen=True)
class IndiaNode:
    id: str
    zone: str
    city: str
    lat: float
    lon: float
    spec: NodeSpec  # spec.rtt_ms is unused here: RTT depends on the user


NODES = {s.name: IndiaNode(s.name, s.zone, s.city, s.lat, s.lon, s) for s in SPECS}
assert set(NODES) == set(BY_NAME)


def rtt_ms(user: dict, node: IndiaNode) -> float:
    return _rtt(user["lat"], user["lon"], node.lat, node.lon)


def synthetic_intensity(zone: str, t: float | None = None) -> float:
    """Fallback gCO2/kWh for a zone at wall-clock time t (deterministic per hour)."""
    t = time.time() if t is None else t
    wobble = np.random.default_rng(int(t // 3600) + sum(map(ord, zone))).normal(0, 0.02)
    return max(5.0, zone_shape(zone, (t / 3600 + IST) % 24) * (1 + wobble))


class BackgroundLoad:
    """Simulated shared traffic on every node, so queues behave like a real fleet.

    Each node gets Poisson arrivals at a utilisation that follows the local hour
    (evening peak) plus an optional per-zone surge set from the UI. Jobs hold a
    server for an exponential service time with the node's mean answer length.
    """

    MEAN_OUT_TOKENS = 380.0

    def __init__(self, seed: int = 7) -> None:
        self.rng = random.Random(seed)
        self.surge: dict[str, float] = {z: 1.0 for z in ZONES}
        self.jobs: dict[str, list[float]] = {n: [] for n in NODES}  # end times, FIFO across servers
        self.last = time.monotonic()

    def base_util(self, node: IndiaNode) -> float:
        local = (time.time() / 3600 + IST) % 24
        # Peak 20:00 IST. An answer holds a server ~6 s, so any queue breaks the
        # 400 ms SLO: baseline load is kept light and the UI's surge adds contention.
        daily = 0.22 + 0.12 * math.cos(2 * math.pi * (local - 20) / 24)
        # Small sites run hotter: fewer servers, same regional demand.
        return daily * (1.3 if node.spec.servers == 1 else 1.0)

    def mean_service_s(self, node: IndiaNode) -> float:
        return self.MEAN_OUT_TOKENS / node.spec.decode_tok_s

    def tick(self) -> None:
        now = time.monotonic()
        dt, self.last = min(now - self.last, 5.0), now
        for nid, node in NODES.items():
            jobs = self.jobs[nid]
            # FIFO multi-server: a job's end time is fixed when it reaches a server.
            jobs[:] = [e for e in jobs if e > now]
            rho = self.base_util(node) * self.surge[node.zone]
            lam = rho * node.spec.servers / self.mean_service_s(node)
            for _ in range(self._poisson(lam * dt)):
                service = self.rng.expovariate(1 / self.mean_service_s(node))
                if len(jobs) < node.spec.servers:
                    jobs.append(now + service)
                else:  # starts when a server frees up for it
                    jobs.append(sorted(jobs)[len(jobs) - node.spec.servers] + service)
            jobs.sort()
            if len(jobs) > 40:  # an overloaded node sheds load rather than grow forever
                del jobs[40:]

    def _poisson(self, mu: float) -> int:
        k, p, L = 0, 1.0, math.exp(-mu)
        while True:
            p *= self.rng.random()
            if p <= L:
                return k
            k += 1

    def in_system(self, nid: str) -> int:
        return len(self.jobs[nid])
