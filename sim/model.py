"""Latency, energy, carbon and cost of each action. Policies use `estimate_*`
(with a predicted answer length); the engine books `actual_*` (true length)."""

from __future__ import annotations

from dataclasses import dataclass

from sim.regions import LOOKUP_J, LOOKUP_MS, NodeSpec

J_PER_KWH = 3.6e6


def energy_kwh(spec: NodeSpec, in_tok: int, out_tok: float) -> float:
    return (in_tok * spec.j_per_in_token + out_tok * spec.j_per_out_token) * spec.pue / J_PER_KWH


def service_s(spec: NodeSpec, in_tok: int, out_tok: float) -> tuple[float, float]:
    """(prefill seconds, total service seconds) on one server."""
    prefill = in_tok / spec.prefill_tok_s
    return prefill, prefill + out_tok / spec.decode_tok_s


def usd(spec: NodeSpec, in_tok: int, out_tok: float) -> float:
    return (in_tok * spec.usd_per_1k_in + out_tok * spec.usd_per_1k_out) / 1000


@dataclass(frozen=True)
class RouteEstimate:
    node: str
    ttft_ms: float
    carbon_g: float
    usd: float


def estimate_route(spec: NodeSpec, in_system: int, in_tok: int, out_tok: float,
                   intensity: float, mean_out_tok: float) -> RouteEstimate:
    """Expected TTFT = RTT + queue wait + prefill. Wait assumes FCFS with the
    node's typical service time: zero while a server is free, else the queue
    ahead drains at servers/mean_service."""
    prefill, _ = service_s(spec, in_tok, out_tok)
    _, mean_service = service_s(spec, in_tok, mean_out_tok)
    ahead = in_system - spec.servers + 1
    wait = max(0, ahead) * mean_service / spec.servers
    return RouteEstimate(
        spec.name,
        spec.rtt_ms + 1000 * (wait + prefill),
        energy_kwh(spec, in_tok, out_tok) * intensity,
        usd(spec, in_tok, out_tok),
    )


def hit_cost(edge: NodeSpec, edge_intensity: float, jev_called: bool, jev_ms: float,
             jev_tokens: int, jev_g_per_call: float, jev_usd_per_mtok: float) -> tuple[float, float, float]:
    """(TTFT ms, carbon g, usd) of serving from cache at the edge proxy."""
    ms = edge.rtt_ms + LOOKUP_MS + (jev_ms if jev_called else 0.0)
    g = LOOKUP_J * edge.pue / J_PER_KWH * edge_intensity + (jev_g_per_call if jev_called else 0.0)
    cost = jev_tokens / 1e6 * jev_usd_per_mtok if jev_called else 0.0
    return ms, g, cost
