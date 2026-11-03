"""Live grid data per India zone from Electricity Maps (v3 API).

All three nodes in a zone share one reading: Electricity Maps publishes one
number per zone. Readings are cached for CACHE_S so a busy chat doesn't burn
the rate limit. If there's no token, or a call fails, the zone falls back to
`india.synthetic_intensity` and is flagged `source: "synthetic"`, so the UI
never passes modelled numbers off as live. Electricity Maps marks every Indian
zone `isEstimated: true`: even "live" values are their published estimates.
"""

from __future__ import annotations

import asyncio
import os
import time
from dataclasses import asdict, dataclass

import httpx

from server import history
from server.india import ZONES, synthetic_intensity

API = "https://api.electricitymap.org/v3"
CACHE_S = 300


@dataclass
class GridReading:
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
        self.stored = 0  # history rows written by this process
        self.last_fetch: float | None = None

    def _fallback(self, zone: str, error: str | None) -> GridReading:
        return GridReading(zone, synthetic_intensity(zone), None, None, None, None, "synthetic", error)

    async def _fetch(self, client: httpx.AsyncClient, zone: str) -> GridReading:
        if not self.token:
            return self._fallback(zone, "no ELECTRICITYMAPS_TOKEN")
        h = {"auth-token": self.token}
        try:
            ci, pb = await asyncio.gather(
                client.get(f"{API}/carbon-intensity/latest", params={"zone": zone}, headers=h),
                client.get(f"{API}/power-breakdown/latest", params={"zone": zone}, headers=h),
            )
            if ci.status_code != 200:
                return self._fallback(zone, f"{ci.status_code}: {ci.json().get('message', ci.text)[:120]}")
            c = ci.json()
            p = pb.json() if pb.status_code == 200 else {}
            return GridReading(zone, float(c["carbonIntensity"]), p.get("renewablePercentage"),
                               p.get("fossilFreePercentage"), c.get("datetime"), c.get("isEstimated"),
                               "electricitymaps")
        except (httpx.HTTPError, KeyError, ValueError) as e:
            return self._fallback(zone, f"{type(e).__name__}: {e}"[:160])

    async def readings(self, force: bool = False) -> dict[str, GridReading]:
        async with self._lock:
            now = time.monotonic()
            stale = [z for z in ZONES if force or z not in self._cache or now - self._cache[z][0] > CACHE_S]
            if stale:
                async with httpx.AsyncClient(timeout=10) as client:
                    fresh = await asyncio.gather(*(self._fetch(client, z) for z in stale))
                self.stored += history.append(fresh)
                self.last_fetch = time.time()
                for r in fresh:
                    # Don't cache failures for long: retry in a minute.
                    ts = now if r.source == "electricitymaps" else now - CACHE_S + 60
                    self._cache[r.zone] = (ts, r)
            return {z: self._cache[z][1] for z in ZONES}

    async def as_json(self) -> dict:
        return {z: asdict(r) for z, r in (await self.readings()).items()}
