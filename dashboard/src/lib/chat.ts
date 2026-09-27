export type Role = "user" | "assistant";

export type Decision = {
  action: "cache" | "jev_cache" | "route";
  region: string | null;
  cosine: number | null;
  jev_p: number | null;
  jev_called: boolean;
  candidates: { prompt: string; cosine: number; jev_p?: number }[];
};

export type Receipt = {
  action: Decision["action"];
  region: string;
  zone: string;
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
};

export type Admission = {
  admitted: boolean;
  flags: Record<"time_sensitive" | "personal" | "creative", number>;
  entry_id: number | null;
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

export type GridNode = {
  node: string;
  zone: string;
  carbon_intensity: number;
  renewable_pct: number | null;
  fossil_free_pct: number | null;
  datetime: string | null;
  is_estimated: boolean | null;
  source: "electricitymaps" | "synthetic";
  error: string | null;
};

type Handlers = {
  decision: (d: Decision) => void;
  token: (t: string) => void;
  receipt: (r: Receipt) => void;
  admission: (a: Admission) => void;
  error: (m: string) => void;
};

/** POST the conversation and dispatch the server-sent events as they arrive. */
export async function streamChat(messages: { role: Role; content: string }[], on: Handlers, signal?: AbortSignal) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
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
