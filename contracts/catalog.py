"""The model allowlist — the security boundary from section 6 of the plan.

A browser sends a *friendly name*. Only this table maps it to an Ollama tag,
and only server-side. Anything not in this dict is rejected before an agent is
ever contacted, so no user-supplied string can reach a shell.
"""

from __future__ import annotations

from pydantic import BaseModel, Field


class ModelSpec(BaseModel):
    name: str = Field(description="Friendly name; the only form the browser ever sends.")
    ollama_tag: str = Field(description="Exact tag passed to `ollama pull`. Server-side only.")
    mem_required_gb: float = Field(
        ge=0, description="Headroom needed to load. Checked against node.mem_free_gb."
    )
    params_b: float = Field(description="Parameter count in billions.")
    quantization: str
    context_tokens: int


MODEL_CATALOG: dict[str, ModelSpec] = {
    spec.name: spec
    for spec in [
        ModelSpec(
            name="qwen2.5-coder-1.5b",
            ollama_tag="qwen2.5-coder:1.5b",
            mem_required_gb=1.6,
            params_b=1.5,
            quantization="Q4_K_M",
            context_tokens=32768,
        ),
        ModelSpec(
            name="llama3.2-1b",
            ollama_tag="llama3.2:1b-instruct-q4_K_M",
            mem_required_gb=1.3,
            params_b=1.2,
            quantization="Q4_K_M",
            context_tokens=131072,
        ),
        ModelSpec(
            name="llama3.2-3b",
            ollama_tag="llama3.2:3b-instruct-q4_K_M",
            mem_required_gb=3.0,
            params_b=3.2,
            quantization="Q4_K_M",
            context_tokens=131072,
        ),
        ModelSpec(
            name="phi3.5-mini",
            ollama_tag="phi3.5:3.8b-mini-instruct-q4_0",
            mem_required_gb=3.2,
            params_b=3.8,
            quantization="Q4_0",
            context_tokens=131072,
        ),
        ModelSpec(
            name="mistral-7b",
            ollama_tag="mistral:7b-instruct-q4_K_M",
            mem_required_gb=5.1,
            params_b=7.2,
            quantization="Q4_K_M",
            context_tokens=32768,
        ),
    ]
}


def resolve(friendly_name: str) -> ModelSpec | None:
    """Return the spec for a friendly name, or ``None`` if it is not allowlisted."""
    return MODEL_CATALOG.get(friendly_name)
