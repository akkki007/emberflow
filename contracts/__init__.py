"""Single source of truth for the API and event contract.

Both the control plane and the node agent import these models directly; the
frontend consumes them as generated TypeScript via ``scripts/export_openapi.py``.
Nothing in this package may import from ``mock``, ``control_plane`` or ``agent``.
"""

from contracts.api import (
    AssignModelRequest,
    CandidateScore,
    CatalogResponse,
    ErrorResponse,
    NodeListResponse,
    RouteRequest,
    RouteResponse,
)
from contracts.catalog import MODEL_CATALOG, ModelSpec, resolve
from contracts.common import Accelerator, CarbonSource, NodeStatus, NodeType
from contracts.entities import Link, Node, Position, Region
from contracts.events import (
    Event,
    EventType,
    ModelPullProgress,
    NodeHeartbeat,
    NodeStatusChanged,
    RequestRouted,
    RouteHop,
    StreamReset,
)

__all__ = [
    "Accelerator",
    "AssignModelRequest",
    "CandidateScore",
    "CarbonSource",
    "CatalogResponse",
    "ErrorResponse",
    "Event",
    "EventType",
    "Link",
    "MODEL_CATALOG",
    "ModelPullProgress",
    "ModelSpec",
    "Node",
    "NodeHeartbeat",
    "NodeListResponse",
    "NodeStatus",
    "NodeStatusChanged",
    "NodeType",
    "Position",
    "Region",
    "RequestRouted",
    "RouteHop",
    "RouteRequest",
    "RouteResponse",
    "StreamReset",
    "resolve",
]
