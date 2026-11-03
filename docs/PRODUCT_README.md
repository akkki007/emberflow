# EmberFlow — Carbon-Aware AI Answer Engine for India

EmberFlow sits between users and an AI model (LLM). For every question a user
asks, it decides two things:

1. **Can we reuse an answer we already have?** If a correct answer to a
   similar question is already saved, we send that. No AI model runs, so almost
   no electricity is used.
2. **If not, where should the AI run?** We send the question to the data
   centre (node) in India whose electricity is cleanest **right now**, as long
   as the user still gets the answer fast enough.

Every answer comes with an **eco receipt** showing how much electricity it
used, how much CO₂ it caused, what it cost, and how much CO₂ we saved. A live
**India map** shows which node answered and how clean each region's grid is.

> This document describes the **final product**. For what is built today, see
> [Current prototype vs final product](#15-current-prototype-vs-final-product).

---

## Contents

1. [The problem](#1-the-problem)
2. [What is new in EmberFlow](#2-what-is-new-in-emberflow)
3. [How it works: the full flow](#3-how-it-works-the-full-flow)
4. [Finding the user's location](#4-finding-the-users-location)
5. [India regions and nodes](#5-india-regions-and-nodes)
6. [Grid data service (hourly carbon data)](#6-grid-data-service-hourly-carbon-data)
7. [Semantic cache](#7-semantic-cache)
8. [EmberCheck: our custom answer checker](#8-embercheck-our-custom-answer-checker)
9. [Carbon-aware decision engine (the formula)](#9-carbon-aware-decision-engine-the-formula)
10. [Energy, carbon and cost for each answer](#10-energy-carbon-and-cost-for-each-answer)
11. [Eco receipt and India map dashboard](#11-eco-receipt-and-india-map-dashboard)
12. [System architecture and tech stack](#12-system-architecture-and-tech-stack)
13. [Reliability, privacy and security](#13-reliability-privacy-and-security)
14. [How we prove it works](#14-how-we-prove-it-works)
15. [Current prototype vs final product](#15-current-prototype-vs-final-product)
16. [Glossary](#16-glossary)

---

## 1. The problem

- AI chatbots use a lot of electricity. Each answer runs large models on GPUs.
- In India, electricity is made from different sources in different regions
  and at different hours: coal, hydro, solar, wind and nuclear. The same answer
  can cause **very different CO₂** depending on **where** and **when** it is
  produced.
- Today's AI systems pick a data centre by **distance, speed and free
  capacity**, usually from the user's IP address. They **do not check how clean
  the electricity is**.
- Many users ask **the same or very similar questions**, but most AI systems
  generate a fresh answer every time. That wastes energy.
- Simple "reuse similar answers" caches use a **fixed similarity cut-off**. Set
  it too low and users get wrong answers; set it too high and almost nothing is
  reused. They also never consider carbon.

## 2. What is new in EmberFlow

These are the parts that are new together. Each one on its own may exist
elsewhere, but not this combination:

1. **Carbon-adaptive answer reuse.** Whether to reuse a saved answer depends on
   both *how sure we are it's correct* and *how dirty the grid is right now*.
   When the grid is dirty, reusing saves more CO₂, so the system accepts a
   slightly less certain match. When the grid is clean, it is stricter.
2. **A guaranteed limit on wrong answers.** Although the reuse rule changes
   with carbon, the system keeps the long-run share of wrong reused answers
   **below a fixed limit** (for example 5%). It does this with a running
   "wrong-answer budget" counter (see [section 9](#9-carbon-aware-decision-engine-the-formula)).
3. **A calibrated correctness checker (EmberCheck).** Our own model gives a
   **true probability** that a saved answer is correct for the new question,
   not just a similarity score. "0.9" really means right about 9 times out of
   10, and we measure this.
4. **Two-level routing: region by carbon, node by load.** First pick the Indian
   grid region with the lowest CO₂ for this answer. Then pick the least busy,
   most efficient node inside that region. All of this stays within a speed
   limit.
5. **Per-answer eco receipt with an honest source label.** Every number shown
   to the user is marked **live**, **measured**, **estimated** or **modelled**,
   so estimates are never shown as real measurements.

## 3. How it works: the full flow

```
 ┌──────────────┐
 │ User opens   │
 │ EmberFlow    │
 └──────┬───────┘
        ▼
 ┌──────────────────────────────┐
 │ 1. Find location             │  city/state entered by user (first release)
 │    → home grid region        │  or IP address lookup (later), user can change it
 └──────┬───────────────────────┘
        ▼
 ┌──────────────────────────────┐
 │ 2. User sends a question     │
 └──────┬───────────────────────┘
        ▼
 ┌──────────────────────────────┐
 │ 3. Turn question into a      │  embedding model → 384 numbers (its "meaning")
 │    meaning vector            │
 └──────┬───────────────────────┘
        ▼
 ┌──────────────────────────────┐
 │ 4. Search the cache for the  │
 │    5 most similar questions  │
 └──────┬───────────────────────┘
        ▼
 ┌──────────────────────────────┐   very similar (≥ 0.95)  → reuse directly
 │ 5. Similarity check          │   unsure (0.70–0.95)     → ask EmberCheck
 └──────┬───────────────────────┘   not similar (< 0.70)   → go to step 7
        ▼
 ┌──────────────────────────────┐
 │ 6. EmberCheck gives p =      │
 │    chance the saved answer   │
 │    is correct                │
 └──────┬───────────────────────┘
        ▼
 ┌──────────────────────────────┐
 │ 7. Decision engine compares  │  reuse vs every node, using live carbon,
 │    all options with the      │  speed, cost, load, and the wrong-answer
 │    formula                   │  budget
 └──────┬──────────────┬────────┘
        ▼              ▼
  ┌───────────┐  ┌───────────────────────────────┐
  │ Reuse     │  │ Route: best region (carbon)   │
  │ answer    │  │ → best node inside (load)     │
  │ from cache│  │ → AI model generates answer   │
  └─────┬─────┘  └──────────────┬────────────────┘
        │                       ▼
        │        ┌───────────────────────────────┐
        │        │ 8. Should the new answer be   │  not time-sensitive,
        │        │    saved? (EmberCheck)        │  not personal,
        │        └──────────────┬────────────────┘  not creative → save
        ▼                       ▼
 ┌─────────────────────────────────────────────┐
 │ 9. Answer + eco receipt shown to user,      │
 │    India map shows where it ran             │
 └─────────────────────────────────────────────┘
```

## 4. Finding the user's location

The location only decides the user's **home region**, which sets the network
delay to each node. We never need an exact address.

| Stage | How we get location | Why |
|---|---|---|
| **First release (before public launch)** | User types **city and state** once. We map it: city → state → grid region (e.g. Pune → Maharashtra → IN-WE). | Simple and accurate for testing and demos. No tracking. |
| **Public launch** | **IP address lookup** with an offline database (e.g. MaxMind GeoLite2) → state → grid region. | Automatic, no typing. Same method big AI services use. |
| **Always** | User can **see and change** the detected location. Manual choice overrides IP. | IP can be wrong (VPN, mobile networks, company proxies). |

**Privacy rule:** we store only the **state and grid region**, never the raw IP
address or exact location (see [section 13](#13-reliability-privacy-and-security)).

**State → region mapping** (from Electricity Maps' India zones):

| Grid region | Zone code | States / UTs (main ones) |
|---|---|---|
| North | `IN-NO` | Delhi, Punjab, Haryana, Rajasthan, Uttar Pradesh, Uttarakhand, Himachal Pradesh, J&K, Ladakh, Chandigarh |
| West | `IN-WE` | Maharashtra, Gujarat, Madhya Pradesh, Chhattisgarh, Goa, Dadra & Nagar Haveli and Daman & Diu |
| South | `IN-SO` | Karnataka, Tamil Nadu, Kerala, Andhra Pradesh, Telangana, Puducherry |
| East | `IN-EA` | West Bengal, Odisha, Bihar, Jharkhand, Sikkim |
| North-East | `IN-NE` | Assam, Meghalaya, Tripura, Mizoram, Manipur, Nagaland, Arunachal Pradesh |

The mapping is kept in one config file so it can be updated if grid
boundaries change.

## 5. India regions and nodes

- **5 regions**, one per Electricity Maps India zone.
- **3 nodes per region** = **15 nodes** in total.
- A **node** is one server group that runs the AI model (GPUs + the model).

| Region | Example node locations | Node names |
|---|---|---|
| IN-NO | Delhi NCR, Noida, Jaipur | `no-1`, `no-2`, `no-3` |
| IN-WE | Mumbai, Pune, Ahmedabad | `we-1`, `we-2`, `we-3` |
| IN-SO | Chennai, Hyderabad, Bengaluru | `so-1`, `so-2`, `so-3` |
| IN-EA | Kolkata, Bhubaneswar, Patna | `ea-1`, `ea-2`, `ea-3` |
| IN-NE | Guwahati, Shillong, Agartala | `ne-1`, `ne-2`, `ne-3` |

**Important point: nodes in the same region share one grid carbon number.**
Electricity Maps gives **one carbon intensity per zone**, so all three nodes in
IN-SO see the same grid. Nodes in a region still differ in:

- **Efficiency.** Newer GPUs and better cooling (lower **PUE**) use less
  electricity per answer, so **less CO₂ even on the same grid**.
- **Load.** How many requests are already waiting.
- **Speed.** Network delay from the user, and GPU speed.
- **Health.** Up, slow, or down.

Hence the **two-level choice**: carbon mostly decides the **region**, and
efficiency and load decide the **node** inside it.

**Information kept for every node** (a config file plus live status):

| Field | Meaning |
|---|---|
| `node_id`, `region`, `city` | Identity and place |
| `gpus`, `max_parallel` | How many answers it can generate at once |
| `tokens_per_sec` | Generation speed |
| `pue` | Data-centre efficiency (1.1 = very efficient, 1.6 = poor) |
| `watts_per_gpu` or measured energy per token | For energy calculation |
| `cost_per_1k_tokens` (₹) | Running cost |
| `latency_ms[from_region]` | Network delay from users in each region (measured) |
| `status`, `queue_length`, `load_%` | Live, from health checks every few seconds |

**Every node runs the same AI model and version**, so the answer quality does
not depend on which node is chosen. Only carbon, cost and speed change.

## 6. Grid data service (hourly carbon data)

A small background service keeps the carbon data for all 5 regions fresh.

**Schedule:**
- **On server start:** fetch all 5 zones immediately, so the system never
  starts "blind".
- **Every 1 hour:** fetch all 5 zones again. Electricity Maps updates about
  hourly, so fetching more often gives no new information.
- **Cost of calls:** 5 zones × 2 calls × 24 hours = **240 calls a day**. This is
  small and well within API limits.

**What we fetch per zone:**

| Value | Source (Electricity Maps API) | Used for |
|---|---|---|
| Carbon intensity (g CO₂ per kWh) | `carbon-intensity/latest` | Routing and receipt |
| Renewable % and fossil-free % | `power-breakdown/latest` | Receipt and map |
| Timestamp and "is estimated" flag | Both | Freshness and honesty label |
| Forecast for next hours (optional, paid plan) | `carbon-intensity/forecast` | Future: plan ahead instead of reacting |

**Storage:** every reading is saved as one row (time, zone, carbon, renewable
%, source) in the database. This builds a **real history for India**, used to:
- replace our guessed carbon patterns with real ones,
- show daily trends on the dashboard,
- test new routing formulas on real past data.

**If a fetch fails:**

| Situation | What we use | Label shown |
|---|---|---|
| Fresh reading (< 1 h old) | Latest value | `live` |
| Fetch failed, last reading < 3 h old | Last good value | `stale` |
| No reading for > 3 h | Average for that zone at that hour of day, from our saved history | `estimated` |
| No history at all (first run, no key) | Built-in typical value for the zone | `modelled` |

The label always travels with the number, to the router, the receipt and the
map.

## 7. Semantic cache

The cache stores past questions and answers so similar questions can be
answered without running the AI again.

**What one cache entry holds:**

| Field | Meaning |
|---|---|
| `question` | Original question text |
| `answer` | The answer given |
| `vector` | 384-number meaning vector of the question |
| `created_at`, `last_used_at` | For expiry and clean-up |
| `hit_count` | How many times it was reused |
| `ttl` | How long it stays valid (short for fast-changing topics) |
| `model_version` | Which AI model wrote it. Entries are cleared when the model changes. |
| `admission_scores` | EmberCheck's time-sensitive / personal / creative scores |

**How search works:**
1. The **embedding model** (e.g. `all-MiniLM-L6-v2`, runs on CPU) turns the
   whole question into one 384-number vector that represents its **meaning**.
   It does not store words or chunks.
2. A **vector database** finds the **5 closest** saved questions by cosine
   similarity (0 = unrelated, 1 = same meaning). It stays fast even with
   millions of entries.
3. The similarity decides the next step:

| Similarity | Action |
|---|---|
| **≥ 0.95** | Nearly identical → can reuse without checking |
| **0.70 – 0.95** | **Grey zone** → EmberCheck gives the probability the answer is correct |
| **< 0.70** | Too different → not a reuse candidate |

These cut-offs are starting values and are tuned on real data.

**Special rules:**
- **Follow-up questions** ("explain more", "why?") are never reused
  automatically. They depend on the earlier chat, so they always go to
  EmberCheck together with that context.
- **Size limit + LRU:** when the cache is full, the least-recently-used entries
  are removed.
- **Expiry (TTL):** entries expire after a set time; fast-changing topics get a
  short TTL.
- **One shared cache** for all regions, so a question answered in Chennai can
  be reused for a user in Delhi. The cache itself runs close to users.

## 8. EmberCheck: our custom answer checker

EmberCheck **replaces Jev** (the third-party TypeSafe model used in the
prototype). Owning this part removes the outside dependency and per-call fees,
and keeps the core idea in-house.

EmberCheck has **two jobs**:

### Job 1: Reuse check ("is this saved answer correct for this new question?")

- **Input:** new question (+ earlier chat for follow-ups), saved question,
  saved answer.
- **Output:** a probability **p** from 0 to 1 that the saved answer correctly
  answers the new question.
- **Model:** a small **cross-encoder**, a compact transformer that reads the
  new question and the saved question + answer **together** and outputs one
  score. This is far more accurate than comparing vectors, and small enough to
  run in about 10–30 ms on CPU or a small GPU.
- **Batching:** all 5 candidates are scored in **one pass**, so checking 5 costs
  about the same time as checking 1.
- **Only used in the grey zone**, so most questions never need it.

### Job 2: Save check ("should this new answer go into the cache?")

- **Output:** three probabilities: **time-sensitive** ("today's weather", "latest
  score"), **personal** (about the user's own data or situation), and
  **creative** ("write me a poem", where users expect a fresh answer each time).
- **Rule:** save only if all three are low (e.g. < 0.5).
- **Model:** a small text classifier, plus simple rules as a safety net: date
  and time words ("today", "now", "latest"), phone numbers, emails, ID numbers,
  and names are blocked with pattern matching.

### How EmberCheck is trained

1. **Public labelled data:** question pairs marked "same meaning / different
   meaning" by humans, e.g. **QQP** (Quora Question Pairs) and **PAWS**.
2. **Our own data:** real question pairs from EmberFlow logs (anonymised),
   labelled by people. We **never use EmberCheck to grade itself**.
3. **Train** the cross-encoder to predict "correct / not correct".
4. **Calibrate:** raw model scores are usually over- or under-confident. We
   fix this with **isotonic regression** on held-out data, so p = 0.9 really
   means about 90% correct.
5. **Measure calibration error (ECE)** and require it to be **≤ 0.05** before
   release. This number feeds directly into the wrong-answer guarantee in
   [section 9](#9-carbon-aware-decision-engine-the-formula).
6. **Retrain regularly** (e.g. monthly) as new labelled data comes in, and roll
   out only if accuracy and calibration improve.

### Why calibration matters

The decision engine uses **p** directly in its formula. If the checker says
0.9 but is really right only 70% of the time, users would get more wrong
answers than promised. With a calibrated checker, the guarantee holds: **true
wrong-answer rate ≤ budget + calibration error**.

## 9. Carbon-aware decision engine (the formula)

For every question, the engine compares **all options**: reuse a cached answer,
or send it to any of the 15 nodes. It picks the one with the **lowest score**.

### Step 1: Remove options that can't work

A node is skipped if it is:
- **down** or failing health checks,
- **overloaded** (load above ~85%),
- **too slow**: its estimated time to first word is over the hard limit.

A cached answer is skipped if it failed EmberCheck's save rules or has expired.

### Step 2: Estimate each option

For each remaining node *n*:

```
time_to_first_word(n) = network_delay(user_region → n)
                      + waiting_time_in_queue(n)
                      + time_to_read_question(n)

energy_kWh(n)  = (question_tokens × energy_per_input_token(n)
                + expected_answer_tokens × energy_per_output_token(n)) × PUE(n)

carbon_g(n)    = energy_kWh(n) × grid_carbon_intensity(region of n)

cost_₹(n)      = question_tokens × price_in(n) + answer_tokens × price_out(n)
```

The expected answer length is predicted from the question (short fact vs long
explanation), using the same kind of small model as EmberCheck.

For reusing a cached answer:

```
time_to_first_word(cache) = delay to nearest cache + search time + EmberCheck time
carbon_g(cache)           = tiny (search + EmberCheck only)
chance_wrong(cache)       = 1 − p        (p from EmberCheck; 0 for near-identical)
```

### Step 3: Score and choose

```
score(option) = V × ( carbon_g + cost weight × cost_₹ )
              + Z × time_to_first_word
              + Q × chance_wrong            (only for cached answers)
```

Choose the option with the **lowest score**.

**What V, Z and Q mean (in simple words):**

| Symbol | What it is | How it behaves |
|---|---|---|
| **V** | How much we care about carbon and cost | Fixed setting. Higher V = greener, but the queues below get closer to their limits. |
| **Z** | **Speed debt** counter | Goes **up** whenever answers are slower than the target (e.g. 400 ms average), and **down** when they're faster. When Z is high, speed matters more and the engine picks faster nodes. |
| **Q** | **Wrong-answer debt** counter | Goes **up** by (1 − p) every time we reuse an answer, and **down** by the allowed budget ε (e.g. 0.05) on every request. When Q is high, the engine becomes strict about reuse. |

This method is called **drift-plus-penalty** (a standard, well-proven method
from Lyapunov optimisation). It gives two guarantees:

1. **Long-run average speed stays within the target**, and the **long-run
   wrong-answer rate stays ≤ ε** (plus EmberCheck's calibration error).
2. Within those limits, carbon + cost comes **close to the best possible**. The
   gap shrinks as V increases.

### Why this makes reuse carbon-adaptive

A cached answer beats a node when:

```
Q × (1 − p)  <  V × (carbon saved by not running the AI)
```

- **Dirty grid** (e.g. evening coal peak) → large carbon saved → the right side
  is big → a lower p is still accepted → **more reuse**.
- **Clean grid** (e.g. midday solar, hydro in the North-East) → small carbon
  saved → the right side is small → only very confident matches are reused.
- The **Q counter** makes sure this never drifts into giving too many wrong
  answers.

### Step 4: Region first, then node

Scores are computed per node, but the result works out as **region by carbon,
node by load**:
- Nodes in a **cleaner region** get a lower carbon term.
- Inside a region the carbon intensity is the same, so the node with **better
  PUE, a shorter queue and a shorter delay** wins.
- If one clean region gets crowded, its queue grows, its score rises, and
  traffic spreads to the next-best region automatically. **Not everyone is sent
  to one region.**

### Baseline for comparison

For every answer we also compute what a **normal system** would have done: the
**fastest node** with no cache. The difference is reported as **"CO₂ saved"** on
the receipt.

## 10. Energy, carbon and cost for each answer

Each answer's footprint is calculated and stored:

| Measure | How | Unit |
|---|---|---|
| **Energy** | Best: **measured** GPU power during the answer (NVIDIA NVML / DCGM) × time × PUE. Fallback: **estimated** from tokens × energy per token. | Wh |
| **Carbon** | Energy × grid carbon intensity of that node's region at that hour | g CO₂ |
| **Cost** | Tokens × node's price per token (+ EmberCheck cost if used) | ₹ |
| **Renewable share** | From the region's live power breakdown | % |
| **CO₂ saved** | Carbon of the baseline choice − carbon of our choice | g CO₂ |
| **Time to first word** | Measured | ms |
| **Energy/carbon for cache hits** | Search + EmberCheck only (very small) | Wh, g CO₂ |

For a real GPU node, **measured** energy is the goal. When it isn't available,
the number is labelled **estimated**. Energy for AI answers served through an
outside API cannot be measured and is always labelled **modelled**.

## 11. Eco receipt and India map dashboard

### Eco receipt (under every answer)

```
┌──────────────────────────────────────────────────────────┐
│ Answered by: so-2 · Hyderabad · IN-SO                    │
│ Grid: 412 g CO₂/kWh · 38% renewable      [live · 14:00]  │
│ Energy: 0.62 Wh    Carbon: 0.26 g CO₂    Cost: ₹0.018    │
│ First word in: 310 ms                                    │
│ CO₂ saved vs fastest node: 0.11 g (30%)                  │
└──────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────┐
│ ♻ Reused a saved answer · checked by EmberCheck (p=0.93) │
│ Energy: 0.001 Wh   Carbon: 0.0004 g CO₂   Cost: ₹0.0001  │
│ CO₂ saved vs generating fresh: 0.35 g (99%)              │
└──────────────────────────────────────────────────────────┘
```
*(Numbers are only an example of the layout.)*

Each number carries its label: **live**, **measured**, **estimated** or
**modelled**.

### India map (live dashboard)

- **Map of India** split into the **5 grid regions**, each **coloured by its
  current carbon intensity** (green = clean, red = dirty), updated hourly.
- **15 node markers** at their cities, showing status (up/down) and load.
- **User marker** at the user's region.
- For every answer, an **animated line from user to the chosen node**, or a
  "reused from cache" badge when no node was used.
- **Hover a region:** carbon intensity, renewable %, time of reading, source label.
- **Hover a node:** load, queue, PUE, answers served today, CO₂ today.
- **Side panel totals:** answers today, % reused from cache, total energy, total
  CO₂, total CO₂ saved, average speed, wrong-answer rate vs budget.
- **24-hour chart:** carbon intensity of each region through the day, and
  where traffic went each hour.

**Map note:** for public use in India, the map must use **official Survey of
India–compliant boundaries**.

## 12. System architecture and tech stack

```
                 ┌───────────────────────────────────────────┐
  Users ───────▶ │  Web app (React)  +  India map dashboard  │
                 └──────────────────────┬────────────────────┘
                                        ▼
                 ┌───────────────────────────────────────────┐
                 │  API gateway (FastAPI)                    │
                 │  · location service (city/state, IP)      │
                 │  · rate limits, login                     │
                 └──────────────────────┬────────────────────┘
                                        ▼
       ┌─────────────────────────────────────────────────────────┐
       │  Decision engine                                        │
       │  · embedding → cache search → EmberCheck → formula      │
       └───────┬──────────────┬───────────────┬──────────────────┘
               ▼              ▼               ▼
      ┌──────────────┐ ┌─────────────┐ ┌───────────────────────┐
      │ Vector cache │ │ EmberCheck  │ │ Node registry +       │
      │ (Redis/      │ │ service     │ │ health checks         │
      │  Qdrant)     │ │             │ │ (load, queue, status) │
      └──────────────┘ └─────────────┘ └───────────┬───────────┘
                                                   ▼
      ┌─────────────────────────────────────────────────────────┐
      │ 15 inference nodes (5 regions × 3), same model on each  │
      │ vLLM + open model, GPU energy measured with NVML/DCGM   │
      └─────────────────────────────────────────────────────────┘

      ┌──────────────────────┐        ┌───────────────────────────┐
      │ Grid data service    │ ─────▶ │ Database (PostgreSQL +    │
      │ (hourly scheduler,   │        │ TimescaleDB): grid        │
      │  Electricity Maps)   │        │ history, receipts, logs   │
      └──────────────────────┘        └───────────────────────────┘
```

| Part | Technology (proposed) | Why |
|---|---|---|
| Frontend | React + TypeScript + Vite + Tailwind | Already used in the prototype |
| India map | MapLibre GL or Leaflet + India regions GeoJSON | Free, fast, supports coloured regions and animated lines |
| Charts | Recharts | Already used |
| API + decision engine | Python, FastAPI, Uvicorn | Already used; fast; async |
| Embeddings | Sentence-Transformers (`all-MiniLM-L6-v2` or better) | Small, runs on CPU |
| Vector cache | Redis (vector search) or Qdrant | Fast similarity search, shared by all servers, built-in expiry |
| EmberCheck | Fine-tuned cross-encoder + classifier (PyTorch, served with ONNX Runtime) | Our own model, fast on CPU |
| AI model on nodes | vLLM running an open model (e.g. Llama / Qwen / Mistral family) | Real control over hardware, so energy can be measured |
| Energy measurement | NVIDIA NVML / DCGM | Real GPU power readings |
| Grid data | Electricity Maps API, fetched hourly | India zone data |
| Scheduler | APScheduler or a cron job | Hourly fetch |
| Database | PostgreSQL + TimescaleDB | Time-series grid history and receipts |
| IP → location | MaxMind GeoLite2 (offline file) | No outside call per user; privacy-friendly |
| Monitoring | Prometheus + Grafana | Node health, speed, error rates |
| Deployment | Docker + Kubernetes (or Docker Compose for a small setup) | Same setup in every region |

**Main API endpoints:**

| Endpoint | Purpose |
|---|---|
| `POST /api/location` | Save the user's city/state (or detect from IP) → returns grid region |
| `POST /api/chat` | Send a question → streams the answer, then the decision and eco receipt |
| `GET /api/grid` | Current carbon, renewable % and source label for all 5 regions |
| `GET /api/nodes` | All 15 nodes with status, load and region |
| `GET /api/stats` | Totals for the dashboard (CO₂ saved, cache reuse %, etc.) |
| `GET /api/grid/history` | Past grid readings for charts |

## 13. Reliability, privacy and security

**Reliability:**
- **Node down:** health checks every few seconds; a down node is removed from
  choices at once and traffic moves to the next best.
- **Whole region down:** the formula simply picks another region.
- **Electricity Maps down:** fall back as in [section 6](#6-grid-data-service-hourly-carbon-data), with the label changed.
- **EmberCheck down:** reuse only near-identical matches (≥ 0.95) and send
  everything else to a node. Safe, just less reuse.
- **Cache down:** every question goes to a node. Slower and more carbon, but
  still works.

**Privacy (India's DPDP Act, 2023):**
- Ask for **consent** before using location.
- Store only **state and grid region**, never the raw IP address or exact location.
- **Personal questions are never saved** to the shared cache (EmberCheck Job 2
  plus pattern rules).
- Logs used for training are **anonymised**, and users can opt out.
- Users can **delete their data**.

**Security:**
- API keys (Electricity Maps, etc.) kept in a secrets manager, never in code.
- HTTPS everywhere; rate limits per user.
- The cache is **shared**, so admission is strict: one user's private data must
  never be shown to another user.

## 14. How we prove it works

We compare EmberFlow with simpler systems on the **same questions and the same
grid data**:

| System | What it does |
|---|---|
| **Nearest / fastest** | No cache; fastest node (what normal AI systems do) |
| **Greenest only** | No cache; cleanest region, ignoring speed |
| **Fixed-cut-off cache** | Cache with a fixed similarity cut-off (e.g. 0.83), no carbon |
| **EmberFlow** | Everything above |

**Measured for each:**

| Metric | Target for EmberFlow |
|---|---|
| CO₂ per answer | Lowest of all |
| Cost per answer | Lower than nearest/fastest |
| Average time to first word | Within target (e.g. ≤ 400 ms) |
| Wrong reused answers | ≤ budget ε (e.g. 5%) |
| Cache reuse rate | Higher than fixed cut-off, at the same or fewer wrong answers |
| EmberCheck calibration error | ≤ 0.05 |

Test data: real question logs (e.g. **ShareGPT** for realistic traffic) mixed
with **QQP** pairs (human-labelled correct/incorrect reuse), replayed over
**real Indian grid history** saved by the grid data service.

## 15. Current prototype vs final product

| Area | Prototype today | Final product |
|---|---|---|
| Regions | 4: Edge (India West), Poland, France, Texas | 5 India zones: IN-NO, IN-WE, IN-SO, IN-EA, IN-NE |
| Nodes | 1 simulated node per region | 3 real nodes per region (15 total) |
| Where answers come from | Always OpenAI `gpt-4o-mini`; region delay is simulated | Same open model on every node, really run there |
| User location | Fixed (India West) | City/state entry first, then IP lookup, user can change |
| Grid data | Electricity Maps, fetched on demand, cached 5 min; synthetic fallback | Scheduled hourly fetch, saved history, 4-level labelled fallback |
| Correctness checker | Jev (third-party, TypeSafe) | EmberCheck (our own, calibrated) |
| Cache | Simple in-memory list + file, NumPy search, no size limit | Redis/Qdrant vector cache, LRU + expiry, model-version aware |
| Routing | Greenest node within the speed limit (demo) | Full drift-plus-penalty formula with speed and wrong-answer counters, region → node |
| Energy | Modelled from tokens | Measured from GPU power where possible, labelled |
| Map | None | Live India map with regions, nodes and answer paths |
| Receipt | Carbon, energy, cost, speed, CO₂ saved | Same, in ₹, with source labels and cache details |

## 16. Glossary

| Term | Meaning |
|---|---|
| **Node** | A server group with GPUs that runs the AI model |
| **Region / zone** | One of India's 5 grid areas in Electricity Maps |
| **Carbon intensity** | CO₂ released per unit of electricity, in g CO₂/kWh. Lower = cleaner. |
| **PUE** | Power Usage Effectiveness: total data-centre power ÷ computer power. 1.0 is perfect. |
| **Embedding / meaning vector** | A list of numbers representing the meaning of a sentence |
| **Cosine similarity** | How close two meaning vectors are (1 = same meaning) |
| **Semantic cache** | A store of past answers found by meaning, not exact words |
| **Grey zone** | Similarity range where we are unsure, so EmberCheck decides |
| **Calibrated probability** | A score that matches reality: 0.8 means right about 80% of the time |
| **ECE** | Expected Calibration Error: how far scores are from reality |
| **Time to first word (TTFT)** | Time until the user sees the first part of the answer |
| **SLO** | Service Level Objective: the speed target we promise |
| **LRU** | Least Recently Used: when full, remove what hasn't been used longest |
| **TTL** | Time To Live: how long a cache entry stays valid |
| **Drift-plus-penalty** | Method that minimises cost while keeping long-run limits, using running "debt" counters |
| **ε (epsilon)** | Allowed long-run share of wrong reused answers |
