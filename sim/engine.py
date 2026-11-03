"""Discrete-event simulator: one M/G/c queue per node (SimPy), an LRU semantic
cache at the edge, and precomputed Jev answers read from disk (never called).

Candidates for request t are its precomputed causal top-k (plus its QQP
partner), filtered to entries still in the cache: an exact top-k over history
intersected with cache contents. An answer enters the cache only when its
generation finishes, so a burst of repeats can't hit an answer not yet written.
"""

from __future__ import annotations

import json
from collections import OrderedDict
from dataclasses import dataclass, replace

import numpy as np
import pandas as pd
import simpy

from common import config as C
from common.india import CITY, CITY_POP, rtt_ms
from common.types import ActionKind, Candidate, NodeInfo, Request, Source, SystemState
from sim import model as M
from sim.policies import Context, Policy
from sim.regions import BY_NAME, JEV_G_PER_CALL, NODES, carbon_table


def norm_prompt(p: str) -> str:
    return " ".join(p.lower().split())


@dataclass
class Tables:
    """Everything a run reads from disk, loaded once and shared across policies."""

    trace: pd.DataFrame
    requests: list[Request]
    cands: dict[int, list[tuple[int, float]]]
    p_cal: dict[tuple[int, int], float]
    jev_call: dict[int, tuple[float, int]]  # request -> (latency ms, input tokens)
    admit: dict[int, tuple[bool, int, float]]  # request -> (cacheable, tokens, latency)
    flags: dict[int, dict[str, float]]  # request -> Jev admission probabilities
    pred_out: dict[int, float]  # request -> answer length predicted from Jev's Score
    carbon: pd.DataFrame
    mean_out_tokens: float
    users: list[dict]  # per request: the city it was asked from

    @classmethod
    def load(cls) -> "Tables":
        trace = pd.read_parquet(C.DATA / "trace.parquet")
        requests = [
            Request(int(r.request_id), r.prompt, int(r.prompt_tokens), int(r.output_tokens), float(r.sim_time),
                    Source(r.source), None if pd.isna(r.pair_id) else int(r.pair_id),
                    None if pd.isna(r.pair_label) else bool(r.pair_label))
            for r in trace.itertuples()
        ]
        cand = pd.read_parquet(C.DATA / "candidates.parquet")
        ver = pd.read_parquet(C.DATA / "jev_verify.parquet")
        iso = json.loads((C.DATA / "jev_isotonic.json").read_text())
        p = ver.p_correct.to_numpy()
        if iso["use"]:
            p = np.interp(p, iso["x"], iso["y"])

        cands: dict[int, dict[int, float]] = {}
        for df in (cand, ver):
            for r, e, c in zip(df.request_id, df.entry_id, df.cosine):
                cands.setdefault(int(r), {})[int(e)] = float(c)
        adm = pd.read_parquet(C.DATA / "jev_admit.parquet")
        cacheable = (adm[["p_time_sensitive", "p_personal", "p_creative"]] < 0.5).all(axis=1)
        calls = ver.drop_duplicates("request_id")
        # Jev length level -> tokens: median chat answer length at each level (phase 2 fit).
        lvl = json.loads((C.RESULTS / "phase2" / "calibration.json").read_text())["admit"]["length_level_median_tokens"]
        xs = sorted(int(k) for k in lvl)
        pred = np.interp(adm.length_score, xs, [lvl[str(k)] for k in xs])
        return cls(
            trace=trace,
            requests=requests,
            cands={r: sorted(d.items(), key=lambda x: -x[1]) for r, d in cands.items()},
            p_cal={(int(r), int(e)): float(v) for r, e, v in zip(ver.request_id, ver.entry_id, p)},
            jev_call={int(r): (float(l), int(t)) for r, l, t in zip(calls.request_id, calls.latency_ms, calls.input_tokens)},
            admit={int(r): (bool(c), int(t), float(l)) for r, c, t, l in
                   zip(adm.request_id, cacheable, adm.input_tokens, adm.latency_ms)},
            flags={int(r): {"time_sensitive": float(a), "personal": float(b), "creative": float(c)}
                   for r, a, b, c in zip(adm.request_id, adm.p_time_sensitive, adm.p_personal, adm.p_creative)},
            pred_out={int(r): float(t) for r, t in zip(adm.request_id, pred)},
            carbon=carbon_table(),
            mean_out_tokens=float(trace.output_tokens.mean()),
            users=sample_users(len(requests)),
        )


