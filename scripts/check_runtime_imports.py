"""Guard the lean API import graph from research-only dependencies.

The Vercel function imports the onboarding and map contracts at startup. GIS
processing libraries belong behind explicit research commands; importing one
at module scope can prevent every API route from booting when the lean runtime
does not ship its native dependencies.
"""

from __future__ import annotations

import ast
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
RUNTIME_MODULES = (
    "api/main.py",
    "core/city_onboarding_contract.py",
    "core/componentwise_overlay_validation.py",
    "core/independent_sensor_comparison.py",
    "core/independent_sensor_review.py",
    "core/scoped_spectral_preflight.py",
    "core/thermal_weather_context.py",
)
RESEARCH_ONLY_ROOTS = {"rasterio", "shapely", "geopandas", "scipy", "pandas"}


def imported_root(node: ast.AST) -> str | None:
    if isinstance(node, ast.Import):
        names = [alias.name for alias in node.names]
    elif isinstance(node, ast.ImportFrom):
        names = [node.module or ""]
    else:
        return None
    for name in names:
        root = name.split(".", 1)[0]
        if root in RESEARCH_ONLY_ROOTS:
            return root
    return None


def main() -> int:
    violations: list[str] = []
    for relative in RUNTIME_MODULES:
        path = ROOT / relative
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in tree.body:
            root = imported_root(node)
            if root:
                violations.append(f"{relative}:{node.lineno}: top-level import of research-only dependency {root}")
    if violations:
        print("Lean runtime import contract failed:")
        print("\n".join(f"- {item}" for item in violations))
        return 1
    print(f"Lean runtime import contract passed for {len(RUNTIME_MODULES)} modules.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
