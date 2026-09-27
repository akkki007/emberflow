# EDI — Carbon-Aware Cache Routing: Build Plan

Sep 27, 2026 · @Akshay

## Goal and paper claim

We build an online engine that decides, per inference request, whether to reuse a semantically cached answer or route to an edge/cloud node, and what to admit or evict. The objective is to cut carbon and cost while holding a latency SLO and a bound on wrong cached answers.

**Proposed claim (to confirm):** a *calibrated* reuse-correctness signal lets a semantic cache trade answer quality against carbon with a provable bound, beating fixed-threshold caching and routing-only baselines.

Jev is what makes "calibrated" concrete: it returns a probability that a cached answer is correct for the new prompt, instead of us guessing from cosine similarity.

## Where Jev fits

Jev is the reuse verifier and request classifier, not the inference model. It is TypeSafe's decision model: you send a `state` plus typed questions (Choice, Score, Noul) and get calibrated probabilities back, with no text generation ([intro](https://docs.typesafe.ai/introduction.md)). All questions in one call run in parallel, so asking several barely changes latency.

| Role | Jev question | Replaces | Used by |
| --- | --- | --- | --- |
| Reuse verifier (core) | Noul: "Does `cached_response` correctly answer the prompt in state?" — one per top-k FAISS candidate, one call | Fixed cosine threshold (0.83) | Serve-from-cache decision + false-hit budget |
| Cacheability gate | Noul: "Is the answer time-sensitive, personal, or creative?" | Admit-everything | Admission policy |
| Cost predictor | Score: expected answer length / complexity levels | Constant `energy_per_req_kwh` | Energy and queue model per node |

**Rules for using it:**

- Call Jev only in the grey zone (e.g. cosine 0.70–0.95). Above it, auto-hit; below it, miss. This keeps Jev off the hot path for most requests.
- Charge Jev's own latency, cost and carbon to the cache path. Price is $0.042 per million input tokens, input only ([models](https://docs.typesafe.ai/models.md)); its carbon per call is unknown, so we model it as a parameter and sweep it.
- Pin `jev-1.13.0`, not `jev-latest`, since answers behind an alias can change.
- Precompute Jev answers for every (prompt, candidate) pair in the trace once and store them. The simulator reads the table, so runs are deterministic and never hit the 1,200 requests/min rate limit.
- Never use Jev to grade itself. Correctness in evaluation comes from labelled pairs or a separate judge (see Workload).

## Problem formulation

We minimize carbon plus cost subject to two long-run constraints, and solve it online with drift-plus-penalty. This replaces the α·latency + β·carbon + γ·cost sum, whose units differ by five orders of magnitude.

Per request t, the decision is a\_t ∈ {cache(e), route(i)} plus admit/evict. With p\_t = Jev's probability that entry e is correct:

```latex
\min \; \lim_{T\to\infty} \tfrac{1}{T}\sum_t \mathbb{E}[\,C_t(a_t) + \$_t(a_t)\,] \quad \text{s.t.} \quad \overline{(1-p_t)\,\mathbb{1}[\text{hit}_t]} \le \varepsilon, \qquad \overline{L_t} \le L_{\text{SLO}}
```

Two virtual queues track constraint debt: Q for false-hit mass (grows by 1 − p\_t on each hit, drains by ε) and Z for latency over SLO. Each request picks the action minimizing:

```latex
V\,(C_t + \$_t) + Q_t\,(1-p_t)\,\mathbb{1}[\text{hit}] + Z_t\,L_t
```

- **Carbon-adaptive threshold falls out for free:** a hit is taken when Q·(1 − p) < V·(carbon saved). Dirty grid → more saved → lower p accepted.
- **Proof targets:** O(1/V) optimality gap and O(√V) queue bound (standard Lyapunov). New part: if Jev's calibration error is ≤ δ, the true false-hit rate is ≤ ε + δ. We measure δ empirically with a reliability diagram.
- **Capacity:** each node has c servers and a queue, so latency depends on load. Without this, routing is a static argmin and the problem is trivial.

## System design

The simulator is the main results engine; the Docker testbed only validates it. Both share `common/types.py` and the same policies, so the README's skeleton stays.

&#91;embedded content: request flow · Jev in the grey zone and at admission\]

Outside the grey zone the engine treats p as 1 (auto-hit) or 0 (miss), so Jev is called only when similarity is ambiguous.

**Regions (proposed), built so every objective conflicts:**

