"""WebSocket event contract for ``/events`` (server -> client).

Every event travels inside :class:`Event`, which carries a monotonic ``seq``.
The sequence number is what makes reconnect-without-drift possible: a client
reconnects with ``?since=<last seq>`` and the server either replays the gap or
tells it to re-hydrate from ``GET /nodes``.
"""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Annotated, Literal, Union

from pydantic import BaseModel, Field

from contracts.common import NodeStatus


class EventType(str, Enum):
    NODE_HEARTBEAT = "node.heartbeat"
    NODE_STATUS = "node.status"
    MODEL_PULL_PROGRESS = "model.pull.progress"
    REQUEST_ROUTED = "request.routed"
    STREAM_RESET = "stream.reset"


class NodeHeartbeat(BaseModel):
    type: Literal[EventType.NODE_HEARTBEAT] = EventType.NODE_HEARTBEAT
    id: str
    mem_free_gb: float
    gpu_util: float
    load: int


class NodeStatusChanged(BaseModel):
    type: Literal[EventType.NODE_STATUS] = EventType.NODE_STATUS
    id: str
    status: NodeStatus
    progress: float | None = Field(default=None, ge=0, le=100)
    reason: str | None = Field(
        default=None, description="Human-readable cause, set on error transitions."
    )


class ModelPullProgress(BaseModel):
    type: Literal[EventType.MODEL_PULL_PROGRESS] = EventType.MODEL_PULL_PROGRESS
    id: str
    model: str
    pct: float = Field(ge=0, le=100)


class RouteHop(BaseModel):
    node_id: str
    latency_ms: float


class RequestRouted(BaseModel):
    type: Literal[EventType.REQUEST_ROUTED] = EventType.REQUEST_ROUTED
    request_id: str
    src_region: str
    path: list[RouteHop]
    chosen_node: str | None
    latency_ms: float
    carbon_gco2: float
    cache_hit: bool


class StreamReset(BaseModel):
    """The requested ``since`` seq fell outside the replay buffer.

    The client must re-hydrate from ``GET /nodes`` before trusting the stream.
    """

    type: Literal[EventType.STREAM_RESET] = EventType.STREAM_RESET
    reason: str = "replay buffer exhausted; re-hydrate from GET /nodes"


EventPayload = Annotated[
    Union[
        NodeHeartbeat,
        NodeStatusChanged,
        ModelPullProgress,
        RequestRouted,
        StreamReset,
    ],
    Field(discriminator="type"),
]


class Event(BaseModel):
    """Envelope for everything sent over ``/events``."""

    seq: int = Field(ge=0, description="Monotonic per control-plane process.")
    ts: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    payload: EventPayload
