"""India topology shared by the simulator and the live server.

Every number here is a modelling assumption, kept in one place:
- 5 Electricity Maps zones, 3 proposed node sites each. Server counts, speeds
  and PUE are a proposed fleet, not real machines.
- Network RTT is derived from great-circle distance (fibre ~200 km/ms, x1.5
  for real cable paths) plus a fixed 4 ms for access and peering.
- Synthetic grid intensity is a fallback only: a daily shape around rough
  means from published estimates. Measured history (data/carbon/history.csv,
  written by the server's hourly sampler) replaces it wherever it exists.
"""

from __future__ import annotations

import math

IST = 5.5  # UTC offset, hours

# Synthetic fallback shape: mean gCO2/kWh, daily relative amplitude, local
# hour of the daily minimum (midday solar dip). NE is hydro-heavy.
ZONES = {
    "IN-NO": {"name": "North", "mean": 560, "amp": 0.22, "min_hour": 13},
    "IN-WE": {"name": "West", "mean": 640, "amp": 0.15, "min_hour": 13},
    "IN-SO": {"name": "South", "mean": 520, "amp": 0.25, "min_hour": 13},
    "IN-EA": {"name": "East", "mean": 760, "amp": 0.06, "min_hour": 13},
    "IN-NE": {"name": "North-East", "mean": 300, "amp": 0.12, "min_hour": 14},
}

# State / UT -> grid zone (Electricity Maps' regional grids). Island UTs have
# their own diesel-heavy grids; they're mapped to the nearest mainland zone.
STATE_ZONE = {
    **dict.fromkeys(["Delhi", "Punjab", "Haryana", "Rajasthan", "Uttar Pradesh", "Uttarakhand",
                     "Himachal Pradesh", "Jammu and Kashmir", "Ladakh", "Chandigarh"], "IN-NO"),
    **dict.fromkeys(["Maharashtra", "Gujarat", "Madhya Pradesh", "Chhattisgarh", "Goa",
                     "Dadra and Nagar Haveli and Daman and Diu"], "IN-WE"),
    **dict.fromkeys(["Karnataka", "Tamil Nadu", "Kerala", "Andhra Pradesh", "Telangana",
                     "Puducherry", "Lakshadweep"], "IN-SO"),
    **dict.fromkeys(["West Bengal", "Odisha", "Bihar", "Jharkhand", "Sikkim",
                     "Andaman and Nicobar Islands"], "IN-EA"),
    **dict.fromkeys(["Assam", "Meghalaya", "Tripura", "Mizoram", "Manipur", "Nagaland",
                     "Arunachal Pradesh"], "IN-NE"),
}
# Spellings GeoIP services use for some states.
STATE_ALIASES = {"National Capital Territory of Delhi": "Delhi", "NCT of Delhi": "Delhi", "Orissa": "Odisha",
                 "Pondicherry": "Puducherry", "Jammu & Kashmir": "Jammu and Kashmir"}

