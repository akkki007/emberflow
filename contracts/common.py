"""Shared enums and primitives. Imported by every other contract module."""

from __future__ import annotations

from enum import Enum


class NodeType(str, Enum):
    EDGE = "edge"
    CLOUD = "cloud"


class Accelerator(str, Enum):
    """What the node runs inference on.

    The plan originally spoke only of VRAM. Nodes without a discrete GPU report
    ``CPU`` and use system RAM for the same headroom check, so the memory guard
    is one code path rather than a special case per node.
    """

    CUDA = "cuda"
    ROCM = "rocm"
    METAL = "metal"
    CPU = "cpu"


class NodeStatus(str, Enum):
    OFFLINE = "offline"
    REGISTERED = "registered"
    INSTALLING = "installing"
    LOADED = "loaded"
    ERROR = "error"


class CarbonSource(str, Enum):
    """Provenance of a carbon number, so the UI never implies more than it knows."""

    LIVE = "live"
    CACHED = "cached"
    ESTIMATED = "estimated"
