# Emberflow

EDI node visualization & control platform.

- [PLAN.md](PLAN.md) — the full design and phase definitions
- [STATUS.md](STATUS.md) — where the build actually is right now

**Current phase: 0 — contract & mock (complete).**

---

## Layout

```
contracts/        Single source of truth: pydantic models + generated schemas
mock/             Phase 0 mock control plane (simulated nodes)
scripts/          Schema export
tests/            Contract tests — run against the real control plane in Phase 2
web/              Frontend (types pipeline only so far)
```

Nothing in `contracts/` may import from `mock/`, and later from `control-plane/` or
`agent/`. That one rule is what keeps the contract a contract.

## Running

```bash
python -m venv .venv
.venv/Scripts/python -m pip install -e ".[dev]"    # Windows; use bin/ on POSIX

.venv/Scripts/python -m uvicorn mock.main:app --reload --port 8000
.venv/Scripts/python -m pytest -q
```

Interactive API docs at <http://127.0.0.1:8000/docs>.

## After changing anything in `contracts/`

```bash
.venv/Scripts/python scripts/export_openapi.py     # regenerate committed schemas
cd web && npm run gen:types                        # regenerate TypeScript types
```

`contracts/openapi.json` and `contracts/events.schema.json` are committed on purpose:
a contract change should show up as a reviewable diff. Never hand-write the
TypeScript types — drift between the two sides is the exact failure this phase exists
to prevent.

---

## The contract

### REST

| Method | Path | Notes |
|---|---|---|
| `GET` | `/nodes` | Full snapshot: nodes, regions, links, **and `seq`** |
| `GET` | `/nodes/{id}` | Node detail |
| `POST` | `/nodes/{id}/model` | Assign & pull. `202`, or `400`/`409` with a reason |
| `DELETE` | `/nodes/{id}/model` | Unload, reclaim memory |
| `GET` | `/catalog` | The allowlist — the UI's model dropdown |
| `GET`/`POST` | `/regions` | List / create |
| `POST` | `/route` | Submit an inference request |
| `GET` | `/healthz` | Liveness, current `seq`, subscriber count |

### WebSocket `/events`

Every message is an `Event` envelope: `{ seq, ts, payload }`, where `payload.type`
is one of `node.heartbeat`, `node.status`, `model.pull.progress`, `request.routed`,
`stream.reset`.

Reconnect with `/events?since=<last seq>`. The server replays the gap from a
512-event buffer, or sends `stream.reset` if the gap is too wide — at which point
the client must re-hydrate from `GET /nodes` and resume at the `seq` it returns.
Clients must never silently skip events.

---

## Three decisions made in this phase

**Memory, not VRAM.** The plan spoke only of `vram_*`. Nodes report
`mem_total_gb` / `mem_free_gb` plus an `accelerator` field (`cuda`/`rocm`/`metal`/
`cpu`), so a CPU-only node uses the same headroom check instead of reading 0 VRAM
and rejecting everything.

**`seq` on every event.** Section 8's "event replay on reconnect" is
unimplementable without it. It is in the envelope from day one.

**The allowlist is data.** [contracts/catalog.py](contracts/catalog.py) maps
friendly name → exact Ollama tag → memory footprint. A browser only ever sends the
friendly name; the tag exists server-side only. This is the section 6 boundary, and
it is enforced before an agent is ever contacted.

## What the tests pin down

[tests/test_contract.py](tests/test_contract.py) asserts the behaviours both the
frontend and the real agents will depend on — allowlist rejection (including shell
metacharacters and raw tags), the memory guard quoting real numbers, assign
idempotency, monotonic `seq`, progress that never goes backwards, replay and forced
re-hydration, and that a rejected routing candidate has `score: null` rather than
`0.0` (which would read as the best node).

These are written against the contract, not the mock. In Phase 2 they should run
unchanged against the real control plane.

---

## Next: Phase 1 — node agent MVP

Build the agent against this contract. `ollama` is already installed locally with
`qwen2.5-coder:1.5b`, so the first real node can be this machine. Note it has no
NVIDIA GPU — it registers as `accelerator: "cpu"`, which the contract already
handles.
