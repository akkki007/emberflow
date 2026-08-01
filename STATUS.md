# Project Status

Working record of where the build actually is. Updated only after the phase's
"done when" is confirmed — see [PLAN.md](PLAN.md) §7 for the phase definitions.

**Last updated:** 2026-08-01
**Current phase:** 1 — Node agent MVP (not started)
**Last completed:** Phase 0 — Contract & mock

---

## Phase board

| Phase | Goal | Status |
|---|---|---|
| 0 | Contract & mock | ✅ Complete — 2026-08-01 |
| 1 | Node agent MVP (one real box) | ⬜ Not started |
| 2 | Control plane core | ⬜ Not started |
| 3 | Topology view (real endpoints) | ⬜ Not started |
| 4 | Map view | ⬜ Not started |
| 5 | Routing + cache + decision engine | ⬜ Not started |
| 6 | Scale out | ⬜ Not started |

---

## Phase 0 — Contract & mock ✅

**Done when:** frontend can develop fully against the mock. — **Met.**

Delivered:

- [x] `contracts/` — pydantic models split across `common`, `entities`, `events`,
      `api`, `catalog`; the single source of truth for every layer
- [x] `contracts/openapi.json` + `contracts/events.schema.json` — generated and
      committed so contract changes surface as reviewable diffs
- [x] `mock/` — full REST + WebSocket implementation with simulated nodes,
      heartbeats, and streaming pull progress
- [x] `tests/test_contract.py` — 20 tests, all passing, 0 skipped
- [x] `web/package.json` — TypeScript type-generation pipeline
- [x] `scripts/export_openapi.py`, `Makefile`, `README.md`

Verified: 20/20 tests pass; live server serves 6 nodes across 3 regions; a model
assignment streams progress 0→100 and flips the node to `loaded`.

### Decisions made in Phase 0 (these are now contract)

1. **Memory, not VRAM** — `mem_total_gb` / `mem_free_gb` + `accelerator`
   (`cuda`/`rocm`/`metal`/`cpu`). Replaces the plan's `vram_*` fields so CPU-only
   nodes use the same headroom check instead of reading 0 and rejecting everything.
2. **`seq` on every event** — envelope is `{seq, ts, payload}`. Makes §8's
   "event replay on reconnect" implementable; `stream.reset` forces re-hydration
   rather than silent drift.
3. **Allowlist is data** — `contracts/catalog.py` maps friendly name → Ollama tag
   → memory footprint. Enforced before any agent is contacted.

### Added beyond the plan's Phase 0 scope

- `GET /catalog` — the UI's model dropdown must be built from the allowlist, not a
  hardcoded frontend list, or the §6 boundary leaks.
- `RouteResponse.candidates` — every scored node with latency, carbon, cost, and
  rejection reason. Makes the UI's explanation panel and §8's research log the
  same artifact.

---

## Phase 1 — Node agent MVP ⬜ NEXT

**Goal:** one real node talks to the control plane.
**Done when:** you can pull a model and run inference through the agent by hand.

Planned:

- [ ] `agent/` — FastAPI service that registers, heartbeats, pulls, serves `/infer`
- [ ] `POST /nodes/register` added to the contract (does not exist yet)
- [ ] `/infer` request/response shape frozen in `contracts/`
- [ ] Agent↔control-plane auth (bearer token to start)
- [ ] Agent proxies to local Ollama and returns a real completion

### Open decisions — blocking, needed before the agent is built

1. **Auth mechanism.** PLAN §8 says shared token or mTLS behind Cloudflare Access.
   Recommendation: bearer token in an `Authorization` header for Phase 1 — enough
   to be real, and swapping to mTLS later doesn't change the contract shape.
   Registration is the one endpoint where getting this wrong matters most.
2. **`/infer` shape.** Agent-side, so out of Phase 0 scope, but Phase 1 needs it
   frozen the same way. Streaming or single response? Streaming matters for the
   demo but complicates the contract.

---

## Environment

| Component | Status |
|---|---|
| Python 3.11.9 | ✅ venv at `.venv/`, project installed editable |
| Node 20.19.6 / npm 11 | ✅ `web/` deps not installed yet |
| Docker 29.2.1 | ✅ unused so far |
| Ollama 0.32.5 | ✅ `qwen2.5-coder:1.5b` pulled locally |
| NVIDIA GPU | ❌ none — this box registers as `accelerator: "cpu"` |
| Second node / VM | ❌ needed for Phase 6 |
| Cloudflare account | ❌ needed for Phase 1 auth / Phase 6 reach |
| ElectricityMaps key | ❌ needed for Phase 4 carbon feed |

---

## Deferred (deliberately, with reason)

- **k3s** — Phase 6 infrastructure. Agents run as plain processes/containers
  through Phase 5; introducing k3s early adds a debugging surface between you and
  the thing being tested.
- **FAISS semantic cache** — Phase 5. Currently a deterministic hash stub in
  `mock/routing.py`. The decision engine is the actual EDI contribution and should
  be built first; semantic caching is a well-understood add-on.
- **React app** — Phase 3. Only the type-generation pipeline exists in `web/`.
- **Postgres / Redis** — the mock holds state in memory. SQLite lands in Phase 2.

---

## How to resume

```bash
.venv/Scripts/python -m uvicorn mock.main:app --reload --port 8000   # mock, /docs
.venv/Scripts/python -m pytest -q                                    # 20 tests
.venv/Scripts/python scripts/export_openapi.py                       # after contract edits
```
