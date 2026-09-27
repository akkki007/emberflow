"""Live request path for the chat demo.

Same decision logic as the simulator's `jev_fixed` policy (swapped for the
joint policy once phase 4 lands), but on real prompts:

  embed → semantic cache top-k → (grey zone or follow-up turn) live Jev check
  → hit: serve cached answer   |   miss: pick a node, stream from the LLM
  → after the answer: Jev admission check → maybe add to cache

Regions are simulated in front of one LLM endpoint: each node adds its network
delay and books energy × that zone's *live* grid intensity. Energy per token is
modelled (sim/regions.py), not measured; the receipt says so.
"""

from __future__ import annotations

import asyncio
import json
import time
from dataclasses import asdict, dataclass, field, replace

import numpy as np

from common import config as C
from jev import questions as Q
from sim import model as M
from sim.policies import slo_carbon
from sim.regions import JEV_G_PER_CALL, LOOKUP_J, LOOKUP_MS, NODES
from server.grid import Grid

LLM_MODEL = "gpt-4o-mini"
# gpt-4o-mini list price per 1M tokens (check OpenAI's pricing page if it moves).
LLM_USD_PER_MTOK_IN = 0.15
LLM_USD_PER_MTOK_OUT = 0.60
SYSTEM_PROMPT = "You are a helpful, concise assistant."

# Network delay from a user in India (Edge is local).
DEMO_RTT_MS = {"Edge": 10, "PL": 130, "FR": 120, "TX": 230}
DEMO_NODES = {n.name: replace(n, rtt_ms=DEMO_RTT_MS[n.name]) for n in NODES}
MEAN_OUT_TOKENS = 380.0  # trace mean, used for routing estimates as in the simulator
CACHE_FILE = C.DATA / "demo_cache.jsonl"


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
            with open(CACHE_FILE, "a") as f:
                f.write(json.dumps(asdict(e)) + "\n")

    def add(self, prompt: str, answer: str, v: np.ndarray) -> Entry:
        e = Entry(len(self.entries), prompt, answer, time.time())
        self._append(e, v=v)
        return e

    def clear(self) -> None:
        self.entries, self.E = [], self.E[:0]
        CACHE_FILE.unlink(missing_ok=True)


def energy_carbon(node: str, in_tok: int, out_tok: int, intensity: float) -> tuple[float, float]:
    kwh = M.energy_kwh(DEMO_NODES[node], in_tok, out_tok)
    return kwh * 1000, kwh * intensity  # (Wh, gCO2)


@dataclass
class Decision:
    action: str  # "cache" | "jev_cache" | "route"
    region: str | None
    entry: Entry | None
    cosine: float | None
    jev_p: float | None
    jev_called: bool
    jev_ms: float
    jev_tokens: int
    candidates: list[dict] = field(default_factory=list)
    estimates: dict = field(default_factory=dict)
    baseline_region: str = "Edge"  # where latency-only routing would have sent it


