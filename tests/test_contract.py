"""Contract tests — the executable half of the Phase 0 freeze.

These assert the behaviours the frontend and the real agents will both depend
on. When the real control plane replaces the mock in Phase 2, this file should
run against it unchanged.
"""

from __future__ import annotations

import os

os.environ["EMBERFLOW_MOCK_NO_SIM"] = "1"

import pytest
from fastapi.testclient import TestClient

from contracts.catalog import MODEL_CATALOG
from contracts.common import NodeStatus
from contracts.events import Event, EventType, NodeHeartbeat, StreamReset
from mock import sim
from mock.main import app
from mock.routing import is_cache_hit
from mock.state import EventBus, world


@pytest.fixture()
def client():
    world.reset()
    with TestClient(app) as c:
        yield c
    world.reset()


@pytest.fixture()
def fast_pull(monkeypatch):
    monkeypatch.setattr(sim, "PULL_DURATION_S", 0.5)
    monkeypatch.setattr(sim, "PULL_TICK_S", 0.1)


# --------------------------------------------------------------------------
# Snapshot + catalog
# --------------------------------------------------------------------------

def test_snapshot_carries_seq_for_reconnect(client):
    body = client.get("/nodes").json()
    assert len(body["nodes"]) == 6
    assert len(body["regions"]) == 3
    assert "seq" in body, "clients need a seq to resume the stream without drift"


def test_catalog_exposes_friendly_names_only(client):
    models = client.get("/catalog").json()["models"]
    assert {m["name"] for m in models} == set(MODEL_CATALOG)
    # The tag is in the contract but the UI must never send one back as a name.
    assert all(":" not in m["name"] for m in models)


# --------------------------------------------------------------------------
# The allowlist boundary (section 6 of the plan)
# --------------------------------------------------------------------------

@pytest.mark.parametrize(
    "payload",
    [
        "llama3.2:3b-instruct-q4_K_M",  # a real tag, but not a friendly name
        "llama3.2-3b; rm -rf /",
        "../../etc/passwd",
        "",
    ],
)
def test_non_allowlisted_model_is_rejected(client, payload):
    r = client.post("/nodes/node-2/model", json={"model": payload})
    assert r.status_code == 400
    assert r.json()["detail"]["code"] == "model_not_allowlisted"


def test_memory_guard_states_the_actual_numbers(client):
    world.nodes["node-2"].mem_free_gb = 2.0
    r = client.post("/nodes/node-2/model", json={"model": "mistral-7b"})
    assert r.status_code == 409
    detail = r.json()["detail"]
    assert detail["code"] == "insufficient_memory"
    assert "5.1 GB" in detail["message"] and "2.0 GB" in detail["message"]


def test_offline_node_rejects_assignment(client):
    r = client.post("/nodes/node-6/model", json={"model": "llama3.2-1b"})
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "node_offline"


def test_assign_is_idempotent(client):
    r = client.post("/nodes/node-1/model", json={"model": "llama3.2-3b"})
    assert r.status_code == 202
    assert r.json()["detail"] == "already assigned"


def test_unload_returns_memory_and_clears_model(client):
    before = world.nodes["node-1"].mem_free_gb
    r = client.delete("/nodes/node-1/model")
    assert r.status_code == 202
    node = client.get("/nodes/node-1").json()
    assert node["assigned_model"] is None
    assert node["status"] == "registered"
    reclaimed = before + MODEL_CATALOG["llama3.2-3b"].mem_required_gb
    assert node["mem_free_gb"] == pytest.approx(min(reclaimed, node["mem_total_gb"]))
    assert node["mem_free_gb"] <= node["mem_total_gb"], "free memory can never exceed total"


# --------------------------------------------------------------------------
# Event stream
# --------------------------------------------------------------------------

