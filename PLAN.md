# EDI Node Visualization & Control Platform — Build Plan

A web platform to manage region-dispersed inference nodes, assign a local LLM to each node, and visualize request routing across an edge–cloud continuum. This drives **real** nodes (Ollama under k3s), with two synchronized views: an abstract topology graph and a geographic map.

---

## 0. The core principle

The whole design hangs off one rule:

> **The browser only ever talks to the control plane. It never touches a node directly.**

"Install Llama on node 3" is not the browser SSHing anywhere — it's a message to the control plane, which commands node 3's agent to do it. That separation is the security model and the thing that keeps the frontend simple.

The second rule:

> **Freeze the API + event contract before building UI or agents.**

Everything is built against the contract. It lets you stub a mock server so frontend work isn't blocked while real agents come online, and it means "simulation" and "real" are the same app pointed at different backends.

---

## 1. System architecture

```
┌─────────────────────────────────────────────────────────┐
│  BROWSER  — React                                         │
│  • Topology view (React Flow)                             │
│  • Map view (MapLibre + deck.gl)                          │
│  • Node inspector, model assignment, request console      │
└───────────────┬───────────────────────────────────────────┘
                │  REST (commands)  +  WebSocket (live events)
┌───────────────▼───────────────────────────────────────────┐
│  CONTROL PLANE  — FastAPI                                  │
│  • Node registry + heartbeats                             │
│  • Model allowlist + assign/unload orchestration          │
│  • Semantic cache (FAISS)                                 │
│  • Decision engine (blended-cost routing)                 │
│  • Carbon feed (ElectricityMaps) + event fan-out          │
└───────────────┬───────────────────────────────────────────┘
                │  authenticated commands (behind Cloudflare Access)
┌───────────────▼───────────────────────────────────────────┐
│  NODE AGENT  — per node, containerized under k3s          │
│  • Registers (id, region, VRAM, tunnel URL)               │
│  • Heartbeat (GPU util, free VRAM, load)                  │
│  • Pulls / unloads models on command                      │
│  • Exposes /infer, proxies to local Ollama                │
└───────────────┬───────────────────────────────────────────┘
                │  local
┌───────────────▼───────────────────────────────────────────┐
│  OLLAMA + model  (e.g. llama3.2:3b-instruct-q4_K_M)       │
└───────────────────────────────────────────────────────────┘
```

**Why this shape:** the browser is a live view over an event stream; the control plane is the only component with authority; agents are dumb executors that only pull from an allowlist. A compromised or buggy frontend can't do anything the control plane doesn't permit.

---

## 2. Data model (the spine)

Three entities. Everything else (requests, packets, metrics) is derived. Shared by every layer — define once.

```jsonc
// Region
{
  "id": "eu-north",
  "name": "EU-North (Stockholm)",
  "lat": 59.33, "lng": 18.06,
  "carbon_gco2_kwh": 30,        // live, from ElectricityMaps
  "price_usd_kwh": 0.12
}

// Node
{
  "id": "node-3",
  "name": "edge-sto-01",
  "region_id": "eu-north",
  "type": "edge",               // edge | cloud
  "vram_total_gb": 6,
  "vram_free_gb": 5.4,
  "status": "loaded",           // offline | registered | installing | loaded | error
  "assigned_model": "llama3.2-3b-q4",
  "tunnel_url": "https://node3.trycloudflare.com",
  "pos": { "x": 420, "y": 180 } // topology layout only
}

// Link  (edge weight for routing)
{
  "from": "node-3",
  "to": "node-7",
  "latency_ms": 24,
  "bandwidth_mbps": 100
}
```

---

## 3. API contract (freeze this first)

### REST

| Method | Path | Purpose |
|---|---|---|
| GET | `/nodes` | List all nodes + status |
| GET | `/nodes/{id}` | Node detail |
| POST | `/nodes/{id}/model` | Assign & pull a model `{ model }` |
| DELETE | `/nodes/{id}/model` | Unload the model |
| GET / POST | `/regions` | List / create regions |
| POST | `/route` | Submit an inference request `{ prompt, src_region }` |

### WebSocket `/events` (server → client)

| Event | Payload |
|---|---|
| `node.heartbeat` | `{ id, vram_free_gb, gpu_util, load }` |
| `node.status` | `{ id, status, progress? }` |
| `model.pull.progress` | `{ id, model, pct }` |
| `request.routed` | `{ path[], chosen_node, latency_ms, carbon_gco2, cache_hit }` |

The frontend is essentially a rendering of this event stream. Both views subscribe to the same socket, so a routed request animates in whichever tab is open.

---

## 4. The two views (one store, two renderers)

| | Topology view | Map view |
|---|---|---|
| Library | React Flow | MapLibre GL + deck.gl |
| Nodes | Custom node cards with ports + inline status | Points at real region coords |
| Regions | Group containers | Region tint by live carbon intensity |
| Requests | Token animating edge → edge | deck.gl arcs src → chosen node |
| Best for | Editing topology, node management | Geography, carbon story, demos |

Both read the same Zustand store, hydrated from `GET /nodes` and kept live by the WebSocket.

---

## 5. Request routing (the "packet switching", reframed)

Don't do OSI-layer packet switching against real machines — you want **inference-request routing**, which is the actual EDI contribution and better to visualize:

1. Request enters (`POST /route`) from a user or a region.
2. Control plane checks the **semantic cache** (FAISS over embeddings).
   - **Hit** → served without hitting a node. Animate a short local loop, badge `cache hit · ~0 gCO₂`.
   - **Miss** → continue.
