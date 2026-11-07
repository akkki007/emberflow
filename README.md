# emberflow — EDI carbon-aware cache routing

Per question, emberflow either reuses a cached answer it can trust or routes the
question to the node with the cleanest grid that still answers fast enough, across
15 nodes in India's five Electricity Maps zones. One drift-plus-penalty policy makes
both decisions while bounding wrong reuses and average latency.

See `docs/ARCHITECTURE.md` for how it works, `docs/PHASES.md` for each phase's
gate and results, and `EDI — Carbon-Aware Cache Routing Build Plan.md` for the
original design.

```
common/      shared contract (types.py), constants (config.py), India topology (india.py)
workload/    trace builder and embeddings                       (phase 1)
jev/         Jev question sets and the one-off precompute        (phase 2)
analysis/    gate checks and figures                             (phases 1–2)
sim/         SimPy simulator, baselines, joint policy, oracle    (phases 3–4)
server/      live backend (FastAPI): cache, Jev, grid, queues, joint policy
dashboard/   React + Vite: landing page, live routing, result pages
scripts/     pipeline.py (phases 1–4), observe.py (grid sampler), build_india_map.py
results/     JSON outputs, read by the dashboard at /api/results/*
```

## Setup

```bash
uv sync
cd dashboard && pnpm install && cd ..
cp .env.example .env      # then fill in the keys you have
```

`.env.example` explains each key. All are optional for the live demo, and a
missing one degrades visibly:

| Key | Used for | Without it |
|---|---|---|
| `OPENAI_API_KEY` | answers (gpt-4o-mini) | dry run: real routing, placeholder text, nothing cached to disk |
| `TYPESAFE_API_KEY` | Jev reuse + cacheability checks; phase 2 | grey-zone matches count as misses, keyword rules decide caching; phase 2 can't run |
| `ELECTRICITYMAPS_TOKEN` | live grid for the 5 zones; hourly history | synthetic grid, marked `*`, not stored |

## Run the live system

```bash
uv run uvicorn server.app:app --port 8000     # backend (restart after editing .env)
cd dashboard && pnpm dev                        # http://localhost:5173  (live page: /chat)
```

The live page asks for the user's city (or detects it by IP via ipapi.co, only on
click; `/chat?city=Chennai` preselects one). That sets their grid zone, their cache
edge (nearest node) and the network delay to every node. It shows the India map
coloured by grid intensity with each node's load and the path every answer took, a
step-by-step decision trace, the 15-node scoring table with joint scores, live queues
with per-zone Demand sliders, and the formulas filled in with each request's numbers.
The header switches between the joint policy and the rules baseline and shows the
policy's debts Q and Z.

What is real and what is modelled: prompts, cache, Jev and grid data are real;
the 15 nodes are simulated in front of one LLM endpoint (delay + queue + their zone's
grid); background queue traffic is simulated; energy per token is modelled.

While running, the backend samples all five zones hourly into
`data/carbon/history.csv` (needs the Electricity Maps token); `scripts/observe.py
--every 3600` does the same without the server. The simulator replays a zone's
history once it has 24 hours of it.

## Research pipeline (phases 1–4)

```bash
uv run python scripts/pipeline.py            # everything, skipping finished steps
uv run python scripts/pipeline.py --from 3   # only re-run the simulator phases
```

| Phase | What | Needs |
|---|---|---|
| 1 | download ShareGPT + QQP (~700 MB), build the 20k trace, embed, gate 1 | nothing |
| 2 | Jev precompute (~$0.57, ~22 min, resumable), calibration, gate 2 | `TYPESAFE_API_KEY` |
| 3 | queue check vs theory, 5 baselines on the India fleet, gate 3 | phase 2 |
| 4 | joint policy, oracle, V/ε and Jev-carbon sweeps, gate 4 | phase 3 |

Phase 3 also fixes the joint policy's reference carbon and cost (`CARBON_REF_G`,
`USD_REF` in `common/config.py`) from its latency-only run. The result pages show a
banner while the committed results still come from the earlier Edge/PL/FR/TX fleet.

Individual steps, if needed: `python -m workload.build_trace`, `-m workload.embed`,
`-m analysis.redundancy`, `-m jev.precompute [--estimate|--limit 20]`,
`-m analysis.calibration`, `-m sim.run [--skip-queue]`, `-m sim.phase4`.

The India map asset is prebuilt; to rebuild it from datameet boundaries:
`python scripts/build_india_map.py` (needs `data/raw/geo/dm_states.geojson`).
