import { useEffect, useState } from "react";

export type Redundancy = {
  n_requests: number;
  paraphrase_share: number;
  exact_repeat: number;
  above_grey_hi: number;
  grey_zone: number;
  above_grey_lo: number;
  above_fixed: number;
  by_source: Record<string, { above_grey_lo: number; grey_zone: number }>;
  qqp_pairs: {
    n: number;
    cosine_auc: number;
    grey_zone_share: number;
    grey_zone_duplicate_rate: number | null;
    fixed_threshold_precision: number | null;
    fixed_threshold_recall: number;
  };
  gate1: {
    pass: boolean;
    checks: Record<string, boolean>;
    thresholds: { min_above_grey_lo: number; min_grey: number };
  };
  histograms: {
    bins: number[];
    nn_chat: number[];
    nn_paraphrase: number[];
    qqp_duplicate: number[];
    qqp_not_duplicate: number[];
  };
  config: { grey_lo: number; grey_hi: number; fixed_cosine: number; embed_model: string; top_k: number };
};

type State<T> = { data: T | null; error: string | null };

export function useResult<T>(path: string): State<T> {
  const [state, setState] = useState<State<T>>({ data: null, error: null });
  useEffect(() => {
    let live = true;
    fetch(`/api/results/${path}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
      .then((data: T) => live && setState({ data, error: null }))
      .catch((e: Error) => live && setState({ data: null, error: e.message }));
    return () => {
      live = false;
    };
  }, [path]);
  return state;
}

export const pct = (x: number | null | undefined, digits = 1) =>
  x == null ? "—" : `${(x * 100).toFixed(digits)}%`;

type ReliabilityBin = { lo: number; hi: number; mean_p: number; freq: number; n: number };
type ReliabilityStats = { ece: number; mce: number; brier: number; hit_bound_gap: number; bins: ReliabilityBin[] };

export type Calibration = {
  models: string[];
  n_labelled: number;
  n_test: number;
  n_test_grey: number;
  raw: ReliabilityStats;
  isotonic: ReliabilityStats;
  auc: { jev_all: number; cosine_all: number; jev_grey: number | null; cosine_grey: number | null };
  at_fixed_precision: { precision: number; cosine_recall: number; jev_recall: number };
  admit: {
    n: number;
    cacheable_share: number;
    flag_share: Record<"time_sensitive" | "personal" | "creative", number>;
    length_spearman_chat: number;
  };
  jev_cost: Record<string, { p50_ms: number; p95_ms: number; mean_input_tokens: number; calls: number; usd: number }>;
  delta: number;
  use_isotonic: boolean;
  gate2: { pass: boolean; checks: Record<string, boolean>; thresholds: { max_ece: number } };
  scatter: { cosine: number; p: number; label: boolean }[];
};

export type RunSummary = {
  policy: string;
  n: number;
  carbon_g_per_1k: number;
  cost_usd_per_1k: number;
  ttft_mean_ms: number;
  ttft_p50_ms: number;
  ttft_p95_ms: number;
  e2e_p50_ms: number;
  e2e_p95_ms: number;
  slo_met: boolean;
  hit_rate: number;
  jev_hit_rate: number;
  labelled_hits: number;
  false_hit_rate_labelled: number | null;
  jev_calls_per_request: number;
  route_share: Record<string, number>;
  utilisation: Record<string, number>;
};

export type Phase3Summary = {
  runs: Record<string, RunSummary>;
  gate3: { pass: boolean; checks: Record<string, boolean> };
  missing_admit: number;
  config: {
    l_slo_ms: number;
    epsilon: number;
    cache_capacity: number;
    jev_tau: number;
    fixed_cosine: number;
    nodes: { name: string; rtt_ms: number; servers: number; carbon_mean: number }[];
  };
};

export type CarbonOverTime = {
  hours: number[];
  intensity: Record<string, number[]>;
  source: Record<string, string>;
  share: Record<string, Record<string, number[]>>;
};

/** The five India grid zones; simulator results report per node (e.g. "so-2"). */
export const REGIONS = ["IN-NO", "IN-WE", "IN-SO", "IN-EA", "IN-NE"] as const;
export const REGION_COLOR: Record<string, string> = {
  "IN-NO": "var(--color-zone-no)",
  "IN-WE": "var(--color-zone-we)",
  "IN-SO": "var(--color-zone-so)",
  "IN-EA": "var(--color-zone-ea)",
  "IN-NE": "var(--color-zone-ne)",
  cache: "var(--color-status-gray)",
};
const ZONE_OF_PREFIX: Record<string, string> = { no: "IN-NO", we: "IN-WE", so: "IN-SO", ea: "IN-EA", ne: "IN-NE" };
export const zoneOf = (node: string) => ZONE_OF_PREFIX[node.slice(0, 2)] ?? node;

/** Per-node shares (route_share, utilisation) summed per zone. */
export function byZone(share: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [node, v] of Object.entries(share)) out[zoneOf(node)] = (out[zoneOf(node)] ?? 0) + v;
  return out;
}

export type Run4 = RunSummary & {
  believed_wrong_per_request: number;
  labelled_wrong_per_request: number | null;
  V?: number;
  admission?: string;
};

type FrontierPoint = {
  knob: number;
  carbon_g_per_1k: number;
  labelled_wrong_per_request: number | null;
  false_hit_rate_labelled: number | null;
  hit_rate: number;
  ttft_mean_ms: number;
  ttft_p95_ms: number;
};

export type Phase4Summary = {
  runs: Record<string, Run4>;
  oracle: Record<string, { status: string; carbon_g_per_1k: number; hit_rate: number; ttft_mean_ms: number; rho_max: number }>;
  gate4: {
    pass: boolean;
    checks: Record<string, boolean>;
    epsilon: number;
    delta: number;
    best_baseline: string;
    carbon_cut_vs_best_baseline: number;
    gap_to_bound: number;
  };
  attribution: {
    no_cache_router: number;
    semantic_fixed: { cache: number; routing: number };
    joint: { cache: number; routing: number };
  };
  frontier: Record<"semantic_fixed" | "jev_fixed" | "joint", FrontierPoint[]>;
  config: { epsilon: number; V: number; cost_weight: number; admission: string; l_slo_ms: number };
};

export type SweepPoint = {
  V: number;
  epsilon: number;
  carbon_g_per_1k: number;
  cost_usd_per_1k: number;
  ttft_mean_ms: number;
  ttft_p95_ms: number;
  hit_rate: number;
  believed_wrong_per_request: number;
  labelled_wrong_per_request: number | null;
  false_hit_rate_labelled: number | null;
  slo_met: boolean;
};

export type Sweep = {
  v_eps: SweepPoint[];
  jev_carbon: { policy: string; jev_g_per_call: number; carbon_g_per_1k: number; ttft_mean_ms: number; hit_rate: number }[];
  V_grid: number[];
  eps_grid: number[];
  jev_g_grid: number[];
};

export type QueueDebt = Record<string, {
  hours: number[];
  Q_mean: number[];
  Q_max: number[];
  Z_mean: number[];
  Z_max: number[];
  hit_rate: number[];
}>;

// Policy series reuse the CVD-validated region slots (fixed order, never cycled).
export const POLICY_COLOR: Record<string, string> = {
  semantic_fixed: "var(--color-zone-no)",
  joint: "var(--color-zone-we)",
  jev_fixed: "var(--color-zone-so)",
  joint_admission_gate: "var(--color-zone-ea)",
};