def sample_users(n: int, seed: int = C.SEED) -> list[dict]:
    """Where each request comes from: cities weighted by metro population."""
    names = list(CITY_POP)
    w = np.array([CITY_POP[c] for c in names])
    picks = np.random.default_rng(seed).choice(len(names), size=n, p=w / w.sum())
    return [CITY[names[i]] for i in picks]


def user_rtts(user: dict) -> dict[str, float]:
    return {n.name: rtt_ms(user["lat"], user["lon"], n.lat, n.lon) for n in NODES}


class LRUCache:
    def __init__(self, capacity: int):
        self.capacity = capacity
        self.entries: OrderedDict[int, str] = OrderedDict()  # entry_id -> normalised prompt
        self.exact: dict[str, int] = {}

    def __contains__(self, e: int) -> bool:
        return e in self.entries

    def touch(self, e: int) -> None:
        self.entries.move_to_end(e)

    def add(self, e: int, prompt: str) -> None:
        key = norm_prompt(prompt)
        self.entries[e] = key
        self.exact[key] = e
        while len(self.entries) > self.capacity:
            old, k = self.entries.popitem(last=False)
            if self.exact.get(k) == old:
                del self.exact[k]


def reuse_truth(req: Request, entry: Request) -> bool | None:
    """Ground truth for a cache hit, None where we don't know.

    Only two cases are known: identical prompts, and the two questions of one
    labelled QQP pair. Questions from *different* QQP pairs are often duplicates
    too (QQP repeats popular questions across pairs), so they are unknown, not
    negatives; so are chat–chat and chat–QQP hits.
    """
    if norm_prompt(req.prompt) == norm_prompt(entry.prompt):
        return True
    if req.source == Source.PARAPHRASE and entry.source == Source.PARAPHRASE and req.pair_id == entry.pair_id:
        return bool(req.pair_label)
    return None


