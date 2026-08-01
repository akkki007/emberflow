"""Mock control plane — Phase 0.

Implements the full REST + WebSocket contract with simulated nodes, so the
frontend can be built end to end before a single agent exists. Every response
model comes from ``contracts``; if this server drifts from the real control
plane, the shared types are what catch it.
"""

from __future__ import annotations

import asyncio
import contextlib
import os
import uuid
from typing import AsyncIterator

from fastapi import APIRouter, FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from contracts.api import (
    AssignModelRequest,
    CatalogResponse,
    NodeListResponse,
    RouteRequest,
    RouteResponse,
)
from contracts.catalog import MODEL_CATALOG, resolve
from contracts.common import NodeStatus
from contracts.entities import Node, Region
from contracts.events import RequestRouted, RouteHop, NodeStatusChanged
from mock import sim
from mock.routing import is_cache_hit, pick_winner, score_candidates
from mock.state import world


@contextlib.asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # Tests disable the jitter loop so memory-guard assertions are deterministic.
    if os.environ.get("EMBERFLOW_MOCK_NO_SIM") == "1":
        yield
        return

    task = asyncio.create_task(sim.heartbeat_loop(world))
    try:
        yield
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task


app = FastAPI(
    title="Emberflow Control Plane (mock)",
    version="0.1.0",
    description="Phase 0 mock. Same contract as the real control plane.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

api = APIRouter()


@api.get("/healthz")
async def healthz() -> dict[str, object]:
    return {"ok": True, "seq": world.bus.seq, "subscribers": world.bus.subscriber_count}


@api.get("/catalog", response_model=CatalogResponse)
async def get_catalog() -> CatalogResponse:
    """The allowlist. The UI's model dropdown is built from exactly this."""
    return CatalogResponse(models=list(MODEL_CATALOG.values()))


@api.get("/nodes", response_model=NodeListResponse)
async def list_nodes() -> NodeListResponse:
    """Full snapshot. Reconnecting clients call this, then resume at ``seq``."""
    return NodeListResponse(
        nodes=list(world.nodes.values()),
        regions=list(world.regions.values()),
        links=world.links,
        seq=world.bus.seq,
    )


@api.get("/nodes/{node_id}", response_model=Node)
async def get_node(node_id: str) -> Node:
    node = world.nodes.get(node_id)
    if node is None:
        raise HTTPException(404, detail={"code": "node_not_found", "message": f"no node {node_id}"})
    return node


@api.post("/nodes/{node_id}/model", status_code=202)
async def assign_model(node_id: str, body: AssignModelRequest) -> dict[str, str]:
    """Validate against the allowlist and memory headroom, then start the pull."""
    node = world.nodes.get(node_id)
    if node is None:
        raise HTTPException(404, detail={"code": "node_not_found", "message": f"no node {node_id}"})

    spec = resolve(body.model)
    if spec is None:
        raise HTTPException(
            400,
            detail={
                "code": "model_not_allowlisted",
                "message": f"'{body.model}' is not in the catalog",
            },
        )

    if node.status == NodeStatus.OFFLINE:
        raise HTTPException(
            409, detail={"code": "node_offline", "message": f"{node_id} is offline"}
        )

    # Idempotent: re-assigning what is already loading or loaded is a no-op.
    if node.assigned_model == spec.name and node.status in (
        NodeStatus.INSTALLING,
        NodeStatus.LOADED,
    ):
        return {"status": node.status.value, "model": spec.name, "detail": "already assigned"}

    if node.mem_free_gb < spec.mem_required_gb:
        raise HTTPException(
            409,
            detail={
                "code": "insufficient_memory",
                "message": (
                    f"{spec.name} needs {spec.mem_required_gb} GB, "
                    f"{node_id} has {node.mem_free_gb} GB free"
                ),
            },
        )

    existing = world.pulls.get(node_id)
    if existing is not None:
        existing.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await existing

    world.pulls[node_id] = asyncio.create_task(sim.run_pull(world, node_id, spec))
    return {"status": NodeStatus.INSTALLING.value, "model": spec.name, "detail": "pull started"}


@api.delete("/nodes/{node_id}/model", status_code=202)
async def unload_model(node_id: str) -> dict[str, str]:
    node = world.nodes.get(node_id)
    if node is None:
        raise HTTPException(404, detail={"code": "node_not_found", "message": f"no node {node_id}"})

    pull = world.pulls.get(node_id)
    if pull is not None:
        pull.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await pull

    previous = node.assigned_model
    if previous and (spec := resolve(previous)):
        node.mem_free_gb = round(min(node.mem_total_gb, node.mem_free_gb + spec.mem_required_gb), 2)

    node.assigned_model = None
    node.status = NodeStatus.REGISTERED
    await world.bus.publish(NodeStatusChanged(id=node_id, status=NodeStatus.REGISTERED))
    return {"status": NodeStatus.REGISTERED.value, "detail": f"unloaded {previous or 'nothing'}"}


@api.get("/regions", response_model=list[Region])
async def list_regions() -> list[Region]:
    return list(world.regions.values())


@api.post("/regions", response_model=Region, status_code=201)
async def create_region(region: Region) -> Region:
    if region.id in world.regions:
        raise HTTPException(
            409, detail={"code": "region_exists", "message": f"region {region.id} already exists"}
        )
    world.regions[region.id] = region
    return region


@api.post("/route", response_model=RouteResponse)
async def route(body: RouteRequest) -> RouteResponse:
    """Score candidates, pick a node, emit the animation event."""
    if body.src_region not in world.regions:
        raise HTTPException(
            400,
            detail={"code": "unknown_region", "message": f"no region {body.src_region}"},
        )

    request_id = f"req-{uuid.uuid4().hex[:8]}"
    candidates = score_candidates(world, body.src_region)

    if is_cache_hit(body.prompt):
        result = RouteResponse(
            request_id=request_id,
            cache_hit=True,
            chosen_node=None,
            path=[],
            latency_ms=3.0,
            carbon_gco2=0.0,
            candidates=candidates,
            completion="[mock] cached response",
        )
    else:
        winner = pick_winner(candidates)
        if winner is None:
            raise HTTPException(
                503,
                detail={
                    "code": "no_eligible_node",
                    "message": "every node is offline, saturated, or has no model loaded",
                },
            )

        node = world.nodes[winner.node_id]
        node.load += 1
        try:
            await asyncio.sleep(winner.latency_ms / 1000)
        finally:
            node.load -= 1

        result = RouteResponse(
            request_id=request_id,
            cache_hit=False,
            chosen_node=winner.node_id,
            path=[RouteHop(node_id=winner.node_id, latency_ms=winner.latency_ms)],
            latency_ms=winner.latency_ms,
            carbon_gco2=winner.carbon_gco2,
            candidates=candidates,
            completion=f"[mock] completion from {node.assigned_model} on {node.id}",
        )

    await world.bus.publish(
        RequestRouted(
            request_id=result.request_id,
            src_region=body.src_region,
            path=result.path,
            chosen_node=result.chosen_node,
            latency_ms=result.latency_ms,
            carbon_gco2=result.carbon_gco2,
            cache_hit=result.cache_hit,
        )
    )
    return result


app.include_router(api)


@app.websocket("/events")
async def events(
    websocket: WebSocket,
    since: int | None = Query(
        default=None,
        description="Last seq the client saw. Replays the gap, or sends stream.reset.",
    ),
) -> None:
    await websocket.accept()
    queue, backlog = world.bus.subscribe(since)
    try:
        for event in backlog:
            await websocket.send_text(event.model_dump_json())
        while True:
            event = await queue.get()
            await websocket.send_text(event.model_dump_json())
    except WebSocketDisconnect:
        pass
    finally:
        world.bus.unsubscribe(queue)
