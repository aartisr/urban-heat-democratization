"""Exercise normal API paths while research-only imports are unavailable.

CI installs the research toolchain so ordinary imports can accidentally hide a
missing Vercel dependency. This smoke test deliberately blocks GIS/scientific
roots and then imports the API and exercises every bundled city's map and
scenario-preview paths, matching the lean serverless environment.
"""

from __future__ import annotations

import asyncio
import builtins
from pathlib import Path
import sys


BLOCKED_ROOTS = {"geopandas", "pandas", "pyproj", "rasterio", "scipy", "shapely"}
_real_import = builtins.__import__


def _blocked_import(name, globals=None, locals=None, fromlist=(), level=0):
    if name.split(".", 1)[0] in BLOCKED_ROOTS:
        raise ModuleNotFoundError(
            f"Lean runtime smoke test blocked optional dependency: {name}",
            name=name,
        )
    return _real_import(name, globals, locals, fromlist, level)


def main() -> int:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    builtins.__import__ = _blocked_import
    from api.main import _CITY_STORE, preview_scenario
    from core.city_maps import city_map_payload

    async def exercise() -> None:
        for city_id in _CITY_STORE:
            await preview_scenario(city_id, 120_000, "best_under_budget")
            payload = city_map_payload(city_id)
            if not isinstance(payload, dict) or payload.get("cityId") != city_id:
                raise AssertionError(f"Map contract returned an invalid payload for {city_id}")

    asyncio.run(exercise())
    print(f"Lean runtime smoke test passed for {len(_CITY_STORE)} cities.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
