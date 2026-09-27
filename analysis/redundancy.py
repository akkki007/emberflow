"""Gate 1 — redundancy check.

Before any policy work: does the trace hold enough near-duplicates for a
semantic cache to matter, and enough *ambiguous* ones for Jev to matter?

Reads data/trace.parquet + data/candidates.parquet, writes
  figures/phase1_redundancy.png
  results/phase1/redundancy.json   (also consumed by the dashboard)
Exits non-zero if the gate fails.
"""

from __future__ import annotations

import json
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from common import config as C

BINS = np.round(np.arange(0.0, 1.0001, 0.02), 2)


def auc(pos: np.ndarray, neg: np.ndarray) -> float:
    """P(cosine of a true paraphrase > cosine of a non-paraphrase)."""
    if len(pos) == 0 or len(neg) == 0:
        return float("nan")
    ranks = pd.Series(np.concatenate([pos, neg])).rank().to_numpy()
    return float((ranks[: len(pos)].sum() - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg)))


def main() -> int:
    trace = pd.read_parquet(C.DATA / "trace.parquet")
    cand = pd.read_parquet(C.DATA / "candidates.parquet")
    E = np.load(C.DATA / "embeddings.npy")

    nn = cand[cand["rank"] == 0].set_index("request_id").cosine
    trace["nn_cosine"] = trace.request_id.map(nn).fillna(0.0).clip(0, 1)
    first_seen = trace.groupby("prompt").request_id.transform("min")
    trace["exact_repeat"] = first_seen < trace.request_id

    c = trace.nn_cosine
    share = lambda m: float(m.mean())
    summary = {
        "n_requests": len(trace),
        "paraphrase_share": share(trace.source == "paraphrase"),
        "exact_repeat": share(trace.exact_repeat),
        "above_grey_hi": share(c >= C.GREY_HI),
        "grey_zone": share((c >= C.GREY_LO) & (c < C.GREY_HI)),
        "above_grey_lo": share(c >= C.GREY_LO),
        "above_fixed": share(c >= C.FIXED_COSINE),
        "by_source": {
            s: {
                "above_grey_lo": share(g.nn_cosine >= C.GREY_LO),
                "grey_zone": share((g.nn_cosine >= C.GREY_LO) & (g.nn_cosine < C.GREY_HI)),
            }
            for s, g in trace.groupby("source")
        },
    }

    # Ground truth: cosine between the two questions of each QQP pair.
    para = trace[trace.source == "paraphrase"].sort_values("sim_time")
    firsts = para.groupby("pair_id").request_id.first()
    seconds = para.groupby("pair_id").request_id.last()
    labels = para.groupby("pair_id").pair_label.first().astype(bool)
    pair_cos = np.einsum("ij,ij->i", E[firsts.to_numpy()], E[seconds.to_numpy()])
    pos, neg = pair_cos[labels.to_numpy()], pair_cos[~labels.to_numpy()]
    in_grey = (pair_cos >= C.GREY_LO) & (pair_cos < C.GREY_HI)
    fixed_hit = pair_cos >= C.FIXED_COSINE
    summary["qqp_pairs"] = {
        "n": int(len(pair_cos)),
        "cosine_auc": auc(pos, neg),
        "grey_zone_share": float(in_grey.mean()),
        "grey_zone_duplicate_rate": float(labels.to_numpy()[in_grey].mean()) if in_grey.any() else None,
        # What the README's fixed 0.83 cache would do on labelled pairs.
        "fixed_threshold_precision": float(labels.to_numpy()[fixed_hit].mean()) if fixed_hit.any() else None,
        "fixed_threshold_recall": float(fixed_hit[labels.to_numpy()].mean()),
    }

    gate = {
        "above_grey_lo": summary["above_grey_lo"] >= C.GATE1_MIN_ABOVE_LO,
        "grey_zone": summary["grey_zone"] >= C.GATE1_MIN_GREY,
    }
    summary["gate1"] = {
        "pass": all(gate.values()),
        "checks": gate,
        "thresholds": {"min_above_grey_lo": C.GATE1_MIN_ABOVE_LO, "min_grey": C.GATE1_MIN_GREY},
    }

    # Histograms for the figure and the dashboard.
    hist = lambda x: np.histogram(x, bins=BINS)[0].tolist()
    summary["histograms"] = {
        "bins": BINS.tolist(),
        "nn_chat": hist(trace.nn_cosine[trace.source == "chat"]),
        "nn_paraphrase": hist(trace.nn_cosine[trace.source == "paraphrase"]),
        "qqp_duplicate": hist(pos),
        "qqp_not_duplicate": hist(neg),
    }
    summary["config"] = {"grey_lo": C.GREY_LO, "grey_hi": C.GREY_HI, "fixed_cosine": C.FIXED_COSINE,
                         "embed_model": C.EMBED_MODEL, "top_k": C.TOP_K}

    out = C.RESULTS / "phase1"
    out.mkdir(parents=True, exist_ok=True)
    (out / "redundancy.json").write_text(json.dumps(summary, indent=2))
    plot(summary)

    print(json.dumps({k: v for k, v in summary.items() if k != "histograms"}, indent=2))
    print("GATE 1", "PASS" if summary["gate1"]["pass"] else "FAIL — raise --paraphrase-share")
    return 0 if summary["gate1"]["pass"] else 1


def plot(s: dict) -> None:
    h = s["histograms"]
    centers = (np.array(h["bins"][:-1]) + np.array(h["bins"][1:])) / 2
    w = h["bins"][1] - h["bins"][0]
    fig, (a, b) = plt.subplots(1, 2, figsize=(11, 3.8), constrained_layout=True)

    for ax in (a, b):
        ax.axvspan(C.GREY_LO, C.GREY_HI, color="0.9", zorder=0, label="grey zone (Jev)")
        ax.axvline(C.FIXED_COSINE, color="0.35", ls="--", lw=1, label=f"fixed {C.FIXED_COSINE}")
        ax.set_xlim(0.2, 1.0)
        ax.set_xlabel("cosine")
        ax.spines[["top", "right"]].set_visible(False)

    a.bar(centers, h["nn_chat"], width=w, color="#0b6e99", label="chat")
    a.bar(centers, h["nn_paraphrase"], width=w, bottom=h["nn_chat"], color="#ea4e43", label="paraphrase")
    a.set_title("Nearest earlier request, per request")
    a.set_ylabel("requests")
    a.legend(frameon=False, fontsize=8)

    b.step(centers, h["qqp_duplicate"], where="mid", color="#0b6e99", label="duplicate (reuse correct)")
    b.step(centers, h["qqp_not_duplicate"], where="mid", color="#e03e3e", label="not duplicate (false hit)")
    b.set_title(f"QQP pair cosine — AUC {s['qqp_pairs']['cosine_auc']:.2f}")
    b.set_ylabel("pairs")
    b.legend(frameon=False, fontsize=8)

    C.FIGURES.mkdir(exist_ok=True)
    fig.savefig(C.FIGURES / "phase1_redundancy.png", dpi=160)


if __name__ == "__main__":
    sys.exit(main())
