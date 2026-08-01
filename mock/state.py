"""In-memory world state and the event bus behind ``/events``.

The real control plane swaps the dicts for SQLite and the bus for Redis pub/sub.
The interface it exposes to the rest of the app does not change.
"""

from __future__ import annotations

import asyncio
import copy
from collections import deque
from datetime import datetime, timezone

from contracts.entities import Link, Node, Region
from contracts.events import Event, EventPayload, StreamReset
from mock.fixtures import LINKS, NODES, REGIONS

REPLAY_BUFFER_SIZE = 512
SUBSCRIBER_QUEUE_SIZE = 256


class EventBus:
    """Fan-out with a bounded replay buffer.

    ``seq`` is monotonic for the life of the process. A reconnecting client
    passes its last seen seq; anything still in the buffer is replayed, and if
    the gap is too wide the client is told to re-hydrate instead of silently
    missing state.
    """

    def __init__(self) -> None:
        self._seq = 0
        self._buffer: deque[Event] = deque(maxlen=REPLAY_BUFFER_SIZE)
        self._subscribers: set[asyncio.Queue[Event]] = set()

    @property
    def seq(self) -> int:
        return self._seq

    async def publish(self, payload: EventPayload) -> Event:
        self._seq += 1
        event = Event(seq=self._seq, ts=datetime.now(timezone.utc), payload=payload)
        self._buffer.append(event)

        for queue in list(self._subscribers):
            try:
                queue.put_nowait(event)
            except asyncio.QueueFull:
                # A stalled client must not block the bus. Drop it; its socket
                # will close and it will reconnect with ?since= and catch up.
                self._subscribers.discard(queue)
        return event

    def subscribe(self, since: int | None = None) -> tuple[asyncio.Queue[Event], list[Event]]:
        """Register a subscriber and return it plus any backlog to send first."""
        queue: asyncio.Queue[Event] = asyncio.Queue(maxsize=SUBSCRIBER_QUEUE_SIZE)
        self._subscribers.add(queue)

        if since is None:
            return queue, []

        oldest = self._buffer[0].seq if self._buffer else self._seq + 1
        if since < oldest - 1:
            reset = Event(seq=self._seq, payload=StreamReset())
            return queue, [reset]

        return queue, [event for event in self._buffer if event.seq > since]

    def unsubscribe(self, queue: asyncio.Queue[Event]) -> None:
        self._subscribers.discard(queue)

    @property
    def subscriber_count(self) -> int:
        return len(self._subscribers)


class World:
    """Mutable node/region/link state, seeded from the fixtures."""

    def __init__(self) -> None:
        self.bus = EventBus()
        # Node id -> the pull task currently running, so assign is idempotent.
        self.pulls: dict[str, asyncio.Task[None]] = {}
        self.reset()

    def reset(self) -> None:
        """Restore the seed topology. Used between tests."""
        for task in self.pulls.values():
            task.cancel()
        self.pulls = {}
        self.nodes: dict[str, Node] = {n.id: copy.deepcopy(n) for n in NODES}
        self.regions: dict[str, Region] = {r.id: copy.deepcopy(r) for r in REGIONS}
        self.links: list[Link] = copy.deepcopy(LINKS)


world = World()
