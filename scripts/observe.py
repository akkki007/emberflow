"""Sample all five India zones from Electricity Maps into data/carbon/history.csv.

    uv run python scripts/observe.py              # one sample
    uv run python scripts/observe.py --every 3600 # keep sampling hourly

The live server does the same hourly while it runs; this is for collecting
history without it (e.g. from Windows Task Scheduler). Rows already stored for
a (zone, datetime) are skipped, so running it often costs nothing extra.
"""

import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv  # noqa: E402

from common import config as C  # noqa: E402

load_dotenv(C.ROOT / ".env")

from server.grid import Grid  # noqa: E402
from server.history import PATH  # noqa: E402


async def sample(grid: Grid) -> None:
    r = await grid.readings(force=True)
    live = [z for z, g in r.items() if g.source == "electricitymaps"]
    print(f"{len(live)}/5 zones live, {grid.stored} new rows -> {PATH}")
    for z, g in r.items():
        print(f"  {z}: {g.carbon_intensity:6.0f} g/kWh  {g.source}  {g.datetime or g.error}")


async def main(every: int | None) -> None:
    grid = Grid()
    while True:
        await sample(grid)
        if not every:
            return
        await asyncio.sleep(every)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--every", type=int, default=None, help="seconds between samples")
    asyncio.run(main(ap.parse_args().every))
