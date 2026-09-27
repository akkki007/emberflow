"""Chat demo backend.

    uv run uvicorn server.app:app --port 8000

POST /api/chat   {messages: [{role, content}, ...]} -> text/event-stream of
                 decision, token*, receipt, admission (or error)
GET  /api/grid   live grid per demo node (Electricity Maps, 5-min cache)
GET  /api/cache  cache size; POST /api/cache/clear empties it (demo reset)
"""

from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from common import config as C

load_dotenv(C.ROOT / ".env")

from server.live import DEMO_NODES, LLM_MODEL, Live  # noqa: E402  (env must load first)
from server.grid import ZONES  # noqa: E402

live: Live | None = None


@asynccontextmanager
async def lifespan(_: FastAPI):
    global live
    live = Live()
    yield


app = FastAPI(title="emberflow demo", lifespan=lifespan)


class Message(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    messages: list[Message]


def sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@app.post("/api/chat")
async def chat(req: ChatRequest):
    if not req.messages or req.messages[-1].role != "user" or not req.messages[-1].content.strip():
        raise HTTPException(400, "last message must be a non-empty user message")
    msgs = [m.model_dump() for m in req.messages[-12:]]

    async def stream():
        try:
            async for event, data in live.chat(msgs):
                yield sse(event, data)
        except Exception as e:  # surface upstream failures (missing key, rate limit) in the UI
            yield sse("error", {"message": f"{type(e).__name__}: {str(e)[:300]}"})

    return StreamingResponse(stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.get("/api/grid")
async def grid():
    return {"nodes": await live.grid.as_json(),
            "rtt_ms": {n: s.rtt_ms for n, s in DEMO_NODES.items()},
            "zones": ZONES}


@app.get("/api/status")
async def status():
    return {"llm_model": LLM_MODEL, "llm_key": bool(os.environ.get("OPENAI_API_KEY")),
            "jev_key": bool(os.environ.get("TYPESAFE_API_KEY")),
            "grid_key": bool(os.environ.get("ELECTRICITYMAPS_TOKEN", "").strip()),
            "cache_entries": len(live.cache.entries), "jev_model": C.JEV_MODEL}


@app.post("/api/cache/clear")
async def clear_cache():
    live.cache.clear()
    return {"cache_entries": 0}
