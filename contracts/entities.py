"""The three entities in the data model. Everything else is derived from these."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from contracts.common import Accelerator, CarbonSource, NodeStatus, NodeType


class Position(BaseModel):
    """Topology-view layout only. The map view uses the region's lat/lng."""

    x: float
    y: float


class Region(BaseModel):
    id: str = Field(examples=["eu-north"])
    name: str = Field(examples=["EU-North (Stockholm)"])
    lat: float
    lng: float
    carbon_gco2_kwh: float = Field(
        description="Grid carbon intensity, grams CO2 per kWh.", ge=0
    )
    carbon_source: CarbonSource = CarbonSource.ESTIMATED
    carbon_updated_at: datetime | None = None
    price_usd_kwh: float = Field(ge=0)


class Node(BaseModel):
    id: str = Field(examples=["node-3"])
    name: str = Field(examples=["edge-sto-01"])
    region_id: str
    type: NodeType

    accelerator: Accelerator = Accelerator.CPU
    accelerator_name: str | None = Field(
        default=None, examples=["NVIDIA RTX 3060", "Apple M2", "CPU (12 cores)"]
    )
    mem_total_gb: float = Field(
        ge=0, description="VRAM when accelerated, system RAM on CPU nodes."
    )
    mem_free_gb: float = Field(ge=0)

    status: NodeStatus = NodeStatus.OFFLINE
    assigned_model: str | None = Field(
        default=None, description="Friendly model name from the catalog, never a raw tag."
    )

    gpu_util: float = Field(default=0.0, ge=0, le=100)
    load: int = Field(default=0, ge=0, description="In-flight inference requests.")
    max_concurrency: int = Field(default=2, ge=1)

    tunnel_url: str | None = None
    last_heartbeat: datetime | None = None

    pos: Position


class Link(BaseModel):
    """A weighted edge between two nodes, used by the decision engine."""

    model_config = ConfigDict(populate_by_name=True)

    from_node: str = Field(alias="from")
    to_node: str = Field(alias="to")
    latency_ms: float = Field(ge=0)
    bandwidth_mbps: float = Field(ge=0)
