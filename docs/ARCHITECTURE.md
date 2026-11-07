# Architecture

This explains the diagram on the landing page
(`dashboard/src/components/marketing/architecture.tsx`). It has two halves:
**the live request path**, what happens to one message in the chat demo, and
**the offline research loop**, how the same decision logic is tested on
thousands of messages to produce the paper's results.

## The idea in one paragraph

Every AI answer costs electricity, and how much CO₂ that is depends on the grid
it runs on. Many questions have been asked before in other words, so an old
answer could be reused for almost no energy. But similar is not the same:
"reverse a list in Python" and "reverse a string in Python" look alike and need
different answers. emberflow decides, per message, whether an old answer can be
trusted. If it can't, emberflow picks the node (15, across India's five grid
zones) with the cleanest electricity that still replies fast enough.

## Live request path (top half)

```
Chat UI → FastAPI backend → Semantic cache → Joint policy ─┬─ cache hit ───────────────┐
                                                ▲   ▲      └─ route → Regions → gpt-4o-mini
                                                │   │                                  │
                                      Jev (TypeSafe) Electricity Maps                  │
                                                                                       ▼
Chat UI  ◀──────────── streamed answer + eco receipt ──────────────────────────────────┘
```

| Box | What it does | Code |
|---|---|---|
| **Chat UI** ("Live routing") | The page where the user types, after giving a city or using GeoIP. Shows each answer with its eco receipt, an India map of grid intensity and node load with the path each answer took, a step-by-step decision trace, the 15-node scoring table, live queues and the formulas with each request's numbers. | `dashboard/src/pages/chat.tsx`, `dashboard/src/components/india/` |
| **FastAPI backend** | Receives the conversation, runs the steps below, and streams the answer back as server-sent events: decision, tokens, receipt, admission. | `server/app.py` |
| **Semantic cache** | Stores past answers with an embedding of their question (MiniLM). A new question is embedded and compared by meaning, so a reworded question finds its match. Returns the top-k closest past questions with their cosine similarity. | `server/live.py` (`SemanticCache`) |
| **Jev (TypeSafe)** | A decision model that returns a *probability*, not text: "would the cached answer correctly answer this new prompt?" Called **only in the grey zone** (cosine 0.70–0.95), where similarity alone can't tell. Above 0.95 the match is taken as-is; below 0.70 it is ignored. Its probability is recalibrated (isotonic) so that 0.8 really means right about 80% of the time. | `jev/questions.py`, `server/live.py` |
| **Electricity Maps API** | Live carbon intensity (gCO₂/kWh), % renewable and % fossil-free for each of the 5 India zones, cached for 5 minutes and sampled hourly into `data/carbon/history.csv`. The three nodes in a zone share one reading. | `server/grid.py`, `server/history.py` |
| **Joint policy** | The decision. It scores every option, each cached candidate and each region, and picks the lowest (see below). | `sim/joint.py` (used by both the simulator and the live demo; the demo can switch to the `jev_fixed` rules for comparison) |
| **Nodes** | 15 sites, 3 per Electricity Maps zone (IN-NO, IN-WE, IN-SO, IN-EA, IN-NE). Each has its own capacity (1–3 servers), speed, PUE and price; network delay is computed from the user's city to the node. The user's nearest node holds their cache. | `common/india.py`, `sim/regions.py`, `server/india.py` |
| **gpt-4o-mini** | Generates the answer on a cache miss, through the OpenAI SDK. | `server/live.py` |
| **Return path** | The answer streams back with an **eco receipt**: where it was served, the grid's intensity and renewable share, estimated energy and CO₂, cost, time to first token, and CO₂ saved compared with always using the fastest region. After a routed answer, a Jev admission check decides whether to add it to the cache. | `dashboard/src/components/chat/eco-receipt.tsx` |

### How the joint policy decides

For each message it takes the option with the lowest score:

```
score = V · (carbon / C̄  +  w · cost / $̄)      what this option costs the planet and the wallet
      + Q · (1 − p) · [option is a cache hit]    risk that the cached answer is wrong
      + Z · (time to first token / SLO)           how slow this option is
```

- **p** is Jev's calibrated probability that the cached answer is right.
- **Q** and **Z** are running "debts". Q grows every time the policy takes a
  risky cache hit and slowly drains; Z grows whenever a reply is slower than the
  target. When a debt is high, the policy plays safe until it is paid back. This
  is what keeps the two long-run promises: at most ε of all answers are wrong
  cached answers, and replies are fast *on average*.
- **V** sets how much carbon matters compared with keeping those promises.
- C̄ and $̄ are the fastest-only router's average carbon and cost per request,
  which makes the terms unit-free so they can be added.

Because of the debts, the threshold for reuse isn't fixed. When the grid is
dirty, a cache hit saves more CO₂, so a lower p is accepted. After a run of
doubtful hits, Q is high and only confident matches get through.

### What is real and what is simulated

- **Real:** the prompts, the semantic cache, Jev's judgments, the grid data from
  Electricity Maps, and the answers from gpt-4o-mini.
- **Simulated:** the 15 nodes. All of them call the same OpenAI endpoint;
  each adds its own network delay and queue and is charged at its zone's *live*
  carbon. Background traffic on the queues is simulated and labelled as such.
- **Modelled:** energy per answer (tokens × joules per token), since the
  provider doesn't report it. The receipt labels it "estimated".

## Offline research loop (bottom half)

```
Workload trace → Jev precompute → SimPy simulator → Research dashboard
                                        │
                                        └── same policy code as the live path (dashed line)
```

| Box | What it does | Code |
|---|---|---|
| **Workload trace** | 20,000 prompts over 3 simulated days: ShareGPT first turns (real chat traffic) mixed with Quora Question Pairs, which come with human labels saying whether two questions are duplicates. The labels are our ground truth for "was this reuse correct?". | `workload/build_trace.py` |
| **Jev precompute** | Every Jev answer the simulator could need is computed once and stored (≈$0.57 total), so runs are repeatable and never hit Jev's rate limit. The calibration check (gate 2) happens here. | `jev/precompute.py`, `analysis/calibration.py` |
| **SimPy simulator** | Replays the trace through a queueing model of each node (M/G/c, checked against queueing theory), with hourly carbon per zone. Each request comes from a city weighted by population. Runs the five baselines, the joint policy, and a hindsight lower bound (the "oracle"). | `sim/engine.py`, `sim/policies.py`, `sim/joint.py`, `sim/oracle.py` |
| **Research dashboard** | The pages behind the landing page: each stage's pass/fail gate, the comparisons, the V/ε sweeps and the debt dynamics. Each page opens with a plain-language "why this page is here". | `dashboard/src/pages/` |

The dashed **"same policy code"** line is the point of the split: the policy
that is measured offline is the one that runs live, so the paper's numbers
describe the system people use in the demo.

## Where to read more

- `EDI — Carbon-Aware Cache Routing Build Plan.md`: the original plan and the formal problem.
- `docs/PHASES.md`: each build phase, its gate, and its results.
- `README.md`: how to run everything.
