"""Build the phase-1 request trace.

Mixes two workloads:
  * ShareGPT first turns — realistic prompts, prompt/answer lengths.
  * QQP question pairs — ground truth for "is reusing A's answer right for B".

Arrivals follow a non-homogeneous Poisson process with a daily swing, spread
over SIM_DAYS so carbon intensity varies across the trace. Each QQP pair is
placed so its first question always arrives before its second.

Output: data/trace.parquet (one row per Request, see common/types.py).
"""

from __future__ import annotations

import argparse
import json

import numpy as np
import pandas as pd

from common import config as C

SHAREGPT = C.RAW / "ShareGPT_V3_unfiltered_cleaned_split.json"
QQP = C.RAW / "qqp" / "train-00000-of-00001.parquet"


def approx_tokens(text: str) -> int:
    return max(1, round(len(text) / 4))


def load_chat(n: int, rng: np.random.Generator) -> pd.DataFrame:
    with open(SHAREGPT) as f:
        convs = json.load(f)
    rows = []
    for c in convs:
        turns = c.get("conversations") or []
        if len(turns) < 2 or turns[0].get("from") != "human" or turns[1].get("from") != "gpt":
            continue
        prompt, answer = turns[0]["value"].strip(), turns[1]["value"].strip()
        if not prompt or not answer or len(prompt) > C.MAX_PROMPT_CHARS:
            continue
        rows.append((prompt, answer))
    df = pd.DataFrame(rows, columns=["prompt", "response"])
    df = df.iloc[rng.choice(len(df), size=n, replace=False)].reset_index(drop=True)
    df["source"] = "chat"
    df["prompt_tokens"] = df.prompt.map(approx_tokens)
    df["output_tokens"] = df.response.map(approx_tokens)
    return df


def load_paraphrase(n_pairs: int, output_pool: np.ndarray, rng: np.random.Generator) -> pd.DataFrame:
    qqp = pd.read_parquet(QQP)
    # Balanced labels so false hits are well represented; QQP is ~37% duplicate.
    pos = qqp[qqp.label == 1].sample(n_pairs // 2, random_state=C.SEED)
    neg = qqp[qqp.label == 0].sample(n_pairs - n_pairs // 2, random_state=C.SEED)
    pairs = pd.concat([pos, neg]).reset_index(drop=True)
    rows = []
    for pair_id, r in enumerate(pairs.itertuples()):
        for q in (r.question1, r.question2):
            rows.append(
                dict(prompt=q.strip(), response=None, source="paraphrase",
                     pair_id=pair_id, pair_label=bool(r.label))
            )
    df = pd.DataFrame(rows)
    df["prompt_tokens"] = df.prompt.map(approx_tokens)
    # QQP has no answers; borrow the chat answer-length distribution.
    df["output_tokens"] = rng.choice(output_pool, size=len(df))
    return df


def diurnal_arrivals(n: int, days: int, rng: np.random.Generator) -> np.ndarray:
    """n sorted arrival times (s) with rate ∝ 1 + 0.6·sin(2π(t/day − 0.25))."""
    horizon = days * 86_400.0
    out = np.empty(0)
    while len(out) < n:
        t = rng.uniform(0, horizon, size=4 * n)
        keep = rng.uniform(0, 1.6, size=t.size) < 1 + 0.6 * np.sin(2 * np.pi * (t / 86_400 - 0.25))
        out = np.concatenate([out, t[keep]])
    return np.sort(rng.choice(out, size=n, replace=False))


def build(n: int, paraphrase_share: float, days: int) -> pd.DataFrame:
    rng = np.random.default_rng(C.SEED)
    n_pairs = int(n * paraphrase_share) // 2
    chat = load_chat(n - 2 * n_pairs, rng)
    para = load_paraphrase(n_pairs, chat.output_tokens.to_numpy(), rng)

    times = diurnal_arrivals(n, days, rng)
    slots = rng.permutation(n)
    # First 2*n_pairs slots go to QQP; sort each pair's two slots so q1 precedes q2.
    pair_slots = np.sort(slots[: 2 * n_pairs].reshape(-1, 2), axis=1).ravel()
    para["sim_time"] = times[pair_slots]
    chat["sim_time"] = times[slots[2 * n_pairs:]]

    df = pd.concat([chat, para], ignore_index=True).sort_values("sim_time", kind="stable")
    df = df.reset_index(drop=True)
    df.insert(0, "request_id", np.arange(len(df)))
    df["pair_id"] = df.pair_id.astype("Int64")
    df["pair_label"] = df.pair_label.astype("boolean")
    return df


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=C.N_REQUESTS)
    ap.add_argument("--paraphrase-share", type=float, default=C.PARAPHRASE_SHARE)
    ap.add_argument("--days", type=int, default=C.SIM_DAYS)
    args = ap.parse_args()

    df = build(args.n, args.paraphrase_share, args.days)
    C.DATA.mkdir(exist_ok=True)
    out = C.DATA / "trace.parquet"
    df.to_parquet(out, index=False)
    print(f"wrote {out}: {len(df)} requests, "
          f"{(df.source == 'paraphrase').mean():.1%} paraphrase, "
          f"{df.sim_time.max() / 86_400:.2f} days, "
          f"median output {df.output_tokens.median():.0f} tok")


if __name__ == "__main__":
    main()
