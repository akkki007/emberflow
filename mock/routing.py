"""Stand-in decision engine.

Phase 5 replaces the numbers with measured latency and a live carbon feed. The
*shape* — score every candidate, record the working, return a winner — is the
part that must stay, because ``candidates`` is both the UI's explanation panel
and the project's research data.
"""

from __future__ import annotations

import hashlib

from contracts.api import CandidateScore
from contracts.common import NodeStatus
from mock.fixtures import REGION_LATENCY_MS
from mock.state import World

# Blended cost weights. Tuning these live is a demo feature worth having.
W_LATENCY = 1.0
W_CARBON = 0.6
W_COST = 0.2

# Rough energy draw of one inference, kWh. A real measurement in Phase 5.
ENERGY_PER_REQUEST_KWH = 0.00025


def _normalize(value: float, worst: float) -> float:
    return 0.0 if worst <= 0 else min(value / worst, 1.0)


def score_candidates(world: World, src_region: str) -> list[CandidateScore]:
    """Score every node, including the ones that are out of the running."""
    rows: list[CandidateScore] = []

    for node in world.nodes.values():
        region = world.regions.get(node.region_id)
        latency = REGION_LATENCY_MS.get((src_region, node.region_id), 250.0)
        carbon = (region.carbon_gco2_kwh if region else 500.0) * ENERGY_PER_REQUEST_KWH
        cost = (region.price_usd_kwh if region else 0.15) * ENERGY_PER_REQUEST_KWH

        reason: str | None = None
        if node.status == NodeStatus.OFFLINE:
            reason = "offline"
        elif node.status != NodeStatus.LOADED:
            reason = f"no model loaded (status: {node.status.value})"
        elif node.load >= node.max_concurrency:
            reason = f"saturated ({node.load}/{node.max_concurrency} in flight)"

        rows.append(
            CandidateScore(
                node_id=node.id,
                latency_ms=latency,
                carbon_gco2=round(carbon, 4),
                cost_usd=round(cost, 6),
                score=None,
                rejected_reason=reason,
            )
        )

    eligible = [r for r in rows if r.rejected_reason is None]
    if eligible:
        worst_latency = max(r.latency_ms for r in eligible)
        worst_carbon = max(r.carbon_gco2 for r in eligible)
        worst_cost = max(r.cost_usd for r in eligible)
        for row in eligible:
            row.score = round(
                W_LATENCY * _normalize(row.latency_ms, worst_latency)
                + W_CARBON * _normalize(row.carbon_gco2, worst_carbon)
                + W_COST * _normalize(row.cost_usd, worst_cost),
                4,
            )

    # Eligible nodes first, best score first; rejected nodes keep a stable order.
    rows.sort(key=lambda r: (r.rejected_reason is not None, r.score if r.score is not None else 0.0))
    return rows


def pick_winner(rows: list[CandidateScore]) -> CandidateScore | None:
    """Lowest blended cost wins. ``None`` means nothing was eligible."""
    eligible = [r for r in rows if r.rejected_reason is None and r.score is not None]
    return min(eligible, key=lambda r: r.score or 0.0) if eligible else None


def is_cache_hit(prompt: str) -> bool:
    """Deterministic fake for the FAISS semantic cache.

    Hashing the prompt means the same prompt always hits or always misses, so a
    demo is reproducible — repeat a prompt and the UI behaves consistently.
    """
    digest = hashlib.sha256(prompt.strip().lower().encode()).digest()
    return digest[0] < 77  # ~30% hit rate
