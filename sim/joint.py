"""The joint policy (phase 4): drift-plus-penalty over cache and route actions.

Each request takes the action minimising

    V·(carbon/C̄ + w·usd/$̄) + Q·(1−p)·𝟙[hit] + Z·(TTFT/L_SLO)

Q is the false-hit debt (grows by 1−p per hit, drains by ε per request) and Z
the latency debt in SLO units; the engine maintains both. The reuse threshold
is not a constant: a hit wins when Q·(1−p) is smaller than V × the carbon it
saves, so a dirtier grid (more saved) accepts a lower p, and a run of doubtful
hits (Q up) makes the policy pickier.
"""

from __future__ import annotations

from common import config as C
from common.types import Action, ActionKind
from sim.policies import Context, Policy, route_estimates


def terms(carbon_g: float, usd: float, ttft_ms: float, p: float | None, Q: float, Z: float,
          V: float = C.V_DEFAULT, cost_weight: float = C.COST_WEIGHT) -> dict[str, float]:
    """The objective split into its three terms (p is None for a route). Same maths
    as `Joint.decide`; the live demo shows these per option."""
    t = {"carbon_cost": V * (carbon_g / C.CARBON_REF_G + cost_weight * usd / C.USD_REF),
         "quality": Q * (1 - p) if p is not None else 0.0,
         "latency": Z * ttft_ms / C.L_SLO_MS}
    t["total"] = sum(t.values())
    return t


class Joint(Policy):
    name = "joint"
    uses_cache = True
    uses_jev_verify = True
    uses_jev_admit = True

    def __init__(self, V: float = C.V_DEFAULT, cost_weight: float = C.COST_WEIGHT,
                 admission: str = C.JOINT_ADMISSION, name: str | None = None):
        self.V, self.w, self.admission = V, cost_weight, admission
        # "all" admits every answer and skips the Jev admission call entirely;
        # reuse errors are then left to the per-hit grey-zone check.
        self.uses_jev_admit = admission != "all"
        if name:
            self.name = name

    def objective(self, carbon_g: float, usd: float) -> float:
        return self.V * (carbon_g / C.CARBON_REF_G + self.w * usd / C.USD_REF)

    def admit(self, ctx: Context) -> bool:
        f = ctx.admit_flags
        if self.admission == "all":
            return True
        if self.admission == "full":  # same gate as jev_fixed
            return bool(ctx.cacheable)
        # "safety": refuse only answers that can go stale or belong to one user.
        # Creative prompts are admitted; the per-hit Jev check still has to accept reuse.
        return f.get("time_sensitive", 1.0) < 0.5 and f.get("personal", 1.0) < 0.5

    def decide(self, state, ctx: Context) -> Action:
        # Answer length is estimated like the baselines do (trace mean). Jev's length
        # Score would need its own call *before* routing (~0.4 s on a 0.4 s SLO).
        ctx.estimates = route_estimates(state, ctx, ctx.mean_out_tokens)
        Z = state.Z
        best_score, best = float("inf"), None
        for e in ctx.estimates.values():
            ttft = e.ttft_ms + ctx.jev_ms  # a rejected Jev check still delays the route
            score = self.objective(e.carbon_g, e.usd) + Z * ttft / C.L_SLO_MS
            if score < best_score:
                best_score, best = score, Action(ActionKind.ROUTE, region=e.node, admit=self.admit(ctx))

        if ctx.hit is not None:
            ms, g, usd = ctx.hit
            for c in state.candidates:
                if c.cosine >= C.GREY_HI or c.entry_id == ctx.exact_entry:
                    p = 1.0  # above the grey zone: auto-hit, as in the plan
                elif c.p_correct is not None:
                    p = c.p_correct
                else:
                    continue  # below the grey zone: never served
                score = self.objective(g, usd) + state.Q * (1 - p) + Z * ms / C.L_SLO_MS
                if score < best_score:
                    best_score, best = score, Action(ActionKind.CACHE, entry_id=c.entry_id)
        return best
