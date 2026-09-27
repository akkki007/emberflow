"""Precompute every Jev answer the simulator will need, once.

    uv run python -m jev.precompute --estimate          # jobs, tokens, $; no calls
    uv run python -m jev.precompute --limit 20          # smoke test
    uv run python -m jev.precompute                     # full run (resumable)

Raw answers append to data/jev/{verify,admit}.jsonl, one line per call, so a
crash or Ctrl-C resumes where it left off. `--consolidate` (also run at the end)
flattens them into data/jev_verify.parquet and data/jev_admit.parquet.

Needs TYPESAFE_API_KEY, from the environment or a gitignored .env at the repo root. The model is pinned (common.config.JEV_MODEL).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import time
from dataclasses import dataclass

import numpy as np
import pandas as pd

from common import config as C
from jev import questions as Q

OUT = C.DATA / "jev"
RPS = 18  # stay under the 1,200 requests/min limit
CONCURRENCY = 16


@dataclass
class Job:
    kind: str  # "verify" | "admit"
    request_id: int
    state: dict
    questions: dict
    entry_ids: list[int]
    cosines: list[float]


def build_jobs(trace: pd.DataFrame, cand: pd.DataFrame) -> tuple[list[Job], list[Job]]:
    prompts = trace.prompt.to_numpy()
    answers = [a if isinstance(a, str) else None for a in trace.response]

    # Grey-zone candidates per request, best first.
    grey = cand[(cand.cosine >= C.GREY_LO) & (cand.cosine < C.GREY_HI)].sort_values(["request_id", "rank"])
    by_req = {r: list(zip(g.entry_id, g.cosine)) for r, g in grey.groupby("request_id")}

    # Labelled QQP pairs: always verify the second question against its partner,
    # whatever the cosine, so calibration covers the whole labelled set.
    para = trace[trace.source == "paraphrase"].sort_values("request_id")
    E = np.load(C.DATA / "embeddings.npy")
    for _, g in para.groupby("pair_id"):
        if len(g) != 2:
            continue
        first, second = g.request_id.iloc[0], g.request_id.iloc[1]
        lst = by_req.setdefault(second, [])
        if first not in {e for e, _ in lst}:
            lst.append((first, float(E[first] @ E[second])))

    verify = []
    for rid, lst in sorted(by_req.items()):
        entries = [(prompts[e], answers[e]) for e, _ in lst]
        verify.append(Job(
            "verify", int(rid), Q.verify_state(prompts[rid], entries), Q.verify_questions(len(lst)),
            [int(e) for e, _ in lst], [float(c) for _, c in lst],
        ))
    admit = [Job("admit", int(r), Q.admit_state(p), Q.ADMIT_QUESTIONS, [], [])
             for r, p in zip(trace.request_id, prompts)]
    return verify, admit


def approx_tokens(job: Job) -> int:
    qs = json.dumps({k: v.model_dump(exclude_none=True) for k, v in job.questions.items()})
    return (len(json.dumps(job.state)) + len(qs)) // 4


def done_ids(kind: str) -> set[int]:
    path = OUT / f"{kind}.jsonl"
    if not path.exists():
        return set()
    with open(path) as f:
        return {json.loads(line)["request_id"] for line in f if line.strip()}


async def run(jobs: list[Job]) -> None:
    from dotenv import load_dotenv
    from typesafe_sdk import AsyncTypeSafeClient

    load_dotenv(C.ROOT / ".env")
    if not os.environ.get("TYPESAFE_API_KEY"):
        raise SystemExit("TYPESAFE_API_KEY is not set (env or .env at the repo root)")

    OUT.mkdir(parents=True, exist_ok=True)
    files = {k: open(OUT / f"{k}.jsonl", "a") for k in ("verify", "admit")}
    sem = asyncio.Semaphore(CONCURRENCY)
    interval, next_slot = 1.0 / RPS, time.monotonic()
    lock = asyncio.Lock()
    n_done, n_fail, t0 = 0, 0, time.monotonic()

    async def one(client, job: Job) -> None:
        nonlocal next_slot, n_done, n_fail
        async with lock:  # simple token-bucket pacing
            wait = next_slot - time.monotonic()
            next_slot = max(next_slot, time.monotonic()) + interval
        if wait > 0:
            await asyncio.sleep(wait)
        async with sem:
            start = time.perf_counter()
            try:
                res = await client.system_one(job.state, job.questions, model=C.JEV_MODEL)
            except Exception as e:  # SDK already retried 429/529; log and move on
                n_fail += 1
                print(f"  ! {job.kind} {job.request_id}: {type(e).__name__}: {str(e)[:120]}")
                return
            latency_ms = (time.perf_counter() - start) * 1000
        answers = {}
        for k, a in res.answers.items():
            if a.type == "noul":
                answers[k] = {"noul": a.noul}
            elif a.type == "score":
                answers[k] = {"score": a.score, "confidence": a.confidence,
                              "probabilities": {str(i): p for i, p in a.probabilities.items()}}
        files[job.kind].write(json.dumps({
            "request_id": job.request_id, "entry_ids": job.entry_ids, "cosines": job.cosines,
            "answers": answers, "model": res.model, "input_tokens": res.usage.input_tokens,
            "latency_ms": round(latency_ms, 1),
        }) + "\n")
        n_done += 1
        if n_done % 250 == 0:
            files[job.kind].flush()
            rate = n_done / (time.monotonic() - t0)
            print(f"  {n_done}/{len(jobs)} done ({rate:.1f}/s, {n_fail} failed)")

    async with AsyncTypeSafeClient(model=C.JEV_MODEL) as client:
        await asyncio.gather(*(one(client, j) for j in jobs))
    for f in files.values():
        f.close()
    print(f"finished: {n_done} ok, {n_fail} failed (rerun to retry failures)")


def consolidate() -> None:
    def rows(kind):
        path = OUT / f"{kind}.jsonl"
        if not path.exists():
            return []
        with open(path) as f:
            recs = {}
            for line in f:
                r = json.loads(line)
                recs[r["request_id"]] = r  # last write wins
        return list(recs.values())

    v = [
        dict(request_id=r["request_id"], entry_id=e, cosine=c, p_correct=r["answers"][f"reuse_{i}"]["noul"],
             n_candidates=len(r["entry_ids"]), input_tokens=r["input_tokens"],
             latency_ms=r["latency_ms"], model=r["model"])
        for r in rows("verify") for i, (e, c) in enumerate(zip(r["entry_ids"], r["cosines"]))
    ]
    a = [
        dict(request_id=r["request_id"],
             p_time_sensitive=r["answers"]["time_sensitive"]["noul"],
             p_personal=r["answers"]["personal"]["noul"],
             p_creative=r["answers"]["creative"]["noul"],
             length_score=r["answers"]["answer_length"]["score"],
             length_confidence=r["answers"]["answer_length"]["confidence"],
             input_tokens=r["input_tokens"], latency_ms=r["latency_ms"], model=r["model"])
        for r in rows("admit")
    ]
    pd.DataFrame(v).to_parquet(C.DATA / "jev_verify.parquet", index=False)
    pd.DataFrame(a).to_parquet(C.DATA / "jev_admit.parquet", index=False)
    print(f"consolidated {len(v)} verify pairs, {len(a)} admit rows")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--estimate", action="store_true", help="count jobs and cost, make no calls")
    ap.add_argument("--limit", type=int, help="run at most N jobs of each kind (smoke test)")
    ap.add_argument("--only", choices=["verify", "admit"])
    ap.add_argument("--consolidate", action="store_true", help="only rebuild the parquet tables")
    args = ap.parse_args()

    if args.consolidate:
        return consolidate()

    trace = pd.read_parquet(C.DATA / "trace.parquet")
    cand = pd.read_parquet(C.DATA / "candidates.parquet")
    verify, admit = build_jobs(trace, cand)
    groups = {"verify": verify, "admit": admit}
    if args.only:
        groups = {args.only: groups[args.only]}

    todo = []
    for kind, jobs in groups.items():
        seen = done_ids(kind)
        pending = [j for j in jobs if j.request_id not in seen]
        if args.limit:
            pending = pending[: args.limit]
        tok = sum(approx_tokens(j) for j in pending)
        pairs = sum(len(j.entry_ids) for j in pending)
        print(f"{kind:6s}: {len(jobs)} jobs, {len(seen)} done, "
              f"{len(pending)} to run" + (f" ({pairs} candidate pairs)" if kind == "verify" else "")
              + f", ~{tok / 1e6:.2f}M input tokens ≈ ${tok / 1e6 * C.JEV_PRICE_PER_MTOK:.2f}")
        todo += pending

    if args.estimate or not todo:
        print(f"~{len(todo) / RPS / 60:.0f} min at {RPS} req/s")
        return
    asyncio.run(run(todo))
    consolidate()


if __name__ == "__main__":
    main()
