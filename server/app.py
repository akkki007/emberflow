"""Chat demo backend.

    uv run uvicorn server.app:app --port 8000

POST /api/chat      {messages, location, policy} -> text/event-stream of
                    decision, token*, receipt, admission (or error)
GET  /api/topology  zones, 15 nodes, user cities (static)
GET  /api/live      grid per zone, queue per node, debts, route preview for a location
GET  /api/locate    GeoIP guess of the user's location (ipapi.co), never stored
GET  /api/history   stored hourly grid history per zone (data/carbon/history.csv)
POST /api/surge     {zone, factor}: scale simulated background load in a zone
POST /api/debts/reset  zero the joint policy's Q and Z
POST /api/cache/clear  empties the cache (demo reset)

While running, the server samples all five zones from Electricity Maps every
hour, so grid history accumulates even when nobody is chatting.
"""

from __future__ import annotations

import asyncio
import ipaddress
import json
import os
from contextlib import asynccontextmanager, suppress
from dataclasses import asdict

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from common import config as C

load_dotenv(C.ROOT / ".env")

from common.india import state_zone  # noqa: E402
from server import history  # noqa: E402
from server import india as I  # noqa: E402
from server.live import LLM_MODEL, POLICIES, USD_INR, Live, resolve_user  # noqa: E402  (env must load first)

SAMPLE_EVERY_S = 3600
live: Live | None = None


async def sampler():
    while True:
        with suppress(Exception):  # a failed sample is retried next hour; readings carry their own error
            await live.grid.readings(force=True)
        await asyncio.sleep(SAMPLE_EVERY_S)


@asynccontextmanager
async def lifespan(_: FastAPI):
    global live
    live = Live()
    task = asyncio.create_task(sampler())
    yield
    task.cancel()


app = FastAPI(title="emberflow demo", lifespan=lifespan)


class Message(BaseModel):
    role: str
    content: str


class Location(BaseModel):
    city: str | None = None
    state: str | None = None
    lat: float | None = None
    lon: float | None = None
    source: str | None = None  # "explicit" (picker) | "geoip"


class ChatRequest(BaseModel):
    messages: list[Message]
    location: Location | None = None
    policy: str = "joint"


class Surge(BaseModel):
    zone: str
    factor: float


def sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@app.post("/api/chat")
async def chat(req: ChatRequest):
    if not req.messages or req.messages[-1].role != "user" or not req.messages[-1].content.strip():
        raise HTTPException(400, "last message must be a non-empty user message")
    msgs = [m.model_dump() for m in req.messages[-12:]]
    loc = req.location.model_dump() if req.location else None

    async def stream():
        try:
            async for event, data in live.chat(msgs, loc, req.policy):
                yield sse(event, data)
        except Exception as e:  # surface upstream failures (missing key, rate limit) in the UI
            yield sse("error", {"message": f"{type(e).__name__}: {str(e)[:300]}"})

    return StreamingResponse(stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.get("/api/topology")
async def topology():
    return {"zones": I.ZONES, "cities": list(I.CITY.values()), "slo_ms": C.L_SLO_MS, "usd_inr": USD_INR,
            "policies": POLICIES,
            "nodes": [{"id": n.id, "zone": n.zone, "city": n.city, "lat": n.lat, "lon": n.lon,
                       "servers": n.spec.servers, "decode_tok_s": n.spec.decode_tok_s, "pue": n.spec.pue}
                      for n in I.NODES.values()]}


@app.get("/api/live")
async def live_state(city: str | None = None, state: str | None = None, lat: float | None = None,
                     lon: float | None = None, source: str | None = None, policy: str = "joint"):
    grid = await live.grid.readings()
    user = resolve_user({"city": city, "state": state, "lat": lat, "lon": lon, "source": source})
    return {"grid": {z: asdict(r) for z, r in grid.items()}, "nodes": live.node_state(),
            "surge": live.load.surge, "user": user, "preview": live.preview(user, grid, policy),
            "cache_entries": len(live.cache.entries), "debts": live.debts(),
            "sampler": {"last_fetch": live.grid.last_fetch, "stored": live.grid.stored, "every_s": SAMPLE_EVERY_S}}


@app.get("/api/locate")
async def locate(request: Request):
    """Guess the user's location from their IP. On localhost the browser and the
    server share a public IP, so ipapi.co is asked about the caller itself."""
    ip = (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "")).split(",")[0].strip()
    with suppress(ValueError):
        if ipaddress.ip_address(ip).is_private or ipaddress.ip_address(ip).is_loopback:
            ip = ""
    url = f"https://ipapi.co/{ip}/json/" if ip else "https://ipapi.co/json/"
    try:
        async with httpx.AsyncClient(timeout=6, headers={"User-Agent": "emberflow-demo"}) as client:
            r = (await client.get(url)).json()
    except (httpx.HTTPError, ValueError) as e:
        raise HTTPException(502, f"GeoIP lookup failed: {type(e).__name__}")
    if r.get("error") or r.get("latitude") is None:
        raise HTTPException(502, f"GeoIP lookup failed: {r.get('reason', 'no location')}")
    if r.get("country_code") != "IN":
        raise HTTPException(422, f"IP located outside India ({r.get('country_name', '?')}); pick a city instead")
    loc = {"city": r.get("city"), "state": r.get("region"), "lat": r["latitude"], "lon": r["longitude"],
           "source": "geoip"}
    return {**resolve_user(loc), "state_matched": state_zone(r.get("region")) is not None,
            "provider": "ipapi.co", "accuracy": "city-level at best; ISPs often resolve to a hub city"}


@app.get("/api/history")
async def grid_history(hours: int = 72):
    return history.read(max(1, min(hours, 24 * 30)))


@app.post("/api/surge")
async def surge(req: Surge):
    if req.zone not in I.ZONES:
        raise HTTPException(400, f"unknown zone {req.zone}")
    live.load.surge[req.zone] = max(0.0, min(req.factor, 4.0))
    return {"surge": live.load.surge}


@app.post("/api/debts/reset")
async def reset_debts():
    live.Q = live.Z = 0.0
    return live.debts()


@app.get("/api/status")
async def status():
    return {"llm_model": LLM_MODEL, "llm_key": live.has_llm, "jev_key": live.jev is not None,
            "grid_key": bool(live.grid.token), "cache_entries": len(live.cache.entries), "jev_model": C.JEV_MODEL}


@app.post("/api/cache/clear")
async def clear_cache():
    live.cache.clear()
    return {"cache_entries": 0}
