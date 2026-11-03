"""Phase 4: the joint policy vs every baseline, the oracle, sweeps, gate 4.

    uv run python -m sim.phase4

Writes results/phase4/{summary,sweep,queue_debt}.json and events/<policy>.parquet.
Run sim.run first (it rebuilds the phase-3 baselines with the same engine).
"""

from __future__ import annotations

import json
import sys

import pandas as pd

from common import config as C
from sim import oracle
from sim.engine import Tables, simulate
from sim.joint import Joint
from sim.policies import BASELINES, JevFixed, SemanticFixed
from sim.run import summarise

OUT = C.RESULTS / "phase4"
COS_GRID = [0.75, 0.80, 0.83, 0.87, 0.90, 0.95]
TAU_GRID = [0.5, 0.8, 0.9, 0.95]
FRONTIER_V = [10, 30, 100, 300, 1000]


class RouteOnlyJoint(Joint):
    """The joint objective with the cache switched off: isolates the routing gain."""

    name = "joint_route_only"
    uses_cache = False
    uses_jev_verify = False

    def __init__(self, **kw):
        super().__init__(**kw)
        self.uses_jev_admit = False
V_GRID = [3, 10, 30, 100, 300, 1000]
EPS_GRID = [0.005, 0.01, 0.02, 0.05]
JEV_G_GRID = [0.0, 0.001, 0.003, 0.01, 0.03]


def summarise4(name: str, df: pd.DataFrame, **extra) -> dict:
    """Phase-3 summary plus the two wrong-answer rates the claim is about."""
    s = summarise(name, df)
    hits = df[df.action != "route"]
    fh = s["false_hit_rate_labelled"]
    # What the policy believes (calibrated Jev p; auto-hits count as p = 1) …
    s["believed_wrong_per_request"] = float((1 - hits.jev_p.fillna(1.0)).sum() / len(df))
    # … and an estimate from ground truth: labelled false-hit rate × hit rate.
    s["labelled_wrong_per_request"] = float(fh * s["hit_rate"]) if fh is not None else None
    s.update(extra)
    return s


