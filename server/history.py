"""Grid history: every live Electricity Maps reading, appended to one CSV.

data/carbon/history.csv is long format, one row per (zone, datetime). The
simulator replays it (sim/regions.py) once a zone has a day of it. Only live
readings are stored: synthetic fallbacks are not data.
"""

from __future__ import annotations

import calendar
import csv
import threading
import time
from dataclasses import asdict

from common import config as C

PATH = C.DATA / "carbon" / "history.csv"
FIELDS = ["fetched_at", "datetime", "zone", "carbon_intensity", "renewable_pct", "fossil_free_pct",
          "is_estimated", "source"]
_lock = threading.Lock()
_seen: set[tuple[str, str]] | None = None


def _load_seen() -> set[tuple[str, str]]:
    global _seen
    if _seen is None:
        _seen = set()
        if PATH.exists():
            with open(PATH, newline="", encoding="utf-8") as f:
                _seen = {(r["zone"], r["datetime"]) for r in csv.DictReader(f)}
    return _seen


def append(readings) -> int:
    """Store live readings not seen before (Electricity Maps updates hourly). Returns rows written."""
    rows = [asdict(r) for r in readings if r.source == "electricitymaps" and r.datetime]
    with _lock:
        seen = _load_seen()
        new = [r for r in rows if (r["zone"], r["datetime"]) not in seen]
        if not new:
            return 0
        PATH.parent.mkdir(parents=True, exist_ok=True)
        fresh = not PATH.exists()
        with open(PATH, "a", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=FIELDS, extrasaction="ignore")
            if fresh:
                w.writeheader()
            stamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            for r in new:
                w.writerow({**r, "fetched_at": stamp})
                seen.add((r["zone"], r["datetime"]))
        return len(new)


def read(hours: int = 72) -> dict:
    """Last `hours` hours per zone, for the dashboard."""
    out: dict[str, list[dict]] = {}
    if not PATH.exists():
        return {"zones": out, "rows": 0, "path": PATH.relative_to(C.ROOT).as_posix()}
    cutoff = time.time() - hours * 3600
    n = 0
    with open(PATH, newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            n += 1
            try:
                ts = calendar.timegm(time.strptime(r["datetime"][:19], "%Y-%m-%dT%H:%M:%S"))
            except ValueError:
                continue
            if ts >= cutoff:
                out.setdefault(r["zone"], []).append({"t": r["datetime"], "g": float(r["carbon_intensity"])})
    for z in out:
        out[z].sort(key=lambda x: x["t"])
    return {"zones": out, "rows": n, "path": PATH.relative_to(C.ROOT).as_posix()}
