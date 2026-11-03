import type { Debts, Loc, Policy, RouteRow, Score, User } from "@/lib/india";

export type Role = "user" | "assistant";

export type Decision = {
  action: "cache" | "jev_cache" | "route";
  region: string | null;
  cosine: number | null;
  jev_p: number | null;
  jev_called: boolean;
  jev_ms: number;
  candidates: { prompt: string; cosine: number; jev_p?: number; score?: Score }[];
  routes: RouteRow[];
  baseline_region: string;
  reason: string;
  user: User;
  embed_ms: number;
  cache_size: number;
  rules: { grey_lo: number; grey_hi: number; tau: number; slo_ms: number; follow_up: boolean; p_min: number };
  policy: Policy;
  debts: Debts;
  hit_est: { edge: string; ttft_ms: number; carbon_g: number } | null;
  dry_run: boolean;
  jev_available: boolean;
};

export type Receipt = {
  action: Decision["action"];
  region: string;
  node: string;
  city: string;
  zone: string;
  user_city: string;
  user_zone: string;
  cost_inr: number;
  carbon_intensity: number;
  renewable_pct: number | null;
  fossil_free_pct: number | null;
  grid_source: "electricitymaps" | "synthetic";
  grid_datetime: string | null;
  energy_wh: number;
  carbon_g: number;
  cost_usd: number;
  ttft_ms: number;
  total_ms: number;
  tokens_in: number;
  tokens_out: number;
  cosine: number | null;
  jev_p: number | null;
  jev_called: boolean;
  jev_ms: number;
  baseline_region: string;
  baseline_carbon_g: number;
  saved_g: number;
  model: string;
  energy_is_modelled: boolean;
  dry_run: boolean;
  debts_after: Debts;
};

export type Admission = {
  admitted: boolean;
  flags: Record<"time_sensitive" | "personal" | "creative", number>;
  entry_id: number | null;
  by: "jev" | "rules";
  persisted: boolean;
};

export type ChatMessage = {
  id: string;
  role: Role;
  content: string;
  decision?: Decision;
  receipt?: Receipt;
  admission?: Admission;
  error?: string;
  streaming?: boolean;
};

type Handlers = {
  decision: (d: Decision) => void;
  token: (t: string) => void;
  receipt: (r: Receipt) => void;
  admission: (a: Admission) => void;
  error: (m: string) => void;
};

/** POST the conversation and dispatch the server-sent events as they arrive. */
export async function streamChat(messages: { role: Role; content: string }[], loc: Loc | null, policy: Policy, on: Handlers, signal?: AbortSignal) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, location: loc, policy }),
    signal,
  });
  if (!res.ok || !res.body) {
    on.error(`${res.status} ${await res.text().catch(() => "")}`.trim());
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (!event || data === undefined) continue;
      const payload = JSON.parse(data);
      if (event === "token") on.token(payload.text);
      else if (event === "decision") on.decision(payload);
      else if (event === "receipt") on.receipt(payload);
      else if (event === "admission") on.admission(payload);
      else if (event === "error") on.error(payload.message);
    }
  }
}
