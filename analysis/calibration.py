"""Gate 2: is Jev's reuse probability calibrated, and does it beat cosine?

Ground truth comes only from labelled QQP pairs (the second question checked
against its partner); Jev never grades itself. Pairs are split 50/50 by pair_id:
calibration split fits an isotonic map, the test split measures δ.

Reads data/trace.parquet, data/jev_verify.parquet, data/jev_admit.parquet; writes
  results/phase2/calibration.json   (also read by the dashboard)
  data/jev_isotonic.json            (recalibration map for the simulator)
  figures/phase2_calibration.png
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
from scipy.stats import spearmanr
from sklearn.isotonic import IsotonicRegression
from sklearn.metrics import roc_auc_score

from common import config as C

N_BINS = 10


def reliability(p: np.ndarray, y: np.ndarray, n_bins: int = N_BINS) -> dict:
    """Equal-width reliability bins plus ECE (count-weighted) and MCE."""
    edges = np.linspace(0, 1, n_bins + 1)
    which = np.clip(np.digitize(p, edges[1:-1]), 0, n_bins - 1)
    bins, ece, mce = [], 0.0, 0.0
    for b in range(n_bins):
        m = which == b
        if not m.any():
            continue
        conf, acc = float(p[m].mean()), float(y[m].mean())
        gap = abs(conf - acc)
        ece += m.mean() * gap
        mce = max(mce, gap)
        bins.append({"lo": float(edges[b]), "hi": float(edges[b + 1]), "mean_p": conf, "freq": acc, "n": int(m.sum())})
    return {"ece": float(ece), "mce": float(mce), "brier": float(np.mean((p - y) ** 2)), "bins": bins}


def hit_bound_gap(p: np.ndarray, y: np.ndarray, taus=np.linspace(0.3, 0.95, 14)) -> float:
    """Max over thresholds τ of |true false-hit rate − predicted mean(1−p)| among
    accepted pairs (p ≥ τ). This is the δ the ε + δ bound actually uses."""
    gaps = [abs((1 - y[p >= t]).mean() - (1 - p[p >= t]).mean()) for t in taus if (p >= t).sum() >= 30]
    return float(max(gaps)) if gaps else float("nan")


def recall_at_precision(score: np.ndarray, y: np.ndarray, precision: float) -> float:
    """Best recall any threshold on `score` reaches while keeping precision ≥ target."""
    order = np.argsort(-score)
    tp = np.cumsum(y[order])
    prec = tp / np.arange(1, len(y) + 1)
    ok = prec >= precision
    return float(tp[ok].max() / y.sum()) if ok.any() else 0.0


def labelled_pairs(trace: pd.DataFrame, ver: pd.DataFrame) -> pd.DataFrame:
    para = trace[trace.source == "paraphrase"].sort_values("request_id")
    g = para.groupby("pair_id")
    pairs = pd.DataFrame({
        "request_id": g.request_id.last(), "entry_id": g.request_id.first(),
        "label": g.pair_label.first().astype(bool),
    }).reset_index()
    df = pairs.merge(ver, on=["request_id", "entry_id"], how="inner")
    rng = np.random.default_rng(C.SEED)
    test_ids = set(rng.permutation(df.pair_id.unique())[: df.pair_id.nunique() // 2])
    df["split"] = np.where(df.pair_id.isin(test_ids), "test", "calib")
    return df


def main() -> int:
    trace = pd.read_parquet(C.DATA / "trace.parquet")
    ver = pd.read_parquet(C.DATA / "jev_verify.parquet")
    adm = pd.read_parquet(C.DATA / "jev_admit.parquet")
    models = sorted(set(ver.model) | set(adm.model))

    df = labelled_pairs(trace, ver)
    cal, test = df[df.split == "calib"], df[df.split == "test"]
    iso = IsotonicRegression(y_min=0, y_max=1, out_of_bounds="clip").fit(cal.p_correct, cal.label)
    p_raw, y = test.p_correct.to_numpy(), test.label.to_numpy().astype(float)
    p_iso = iso.predict(p_raw)

    grey = test[(test.cosine >= C.GREY_LO) & (test.cosine < C.GREY_HI)]
    fixed_prec = float(test.label[test.cosine >= C.FIXED_COSINE].mean())

    raw, recal = reliability(p_raw, y), reliability(p_iso, y)
    s = {
        "models": models,
        "n_labelled": int(len(df)), "n_test": int(len(test)), "n_test_grey": int(len(grey)),
        "raw": {**raw, "hit_bound_gap": hit_bound_gap(p_raw, y)},
        "isotonic": {**recal, "hit_bound_gap": hit_bound_gap(p_iso, y)},
        "auc": {
            "jev_all": float(roc_auc_score(y, p_raw)),
            "cosine_all": float(roc_auc_score(y, test.cosine)),
            "jev_grey": float(roc_auc_score(grey.label, grey.p_correct)) if grey.label.nunique() == 2 else None,
            "cosine_grey": float(roc_auc_score(grey.label, grey.cosine)) if grey.label.nunique() == 2 else None,
        },
        # Same false-hit rate as the README's cosine 0.83 cache: how many true
        # duplicates does each signal let through?
        "at_fixed_precision": {
            "precision": fixed_prec,
            "cosine_recall": recall_at_precision(test.cosine.to_numpy(), y, fixed_prec),
            "jev_recall": recall_at_precision(p_raw, y, fixed_prec),
        },
    }

    # Admission signals (no ground truth: report what the gate would do).
    chat = adm.merge(trace[["request_id", "source", "output_tokens"]], on="request_id")
    chat = chat[chat.source == "chat"]
    cacheable = (adm[["p_time_sensitive", "p_personal", "p_creative"]] < 0.5).all(axis=1)
    s["admit"] = {
        "n": int(len(adm)),
        "cacheable_share": float(cacheable.mean()),
        "flag_share": {k: float((adm[f"p_{k}"] >= 0.5).mean()) for k in ("time_sensitive", "personal", "creative")},
        "length_spearman_chat": float(spearmanr(chat.length_score, chat.output_tokens).statistic),
        "length_level_median_tokens": {
            str(lv): float(g.output_tokens.median()) for lv, g in chat.groupby(chat.length_score.round().astype(int))
        },
    }
    lat = pd.concat([ver.drop_duplicates("request_id")[["latency_ms", "input_tokens"]].assign(kind="verify"),
                     adm[["latency_ms", "input_tokens"]].assign(kind="admit")])
    s["jev_cost"] = {
        k: {"p50_ms": float(g.latency_ms.median()), "p95_ms": float(g.latency_ms.quantile(0.95)),
            "mean_input_tokens": float(g.input_tokens.mean()), "calls": int(len(g)),
            "usd": float(g.input_tokens.sum() / 1e6 * C.JEV_PRICE_PER_MTOK)}
        for k, g in lat.groupby("kind")
    }

    delta = min(raw["ece"], recal["ece"])
    beats = s["auc"]["jev_grey"] is not None and s["auc"]["jev_grey"] > s["auc"]["cosine_grey"]
    checks = {"ece": delta <= C.GATE2_MAX_ECE, "beats_cosine_in_grey": bool(beats)}
    s["delta"] = delta
    s["use_isotonic"] = recal["ece"] < raw["ece"]
    s["gate2"] = {"pass": all(checks.values()), "checks": checks, "thresholds": {"max_ece": C.GATE2_MAX_ECE}}

    # Scatter sample for the dashboard: cosine vs Jev p, coloured by label.
    samp = test.sample(min(600, len(test)), random_state=C.SEED)
    s["scatter"] = [{"cosine": round(float(r.cosine), 4), "p": round(float(r.p_correct), 4), "label": bool(r.label)}
                    for r in samp.itertuples()]

    out = C.RESULTS / "phase2"
    out.mkdir(parents=True, exist_ok=True)
    (out / "calibration.json").write_text(json.dumps(s, indent=2))
    (C.DATA / "jev_isotonic.json").write_text(json.dumps(
        {"x": iso.X_thresholds_.tolist(), "y": iso.y_thresholds_.tolist(), "use": s["use_isotonic"]}))
    plot(s, test)

    print(json.dumps({k: v for k, v in s.items() if k not in ("scatter",)}, indent=2, default=str)[:6000])
    print("GATE 2", "PASS" if s["gate2"]["pass"] else "FAIL")
    return 0 if s["gate2"]["pass"] else 1


def plot(s: dict, test: pd.DataFrame) -> None:
    fig, (a, b) = plt.subplots(1, 2, figsize=(11, 4.2), constrained_layout=True)
    a.plot([0, 1], [0, 1], color="0.6", lw=1, ls="--")
    for key, color, label in (("raw", "#0b6e99", "Jev raw"), ("isotonic", "#ea4e43", "isotonic")):
        bins = s[key]["bins"]
        a.plot([x["mean_p"] for x in bins], [x["freq"] for x in bins], "o-", color=color, lw=2, ms=5,
               label=f"{label} (ECE {s[key]['ece']:.3f})")
    a.set(xlabel="predicted p(reuse correct)", ylabel="observed duplicate rate", xlim=(0, 1), ylim=(0, 1),
          title="Reliability, held-out QQP pairs")
    a.legend(frameon=False, fontsize=8)

    for lab, color, name in ((True, "#0b6e99", "duplicate"), (False, "#ea4e43", "not duplicate")):
        m = test.label == lab
        b.scatter(test.cosine[m], test.p_correct[m], s=8, alpha=0.5, color=color, label=name, linewidths=0)
    b.axvspan(C.GREY_LO, C.GREY_HI, color="0.9", zorder=0)
    b.set(xlabel="cosine", ylabel="Jev p", ylim=(0, 1), title="Cosine vs Jev p")
    b.legend(frameon=False, fontsize=8)
    for ax in (a, b):
        ax.spines[["top", "right"]].set_visible(False)
    C.FIGURES.mkdir(exist_ok=True)
    fig.savefig(C.FIGURES / "phase2_calibration.png", dpi=160)


if __name__ == "__main__":
    sys.exit(main())
