# emberflow — EDI carbon-aware cache routing

See `EDI — Carbon-Aware Cache Routing Build Plan.md` for the design and
`docs/PHASES.md` for phase status.

```
common/      shared contract (types.py) and experiment constants (config.py)
workload/    trace builder and embeddings
jev/         Jev question sets and the one-off precompute
sim/         SimPy simulator, cost model, baseline policies
server/      chat demo backend (FastAPI): live cache, Jev, grid, routing
analysis/    gate checks and figures
dashboard/   React + Vite dashboard (design system from openbounty)
results/     JSON outputs, read by the dashboard at /api/results/*
figures/     matplotlib figures for the paper
```

## Phase 1

Downloads ShareGPT V3 (~670 MB) and QQP into `data/raw/` on first run.

```bash
uv sync
uv run python -c "from huggingface_hub import hf_hub_download as d; \
  d('nyu-mll/glue','qqp/train-00000-of-00001.parquet',repo_type='dataset',local_dir='data/raw'); \
  d('anon8231489123/ShareGPT_Vicuna_unfiltered','ShareGPT_V3_unfiltered_cleaned_split.json',repo_type='dataset',local_dir='data/raw')"
uv run python -m workload.build_trace        # data/trace.parquet
uv run python -m workload.embed              # data/embeddings.npy, data/candidates.parquet
uv run python -m analysis.redundancy         # gate 1 → results/phase1/, figures/
```

## Phase 2

Needs `TYPESAFE_API_KEY` in the environment or in a gitignored `.env`. The
full precompute costs about $0.57 and takes about 22 min; it can be resumed.

```bash
uv run python -m jev.precompute --estimate   # jobs and cost, no calls
uv run python -m jev.precompute --limit 20   # smoke test
uv run python -m jev.precompute              # data/jev_verify.parquet, data/jev_admit.parquet
uv run python -m analysis.calibration        # gate 2 → results/phase2/, figures/, data/jev_isotonic.json
```

## Phase 3

```bash
uv run python -m sim.run               # queue check + all baselines → results/phase3/
uv run python -m sim.run --skip-queue  # reuse the saved queue check (~2 min saved)
```

## Phase 4

```bash
uv run python -m sim.run --skip-queue --sweep   # baselines + joint policy + sweeps -> results/phase3, results/phase4
uv run python scripts/observe.py --every 3600   # optional: collect grid history without the server
```

## Chat demo

Runs without keys: no `OPENAI_API_KEY` → dry run (real routing, placeholder
text, nothing cached to disk); no `TYPESAFE_API_KEY` → grey-zone matches count
as misses and caching uses keyword rules; no `ELECTRICITYMAPS_TOKEN` →
synthetic grid (marked *). Open `/chat?city=Chennai` to preselect a city, or
use "Detect" (GeoIP via ipapi.co, only on click). The header switches between
the joint policy (phase 4) and the rules baseline.

A ChatGPT-style page (`/chat`): each answer comes from the semantic cache (Jev
checks grey-zone matches live) or from the region whose grid is cleanest right
now within the latency SLO. An eco receipt under each reply shows the grid
intensity and renewable share (live, Electricity Maps), estimated energy and
CO₂, cost, time to first token, and CO₂ saved vs latency-only routing.

`.env` (gitignored) needs `OPENAI_API_KEY`, `TYPESAFE_API_KEY`,
`ELECTRICITYMAPS_TOKEN`. The fleet is India-only (`server/india.py`): the 5
Electricity Maps zones IN-NO, IN-WE, IN-SO, IN-EA, IN-NE with 3 nodes each.
The user picks a city first; that sets their zone, their cache edge (nearest
node) and the network delay to every node (from distance). Answers come from
`gpt-4o-mini`; nodes are simulated in front of it (delay + queue + that zone's
live intensity). Queues include simulated background traffic, adjustable per
zone from the page. Energy per token is modelled, not measured.

The page (`/chat`, "Live routing") shows the India map coloured by live grid
intensity, every node's load, the path each answer took, a step-by-step
decision trace, the full 15-node scoring table and the formulas with the
request's own numbers. The map asset is built once from datameet boundaries:
`python scripts/build_india_map.py` (needs `data/raw/geo/dm_states.geojson`).

```bash
uv run uvicorn server.app:app --port 8000     # backend
cd dashboard && pnpm dev                        # open http://localhost:5173/chat
```

## Dashboard

```bash
cd dashboard && pnpm install && pnpm dev
```
