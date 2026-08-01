"""REST request and response bodies for the control plane."""

from __future__ import annotations

from pydantic import BaseModel, Field

from contracts.catalog import ModelSpec
from contracts.entities import Link, Node, Region
from contracts.events import RouteHop


class AssignModelRequest(BaseModel):
    model: str = Field(
        description="Friendly name from the catalog. Rejected if not allowlisted.",
        examples=["llama3.2-3b"],
    )


class NodeListResponse(BaseModel):
    """Full state snapshot. Clients re-hydrate from this after a stream reset."""

    nodes: list[Node]
    regions: list[Region]
    links: list[Link]
    seq: int = Field(
        description="Sequence this snapshot reflects; reconnect to /events?since=<seq>."
    )


class CatalogResponse(BaseModel):
    models: list[ModelSpec]


class RouteRequest(BaseModel):
    prompt: str = Field(min_length=1)
    src_region: str


class CandidateScore(BaseModel):
    """One row of the decision engine's working. Logged, and shown in the UI."""

    node_id: str
    latency_ms: float
    carbon_gco2: float
    cost_usd: float
    score: float | None = Field(
        default=None,
        description="Blended cost; lower wins. None when the node was rejected — a "
        "rejected node has no score, and 0.0 would read as the best one.",
    )
    rejected_reason: str | None = None


class RouteResponse(BaseModel):
    request_id: str
    cache_hit: bool
    chosen_node: str | None
    path: list[RouteHop]
    latency_ms: float
    carbon_gco2: float
    candidates: list[CandidateScore]
    completion: str | None = None


class ErrorResponse(BaseModel):
    code: str = Field(examples=["insufficient_memory", "model_not_allowlisted"])
    message: str = Field(
        description="Shown to the user verbatim; state the actual numbers.",
        examples=["needs 6.0 GB, node-3 has 5.4 GB free"],
    )