def queue_debt(df: pd.DataFrame) -> dict:
    h = (df.sim_time // 3600).astype(int)
    g = df.groupby(h)
    return {"hours": g.size().index.tolist(), "Q_mean": g.Q.mean().round(4).tolist(),
            "Q_max": g.Q.max().round(4).tolist(), "Z_mean": g.Z.mean().round(4).tolist(),
            "Z_max": g.Z.max().round(4).tolist(),
            "hit_rate": g.action.apply(lambda a: (a != "route").mean()).round(4).tolist()}


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "events").mkdir(exist_ok=True)
    T = Tables.load()
    delta = json.loads((C.RESULTS / "phase2" / "calibration.json").read_text())["delta"]
    eps = C.EPSILON_JOINT

    # 1. Main comparison: baselines, the joint policy, and its admission-gate ablation.
    runs, events = {}, {}
    for P in BASELINES:
        pol = P()
        df = simulate(pol, T, epsilon=eps)
        runs[pol.name], events[pol.name] = summarise4(pol.name, df), df
    for pol in (Joint(), Joint(admission="safety", name="joint_admission_gate")):
        df = simulate(pol, T, epsilon=eps)
        runs[pol.name], events[pol.name] = summarise4(pol.name, df, V=pol.V, admission=pol.admission), df
        df.to_parquet(OUT / "events" / f"{pol.name}.parquet", index=False)
    for name, r in runs.items():
        print(f"{name:22s} g/1k {r['carbon_g_per_1k']:7.1f}  $/1k {r['cost_usd_per_1k']:.3f}  "
              f"TTFT {r['ttft_mean_ms']:5.0f}/{r['ttft_p95_ms']:5.0f}  hit {r['hit_rate']:.3f}  "
              f"wrong/req believed {r['believed_wrong_per_request']:.4f}")

    # 2. Oracle: strict fluid lower bound, plus a queue-aware sensitivity.
    orc = {"bound": oracle.solve(T, epsilon=eps), "rho_0.7": oracle.solve(T, epsilon=eps, rho_max=0.7)}
    print("oracle", {k: round(v.get("carbon_g_per_1k", float("nan")), 1) for k, v in orc.items()})

    # 3. Sweeps.
    sweep_ve = []
    for V in V_GRID:
        for e in EPS_GRID:
            s = summarise4("joint", simulate(Joint(V=V), T, epsilon=e), V=V, epsilon=e)
            sweep_ve.append({k: s[k] for k in ("V", "epsilon", "carbon_g_per_1k", "cost_usd_per_1k", "ttft_mean_ms",
                                               "ttft_p95_ms", "hit_rate", "believed_wrong_per_request",
                                               "labelled_wrong_per_request", "false_hit_rate_labelled", "slo_met")})
    print(f"swept V×ε: {len(sweep_ve)} runs")
    sweep_jev = []
    for g in JEV_G_GRID:
        for pol in (SemanticFixed(), JevFixed(), Joint(), Joint(admission="safety", name="joint_admission_gate")):
            s = summarise4(pol.name, simulate(pol, T, jev_g_per_call=g, epsilon=eps))
            sweep_jev.append({"policy": pol.name, "jev_g_per_call": g, "carbon_g_per_1k": s["carbon_g_per_1k"],
                              "ttft_mean_ms": s["ttft_mean_ms"], "hit_rate": s["hit_rate"]})
    print(f"swept Jev carbon: {len(sweep_jev)} runs")

    # 4. Frontiers: carbon vs labelled wrong answers per request, each policy's own knob.
    keep = ("carbon_g_per_1k", "labelled_wrong_per_request", "false_hit_rate_labelled", "hit_rate", "ttft_mean_ms", "ttft_p95_ms")
    frontier = {
        "semantic_fixed": [{"knob": th, **{k: summarise4("s", simulate(SemanticFixed(th), T))[k] for k in keep}} for th in COS_GRID],
        "jev_fixed": [{"knob": tau, **{k: summarise4("j", simulate(JevFixed(tau), T))[k] for k in keep}} for tau in TAU_GRID],
        "joint": [{"knob": V, **{k: summarise4("jt", simulate(Joint(V=V), T, epsilon=eps))[k] for k in keep}} for V in FRONTIER_V],
    }

    # 5. Attribution vs the same SLO router with no cache.
    no_cache = summarise4("slo_router_no_cache", simulate(SemanticFixed(threshold=2.0), T))["carbon_g_per_1k"]
    route_only = summarise4("joint_route_only", simulate(RouteOnlyJoint(), T, epsilon=eps))["carbon_g_per_1k"]
    attribution = {
        "no_cache_router": no_cache,
        "semantic_fixed": {"cache": runs["semantic_fixed"]["carbon_g_per_1k"] - no_cache, "routing": 0.0},
        "joint": {"routing": route_only - no_cache, "cache": runs["joint"]["carbon_g_per_1k"] - route_only},
    }
    print("attribution", json.dumps(attribution))

    # 6. Gate 4.
    j = runs["joint"]
    slo_baselines = {n: r for n, r in runs.items() if n not in ("joint", "joint_admission_gate") and r["slo_met"]}
    best_base = min(slo_baselines.values(), key=lambda r: r["carbon_g_per_1k"])
    checks = {
        "meets_slo": j["slo_met"],
        "beats_every_slo_baseline_on_carbon": j["carbon_g_per_1k"] < best_base["carbon_g_per_1k"],
        "believed_wrong_within_eps_plus_delta": j["believed_wrong_per_request"] <= eps + delta,
        "labelled_wrong_within_eps_plus_delta": (j["labelled_wrong_per_request"] or 0) <= eps + delta,
    }
    gate = {"pass": all(checks.values()), "checks": checks, "epsilon": eps, "delta": delta,
            "best_baseline": best_base["policy"],
            "carbon_cut_vs_best_baseline": 1 - j["carbon_g_per_1k"] / best_base["carbon_g_per_1k"],
            "gap_to_bound": j["carbon_g_per_1k"] / orc["bound"]["carbon_g_per_1k"] - 1}

    summary = {"runs": runs, "oracle": orc, "gate4": gate, "attribution": attribution, "frontier": frontier,
               "config": {"epsilon": eps, "V": C.V_DEFAULT, "cost_weight": C.COST_WEIGHT,
                          "admission": C.JOINT_ADMISSION, "l_slo_ms": C.L_SLO_MS,
                          "carbon_ref_g": C.CARBON_REF_G, "usd_ref": C.USD_REF}}
    (OUT / "summary.json").write_text(json.dumps(summary, indent=2))
    (OUT / "sweep.json").write_text(json.dumps({"v_eps": sweep_ve, "jev_carbon": sweep_jev,
                                                "V_grid": V_GRID, "eps_grid": EPS_GRID, "jev_g_grid": JEV_G_GRID}, indent=2))
    (OUT / "queue_debt.json").write_text(json.dumps({n: queue_debt(events[n]) for n in ("joint", "joint_admission_gate")}))
    print(json.dumps(gate, indent=2))
    print("GATE 4", "PASS" if gate["pass"] else "FAIL")
    return 0 if gate["pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
