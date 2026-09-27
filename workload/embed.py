"""Embed the trace and find each request's top-k *earlier* neighbours.

Only earlier requests can be in the cache, so neighbours are causal: request t
sees j < t. This is an upper bound on what the cache can offer (infinite
capacity, admit-everything); eviction in phase 3 can only shrink it.

Outputs:
  data/embeddings.npy   float32 (n, d), L2-normalised
  data/candidates.parquet  request_id, rank, entry_id, cosine
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from common import config as C


def embed(prompts: list[str]) -> np.ndarray:
    from sentence_transformers import SentenceTransformer

    model = SentenceTransformer(C.EMBED_MODEL, device="cpu")
    return model.encode(
        prompts, batch_size=128, normalize_embeddings=True,
        show_progress_bar=True, convert_to_numpy=True,
    ).astype(np.float32)


def causal_topk(E: np.ndarray, k: int, block: int = 1024) -> tuple[np.ndarray, np.ndarray]:
    """For each row i, the k highest-cosine rows j < i. Missing slots are -1 / nan."""
    n = len(E)
    idx = np.full((n, k), -1, dtype=np.int64)
    sim = np.full((n, k), np.nan, dtype=np.float32)
    for a in range(0, n, block):
        b = min(a + block, n)
        S = E[a:b] @ E[:b].T
        rows = np.arange(a, b)[:, None]
        S[np.arange(b)[None, :] >= rows] = -np.inf
        kk = min(k, b - 1) if b > 1 else 0
        if kk == 0:
            continue
        part = np.argpartition(-S, kk - 1, axis=1)[:, :kk]
        vals = np.take_along_axis(S, part, axis=1)
        order = np.argsort(-vals, axis=1)
        part, vals = np.take_along_axis(part, order, axis=1), np.take_along_axis(vals, order, axis=1)
        valid = np.isfinite(vals)
        idx[a:b, :kk] = np.where(valid, part, -1)
        sim[a:b, :kk] = np.where(valid, vals, np.nan)
    return idx, sim


def main() -> None:
    trace = pd.read_parquet(C.DATA / "trace.parquet")
    E = embed(trace.prompt.tolist())
    np.save(C.DATA / "embeddings.npy", E)

    idx, sim = causal_topk(E, C.TOP_K)
    n, k = idx.shape
    cand = pd.DataFrame({
        "request_id": np.repeat(trace.request_id.to_numpy(), k),
        "rank": np.tile(np.arange(k), n),
        "entry_id": idx.ravel(),
        "cosine": sim.ravel(),
    })
    cand = cand[cand.entry_id >= 0].reset_index(drop=True)
    cand.to_parquet(C.DATA / "candidates.parquet", index=False)
    print(f"embedded {n} prompts (d={E.shape[1]}), {len(cand)} candidate rows")


if __name__ == "__main__":
    main()