class Live:
    def __init__(self) -> None:
        from typesafe_sdk import AsyncTypeSafeClient

        self.grid = Grid()
        self.cache = SemanticCache()
        self._llm = None  # created on first use, so the app starts without OPENAI_API_KEY
        self.jev = AsyncTypeSafeClient(model=C.JEV_MODEL)
        iso_path = C.DATA / "jev_isotonic.json"
        self.iso = json.loads(iso_path.read_text()) if iso_path.exists() else {"use": False}
        self.in_flight = {n: 0 for n in DEMO_NODES}

    @property
    def llm(self):
        if self._llm is None:
            from openai import AsyncOpenAI

            self._llm = AsyncOpenAI()  # raises a clear error if OPENAI_API_KEY is missing
        return self._llm

    def calibrate(self, p: float) -> float:
        return float(np.interp(p, self.iso["x"], self.iso["y"])) if self.iso.get("use") else p

    async def decide(self, prompt: str, context: list[str], v: np.ndarray, grid: dict) -> Decision:
        cands = self.cache.topk(v)
        # A follow-up turn can't be judged from its text alone ("explain more"),
        # so it never auto-hits: anything above the grey floor goes to Jev with context.
        auto = [(e, c) for e, c in cands if c >= C.GREY_HI and not context]
        check = [(e, c) for e, c in cands if c >= C.GREY_LO and (c < C.GREY_HI or context)]

        est = {n: M.estimate_route(spec, self.in_flight[n], approx_tokens(prompt), MEAN_OUT_TOKENS,
                                   grid[n].carbon_intensity, MEAN_OUT_TOKENS)
               for n, spec in DEMO_NODES.items()}
        baseline = min(est.values(), key=lambda e: e.ttft_ms).node
        d = Decision("route", slo_carbon(est), None, None, None, False, 0.0, 0,
                     [{"prompt": e.prompt[:120], "cosine": round(c, 3)} for e, c in cands[:3]],
                     {n: asdict(e) for n, e in est.items()}, baseline)

        if auto:
            e, c = max(auto, key=lambda x: x[1])
            d.action, d.region, d.entry, d.cosine, d.jev_p = "cache", None, e, c, 1.0
            return d
        if check:
            t0 = time.perf_counter()
            res = await self.jev.system_one(
                Q.verify_state(prompt, [(e.prompt, e.answer) for e, _ in check], context),
                Q.verify_questions(len(check)), model=C.JEV_MODEL)
            d.jev_called, d.jev_ms = True, (time.perf_counter() - t0) * 1000
            d.jev_tokens = res.usage.input_tokens or 0
            ps = [self.calibrate(res.nouls[f"reuse_{i}"].noul) for i in range(len(check))]
            for cd, (e, _), p in zip(d.candidates, check, ps):
                cd["jev_p"] = round(p, 3)
            i = int(np.argmax(ps))
            if ps[i] >= C.JEV_TAU:
                d.action, d.region, d.entry, d.cosine, d.jev_p = "jev_cache", None, check[i][0], check[i][1], ps[i]
            else:
                d.jev_p, d.cosine = ps[i], check[i][1]
        return d

    async def admit(self, prompt: str, answer: str, context: list[str], v: np.ndarray) -> dict:
        res = await self.jev.system_one(Q.admit_state(prompt, context), Q.ADMIT_QUESTIONS, model=C.JEV_MODEL)
        flags = {k: round(res.nouls[k].noul, 3) for k in ("time_sensitive", "personal", "creative")}
        ok = all(p < 0.5 for p in flags.values())
        entry = self.cache.add(prompt, answer, v) if ok else None
        return {"admitted": ok, "flags": flags, "entry_id": entry.entry_id if entry else None,
                "jev_tokens": res.usage.input_tokens or 0}

    async def chat(self, messages: list[dict]):
        """Yields (event, data) pairs: decision, token*, receipt, admission."""
        t_start = time.perf_counter()
        prompt = messages[-1]["content"]
        context = [m["content"] for m in messages[:-1] if m["role"] in ("user", "assistant")]
        grid = await self.grid.readings()
        v = self.cache.embed(prompt)
        d = await self.decide(prompt, context, v, grid)
        yield "decision", {"action": d.action, "region": d.region, "cosine": d.cosine, "jev_p": d.jev_p,
                           "jev_called": d.jev_called, "candidates": d.candidates}

        jev_usd = d.jev_tokens / 1e6 * C.JEV_PRICE_PER_MTOK
        jev_g = JEV_G_PER_CALL if d.jev_called else 0.0
        if d.action != "route":
            await asyncio.sleep((DEMO_NODES["Edge"].rtt_ms + LOOKUP_MS) / 1000)
            ttft = (time.perf_counter() - t_start) * 1000
            d.entry.hits += 1
            for chunk in chunk_text(d.entry.answer):
                yield "token", {"text": chunk}
            in_tok, out_tok = approx_tokens(prompt), approx_tokens(d.entry.answer)
            wh = LOOKUP_J * DEMO_NODES["Edge"].pue / 3600
            g = wh / 1000 * grid["Edge"].carbon_intensity + jev_g
            usd = jev_usd
            served_zone = grid["Edge"]
        else:
            node = d.region
            self.in_flight[node] += 1
            try:
                await asyncio.sleep(DEMO_NODES[node].rtt_ms / 1000)
                stream = await self.llm.chat.completions.create(
                    model=LLM_MODEL, stream=True, stream_options={"include_usage": True},
                    messages=[{"role": "system", "content": SYSTEM_PROMPT}, *messages])
                answer, ttft, usage = [], None, None
                async for chunk in stream:
                    if chunk.usage:
                        usage = chunk.usage
                    if chunk.choices and chunk.choices[0].delta.content:
                        if ttft is None:
                            ttft = (time.perf_counter() - t_start) * 1000
                        answer.append(chunk.choices[0].delta.content)
                        yield "token", {"text": chunk.choices[0].delta.content}
            finally:
                self.in_flight[node] -= 1
            in_tok = usage.prompt_tokens if usage else approx_tokens(prompt)
            out_tok = usage.completion_tokens if usage else approx_tokens("".join(answer))
            wh, g = energy_carbon(node, in_tok, out_tok, grid[node].carbon_intensity)
            g += jev_g
            usd = in_tok / 1e6 * LLM_USD_PER_MTOK_IN + out_tok / 1e6 * LLM_USD_PER_MTOK_OUT + jev_usd
            served_zone = grid[node]
            ttft = ttft or (time.perf_counter() - t_start) * 1000

        base = d.baseline_region
        base_wh, base_g = energy_carbon(base, in_tok, out_tok, grid[base].carbon_intensity)
        yield "receipt", {
            "action": d.action, "region": d.region or "Edge (cache)", "zone": served_zone.zone,
            "carbon_intensity": served_zone.carbon_intensity, "renewable_pct": served_zone.renewable_pct,
            "fossil_free_pct": served_zone.fossil_free_pct, "grid_source": served_zone.source,
            "grid_datetime": served_zone.datetime,
            "energy_wh": wh, "carbon_g": g, "cost_usd": usd, "ttft_ms": ttft,
            "total_ms": (time.perf_counter() - t_start) * 1000, "tokens_in": in_tok, "tokens_out": out_tok,
            "cosine": d.cosine, "jev_p": d.jev_p, "jev_called": d.jev_called, "jev_ms": d.jev_ms,
            "baseline_region": base, "baseline_carbon_g": base_g, "saved_g": base_g - g,
            "model": LLM_MODEL if d.action == "route" else "cache", "energy_is_modelled": True,
        }
        if d.action == "route":
            yield "admission", await self.admit(prompt, "".join(answer), context, v)


def approx_tokens(text: str) -> int:
    return max(1, round(len(text) / 4))


def chunk_text(text: str, n: int = 24):
    for i in range(0, len(text), n):
        yield text[i:i + n]
