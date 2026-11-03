"""Baseline policies (phase 3). Each maps (SystemState, Context) -> Action.

Policies never see ground truth. They see cosine for every cached candidate,
and Jev's calibrated p only if `uses_jev_verify` (the engine blanks it
otherwise and only charges a Jev call to policies that make one).
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace

from common import config as C
from common.types import Action, ActionKind, SystemState
from sim.model import J_PER_KWH, RouteEstimate, estimate_route
from sim.regions import BY_NAME, LOOKUP_J, LOOKUP_MS


@dataclass
class Context:
    """Per-request extras the engine supplies alongside SystemState."""

    exact_entry: int | None  # cached entry with the identical (normalised) prompt
    mean_out_tokens: float  # constant length guess used by the baselines
    cacheable: bool | None = None  # Jev admission gate, if the policy uses it
    edge: str = ""  # the user's nearest node, where the cache lives
    estimates: dict[str, RouteEstimate] = field(default_factory=dict)


def route_estimates(state: SystemState, ctx: Context, out_tokens: float) -> dict[str, RouteEstimate]:
    r = state.request
    return {
        n.name: estimate_route(replace(BY_NAME[n.name], rtt_ms=n.rtt_ms), n.queue_depth, r.prompt_tokens, out_tokens,
                               state.carbon_now[n.name], ctx.mean_out_tokens)
        for n in state.nodes
    }


def slo_carbon(est: dict[str, RouteEstimate]) -> str:
    """Greenest node expected to meet the TTFT SLO; fastest if none does."""
    ok = [e for e in est.values() if e.ttft_ms <= C.L_SLO_MS]
    if ok:
        return min(ok, key=lambda e: e.carbon_g).node
    return min(est.values(), key=lambda e: e.ttft_ms).node


class Policy:
    name = "base"
    uses_cache = False
    uses_jev_verify = False
    uses_jev_admit = False

    def decide(self, state: SystemState, ctx: Context) -> Action:
        raise NotImplementedError

    def route(self, state: SystemState, ctx: Context, admit: bool) -> Action:
        ctx.estimates = route_estimates(state, ctx, ctx.mean_out_tokens)
        return Action(ActionKind.ROUTE, region=slo_carbon(ctx.estimates), admit=admit)


class LatencyOnly(Policy):
    name = "latency_only"

    def decide(self, state, ctx):
        ctx.estimates = route_estimates(state, ctx, ctx.mean_out_tokens)
        return Action(ActionKind.ROUTE, region=min(ctx.estimates.values(), key=lambda e: e.ttft_ms).node)


class CarbonOnly(Policy):
    name = "carbon_only"

    def decide(self, state, ctx):
        ctx.estimates = route_estimates(state, ctx, ctx.mean_out_tokens)
        return Action(ActionKind.ROUTE, region=min(ctx.estimates.values(), key=lambda e: e.carbon_g).node)


class ExactMatch(Policy):
    name = "exact_match"
    uses_cache = True

    def decide(self, state, ctx):
        if ctx.exact_entry is not None:
            return Action(ActionKind.CACHE, entry_id=ctx.exact_entry)
        return self.route(state, ctx, admit=True)


class SemanticFixed(Policy):
    name = "semantic_fixed"
    uses_cache = True

    def __init__(self, threshold: float = C.FIXED_COSINE):
        self.threshold = threshold

    def decide(self, state, ctx):
        best = max(state.candidates, key=lambda c: c.cosine, default=None)
        if best is not None and best.cosine >= self.threshold:
            return Action(ActionKind.CACHE, entry_id=best.entry_id)
        return self.route(state, ctx, admit=True)


class JevFixed(Policy):
    """Grey zone: serve the most-likely-correct candidate if calibrated p >= tau.
    Above the zone auto-hit, below it miss. Admits only Jev-cacheable answers."""

    name = "jev_fixed"
    uses_cache = True
    uses_jev_verify = True
    uses_jev_admit = True

    def __init__(self, tau: float = C.JEV_TAU):
        self.tau = tau

    def decide(self, state, ctx):
        auto = [c for c in state.candidates if c.cosine >= C.GREY_HI]
        if auto:
            return Action(ActionKind.CACHE, entry_id=max(auto, key=lambda c: c.cosine).entry_id)
        grey = [c for c in state.candidates if c.p_correct is not None]
        best = max(grey, key=lambda c: c.p_correct, default=None)
        if best is not None and best.p_correct >= self.tau:
            return Action(ActionKind.CACHE, entry_id=best.entry_id)
        return self.route(state, ctx, admit=bool(ctx.cacheable))


def joint_score(g: float, usd: float, ttft_ms: float, p: float | None, Q: float, Z: float,
                V: float = C.JOINT_V) -> dict[str, float]:
    """Drift-plus-penalty score of one action; lower is better. p is None for a route."""
    terms = {
        "carbon_cost": V * (g + C.JOINT_G_PER_USD * usd),
        "quality": Q * (1 - p) if p is not None else 0.0,
        "latency": (Z / C.L_SLO_MS) * (ttft_ms / C.L_SLO_MS),
    }
    terms["total"] = sum(terms.values())
    return terms


def hit_estimate(edge: str, edge_rtt_ms: float, intensity: float) -> tuple[float, float]:
    """(TTFT ms, g CO2) of a cache hit at the edge. A Jev call is already sunk when this is compared."""
    spec = BY_NAME[edge]
    return edge_rtt_ms + LOOKUP_MS, LOOKUP_J * spec.pue / J_PER_KWH * intensity


class Joint(Policy):
    """Phase 4: one score for every action (each usable cached answer, each node).

    A hit saves V·(carbon of the route it replaces) and costs Q·(1 − p): while
    the false-hit debt Q is low, and the grid is dirty, lower-p reuses win;
    as wrong reuses pile up, Q rises and the policy gets stricter by itself.
    `hard_slo` restricts routes to nodes expected to meet the SLO when any do.
    """

    name = "joint"
    uses_cache = True
    uses_jev_verify = True
    uses_jev_admit = True

    def __init__(self, V: float = C.JOINT_V, p_min: float = C.JOINT_P_MIN, hard_slo: bool = False,
                 name: str | None = None):
        self.V, self.p_min, self.hard_slo = V, p_min, hard_slo
        if name:
            self.name = name

    def decide(self, state, ctx):
        est = route_estimates(state, ctx, ctx.mean_out_tokens)
        ctx.estimates = est
        rtt = {n.name: n.rtt_ms for n in state.nodes}
        best, best_s = None, float("inf")

        hits = {c.entry_id: (1.0 if c.cosine >= C.GREY_HI else c.p_correct) for c in state.candidates}
        if ctx.exact_entry is not None:
            hits[ctx.exact_entry] = 1.0
        if hits and ctx.edge:
            ms, g = hit_estimate(ctx.edge, rtt[ctx.edge], state.carbon_now[ctx.edge])
            for e, p in hits.items():
                if p is None or p < self.p_min:
                    continue
                s = joint_score(g, 0.0, ms, p, state.Q, state.Z, self.V)["total"]
                if s < best_s:
                    best, best_s = Action(ActionKind.CACHE, entry_id=e), s

        ok = [e for e in est.values() if e.ttft_ms <= C.L_SLO_MS]
        for e in (ok if self.hard_slo and ok else est.values()):
            s = joint_score(e.carbon_g, e.usd, e.ttft_ms, None, state.Q, state.Z, self.V)["total"]
            if s < best_s:
                best, best_s = Action(ActionKind.ROUTE, region=e.node, admit=bool(ctx.cacheable)), s
        return best


BASELINES = [LatencyOnly, CarbonOnly, ExactMatch, SemanticFixed, JevFixed]
