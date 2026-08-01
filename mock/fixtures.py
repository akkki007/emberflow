"""Seed topology for the mock control plane.

Deliberately mixed: GPU and CPU nodes, edge and cloud, a wide carbon spread
between regions so the decision engine has something real to trade off.
"""

from __future__ import annotations

from contracts.common import Accelerator, CarbonSource, NodeStatus, NodeType
from contracts.entities import Link, Node, Position, Region

REGIONS: list[Region] = [
    Region(
        id="eu-north",
        name="EU-North (Stockholm)",
        lat=59.33,
        lng=18.06,
        carbon_gco2_kwh=30,
        carbon_source=CarbonSource.ESTIMATED,
        price_usd_kwh=0.12,
    ),
    Region(
        id="us-east",
        name="US-East (Virginia)",
        lat=38.83,
        lng=-77.31,
        carbon_gco2_kwh=380,
        carbon_source=CarbonSource.ESTIMATED,
        price_usd_kwh=0.09,
    ),
    Region(
        id="ap-south",
        name="AP-South (Mumbai)",
        lat=19.08,
        lng=72.88,
        carbon_gco2_kwh=640,
        carbon_source=CarbonSource.ESTIMATED,
        price_usd_kwh=0.07,
    ),
]

NODES: list[Node] = [
    Node(
        id="node-1",
        name="edge-sto-01",
        region_id="eu-north",
        type=NodeType.EDGE,
        accelerator=Accelerator.CUDA,
        accelerator_name="NVIDIA RTX 3060",
        mem_total_gb=6.0,
        mem_free_gb=3.0,  # 6.0 total less the 3.0 GB llama3.2-3b already resident
        status=NodeStatus.LOADED,
        assigned_model="llama3.2-3b",
        max_concurrency=2,
        tunnel_url="https://node1.example-tunnel.com",
        pos=Position(x=120, y=80),
    ),
    Node(
        id="node-2",
        name="edge-sto-02",
        region_id="eu-north",
        type=NodeType.EDGE,
        accelerator=Accelerator.CPU,
        accelerator_name="CPU (12 cores)",
        mem_total_gb=16.0,
        mem_free_gb=11.2,
        status=NodeStatus.REGISTERED,
        max_concurrency=1,
        tunnel_url="https://node2.example-tunnel.com",
        pos=Position(x=120, y=240),
    ),
    Node(
        id="node-3",
        name="cloud-iad-01",
        region_id="us-east",
        type=NodeType.CLOUD,
        accelerator=Accelerator.CUDA,
        accelerator_name="NVIDIA A10G",
        mem_total_gb=24.0,
        mem_free_gb=18.9,  # less the 5.1 GB mistral-7b
        status=NodeStatus.LOADED,
        assigned_model="mistral-7b",
        max_concurrency=8,
        tunnel_url="https://node3.example-tunnel.com",
        pos=Position(x=420, y=80),
    ),
    Node(
        id="node-4",
        name="edge-iad-01",
        region_id="us-east",
        type=NodeType.EDGE,
        accelerator=Accelerator.METAL,
        accelerator_name="Apple M2",
        mem_total_gb=8.0,
        mem_free_gb=6.7,
        status=NodeStatus.LOADED,
        assigned_model="llama3.2-1b",
        max_concurrency=2,
        tunnel_url="https://node4.example-tunnel.com",
        pos=Position(x=420, y=240),
    ),
    Node(
        id="node-5",
        name="edge-bom-01",
        region_id="ap-south",
        type=NodeType.EDGE,
        accelerator=Accelerator.CPU,
        accelerator_name="CPU (8 cores)",
        mem_total_gb=8.0,
        mem_free_gb=5.9,
        status=NodeStatus.REGISTERED,
        max_concurrency=1,
        tunnel_url="https://node5.example-tunnel.com",
        pos=Position(x=720, y=80),
    ),
    Node(
        id="node-6",
        name="cloud-bom-01",
        region_id="ap-south",
        type=NodeType.CLOUD,
        accelerator=Accelerator.CUDA,
        accelerator_name="NVIDIA T4",
        mem_total_gb=16.0,
        mem_free_gb=15.4,
        status=NodeStatus.OFFLINE,
        max_concurrency=4,
        tunnel_url=None,
        pos=Position(x=720, y=240),
    ),
]

LINKS: list[Link] = [
    Link.model_validate({"from": "node-1", "to": "node-2", "latency_ms": 2, "bandwidth_mbps": 1000}),
    Link.model_validate({"from": "node-1", "to": "node-3", "latency_ms": 88, "bandwidth_mbps": 200}),
    Link.model_validate({"from": "node-3", "to": "node-4", "latency_ms": 3, "bandwidth_mbps": 1000}),
    Link.model_validate({"from": "node-3", "to": "node-6", "latency_ms": 210, "bandwidth_mbps": 100}),
    Link.model_validate({"from": "node-5", "to": "node-6", "latency_ms": 4, "bandwidth_mbps": 1000}),
    Link.model_validate({"from": "node-1", "to": "node-5", "latency_ms": 145, "bandwidth_mbps": 100}),
]

# Round-trip latency from a request's source region to each node's region.
# Real numbers replace this in Phase 5; the shape of the table does not change.
REGION_LATENCY_MS: dict[tuple[str, str], float] = {
    ("eu-north", "eu-north"): 8,
    ("eu-north", "us-east"): 92,
    ("eu-north", "ap-south"): 148,
    ("us-east", "eu-north"): 92,
    ("us-east", "us-east"): 6,
    ("us-east", "ap-south"): 215,
    ("ap-south", "eu-north"): 148,
    ("ap-south", "us-east"): 215,
    ("ap-south", "ap-south"): 7,
}
