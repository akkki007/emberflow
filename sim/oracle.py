"""Offline oracle: a fluid LP lower bound on the joint objective.

With hindsight it knows every request's true answer length, the ground truth
of every labelled reuse, and the whole future. It relaxes what makes the online
problem hard:
  * infinite cache, every earlier answer admitted,
  * queues replaced by per-hour capacity (Σ service time ≤ servers × 3600 s),
    and latency = RTT + prefill with no queueing,
  * fractional decisions (x ∈ [0, 1]).
So no online policy can beat it; the joint policy's distance to it is the gap.

    min  Σ_t Σ_a x_ta·(carbon_ta/C̄ + w·usd_ta/$̄)
    s.t. Σ_a x_ta = 1                                   every request
         Σ_t x_t,hit·wrong_t ≤ ε·N                      false-hit budget
         Σ_t Σ_a x_ta·ttft_ta ≤ L_SLO·N                 mean TTFT
         Σ_{t∈h} x_tn·service_tn ≤ servers_n·3600       every hour h, node n
"""

from __future__ import annotations

import numpy as np
import scipy.sparse as sp
from scipy.optimize import linprog

from common import config as C
from sim import model as M
from sim.engine import Tables, reuse_truth, user_rtts
from sim.regions import BY_NAME, JEV_G_PER_CALL, LOOKUP_J, LOOKUP_MS, NODES


def solve(T: Tables, epsilon: float = C.EPSILON_JOINT, cost_weight: float = C.COST_WEIGHT,
          jev_g_per_call: float = JEV_G_PER_CALL, rho_max: float = 1.0) -> dict:
    """rho_max < 1 caps hourly utilisation as a crude stand-in for queueing delay;
    the result is then a sensitivity, no longer a strict lower bound."""
    carbon = T.carbon.to_numpy()
    col = {n: i for i, n in enumerate(T.carbon.columns)}
    n_hours = carbon.shape[0]

    obj, ttft, row_of, kind, node_of, wrong, service, hour_of, carbon_g, usd = ([] for _ in range(10))
    for t, req in enumerate(T.requests):
        h = min(int(req.sim_time // 3600), n_hours - 1)
        rtt = user_rtts(T.users[t])  # each request's own city; its cache is at its nearest node
        edge = BY_NAME[min(rtt, key=rtt.get)]
        for n in NODES:
            kwh = M.energy_kwh(n, req.prompt_tokens, req.output_tokens)
            g = kwh * carbon[h, col[n.name]]
            u = M.usd(n, req.prompt_tokens, req.output_tokens)
            prefill, svc = M.service_s(n, req.prompt_tokens, req.output_tokens)
            obj.append(g / C.CARBON_REF_G + cost_weight * u / C.USD_REF)
            ttft.append(rtt[n.name] + 1000 * prefill)
            row_of.append(t); kind.append("route"); node_of.append(n.name)
            wrong.append(0.0); service.append(svc); hour_of.append(h); carbon_g.append(g); usd.append(u)

        # Best hit: the candidate least likely to be wrong, using truth where labelled.
        best = None
        for e, cos in T.cands.get(req.request_id, []):
            if cos < C.GREY_LO:
                continue
            truth = reuse_truth(req, T.requests[e])
            if truth is not None:
                w_ = 0.0 if truth else 1.0
            elif cos >= C.GREY_HI:
                w_ = 0.0
            elif (req.request_id, e) in T.p_cal:
                w_ = 1 - T.p_cal[(req.request_id, e)]
            else:
                continue
            grey = C.GREY_LO <= cos < C.GREY_HI
            if best is None or w_ < best[0]:
                best = (w_, grey)
        if best is not None:
            w_, grey = best
            jev_ms, jev_tok = T.jev_call.get(req.request_id, (0.0, 0)) if grey else (0.0, 0)
            g = LOOKUP_J * edge.pue / M.J_PER_KWH * carbon[h, col[edge.name]] + (jev_g_per_call if grey else 0.0)
            u = jev_tok / 1e6 * C.JEV_PRICE_PER_MTOK
            obj.append(g / C.CARBON_REF_G + cost_weight * u / C.USD_REF)
            ttft.append(rtt[edge.name] + LOOKUP_MS + jev_ms)
            row_of.append(t); kind.append("hit"); node_of.append(None)
            wrong.append(w_); service.append(0.0); hour_of.append(h); carbon_g.append(g); usd.append(u)

    nv, N = len(obj), len(T.requests)
    cols = np.arange(nv)
    A_eq = sp.csr_matrix((np.ones(nv), (np.array(row_of), cols)), shape=(N, nv))

    ub_rows, ub_cols, ub_vals, b_ub = [], [], [], []
    ub_rows += [0] * nv; ub_cols += list(cols); ub_vals += wrong; b_ub.append(epsilon * N)
    ub_rows += [1] * nv; ub_cols += list(cols); ub_vals += ttft; b_ub.append(C.L_SLO_MS * N)
    cap_row = {}
    for v in range(nv):
        if kind[v] == "route":
            key = (hour_of[v], node_of[v])
            if key not in cap_row:
                cap_row[key] = 2 + len(cap_row)
                b_ub.append(BY_NAME[node_of[v]].servers * 3600.0 * rho_max)
            ub_rows.append(cap_row[key]); ub_cols.append(v); ub_vals.append(service[v])
    A_ub = sp.csr_matrix((ub_vals, (ub_rows, ub_cols)), shape=(len(b_ub), nv))

    res = linprog(np.array(obj), A_ub=A_ub, b_ub=np.array(b_ub), A_eq=A_eq, b_eq=np.ones(N),
                  bounds=(0, 1), method="highs")
    if res.status != 0:
        return {"status": res.message}
    x = res.x
    kind_a = np.array(kind)
    hit = kind_a == "hit"
    share = {n.name: float(x[np.array([k == n.name for k in node_of])].sum() / N) for n in NODES}
    return {
        "status": "optimal",
        "objective_per_request": float(res.fun / N),
        "carbon_g_per_1k": float(x @ np.array(carbon_g) / N * 1000),
        "cost_usd_per_1k": float(x @ np.array(usd) / N * 1000),
        "ttft_mean_ms": float(x @ np.array(ttft) / N),
        "hit_rate": float(x[hit].sum() / N),
        "wrong_per_request": float(x @ np.array(wrong) / N),
        "route_share": share,
        "epsilon": epsilon,
        "rho_max": rho_max,
        "n_variables": nv,
    }


if __name__ == "__main__":
    import json

    print(json.dumps(solve(Tables.load()), indent=2))
