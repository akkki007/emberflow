"""Live request path for the chat demo, on an India fleet (server/india.py).

  embed → semantic cache top-k at the user's edge → (grey zone or follow-up
  turn) live Jev check → decide → hit: serve cached answer | route: stream
  from the LLM via the chosen node → Jev admission check → maybe cache it

Two decision policies, picked per request:
  * joint (phase 4, default): one drift-plus-penalty score for every usable
    cached answer and every node (sim/joint.py, same objective as the simulator),
    with running false-hit debt Q and latency debt Z (SLO units) kept across requests.
  * rules (jev_fixed): reuse if cosine ≥ 0.95 or Jev p ≥ τ, else the greenest
    node expected to meet the SLO.

Nodes are simulated in front of one LLM endpoint: each node adds its network
delay from the user's location, its queue (shared with simulated background
traffic) and books energy × its zone's live grid intensity. Energy per token
is modelled (sim/model.py), not measured; the receipt says so.

Missing keys degrade visibly, never silently: no OPENAI_API_KEY → dry run (the
decision is real, the answer text is a placeholder and nothing is persisted);
no TYPESAFE_API_KEY → grey-zone matches count as misses and admission falls
back to keyword rules.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import time
from dataclasses import asdict, dataclass, field, replace

import numpy as np

from common import config as C
from common.india import state_zone
from server import india as I
from server.grid import Grid
from sim import model as M
from sim.joint import terms as joint_score
from sim.policies import slo_carbon
from sim.regions import JEV_G_PER_CALL, LOOKUP_J, LOOKUP_MS

LLM_MODEL = "gpt-4o-mini"
# gpt-4o-mini list price per 1M tokens (check OpenAI's pricing page if it moves).
LLM_USD_PER_MTOK_IN = 0.15
LLM_USD_PER_MTOK_OUT = 0.60
USD_INR = 88.0  # display only; a fixed rate, not live FX
SYSTEM_PROMPT = "You are a helpful, concise assistant."

MEAN_OUT_TOKENS = 380.0  # trace mean, used for routing estimates as in the simulator
CACHE_FILE = C.DATA / "demo_cache.jsonl"
DEFAULT_CITY = "Pune"
POLICIES = ("joint", "rules")

# Admission fallback when Jev is unavailable: the safety-net rules planned for EmberCheck.
_RULES = {
    "time_sensitive": re.compile(r"\b(today|tonight|now|latest|current|this (week|month|year)|news|price|weather|score)\b", re.I),
    "personal": re.compile(r"\b(my|mine|me|i am|i'm)\b|@|\b\d{10}\b", re.I),
    "creative": re.compile(r"\b(write|poem|story|joke|song|lyrics|imagine|creative)\b", re.I),
}


@dataclass
class Entry:
    entry_id: int
    prompt: str
    answer: str
    created: float
    hits: int = 0


class SemanticCache:
    def __init__(self) -> None:
        from sentence_transformers import SentenceTransformer

        self.model = SentenceTransformer(C.EMBED_MODEL, device="cpu")
        self.entries: list[Entry] = []
        self.E = np.zeros((0, self.model.get_sentence_embedding_dimension()), dtype=np.float32)
        if CACHE_FILE.exists():
            for line in CACHE_FILE.read_text().splitlines():
                self._append(Entry(**json.loads(line)), persist=False)

    def embed(self, text: str) -> np.ndarray:
        return self.model.encode([text], normalize_embeddings=True)[0].astype(np.float32)

    def topk(self, v: np.ndarray, k: int = C.TOP_K) -> list[tuple[Entry, float]]:
        if not self.entries:
            return []
        sims = self.E @ v
        idx = np.argsort(-sims)[:k]
        return [(self.entries[i], float(sims[i])) for i in idx]

    def _append(self, e: Entry, persist: bool = True, v: np.ndarray | None = None) -> None:
        v = self.embed(e.prompt) if v is None else v
        self.entries.append(e)
        self.E = np.vstack([self.E, v[None, :]])
        if persist:
            CACHE_FILE.parent.mkdir(parents=True, exist_ok=True)
            with open(CACHE_FILE, "a") as f:
                f.write(json.dumps(asdict(e)) + "\n")

    def add(self, prompt: str, answer: str, v: np.ndarray, persist: bool = True) -> Entry:
        e = Entry(len(self.entries), prompt, answer, time.time())
        self._append(e, persist=persist, v=v)
        return e

    def clear(self) -> None:
        self.entries, self.E = [], self.E[:0]
        CACHE_FILE.unlink(missing_ok=True)


def energy_carbon(node: str, in_tok: int, out_tok: float, intensity: float) -> tuple[float, float]:
    kwh = M.energy_kwh(I.NODES[node].spec, in_tok, out_tok)
    return kwh * 1000, kwh * intensity  # (Wh, gCO2)


def hit_estimate(edge: str, edge_rtt_ms: float, intensity: float) -> tuple[float, float]:
    """(TTFT ms, g CO2) of a cache hit at the edge. A Jev call is already sunk when this is compared."""
    spec = I.NODES[edge].spec
    return edge_rtt_ms + LOOKUP_MS, LOOKUP_J * spec.pue / M.J_PER_KWH * intensity


def resolve_user(loc: dict | None) -> dict:
    """Where the user is. A known city from the picker, or coordinates from GeoIP.
    The cache edge is the nearest node."""
    loc = loc or {}
    if loc.get("lat") is not None and loc.get("lon") is not None:
        lat, lon = float(loc["lat"]), float(loc["lon"])
        near = min(I.CITY.values(), key=lambda c: I.km(lat, lon, c["lat"], c["lon"]))
        u = {"city": loc.get("city") or near["city"], "state": loc.get("state") or near["state"], "lat": lat, "lon": lon,
             "zone": state_zone(loc.get("state")) or near["zone"]}
        source = loc.get("source") if loc.get("source") in ("geoip", "explicit") else "explicit"
    elif loc.get("city") in I.CITY:
        u, source = I.CITY[loc["city"]], "explicit"
    else:
        u, source = I.CITY[DEFAULT_CITY], "default"
    edge = min(I.NODES.values(), key=lambda n: I.rtt_ms(u, n))
    return {**u, "source": source, "edge": edge.id}


@dataclass
class Decision:
    action: str  # "cache" | "jev_cache" | "route"
    region: str | None  # node id when routed
    entry: Entry | None
    cosine: float | None
    jev_p: float | None
    jev_called: bool
    jev_ms: float
    jev_tokens: int
    candidates: list[dict] = field(default_factory=list)
    routes: list[dict] = field(default_factory=list)
    baseline_region: str = ""  # where latency-only routing would have sent it
    reason: str = ""
    policy: str = "joint"
    hit_est: dict | None = None


class Live:
    def __init__(self) -> None:
        self.grid = Grid()
        self.cache = SemanticCache()
        self.load = I.BackgroundLoad()
        self._llm = None
        self.jev = None
        if os.environ.get("TYPESAFE_API_KEY", "").strip():
            from typesafe_sdk import AsyncTypeSafeClient

            self.jev = AsyncTypeSafeClient(model=C.JEV_MODEL)
        iso_path = C.DATA / "jev_isotonic.json"
        self.iso = json.loads(iso_path.read_text()) if iso_path.exists() else {"use": False}
        self.in_flight = {n: 0 for n in I.NODES}
        self.Q = 0.0  # false-hit debt (same bookkeeping as the simulator)
        self.Z = 0.0  # latency debt in SLO units (+TTFT/SLO − 1 per request), as in the simulator
        self.V = C.V_DEFAULT

    @property
    def has_llm(self) -> bool:
        return bool(os.environ.get("OPENAI_API_KEY", "").strip())

    @property
    def llm(self):
        if self._llm is None:
            from openai import AsyncOpenAI

            self._llm = AsyncOpenAI()
        return self._llm

    def calibrate(self, p: float) -> float:
        return float(np.interp(p, self.iso["x"], self.iso["y"])) if self.iso.get("use") else p

    def in_system(self, nid: str) -> int:
        return self.load.in_system(nid) + self.in_flight[nid]

    def node_state(self) -> dict:
        self.load.tick()
        out = {}
        for nid, n in I.NODES.items():
            k = self.in_system(nid)
            out[nid] = {"in_system": k, "servers": n.spec.servers, "busy": min(k, n.spec.servers),
                        "queued": max(0, k - n.spec.servers), "demo_in_flight": self.in_flight[nid]}
        return out

    def debts(self) -> dict:
        return {"Q": self.Q, "Z": self.Z, "V": self.V, "epsilon": C.EPSILON_JOINT, "slo_ms": C.L_SLO_MS,
                "cost_weight": C.COST_WEIGHT, "carbon_ref_g": C.CARBON_REF_G, "usd_ref": C.USD_REF,
                "p_min": C.LIVE_P_MIN}

    def route_table(self, user: dict, in_tok: int, grid: dict) -> tuple[dict, list[dict]]:
        """Score every node for this user right now, with the simulator's estimate."""
        self.load.tick()
        est, rows = {}, []
        for nid, n in I.NODES.items():
            spec = replace(n.spec, rtt_ms=I.rtt_ms(user, n))
            k = self.in_system(nid)
            e = M.estimate_route(spec, k, in_tok, MEAN_OUT_TOKENS, grid[n.zone].carbon_intensity, MEAN_OUT_TOKENS)
            est[nid] = e
            prefill_ms = 1000 * M.service_s(spec, in_tok, MEAN_OUT_TOKENS)[0]
            rows.append({"node": nid, "zone": n.zone, "city": n.city, "servers": spec.servers,
                         "in_system": k, "intensity": grid[n.zone].carbon_intensity,
                         "rtt_ms": spec.rtt_ms, "wait_ms": e.ttft_ms - spec.rtt_ms - prefill_ms,
                         "prefill_ms": prefill_ms, "ttft_ms": e.ttft_ms, "carbon_g": e.carbon_g,
                         "usd": e.usd, "feasible": e.ttft_ms <= C.L_SLO_MS,
                         "score": joint_score(e.carbon_g, e.usd, e.ttft_ms, None, self.Q, self.Z, self.V)})
        return est, rows

    def pick_route(self, est: dict, rows: list[dict], policy: str) -> str:
        if policy == "rules":
            return slo_carbon(est)
        ok = [r for r in rows if r["feasible"]]
        return min(ok or rows, key=lambda r: r["score"]["total"])["node"]

    def preview(self, user: dict, grid: dict, policy: str = "joint", in_tok: int = 20) -> dict:
        """Where a typical new question would go right now (no cache, no LLM)."""
        est, rows = self.route_table(user, in_tok, grid)
        return {"routes": rows, "choice": self.pick_route(est, rows, policy),
                "baseline_region": min(est.values(), key=lambda e: e.ttft_ms).node}

    async def decide(self, prompt: str, context: list[str], v: np.ndarray, grid: dict, user: dict,
                     policy: str) -> Decision:
        cands = self.cache.topk(v)
        # A follow-up turn can't be judged from its text alone ("explain more"),
        # so it never auto-hits: anything above the grey floor goes to Jev with context.
        auto = [(e, c) for e, c in cands if c >= C.GREY_HI and not context]
        check = [(e, c) for e, c in cands if c >= C.GREY_LO and (c < C.GREY_HI or context)]

        est, rows = self.route_table(user, approx_tokens(prompt), grid)
        choice = self.pick_route(est, rows, policy)
        baseline = min(est.values(), key=lambda e: e.ttft_ms).node
        ok = sum(r["feasible"] for r in rows)
        if policy == "rules":
            route_reason = (f"{ok} of {len(rows)} nodes meet the {C.L_SLO_MS:.0f} ms SLO; {choice} emits the least CO₂ among them"
                            if ok else f"no node meets the {C.L_SLO_MS:.0f} ms SLO; {choice} is the fastest")
        else:
            route_reason = (f"{choice} has the lowest joint score among the {ok} nodes meeting the {C.L_SLO_MS:.0f} ms SLO"
                            if ok else f"no node meets the SLO; {choice} has the lowest joint score")
        d = Decision("route", choice, None, None, None, False, 0.0, 0,
                     [{"prompt": e.prompt[:120], "cosine": round(c, 3)} for e, c in cands],
                     rows, baseline, route_reason, policy)

        # Usable cached answers and their p (probability the reuse is correct).
        options: list[tuple[Entry, float, float]] = [(e, c, 1.0) for e, c in auto]
        if check and self.jev is not None:
            from jev import questions as Q

            t0 = time.perf_counter()
            res = await self.jev.system_one(
                Q.verify_state(prompt, [(e.prompt, e.answer) for e, _ in check], context),
                Q.verify_questions(len(check)), model=C.JEV_MODEL)
            d.jev_called, d.jev_ms = True, (time.perf_counter() - t0) * 1000
            d.jev_tokens = res.usage.input_tokens or 0
            ps = [self.calibrate(res.nouls[f"reuse_{i}"].noul) for i in range(len(check))]
            options += [(e, c, p) for (e, c), p in zip(check, ps)]
        by_prompt = {e.prompt[:120]: p for e, _, p in options}
        for cd in d.candidates:
            if cd["prompt"] in by_prompt:
                cd["jev_p"] = round(by_prompt[cd["prompt"]], 3)

        edge = user["edge"]
        hit_ms, hit_g = hit_estimate(edge, I.rtt_ms(user, I.NODES[edge]), grid[I.NODES[edge].zone].carbon_intensity)
        d.hit_est = {"edge": edge, "ttft_ms": hit_ms, "carbon_g": hit_g}
        for cd in d.candidates:
            if "jev_p" in cd:
                cd["score"] = joint_score(hit_g, 0.0, hit_ms, cd["jev_p"], self.Q, self.Z, self.V)

        if not cands:
            d.reason = "cache is empty; " + route_reason
        elif not options:
            d.reason = (f"best cosine {cands[0][1]:.2f} in grey zone but Jev is unavailable: miss; " if check
                        else f"best cosine {cands[0][1]:.2f} < {C.GREY_LO}: miss; ") + route_reason

        if policy == "rules":
            if auto:
                e, c = max(auto, key=lambda x: x[1])
                d.action, d.region, d.entry, d.cosine, d.jev_p = "cache", None, e, c, 1.0
                d.reason = f"cosine {c:.3f} ≥ {C.GREY_HI}: auto-hit, no LLM call"
            elif d.jev_called:
                e, c, p = max(options, key=lambda x: x[2])
                d.cosine, d.jev_p = c, p
                if p >= C.JEV_TAU:
                    d.action, d.region, d.entry = "jev_cache", None, e
                    d.reason = f"cosine {c:.3f} in grey zone; Jev p {p:.2f} ≥ τ {C.JEV_TAU}: reuse"
                else:
                    d.reason = f"Jev p {p:.2f} < τ {C.JEV_TAU}: cached answer rejected; " + route_reason
            return d

        # Joint: the best cached answer competes with the best node on one score.
        usable = [(e, c, p) for e, c, p in options if p >= C.LIVE_P_MIN]
        if options and not usable:
            e, c, p = max(options, key=lambda x: x[2])
            d.cosine, d.jev_p = c, p
            d.reason = f"Jev p {p:.2f} is below the {C.LIVE_P_MIN} safety floor: no reuse; " + route_reason
        if usable:
            e, c, p = max(usable, key=lambda x: x[2])
            hs = joint_score(hit_g, 0.0, hit_ms, p, self.Q, self.Z, self.V)["total"]
            rs = next(r for r in rows if r["node"] == choice)["score"]["total"]
            d.cosine, d.jev_p = c, p
            if hs <= rs:
                d.action, d.region, d.entry = ("cache" if c >= C.GREY_HI and not context else "jev_cache"), None, e
                d.reason = f"reuse (p {p:.2f}) scores {hs:.2f} vs {rs:.2f} for the best node {choice}"
            else:
                d.reason = f"best node {choice} scores {rs:.2f}, below reuse (p {p:.2f}) at {hs:.2f}: Q·(1−p) outweighs the CO₂ saved"
        return d

    async def admit(self, prompt: str, answer: str, context: list[str], v: np.ndarray, persist: bool) -> dict:
        if self.jev is not None:
            from jev import questions as Q

            res = await self.jev.system_one(Q.admit_state(prompt, context), Q.ADMIT_QUESTIONS, model=C.JEV_MODEL)
            flags = {k: round(res.nouls[k].noul, 3) for k in ("time_sensitive", "personal", "creative")}
            tokens, by = res.usage.input_tokens or 0, "jev"
        else:
            flags = {k: 1.0 if rx.search(prompt) else 0.0 for k, rx in _RULES.items()}
            tokens, by = 0, "rules"
        ok = all(p < 0.5 for p in flags.values())
        entry = self.cache.add(prompt, answer, v, persist=persist) if ok else None
        return {"admitted": ok, "flags": flags, "entry_id": entry.entry_id if entry else None,
                "jev_tokens": tokens, "by": by, "persisted": persist}

    async def chat(self, messages: list[dict], location: dict | None = None, policy: str = "joint"):
        """Yields (event, data) pairs: decision, token*, receipt, admission."""
        policy = policy if policy in POLICIES else "joint"
        t_start = time.perf_counter()
        user = resolve_user(location)
        prompt = messages[-1]["content"]
        context = [m["content"] for m in messages[:-1] if m["role"] in ("user", "assistant")]
        grid = await self.grid.readings()
        t0 = time.perf_counter()
        v = self.cache.embed(prompt)
        embed_ms = (time.perf_counter() - t0) * 1000
        debts_before = self.debts()
        d = await self.decide(prompt, context, v, grid, user, policy)
        edge = I.NODES[user["edge"]]
        dry = d.action == "route" and not self.has_llm
        yield "decision", {"action": d.action, "region": d.region, "cosine": d.cosine, "jev_p": d.jev_p,
                           "jev_called": d.jev_called, "jev_ms": d.jev_ms, "candidates": d.candidates,
                           "routes": d.routes, "baseline_region": d.baseline_region, "reason": d.reason,
                           "user": user, "embed_ms": embed_ms, "cache_size": len(self.cache.entries),
                           "policy": policy, "debts": debts_before, "hit_est": d.hit_est, "dry_run": dry,
                           "jev_available": self.jev is not None,
                           "rules": {"grey_lo": C.GREY_LO, "grey_hi": C.GREY_HI, "tau": C.JEV_TAU,
                                     "slo_ms": C.L_SLO_MS, "follow_up": bool(context), "p_min": C.LIVE_P_MIN}}

        jev_usd = d.jev_tokens / 1e6 * C.JEV_PRICE_PER_MTOK
        jev_g = JEV_G_PER_CALL if d.jev_called else 0.0
        answer: list[str] = []
        if d.action != "route":
            await asyncio.sleep((I.rtt_ms(user, edge) + LOOKUP_MS) / 1000)
            ttft = (time.perf_counter() - t_start) * 1000
            d.entry.hits += 1
            for chunk in chunk_text(d.entry.answer):
                yield "token", {"text": chunk}
            in_tok, out_tok = approx_tokens(prompt), approx_tokens(d.entry.answer)
            wh = LOOKUP_J * edge.spec.pue / 3600
            g = wh / 1000 * grid[edge.zone].carbon_intensity + jev_g
            usd = jev_usd
            served = edge
        else:
            node = d.region
            row = next(r for r in d.routes if r["node"] == node)
            self.in_flight[node] += 1
            try:
                if dry:  # the node's modelled delay, then a labelled placeholder
                    await asyncio.sleep(min(row["ttft_ms"], 8000) / 1000)
                    ttft = (time.perf_counter() - t_start) * 1000
                    text = (f"**Dry run**: no `OPENAI_API_KEY` in `.env`, so no model ran. The routing above is real: this "
                            f"question would be answered by **{node}** ({row['city']}, {row['zone']}). Add the key and "
                            f"restart the backend to get real answers.")
                    for chunk in chunk_text(text):
                        answer.append(chunk)
                        yield "token", {"text": chunk}
                    in_tok, out_tok = approx_tokens(prompt), int(MEAN_OUT_TOKENS)
                else:
                    await asyncio.sleep(row["rtt_ms"] / 1000)
                    stream = await self.llm.chat.completions.create(
                        model=LLM_MODEL, stream=True, stream_options={"include_usage": True},
                        messages=[{"role": "system", "content": SYSTEM_PROMPT}, *messages])
                    ttft, usage = None, None
                    async for chunk in stream:
                        if chunk.usage:
                            usage = chunk.usage
                        if chunk.choices and chunk.choices[0].delta.content:
                            if ttft is None:
                                ttft = (time.perf_counter() - t_start) * 1000
                            answer.append(chunk.choices[0].delta.content)
                            yield "token", {"text": chunk.choices[0].delta.content}
                    in_tok = usage.prompt_tokens if usage else approx_tokens(prompt)
                    out_tok = usage.completion_tokens if usage else approx_tokens("".join(answer))
                    ttft = ttft or (time.perf_counter() - t_start) * 1000
            finally:
                self.in_flight[node] -= 1
            wh, g = energy_carbon(node, in_tok, out_tok, grid[I.NODES[node].zone].carbon_intensity)
            g += jev_g
            usd = (0.0 if dry else in_tok / 1e6 * LLM_USD_PER_MTOK_IN + out_tok / 1e6 * LLM_USD_PER_MTOK_OUT) + jev_usd
            served = I.NODES[node]

        # Debts, booked exactly as the simulator does.
        hit = d.action != "route"
        self.Q = max(self.Q + ((1 - (d.jev_p if d.jev_p is not None else 1.0)) if hit else 0.0) - C.EPSILON_JOINT, 0.0)
        self.Z = max(self.Z + ttft / C.L_SLO_MS - 1.0, 0.0)

        zone = grid[served.zone]
        base = d.baseline_region
        _, base_g = energy_carbon(base, in_tok, out_tok, grid[I.NODES[base].zone].carbon_intensity)
        yield "receipt", {
            "action": d.action, "region": served.id, "node": served.id, "city": served.city,
            "zone": served.zone, "user_city": user["city"], "user_zone": user["zone"],
            "carbon_intensity": zone.carbon_intensity, "renewable_pct": zone.renewable_pct,
            "fossil_free_pct": zone.fossil_free_pct, "grid_source": zone.source,
            "grid_datetime": zone.datetime,
            "energy_wh": wh, "carbon_g": g, "cost_usd": usd, "cost_inr": usd * USD_INR, "ttft_ms": ttft,
            "total_ms": (time.perf_counter() - t_start) * 1000, "tokens_in": in_tok, "tokens_out": out_tok,
            "cosine": d.cosine, "jev_p": d.jev_p, "jev_called": d.jev_called, "jev_ms": d.jev_ms,
            "baseline_region": base, "baseline_carbon_g": base_g, "saved_g": base_g - g,
            "model": ("dry run" if dry else LLM_MODEL) if d.action == "route" else "cache",
            "energy_is_modelled": True, "dry_run": dry, "debts_after": self.debts(),
        }
        if d.action == "route":
            yield "admission", await self.admit(prompt, "".join(answer), context, v, persist=not dry)


def approx_tokens(text: str) -> int:
    return max(1, round(len(text) / 4))


def chunk_text(text: str, n: int = 24):
    for i in range(0, len(text), n):
        yield text[i:i + n]
