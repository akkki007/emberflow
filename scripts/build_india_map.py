"""Build the dashboard's India map (states tagged with their grid zone).

    python scripts/build_india_map.py

Input: data/raw/geo/dm_states.geojson from datameet/maps
(website/docs/data/geojson/states.geojson), which follows India's official
boundaries. Output: dashboard/src/assets/india.json, simplified with
Douglas-Peucker so the dashboard ships a few hundred KB instead of 15 MB.
Standard library only.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data/raw/geo/dm_states.geojson"
OUT = ROOT / "dashboard/src/assets/india.json"
TOL = 0.02  # degrees (~2 km), invisible at dashboard scale
MIN_RING_PTS = 4

# datameet's (pre-2019) names -> grid zone. Ladakh is inside "Jammu & Kashmir" here.
ZONE = {
    **dict.fromkeys(["NCT of Delhi", "Punjab", "Haryana", "Rajasthan", "Uttar Pradesh", "Uttarakhand",
                     "Himachal Pradesh", "Jammu & Kashmir", "Chandigarh"], "IN-NO"),
    **dict.fromkeys(["Maharashtra", "Gujarat", "Madhya Pradesh", "Chhattisgarh", "Goa",
                     "Dadara & Nagar Havelli", "Daman & Diu"], "IN-WE"),
    **dict.fromkeys(["Karnataka", "Tamil Nadu", "Kerala", "Andhra Pradesh", "Telangana",
                     "Puducherry", "Lakshadweep"], "IN-SO"),
    **dict.fromkeys(["West Bengal", "Odisha", "Bihar", "Jharkhand", "Sikkim", "Andaman & Nicobar Island"], "IN-EA"),
    **dict.fromkeys(["Assam", "Meghalaya", "Tripura", "Mizoram", "Manipur", "Nagaland",
                     "Arunanchal Pradesh"], "IN-NE"),
}
NAME = {"NCT of Delhi": "Delhi", "Jammu & Kashmir": "Jammu & Kashmir and Ladakh",
        "Arunanchal Pradesh": "Arunachal Pradesh", "Dadara & Nagar Havelli": "Dadra & Nagar Haveli",
        "Andaman & Nicobar Island": "Andaman & Nicobar Islands"}


def dp(pts, tol):
    """Iterative Douglas-Peucker."""
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = pts[a][:2], pts[b][:2]
        dx, dy = x2 - x1, y2 - y1
        n2 = dx * dx + dy * dy or 1e-12
        best, idx = 0.0, -1
        for i in range(a + 1, b):
            x, y = pts[i][:2]
            t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / n2))
            d = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2
            if d > best:
                best, idx = d, i
        if best > tol * tol:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep) if k]


def ring(r):
    s = [[round(p[0], 3), round(p[1], 3)] for p in dp(r, TOL)]
    return s if len(s) >= MIN_RING_PTS else None


d = json.loads(SRC.read_text())
out = []
for f in d["features"]:
    st = f["properties"]["ST_NM"]
    g = f["geometry"]
    polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    simple = []
    for poly in polys:
        rings = [ring(r) for r in poly]
        if rings[0]:
            simple.append([r for r in rings if r])
    out.append({"type": "Feature", "properties": {"state": NAME.get(st, st), "zone": ZONE[st]},
                "geometry": {"type": "MultiPolygon", "coordinates": simple}})

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps({"type": "FeatureCollection", "features": out}, separators=(",", ":")))
print(OUT, OUT.stat().st_size // 1024, "KB")
