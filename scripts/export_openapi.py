"""Dump the OpenAPI schema and the WebSocket event schema to ``contracts/``.

Both artifacts are committed so contract changes show up as reviewable diffs,
and so the frontend's TypeScript types can be regenerated from them.

    python scripts/export_openapi.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from contracts.events import Event  # noqa: E402
from mock.main import app  # noqa: E402

OUT_DIR = Path(__file__).resolve().parents[1] / "contracts"


def main() -> None:
    openapi_path = OUT_DIR / "openapi.json"
    openapi_path.write_text(json.dumps(app.openapi(), indent=2) + "\n", encoding="utf-8")

    # The WS contract is invisible to OpenAPI, so it ships as its own JSON Schema.
    events_path = OUT_DIR / "events.schema.json"
    events_path.write_text(
        json.dumps(Event.model_json_schema(), indent=2) + "\n", encoding="utf-8"
    )

    print(f"wrote {openapi_path.relative_to(OUT_DIR.parent)}")
    print(f"wrote {events_path.relative_to(OUT_DIR.parent)}")


if __name__ == "__main__":
    main()
