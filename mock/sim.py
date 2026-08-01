"""Background simulation: heartbeats and model pulls.

Phase 1 deletes this file. Real agents push heartbeats and real pull progress
over the same events, so nothing downstream of the bus changes.
"""

from __future__ import annotations

import asyncio
import random
from datetime import datetime, timezone

from contracts.catalog import ModelSpec
from contracts.common import NodeStatus
from contracts.events import ModelPullProgress, NodeHeartbeat, NodeStatusChanged
from mock.state import World

HEARTBEAT_INTERVAL_S = 2.0
PULL_DURATION_S = 20.0
PULL_TICK_S = 0.5


async def heartbeat_loop(world: World) -> None:
    """Jitter live metrics on every online node, forever."""
    while True:
        for node in world.nodes.values():
            if node.status == NodeStatus.OFFLINE:
                continue

            busy = node.status == NodeStatus.LOADED
            node.gpu_util = round(
                max(0.0, min(100.0, node.gpu_util + random.uniform(-12, 12) + (8 if busy else -8))),
                1,
            )
            drift = random.uniform(-0.15, 0.15)
            node.mem_free_gb = round(max(0.0, min(node.mem_total_gb, node.mem_free_gb + drift)), 2)
            node.last_heartbeat = datetime.now(timezone.utc)

            await world.bus.publish(
                NodeHeartbeat(
                    id=node.id,
                    mem_free_gb=node.mem_free_gb,
                    gpu_util=node.gpu_util,
                    load=node.load,
                )
            )
        await asyncio.sleep(HEARTBEAT_INTERVAL_S)


async def run_pull(world: World, node_id: str, spec: ModelSpec) -> None:
    """Simulate ``ollama pull``, streaming progress the whole way."""
    node = world.nodes[node_id]
    node.status = NodeStatus.INSTALLING
    node.assigned_model = spec.name
    await world.bus.publish(
        NodeStatusChanged(id=node_id, status=NodeStatus.INSTALLING, progress=0.0)
    )

    try:
        ticks = int(PULL_DURATION_S / PULL_TICK_S)
        for i in range(1, ticks + 1):
            await asyncio.sleep(PULL_TICK_S)
            pct = round(i / ticks * 100, 1)
            await world.bus.publish(
                ModelPullProgress(id=node_id, model=spec.name, pct=pct)
            )

        node.status = NodeStatus.LOADED
        node.mem_free_gb = round(max(0.0, node.mem_free_gb - spec.mem_required_gb), 2)
        await world.bus.publish(
            NodeStatusChanged(id=node_id, status=NodeStatus.LOADED, progress=100.0)
        )
    except asyncio.CancelledError:
        node.status = NodeStatus.REGISTERED
        node.assigned_model = None
        await world.bus.publish(
            NodeStatusChanged(
                id=node_id, status=NodeStatus.REGISTERED, reason="pull cancelled"
            )
        )
        raise
    finally:
        world.pulls.pop(node_id, None)
