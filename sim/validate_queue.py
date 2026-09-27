"""Gate 3a: does the SimPy node reproduce queueing theory?

Mean queue wait Wq from simulation vs
  * Erlang C, exact for M/M/c (exponential service), and
  * Allen–Cunneen, Wq ≈ Wq(M/M/c)·(1 + cs²)/2, for M/G/c where the service
    time follows the trace's real answer lengths.
"""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import simpy

from common import config as C


def erlang_c_wq(lam: float, mu: float, c: int) -> float:
    a, rho = lam / mu, lam / (c * mu)
    tail = a**c / math.factorial(c) / (1 - rho)
    p_wait = tail / (sum(a**k / math.factorial(k) for k in range(c)) + tail)
    return p_wait / (c * mu - lam)


def simulate_wq(lam: float, c: int, service: np.ndarray, rng: np.random.Generator, warmup: float = 0.1) -> float:
    env = simpy.Environment()
    res = simpy.Resource(env, capacity=c)
    waits: list[float] = []
    gaps = rng.exponential(1 / lam, size=len(service))

    def customer(s: float):
        t0 = env.now
        with res.request() as slot:
            yield slot
            waits.append(env.now - t0)
            yield env.timeout(s)

    def source():
        for g, s in zip(gaps, service):
            yield env.timeout(g)
            env.process(customer(s))

    env.process(source())
    env.run()
    return float(np.mean(waits[int(warmup * len(waits)):]))


def run(n: int = 1_000_000) -> dict:
    rng = np.random.default_rng(C.SEED)
    out_tok = pd.read_parquet(C.DATA / "trace.parquet").output_tokens.to_numpy(float)
    trace_service = out_tok / 60.0  # a cloud server at 60 tok/s
    mean_s = trace_service.mean()
    cs2 = trace_service.var() / mean_s**2
    rows = []
    for c in (1, 2, 4):
        for rho in (0.5, 0.7, 0.85):
            lam = rho * c / mean_s
            mmc = erlang_c_wq(lam, 1 / mean_s, c)
            sim_m = simulate_wq(lam, c, rng.exponential(mean_s, n), rng)
            ac = mmc * (1 + cs2) / 2
            sim_g = simulate_wq(lam, c, rng.choice(trace_service, n), rng)
            rows.append(dict(c=c, rho=rho, erlang_c=mmc, sim_mmc=sim_m, err_mmc=abs(sim_m - mmc) / mmc,
                             allen_cunneen=ac, sim_mgc=sim_g, err_mgc=abs(sim_g - ac) / ac))
    return {"cs2": float(cs2), "mean_service_s": float(mean_s), "rows": rows}


if __name__ == "__main__":
    r = run()
    print(f"service cs² = {r['cs2']:.2f}, mean {r['mean_service_s']:.1f}s")
    print(pd.DataFrame(r["rows"]).round(3).to_string(index=False))
