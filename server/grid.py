"""Live grid data per demo node from Electricity Maps (v3 API).

Readings are cached for CACHE_S so a busy chat doesn't burn the rate limit. If
there's no token, or a call fails, the node falls back to the simulator's
synthetic trace for the current hour and is flagged `source: "synthetic"`, so
the UI never passes modelled numbers off as live.
"""

from __future__ import annotations

import asyncio
import os
import time
from dataclasses import asdict, dataclass

import httpx

from sim.regions import carbon_table

API = "https://api.electricitymap.org/v3"
CACHE_S = 300

# Demo node -> Electricity Maps zone. Edge is the user's local grid (India, west).
ZONES = {"Edge": "IN-WE", "PL": "PL", "FR": "FR", "TX": "US-TEX-ERCO"}


@dataclass
class GridReading:
    node: str
    zone: str
    carbon_intensity: float  # gCO2eq/kWh
    renewable_pct: float | None
    fossil_free_pct: float | None
    datetime: str | None
    is_estimated: bool | None
    source: str  # "electricitymaps" | "synthetic"
    error: str | None = None


class Grid:
    def __init__(self) -> None:
        self.token = os.environ.get("ELECTRICITYMAPS_TOKEN", "").strip().strip("'\"")
        self._cache: dict[str, tuple[float, GridReading]] = {}
        self._lock = asyncio.Lock()
        self._synthetic = carbon_table(days=1)

    def _fallback(self, node: str, error: str | None) -> GridReading:
        hour = time.gmtime().tm_hour
        return GridReading(node, ZONES[node], float(self._synthetic[node].iloc[hour]), None, None,
                           None, None, "synthetic", error)

    async def _fetch(self, client: httpx.AsyncClient, node: str) -> GridReading:
        zone = ZONES[node]
        if not self.token:
            return self._fallback(node, "no ELECTRICITYMAPS_TOKEN")
        h = {"auth-token": self.token}
        try:
            ci, pb = await asyncio.gather(
                client.get(f"{API}/carbon-intensity/latest", params={"zone": zone}, headers=h),
                client.get(f"{API}/power-breakdown/latest", params={"zone": zone}, headers=h),
            )
            if ci.status_code != 200:
                return self._fallback(node, f"{ci.status_code}: {ci.json().get('message', ci.text)[:120]}")
            c = ci.json()
            p = pb.json() if pb.status_code == 200 else {}
            return GridReading(node, zone, float(c["carbonIntensity"]), p.get("renewablePercentage"),
                               p.get("fossilFreePercentage"), c.get("datetime"), c.get("isEstimated"),
                               "electricitymaps")
        except (httpx.HTTPError, KeyError, ValueError) as e:
            return self._fallback(node, f"{type(e).__name__}: {e}"[:160])

    async def readings(self) -> dict[str, GridReading]:
        async with self._lock:
            now = time.monotonic()
            stale = [n for n in ZONES if n not in self._cache or now - self._cache[n][0] > CACHE_S]
            if stale:
                async with httpx.AsyncClient(timeout=10) as client:
                    fresh = await asyncio.gather(*(self._fetch(client, n) for n in stale))
                for r in fresh:
                    # Don't cache failures for long: retry in a minute.
                    ts = now if r.source == "electricitymaps" else now - CACHE_S + 60
                    self._cache[r.node] = (ts, r)
            return {n: self._cache[n][1] for n in ZONES}

    async def as_json(self) -> dict:
        return {n: asdict(r) for n, r in (await self.readings()).items()}
