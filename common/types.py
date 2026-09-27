"""Shared contract between the simulator, the Docker testbed and the dashboard.

Every policy consumes a `SystemState` and returns an `Action`. Both engines
build the same state, so a policy never knows which one it is running in.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum


class Source(str, Enum):
    CHAT = "chat"  # ShareGPT first turns: realistic traffic, no ground truth
    PARAPHRASE = "paraphrase"  # QQP pairs: ground truth for reuse correctness


@dataclass(frozen=True)
class Request:
    request_id: int
    prompt: str
    prompt_tokens: int
    output_tokens: int
    # Virtual clock in seconds since trace start. Drives carbon lookups.
    sim_time: float
    source: Source
    # QQP bookkeeping: requests sharing a pair_id are the two questions of one
    # labelled pair; pair_label says whether reusing one for the other is right.
    pair_id: int | None = None
    pair_label: bool | None = None


@dataclass
class NodeInfo:
    name: str
    rtt_ms: float
    servers: int
    # Requests per second one server completes for a median-length answer.
    service_rate: float
    cost_per_1k_tokens: float
    queue_depth: int = 0  # live: filled by the engine each step


@dataclass(frozen=True)
class Candidate:
    entry_id: int
    cosine: float
    # Jev's probability that the cached answer is correct for the new prompt.
    # None outside the grey zone, where the engine uses 1.0 (auto-hit) or 0.0.
    p_correct: float | None = None


@dataclass
class SystemState:
    request: Request
    nodes: list[NodeInfo]
    candidates: list[Candidate] = field(default_factory=list)
    Q: float = 0.0  # virtual queue: false-hit debt
    Z: float = 0.0  # virtual queue: latency-over-SLO debt
    carbon_now: dict[str, float] = field(default_factory=dict)  # gCO2/kWh per node


class ActionKind(str, Enum):
    CACHE = "cache"
    ROUTE = "route"


@dataclass(frozen=True)
class Action:
    kind: ActionKind
    entry_id: int | None = None  # set when kind == CACHE
    region: str | None = None  # set when kind == ROUTE
    admit: bool = False  # admit the routed answer into the cache
    evict: tuple[int, ...] = ()


@dataclass(frozen=True)
class Event:
    """One row of the dashboard event stream (live WebSocket and replay REST)."""

    request_id: int
    sim_time: float
    cosine: float | None
    jev_p: float | None
    action: str  # "cache" | "jev_cache" | "route"
    region: str | None
    latency_ms: float
    carbon_g: float
    cost: float
    Q: float
    Z: float