def test_pull_streams_progress_to_completion(client, fast_pull):
    with client.websocket_connect("/events") as ws:
        assert client.post("/nodes/node-2/model", json={"model": "llama3.2-1b"}).status_code == 202

        pcts: list[float] = []
        statuses: list[str] = []
        for _ in range(60):
            event = Event.model_validate_json(ws.receive_text())
            payload = event.payload
            if payload.type == EventType.MODEL_PULL_PROGRESS:
                pcts.append(payload.pct)
            elif payload.type == EventType.NODE_STATUS:
                statuses.append(payload.status.value)
                if payload.status.value == "loaded":
                    break

    assert statuses == ["installing", "loaded"]
    assert pcts and pcts[-1] == 100.0
    assert pcts == sorted(pcts), "progress must never go backwards"


def test_every_event_carries_monotonic_seq(client, fast_pull):
    with client.websocket_connect("/events") as ws:
        client.post("/nodes/node-2/model", json={"model": "llama3.2-1b"})
        seqs = [Event.model_validate_json(ws.receive_text()).seq for _ in range(5)]
    assert seqs == sorted(seqs)
    assert len(set(seqs)) == len(seqs)


@pytest.mark.asyncio
async def test_replay_returns_the_gap():
    bus = EventBus()
    for i in range(10):
        await bus.publish(NodeHeartbeat(id=f"node-{i}", mem_free_gb=1, gpu_util=0, load=0))

    _, backlog = bus.subscribe(since=7)
    assert [e.seq for e in backlog] == [8, 9, 10]


@pytest.mark.asyncio
async def test_replay_beyond_buffer_forces_rehydration():
    """The drift-prevention guarantee: never silently skip events."""
    bus = EventBus()
    for i in range(700):  # buffer holds 512
        await bus.publish(NodeHeartbeat(id="node-1", mem_free_gb=1, gpu_util=0, load=0))

    _, backlog = bus.subscribe(since=3)
    assert len(backlog) == 1
    assert isinstance(backlog[0].payload, StreamReset)


# --------------------------------------------------------------------------
# Routing
# --------------------------------------------------------------------------

def test_cache_hit_is_deterministic_and_costs_nothing(client):
    first = client.post("/route", json={"prompt": "hello world", "src_region": "eu-north"}).json()
    second = client.post("/route", json={"prompt": "hello world", "src_region": "eu-north"}).json()
    assert first["cache_hit"] == second["cache_hit"]
    if first["cache_hit"]:
        assert first["chosen_node"] is None
        assert first["carbon_gco2"] == 0.0


def test_winner_is_the_lowest_scoring_eligible_node(client):
    prompt = next(p for p in (f"miss probe {i}" for i in range(200)) if not is_cache_hit(p))
    body = client.post("/route", json={"prompt": prompt, "src_region": "eu-north"}).json()
    assert body["cache_hit"] is False

    eligible = [c for c in body["candidates"] if c["rejected_reason"] is None]
    assert body["chosen_node"] == min(eligible, key=lambda c: c["score"])["node_id"]


def test_rejected_candidates_have_no_score(client):
    body = client.post("/route", json={"prompt": "anything at all", "src_region": "eu-north"}).json()
    for candidate in body["candidates"]:
        if candidate["rejected_reason"] is not None:
            assert candidate["score"] is None, "a rejected node must not look like the best one"
        else:
            assert candidate["score"] is not None


def test_offline_node_is_never_a_candidate(client):
    body = client.post("/route", json={"prompt": "anything at all", "src_region": "eu-north"}).json()
    offline = next(c for c in body["candidates"] if c["node_id"] == "node-6")
    assert offline["rejected_reason"] == "offline"


def test_no_eligible_node_fails_loudly(client):
    prompt = next(p for p in (f"miss probe {i}" for i in range(200)) if not is_cache_hit(p))
    for node in world.nodes.values():
        node.status = NodeStatus.OFFLINE

    r = client.post("/route", json={"prompt": prompt, "src_region": "eu-north"})
    assert r.status_code == 503
    assert r.json()["detail"]["code"] == "no_eligible_node"


def test_unknown_region_is_rejected(client):
    r = client.post("/route", json={"prompt": "hi", "src_region": "mars-1"})
    assert r.status_code == 400