| Node | RTT (ms) | Capacity | Grid | Cost |
| --- | --- | --- | --- | --- |
| Edge | \~10 | small (1–2 servers) | high-carbon | high |
| PL | \~60 | large | coal, dirty | cheap |
| FR | \~120 | large | nuclear, clean | expensive |
| TX | \~140 | large | mixed, strong daily swing | medium |

**Contract changes to `common/types.py`:**

- `Request`: add `output_tokens` and `sim_time` (virtual clock drives carbon lookups).
- `NodeInfo`: add `servers` and `service_rate`; `queue_depth` becomes live.
- `SystemState`: add `candidates: list[(entry_id, cosine, p_correct)]`, virtual queues `Q`, `Z`, and `carbon_now`.
- `Action`: unchanged.

**Simulator vs testbed:** SimPy with M/G/c queues per node, energy ∝ tokens, carbon indexed by `sim_time`. The Docker nodes replay a 1–2k request slice to show simulated and measured latency agree.

## Workload and evaluation

We need two workloads: one for realistic traffic and one with ground-truth correctness, because the false-hit bound is half the claim.

- **Traffic:** LMSYS-Chat-1M or ShareGPT first turns, for arrival pattern, prompt length and `output_tokens`. Timestamps spread over several simulated days so carbon actually varies.
- **Correctness ground truth:** a paraphrase-labelled set (e.g. Quora Question Pairs), mixed into the trace, where we know if a reuse is right. For the chat trace, a separate LLM judge grades a sample of hits.
- **Redundancy check first:** plot nearest-neighbour cosine for the trace before any policy work. If few pairs land above 0.70, raise the paraphrase share.

| Baseline | What it isolates |
| --- | --- |
| latency\_only | routing with no cache, no carbon |
| carbon\_only | routing with no cache |
| exact\_match | cache without semantics |
| semantic\_fixed (cosine 0.83) | the README's current cache |
| jev\_fixed (p ≥ fixed τ) | Jev without carbon adaptation |
| **joint (ours)** | drift-plus-penalty with Jev p |
| offline oracle | hindsight optimum, for the gap |

**Metrics per run:** carbon and cost per 1,000 requests, p50/p95 latency, hit rate, true false-hit rate, Jev calibration error δ, Jev calls per request. Sweep V, ε and Jev's per-call carbon.

## Build plan

Five phases, each closed by a gate we can test; phase 4 is the paper's contribution. The README's Steps 1–9 map into phases 1, 3 and 5.

&#91;embedded content\]

If gate 1 fails, raise the paraphrase share in the trace. If gate 2 fails, recalibrate Jev's p on a held-out split (isotonic) and bound the residual error instead. Owners per phase are still open.

## Frontend

A React dashboard gives a live view of the testbed and a replay view of simulator runs, both fed by one event stream. It is built in phase 5; phases 1–4 need only matplotlib figures.

**Stack:** React + Vite + TypeScript, Tailwind, Recharts. FastAPI pushes events over a WebSocket (live) and serves stored run logs over REST (replay).

**One event type** for both views: `request_id`, `sim_time`, `cosine`, `jev_p`, `action`, `region`, `latency_ms`, `carbon_g`, `cost`, `Q`, `Z`.

| View | Shows | Source |
| --- | --- | --- |
| Live flow | Each request as cache hit, Jev-verified hit, or routed to Edge / PL / FR / TX; running carbon saved | WebSocket |
| Run comparison | Carbon and cost per 1,000 requests, p95 latency, per policy | REST |
| Sweep explorer | Sliders for V and ε; carbon vs false-hit trade-off curve | REST |
| Jev calibration | Reliability diagram; cosine vs Jev p scatter | REST |
| Carbon over time | Grid intensity per region against routing share | REST |
| Queue debt | Q and Z over simulated time | REST |

## Open questions

- [ ] Confirm the paper claim in Goal, or pick "joint cache + route beats separate" instead.
- [ ] Grey-zone bounds (0.70–0.95) and top-k: set after the redundancy plot.
- [ ] Jev's per-call carbon: no published figure found; keep as a swept parameter or ask TypeSafe.
- [ ] Where the cache lives: at the edge node, or at a central proxy.
- [ ] Owner per phase across the three of us.
- [ ] Jev budget: tokens needed to precompute p for the full trace.

## Sources

- [TypeSafe — Introduction](https://docs.typesafe.ai/introduction.md)
- [TypeSafe — Models (jev-1.13.0 price, limits)](https://docs.typesafe.ai/models.md)
- [TypeSafe — Noul](https://docs.typesafe.ai/primitives/noul.md)
- [TypeSafe — Confidence](https://docs.typesafe.ai/confidence.md)
- EDI-Project.md (the team's prototype README)