# User locations offered in the picker: (city, state, lat, lon, metro population in millions).
# Population weights where simulated users come from.
CITIES = [
    ("Delhi", "Delhi", 28.61, 77.21, 32.0), ("Jaipur", "Rajasthan", 26.91, 75.79, 4.1),
    ("Lucknow", "Uttar Pradesh", 26.85, 80.95, 3.9), ("Chandigarh", "Chandigarh", 30.73, 76.78, 1.2),
    ("Srinagar", "Jammu and Kashmir", 34.08, 74.80, 1.6), ("Dehradun", "Uttarakhand", 30.32, 78.03, 0.8),
    ("Mumbai", "Maharashtra", 19.08, 72.88, 21.0), ("Pune", "Maharashtra", 18.52, 73.86, 7.2),
    ("Nagpur", "Maharashtra", 21.15, 79.09, 3.0), ("Ahmedabad", "Gujarat", 23.02, 72.57, 8.6),
    ("Indore", "Madhya Pradesh", 22.72, 75.86, 3.3), ("Bhopal", "Madhya Pradesh", 23.26, 77.41, 2.5),
    ("Raipur", "Chhattisgarh", 21.25, 81.63, 1.6), ("Panaji", "Goa", 15.49, 73.83, 0.6),
    ("Bengaluru", "Karnataka", 12.97, 77.59, 13.6), ("Chennai", "Tamil Nadu", 13.08, 80.27, 11.8),
    ("Hyderabad", "Telangana", 17.39, 78.49, 10.8), ("Kochi", "Kerala", 9.93, 76.27, 2.3),
    ("Coimbatore", "Tamil Nadu", 11.02, 76.96, 2.9), ("Visakhapatnam", "Andhra Pradesh", 17.69, 83.22, 2.3),
    ("Kolkata", "West Bengal", 22.57, 88.36, 15.3), ("Bhubaneswar", "Odisha", 20.30, 85.82, 1.2),
    ("Patna", "Bihar", 25.59, 85.14, 2.6), ("Ranchi", "Jharkhand", 23.34, 85.31, 1.6),
    ("Guwahati", "Assam", 26.14, 91.74, 1.2), ("Shillong", "Meghalaya", 25.58, 91.89, 0.4),
    ("Agartala", "Tripura", 23.83, 91.29, 0.6), ("Imphal", "Manipur", 24.82, 93.94, 0.6),
]
CITY = {c[0]: {"city": c[0], "state": c[1], "lat": c[2], "lon": c[3], "zone": STATE_ZONE[c[1]]} for c in CITIES}
CITY_POP = {c[0]: c[4] for c in CITIES}

# Proposed sites: (id, zone, city, lat, lon, servers, decode tok/s, PUE, $ per 1k output tokens).
# Capacity differs so queues differ inside a zone; NE sites are small.
SITES = [
    ("no-1", "IN-NO", "Delhi NCR", 28.50, 77.30, 3, 60, 1.25, 0.0012),
    ("no-2", "IN-NO", "Noida", 28.54, 77.39, 2, 60, 1.30, 0.0011),
    ("no-3", "IN-NO", "Jaipur", 26.91, 75.79, 1, 50, 1.40, 0.0010),
    ("we-1", "IN-WE", "Mumbai", 19.08, 72.88, 3, 60, 1.25, 0.0013),
    ("we-2", "IN-WE", "Pune", 18.52, 73.86, 2, 60, 1.30, 0.0012),
    ("we-3", "IN-WE", "Ahmedabad", 23.02, 72.57, 1, 50, 1.40, 0.0010),
    ("so-1", "IN-SO", "Chennai", 13.08, 80.27, 3, 60, 1.20, 0.0012),
    ("so-2", "IN-SO", "Hyderabad", 17.39, 78.49, 2, 60, 1.25, 0.0011),
    ("so-3", "IN-SO", "Bengaluru", 12.97, 77.59, 2, 60, 1.30, 0.0012),
    ("ea-1", "IN-EA", "Kolkata", 22.57, 88.36, 2, 60, 1.35, 0.0010),
    ("ea-2", "IN-EA", "Bhubaneswar", 20.30, 85.82, 1, 50, 1.40, 0.0009),
    ("ea-3", "IN-EA", "Patna", 25.59, 85.14, 1, 50, 1.45, 0.0009),
    ("ne-1", "IN-NE", "Guwahati", 26.14, 91.74, 1, 50, 1.35, 0.0011),
    ("ne-2", "IN-NE", "Shillong", 25.58, 91.89, 1, 40, 1.30, 0.0012),
    ("ne-3", "IN-NE", "Agartala", 23.83, 91.29, 1, 40, 1.45, 0.0012),
]

ACCESS_MS = 4.0  # last mile + peering, paid on every request
FIBRE_KM_PER_MS = 200.0
PATH_STRETCH = 1.5  # cable routes are longer than great circles


def km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(a))


def rtt_ms(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    return ACCESS_MS + 2 * km(lat1, lon1, lat2, lon2) * PATH_STRETCH / FIBRE_KM_PER_MS


def zone_shape(zone: str, local_hour: float) -> float:
    """Deterministic synthetic intensity (no noise) at a local hour of day."""
    z = ZONES[zone]
    return z["mean"] * (1 - z["amp"] * math.cos(2 * math.pi * (local_hour - z["min_hour"]) / 24))


def state_zone(state: str | None) -> str | None:
    if not state:
        return None
    return STATE_ZONE.get(STATE_ALIASES.get(state, state))