3. **Decision engine** scores candidate nodes by blended cost `f(latency, carbon, $)`, picks one.
4. Request travels `src → chosen node → back`; animate the arc with **real measured** latency and computed carbon.

For genuine multi-hop (relay through intermediate nodes), define it as an **overlay path** in the control plane and animate each hop — but call it overlay routing, not packet switching.

---

## 6. Model-assignment flow (install LLM per node)

1. User selects a node, picks a model from the dropdown.
2. Frontend → `POST /nodes/{id}/model { model: "llama3.2-3b-q4" }`.
3. Control plane validates against the **model allowlist** and checks VRAM headroom.
4. Control plane commands the agent; agent runs `ollama pull llama3.2:3b-instruct-q4_K_M`.
5. Progress streams back as `model.pull.progress` → node shows a progress ring → flips to `loaded`.

> **Never let a browser string reach a shell.** Friendly names map to exact Ollama tags *server-side*; the agent only pulls from the allowlist. This is the one place a mistake is genuinely dangerous.

---

## 7. Phased build plan

### Phase 0 — Contract & mock
**Goal:** lock the API + event schema; unblock parallel work.
**Deliverables:** OpenAPI/JSON schema for §2–3; a mock FastAPI server returning fake nodes and fake pull progress.
**Done when:** frontend can develop fully against the mock.

### Phase 1 — Node agent MVP (one real box)
**Goal:** one real node talks to the control plane.
**Deliverables:** agent that registers, heartbeats, pulls a model, and serves `/infer` via Ollama.
**Done when:** you can pull a model and run inference through the agent by hand.

### Phase 2 — Control plane core
**Goal:** authority + live fan-out.
**Deliverables:** registry, `/nodes`, model assign/unload, WebSocket `/events`, wired to the one agent.
**Done when:** assigning a model from an HTTP client drives the real pull and streams progress.

### Phase 3 — Topology view (real endpoints)
**Goal:** manage a real node from the UI.
**Deliverables:** React Flow graph, node inspector, model assignment end-to-end on one node.
**Done when:** you install a model on a real node by clicking in the browser.

### Phase 4 — Map view
**Goal:** geographic view over the same store.
**Deliverables:** MapLibre + deck.gl, nodes at region coords, region tint hooked to carbon feed.
**Done when:** both tabs show the same live state.

### Phase 5 — Routing + cache + decision engine
**Goal:** the EDI core.
**Deliverables:** `/route`, semantic cache, blended-cost scoring; requests animate with real metrics in both views.
**Done when:** a request shows cache hit/miss, chosen node, real latency, and carbon.

### Phase 6 — Scale out
**Goal:** N nodes across regions.
**Deliverables:** multi-node k3s deployment, per-region carbon feed, resilience under node churn.
**Done when:** you can add/remove nodes live and routing adapts.

---

## 8. Things to note during development

- **Auth between agent and control plane** — shared token or mTLS, behind Cloudflare Access. Agents authenticate; the browser authenticates separately to the control plane. Never trust an unauthenticated register call.
- **Model allowlist** — friendly-name → exact Ollama tag mapping lives server-side. Reject anything not on the list. No user string ever reaches a shell.
- **VRAM guard** — before assigning, check `vram_free_gb` against the model's footprint. Reject with a clear reason ("needs 6 GB, node has 5.4 GB free") rather than letting the pull fail cryptically.
- **Idempotent, resumable pulls** — a pull can take minutes. Make assign idempotent, stream progress, set timeouts, and handle a reconnect mid-pull without restarting.
- **Node going dark** — heartbeats have a TTL; on miss, mark `offline`, drop it from routing candidates, and fail in-flight requests gracefully with a retry to another node.
- **Backpressure** — a node can only run so many concurrent inferences. Track load in the heartbeat; the decision engine should avoid saturated nodes.
- **Event replay on reconnect** — when a browser reconnects, send current full state (`GET /nodes`) then resume the stream, so the UI doesn't drift.
- **Clock & metrics honesty** — measure latency at the control plane boundary and label whether carbon is live or cached; don't animate fake numbers once you're on real infra.
- **Observability** — log every command (who assigned what to which node) and every routing decision (candidates, scores, winner). This is also your research data.

---

## 9. Tech stack

| Layer | Choice | Notes |
|---|---|---|
| Frontend graph | React + React Flow | Node editor UX, ports, detail panels |
| Frontend map | MapLibre GL + deck.gl | Arcs for requests, carbon tint |
| Frontend state | Zustand | Single store, hydrated + live via WS |
| Animation | framer-motion | Packet/request motion on the graph |
| Control plane | FastAPI + WebSocket/SSE | Registry, routing, cache, fan-out |
| Registry store | SQLite → Postgres | Start small |
| Pub/sub | Redis (optional) | Multi-instance event fan-out |
| Cache | FAISS | Semantic cache over embeddings |
| Node runtime | Ollama + thin agent | Agent = FastAPI or small Go binary |
| Orchestration | k3s | Per-node agent deployment |
| Reach | Cloudflare Tunnel + Access | Expose + authenticate nodes |
| Carbon data | ElectricityMaps | Per-region intensity |

---

## 10. Start here

Freeze the **API + event contract (§3)** and stand up the **mock server (Phase 0)**. Everything else — agent, control plane, both views — is built against it, so getting it right first is what keeps the project from turning into a rewrite.
