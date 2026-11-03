# Build phases

The plan's phase diagram didn't survive export ("[embedded content]"), so this
is the phase map reconstructed from the rest of the plan. Correct it if the
original differs.

| # | Phase | Gate | Status |
|---|-------|------|--------|
| 1 | Workload & redundancy: `common/types.py`, trace (ShareGPT + QQP), embeddings, causal top-k, redundancy plot | ≥15% of requests have a prior neighbour ≥0.70 **and** ≥5% land in the grey zone. Fail → raise `--paraphrase-share` | **passed** |
| 2 | Jev precompute & calibration: Noul verifier for every grey-zone (prompt, candidate), cacheability gate, cost Score; reliability diagram | calibration error δ small on held-out labelled pairs. Fail → isotonic recalibration, bound the residual | **passed** (after isotonic) |
| 3 | Simulator & baselines: SimPy M/G/c per node, carbon by `sim_time`, the 5 baselines (joint + oracle are phase 4) | queues match M/G/c theory; baselines order as expected | **passed** |
| 4 | Joint drift-plus-penalty policy (the contribution), V/ε/Jev-carbon sweeps, offline oracle | beats baselines on carbon at equal SLO; true false-hit ≤ ε + δ | **built, not yet run on the real trace** |
| 5 | Docker testbed replay (1–2k requests) + FastAPI + React dashboard | simulated vs measured latency agree | |

## Phase 1 results (2026-09-27)

20,000 requests over 3 simulated days, 20% QQP (2,000 pairs, 50/50 labels).

- Prior neighbour ≥ 0.70: **21.1%** (chat 16.1%, paraphrase 40.8%)
- Grey zone 0.70–0.95: **10.7%**; auto-hit ≥ 0.95: 10.4%; exact repeats: 8.3%
- QQP pair cosine AUC 0.868. Fixed 0.83 threshold: precision 81%, recall 67%
  — i.e. ~19% of its hits on labelled pairs are false hits. 55% of pairs sit in the
  grey zone, 69% of those are true duplicates: that's the mass Jev has to sort.

## Phase 2 results (2026-09-28)

Jev precompute: 3,324 verify calls (5,332 candidate pairs) + 20,000 admit calls,
all `jev-1.13.0`, **$0.57** total (the precompute estimate was low; real admit
calls average ~560 tokens). Median call latency 377 ms, p95 ~1 s.

- **Raw Jev is underconfident** (ECE 0.126): reuses are correct more often than
  p says. Likely cause: the question asks whether *one answer is correct for
  both prompts*, stricter than QQP's "duplicate" label. This errs on the safe
  side for the false-hit bound.
- **Isotonic recalibration** (fit on half the pairs) → ECE **δ = 0.025** on the
  held-out half; false-hit bound gap 0.023. Simulator uses calibrated p.
- Jev vs cosine AUC: 0.927 vs 0.865 overall; **0.836 vs 0.652 inside the grey zone**.
- At the same precision as cosine 0.83 (81%), Jev recalls **94%** of true
  duplicates vs cosine's 68%.
- Admission: 54% of requests cacheable (time-sensitive 6%, personal 14%,
  creative 34%). Length Score vs real answer length: Spearman 0.65.

## Phase 3 results (2026-09-28)

Queues: SimPy matches Erlang C within 2.2% (M/M/c) and Allen–Cunneen within
6.3% (M/G/c with the trace's real answer lengths), 1M customers per cell.

Capacity is sized to the trace's load (Edge 1, PL 2, FR 1, TX 1 servers) so
clean FR capacity is scarce; TTFT SLO 400 ms mean.

| Policy | g CO₂/1k | $/1k | TTFT mean / p95 | Hit rate | False hits (labelled) |
|---|---|---|---|---|---|
| latency_only | 191.5 | 0.854 | 49 / 121 ms | — | — |
| carbon_only | 11.3 | 0.977 | 4,161 / 18,775 ms ✕ SLO | — | — |
| exact_match | 34.5 | 0.823 | 125 / 171 ms | 5.4% | 0.0% |
| semantic_fixed | 32.6 | 0.796 | 121 / 169 ms | 8.8% | 5.3% |
| jev_fixed | 39.2 | 0.829 | 154 / 374 ms | 6.7% | 2.7% |

- `jev_fixed` halves false hits but is **worse** on carbon and latency than
  cosine: its admission gate turns away 46% of answers (fewer hits), grey-zone
  checks add ~0.4 s, and each Jev call is charged 0.01 g. A fixed τ spends the
  quality gain badly, which is phase 4's opening.
- Ground truth: only identical prompts and same-pair QQP labels count.
  Different-pair QQP hits are often real duplicates (QQP repeats questions
  across pairs), so they are unknown, not negatives.
- Carbon traces are synthetic (see `sim/regions.py`); real Electricity Maps CSVs
  in `data/raw/carbon/` replace them.

## Notes carried into phase 4

- Per-call Jev carbon (0.01 g) is a guess that visibly moves results: sweep it.
- The SLO router is per-request (every request ≤ SLO); the constraint is a mean,
  so the joint policy can spend latency budget that hits save.
- Chat–chat hits have no ground truth yet; plan's LLM-judge sample still open.

## Notes carried into phase 2 (resolved)

- QQP rows have no answer text (`response` is null). Jev's Noul question needs a
  `cached_response`, so phase 2 must generate answers for QQP first-questions (or
  phrase the question as "does the cached entry's prompt ask the same thing").
- Candidates are causal and assume an infinite cache; phase 3 eviction shrinks them.
- Pair gaps are uniform over the trace, so some pairs are days apart.

## Phase 4 status (2026-11-04)

- Fleet is now India-only: 5 Electricity Maps zones × 3 nodes (`common/india.py`).
  Simulated users come from 28 cities weighted by metro population; each request
  gets its own RTT to every node, and its cache lives at its nearest node.
- `Joint` policy (`sim/policies.py`): one drift-plus-penalty score per action,
  `V·(g + w·$) + Q·(1−p)·hit + (Z/SLO)·(TTFT/SLO)`. `sim.run` runs it after the
  baselines and checks gate 4; `--sweep` sweeps V and Jev's per-call carbon.
  Writes `results/phase4/summary.json`.
- Not yet run on the real trace: `data/` (trace, candidates, Jev tables) has to
  be rebuilt with phases 1–2 first. A synthetic-trace smoke test runs end to end.
- Phase-3 numbers above are from the old Europe/US fleet and will change.
- Grid history: the live server samples all zones hourly into
  `data/carbon/history.csv` (also `scripts/observe.py`); the simulator replays a
  zone's history once it has 24 h of it, else uses the synthetic shape.
- Offline oracle not built yet.
