"""Phase 3: run every baseline through the simulator and check gate 3.

    uv run python -m sim.run                 # all baselines + queue validation
    uv run python -m sim.run --skip-queue    # reuse results/phase3/queue.json

Writes results/phase3/{summary,queue,carbon}.json and events/<policy>.parquet
(the dashboard Event stream, one row per request).
"""

from __future__ import annotations

import argparse
import json
import sys

import numpy as np
import pandas as pd

from common import config as C
from sim import validate_queue
from sim.engine import Tables, simulate
from sim.policies import BASELINES
from sim.regions import NODES

OUT = C.RESULTS / "phase3"


def summarise(name: str, df: pd.DataFrame) -> dict:
    n = len(df)
    hits = df[df.action != "route"]
    labelled = hits[hits.correct.notna()]
    routed = df[df.action == "route"]
    return {
        "policy": name,
        "n": n,
        "carbon_g_per_1k": float(df.carbon_g.sum() / n * 1000),
        "cost_usd_per_1k": float(df.cost.sum() / n * 1000),
        "ttft_mean_ms": float(df.ttft_ms.mean()),
        "ttft_p50_ms": float(df.ttft_ms.quantile(0.5)),
        "ttft_p95_ms": float(df.ttft_ms.quantile(0.95)),
        "e2e_p50_ms": float(df.e2e_ms.quantile(0.5)),
        "e2e_p95_ms": float(df.e2e_ms.quantile(0.95)),
        "slo_met": bool(df.ttft_ms.mean() <= C.L_SLO_MS),
        "hit_rate": float(len(hits) / n),
        "jev_hit_rate": float((df.action == "jev_cache").mean()),
        "labelled_hits": int(len(labelled)),
        "false_hit_rate_labelled": float((~labelled.correct.astype(bool)).mean()) if len(labelled) else None,
        "expected_false_hits_per_hit": float((1 - hits.jev_p.dropna()).sum() / len(hits)) if len(hits) else None,
        "jev_calls_per_request": float(df.jev_called.mean()),
        "jev_tokens_per_request": float(df.jev_tokens.mean()),
        "route_share": {nd.name: float((routed.region == nd.name).sum() / n) for nd in NODES},
        "utilisation": df.attrs["utilisation"],
    }


def gate3(queue: dict, runs: dict[str, dict]) -> dict:
    s = runs
    no_cache = ["latency_only", "carbon_only"]
    checks = {
        "queue_mmc": max(r["err_mmc"] for r in queue["rows"]) <= C.GATE3_MMC_TOL,
        "queue_mgc": max(r["err_mgc"] for r in queue["rows"]) <= C.GATE3_MGC_TOL,
        # Each baseline wins on the thing it optimises.
        "latency_only_fastest_no_cache": s["latency_only"]["ttft_mean_ms"] == min(s[p]["ttft_mean_ms"] for p in no_cache),
        "carbon_only_greenest_no_cache": s["carbon_only"]["carbon_g_per_1k"] == min(s[p]["carbon_g_per_1k"] for p in no_cache),
        "semantic_hits_more_than_exact": s["semantic_fixed"]["hit_rate"] >= s["exact_match"]["hit_rate"],
        "jev_fewer_false_hits_than_fixed": (s["jev_fixed"]["false_hit_rate_labelled"] or 0)
                                           < (s["semantic_fixed"]["false_hit_rate_labelled"] or 0),
        "caching_cuts_carbon": all(s[p]["carbon_g_per_1k"] < s["latency_only"]["carbon_g_per_1k"]
                                   for p in ("exact_match", "semantic_fixed", "jev_fixed")),
    }
    return {"pass": all(checks.values()), "checks": checks,
            "thresholds": {"mmc_tol": C.GATE3_MMC_TOL, "mgc_tol": C.GATE3_MGC_TOL}}


def carbon_over_time(T: Tables, events: dict[str, pd.DataFrame]) -> dict:
    """Hourly grid intensity per node and each policy's routing share per hour."""
    hours = T.carbon.index.tolist()
    share = {}
    for name, df in events.items():
        h = (df.sim_time // 3600).astype(int)
        tab = pd.crosstab(h, df.region.fillna("cache"), normalize="index").reindex(hours, fill_value=0.0)
        share[name] = {k: tab[k].round(4).tolist() for k in tab.columns}
    return {"hours": hours, "intensity": {k: T.carbon[k].round(1).tolist() for k in T.carbon.columns},
            "source": T.carbon.attrs.get("source", {}), "share": share}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--skip-queue", action="store_true")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "events").mkdir(exist_ok=True)

    qpath = OUT / "queue.json"
    if args.skip_queue and qpath.exists():
        queue = json.loads(qpath.read_text())
    else:
        print("validating queues against theory …")
        queue = validate_queue.run()
        qpath.write_text(json.dumps(queue, indent=2))

    T = Tables.load()
    missing_admit = len(T.requests) - len(T.admit)
    if missing_admit:
        print(f"WARNING: {missing_admit} requests have no Jev admit answer (treated as not cacheable)")

    runs, events = {}, {}
    for P in BASELINES:
        pol = P()
        df = simulate(pol, T)
        runs[pol.name], events[pol.name] = summarise(pol.name, df), df
        df.to_parquet(OUT / "events" / f"{pol.name}.parquet", index=False)
        r = runs[pol.name]
        fh = r["false_hit_rate_labelled"]
        print(f"{pol.name:15s} carbon {r['carbon_g_per_1k']:8.1f} g/1k  cost ${r['cost_usd_per_1k']:.3f}/1k  "
              f"TTFT mean {r['ttft_mean_ms']:7.0f} p95 {r['ttft_p95_ms']:7.0f} ms  hit {r['hit_rate']:.1%}  "
              f"false-hit(lab) {'—' if fh is None else f'{fh:.1%}'}")

    g = gate3(queue, runs)
    summary = {"runs": runs, "gate3": g, "missing_admit": missing_admit,
               "config": {"l_slo_ms": C.L_SLO_MS, "epsilon": C.EPSILON, "cache_capacity": C.CACHE_CAPACITY,
                          "jev_tau": C.JEV_TAU, "fixed_cosine": C.FIXED_COSINE,
                          "carbon_source": T.carbon.attrs.get("source", {}),
                          "nodes": [{"name": n.name, "zone": n.zone, "city": n.city, "servers": n.servers}
                                    for n in NODES]}}
    (OUT / "summary.json").write_text(json.dumps(summary, indent=2))
    (OUT / "carbon.json").write_text(json.dumps(carbon_over_time(T, events)))
    print(json.dumps(g, indent=2))
    print("GATE 3", "PASS" if g["pass"] else "FAIL")
    return 0 if g["pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