def simulate(policy: Policy, T: Tables, jev_g_per_call: float = JEV_G_PER_CALL,
             capacity: int = C.CACHE_CAPACITY, epsilon: float = C.EPSILON) -> pd.DataFrame:
    env = simpy.Environment()
    res = {n.name: simpy.Resource(env, capacity=n.servers) for n in NODES}
    busy_s = {n.name: 0.0 for n in NODES}
    cache = LRUCache(capacity)
    carbon = T.carbon.to_numpy()
    col = {name: i for i, name in enumerate(T.carbon.columns)}
    vq = {"Q": 0.0, "Z": 0.0}
    rows: list[dict] = []

    def book_latency(ms: float) -> None:
        # Latency debt in SLO units: grows by how far this request's TTFT overshoots.
        vq["Z"] = max(vq["Z"] + ms / C.L_SLO_MS - 1.0, 0.0)

    def serve(req: Request, node: str, row: dict, admit: bool, delay_ms: float, rtt: float):
        spec = replace(BY_NAME[node], rtt_ms=rtt)
        prefill, service = M.service_s(spec, req.prompt_tokens, req.output_tokens)
        t0 = env.now
        if delay_ms:  # a rejected Jev check runs before the request leaves the edge
            yield env.timeout(delay_ms / 1000)
        with res[node].request() as slot:
            yield slot
            wait = env.now - t0
            yield env.timeout(service)
        busy_s[node] += service
        row["ttft_ms"] = spec.rtt_ms + 1000 * (wait + prefill)
        row["e2e_ms"] = spec.rtt_ms + 1000 * (wait + service)
        row["wait_ms"] = 1000 * wait - delay_ms
        book_latency(row["ttft_ms"])
        if admit:
            cache.add(req.request_id, req.prompt)

    def arrivals():
        for req in T.requests:
            yield env.timeout(max(0.0, req.sim_time - env.now))
            hour = min(int(req.sim_time // 3600), len(carbon) - 1)
            now = {n: float(carbon[hour, i]) for n, i in col.items()}
            rtt = user_rtts(T.users[req.request_id])
            edge_name = min(rtt, key=rtt.get)  # the cache lives at the user's nearest node

            cands = []
            if policy.uses_cache:
                for e, cos in T.cands.get(req.request_id, []):
                    if e not in cache:
                        continue
                    in_grey = C.GREY_LO <= cos < C.GREY_HI
                    p = T.p_cal.get((req.request_id, e)) if (policy.uses_jev_verify and in_grey) else None
                    cands.append(Candidate(e, cos, p))
            jev_called = policy.uses_jev_verify and any(c.p_correct is not None for c in cands)

            nodes = [NodeInfo(n.name, rtt[n.name], n.servers, n.decode_tok_s / T.mean_out_tokens,
                              n.usd_per_1k_out, len(res[n.name].users) + len(res[n.name].queue)) for n in NODES]
            state = SystemState(req, nodes, cands, vq["Q"], vq["Z"], now)
            exact = cache.exact.get(norm_prompt(req.prompt)) if policy.uses_cache else None
            ctx = Context(exact_entry=exact, mean_out_tokens=T.mean_out_tokens, edge=edge_name)
            jev_ms, jev_tok = T.jev_call.get(req.request_id, (0.0, 0)) if jev_called else (0.0, 0)
            if policy.uses_jev_admit:
                ctx.cacheable = T.admit.get(req.request_id, (False, 0, 0.0))[0]
                ctx.admit_flags = T.flags.get(req.request_id, {})
                ctx.pred_out_tokens = T.pred_out.get(req.request_id, T.mean_out_tokens)
            if policy.uses_jev_verify:
                ctx.jev_ms = jev_ms
                ctx.hit = M.hit_cost(replace(BY_NAME[edge_name], rtt_ms=rtt[edge_name]), now[edge_name], jev_called, jev_ms, jev_tok,
                                     jev_g_per_call, C.JEV_PRICE_PER_MTOK)
            a = policy.decide(state, ctx)

            row = dict(request_id=req.request_id, sim_time=req.sim_time, source=req.source.value,
                       best_cosine=max((c.cosine for c in cands), default=None),
                       jev_called=jev_called, jev_tokens=jev_tok, Q=vq["Q"], Z=vq["Z"],
                       user_zone=T.users[req.request_id]["zone"], edge=edge_name)

            if a.kind == ActionKind.CACHE:
                cand = next((c for c in cands if c.entry_id == a.entry_id), None)
                cos = cand.cosine if cand else 1.0
                p = cand.p_correct if cand and cand.p_correct is not None else (1.0 if cos >= C.GREY_HI or a.entry_id == exact else None)
                ms, g, cost = M.hit_cost(replace(BY_NAME[edge_name], rtt_ms=rtt[edge_name]), now[edge_name], jev_called, jev_ms, jev_tok,
                                         jev_g_per_call, C.JEV_PRICE_PER_MTOK)
                cache.touch(a.entry_id)
                truth = reuse_truth(req, T.requests[a.entry_id])
                vq["Q"] = max(vq["Q"] + (1 - (p if p is not None else 1.0)) - epsilon, 0.0)
                row.update(action="jev_cache" if jev_called else "cache", region=None, entry_id=a.entry_id,
                           cosine=cos, jev_p=p, ttft_ms=ms, e2e_ms=ms, wait_ms=0.0, carbon_g=g, cost=cost,
                           correct=truth)
                book_latency(ms)
            else:
                spec = BY_NAME[a.region]
                g = M.energy_kwh(spec, req.prompt_tokens, req.output_tokens) * now[a.region]
                cost = M.usd(spec, req.prompt_tokens, req.output_tokens)
                if jev_called:  # verified, rejected, then routed: the Jev call still happened
                    g += jev_g_per_call
                    cost += jev_tok / 1e6 * C.JEV_PRICE_PER_MTOK
                admit = a.admit and policy.uses_cache
                # The admission check runs on every routed answer (it decides `admit`),
                # after the answer is sent, so it costs carbon and $ but no latency.
                if policy.uses_jev_admit:
                    _, adm_tok, _ = T.admit.get(req.request_id, (False, 0, 0.0))
                    g += jev_g_per_call
                    cost += adm_tok / 1e6 * C.JEV_PRICE_PER_MTOK
                    row["jev_tokens"] += adm_tok
                vq["Q"] = max(vq["Q"] - epsilon, 0.0)
                row.update(action="route", region=a.region, entry_id=None, cosine=None, jev_p=None,
                           carbon_g=g, cost=cost, correct=None)
                env.process(serve(req, a.region, row, admit, jev_ms, rtt[a.region]))
            rows.append(row)

    env.process(arrivals())
    env.run()

    df = pd.DataFrame(rows)
    horizon = max(env.now, 1.0)
    df.attrs["utilisation"] = {n.name: busy_s[n.name] / (n.servers * horizon) for n in NODES}
    df.attrs["carbon_source"] = T.carbon.attrs.get("source", {})
    return df
