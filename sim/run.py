"""Phases 3–4: run every baseline and the joint policy, check gates 3 and 4.

    uv run python -m sim.run                 # baselines + joint + queue validation
    uv run python -m sim.run --skip-queue    # reuse results/phase3/queue.json
    uv run python -m sim.run --sweep         # also sweep V and Jev's per-call carbon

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
from sim.policies import BASELINES, Joint
from sim.regions import NODES

OUT = C.RESULTS / "phase3"
OUT4 = C.RESULTS / "phase4"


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


def gate4(runs: dict[str, dict]) -> dict:
    """Joint beats every SLO-meeting baseline on carbon, and its expected false-hit
    mass per hit stays within ε + δ (δ = held-out calibration error from phase 2)."""
    cal = C.RESULTS / "phase2" / "calibration.json"
    delta = 0.025
    if cal.exists():
        delta = json.loads(cal.read_text()).get("gate2", {}).get("ece", delta) or delta
    j = runs["joint"]
    rivals = [r for k, r in runs.items() if k != "joint" and r["slo_met"]]
    # The constraint is a per-request average: mean over t of (1 − p_t)·hit_t ≤ ε.
    fh = (j["expected_false_hits_per_hit"] or 0.0) * j["hit_rate"]
    checks = {
        "slo_met": j["slo_met"],
        "greener_than_slo_baselines": all(j["carbon_g_per_1k"] < r["carbon_g_per_1k"] for r in rivals),
        "false_hit_within_bound": fh <= C.EPSILON + delta,
    }
    return {"pass": all(checks.values()), "checks": checks, "epsilon": C.EPSILON, "delta": delta,
            "expected_false_hits_per_request": fh}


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
    ap.add_argument("--sweep", action="store_true")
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

    pol = Joint()
    df = simulate(pol, T)
    runs[pol.name], events[pol.name] = summarise(pol.name, df), df
    df.to_parquet(OUT / "events" / f"{pol.name}.parquet", index=False)
    r = runs[pol.name]
    print(f"{'joint':15s} carbon {r['carbon_g_per_1k']:8.1f} g/1k  TTFT mean {r['ttft_mean_ms']:7.0f} ms  hit {r['hit_rate']:.1%}")
    OUT4.mkdir(parents=True, exist_ok=True)
    g4 = gate4(runs)
    p4 = {"joint": runs["joint"], "gate4": g4, "V": C.JOINT_V, "g_per_usd": C.JOINT_G_PER_USD}
    if args.sweep:
        p4["sweep_V"] = [summarise(f"joint_V{v}", simulate(Joint(V=v), T)) | {"V": v} for v in C.JOINT_V_SWEEP]
        p4["sweep_jev_g"] = [summarise(f"joint_jev{j}", simulate(Joint(), T, jev_g_per_call=j)) | {"jev_g_per_call": j}
                             for j in (0.0, 0.01, 0.05, 0.1)]
    (OUT4 / "summary.json").write_text(json.dumps(p4, indent=2))
    print("GATE 4", "PASS" if g4["pass"] else "FAIL", json.dumps(g4["checks"]))

    g = gate3(queue, {k: v for k, v in runs.items() if k != "joint"})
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
