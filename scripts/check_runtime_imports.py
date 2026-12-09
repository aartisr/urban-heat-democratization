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
RUNTIME_ROOTS = (ROOT / "api", ROOT / "core")
RESEARCH_ONLY_ROOTS = {"rasterio", "shapely", "geopandas", "scipy", "pandas", "pyproj"}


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


def internal_module_paths(path: Path, node: ast.AST) -> list[Path]:
    """Resolve local imports so the guard covers the complete API import graph."""
    if isinstance(node, ast.Import):
        names = [alias.name for alias in node.names]
        return [ROOT / (name.replace(".", "/") + ".py") for name in names if name.startswith(("api.", "core."))]
    if not isinstance(node, ast.ImportFrom):
        return []
    module = node.module or ""
    if node.level:
        package = path.parent
        for _ in range(node.level - 1):
            package = package.parent
        candidate = package / (module.replace(".", "/") if module else "")
        return [candidate.with_suffix(".py")]
    if module.startswith(("api.", "core.")):
        return [ROOT / (module.replace(".", "/") + ".py")]
    return []


def main() -> int:
    violations: list[str] = []
    visited: set[Path] = set()
    pending = [path for root in RUNTIME_ROOTS for path in root.rglob("*.py")]
    while pending:
        path = pending.pop()
        if path in visited or not path.is_file():
            continue
        visited.add(path)
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        relative = path.relative_to(ROOT)
        for node in tree.body:
            root = imported_root(node)
            if root:
                violations.append(f"{relative}:{node.lineno}: top-level import of research-only dependency {root}")
            pending.extend(internal_module_paths(path, node))
    if violations:
        print("Lean runtime import contract failed:")
        print("\n".join(f"- {item}" for item in violations))
        return 1
    print(f"Lean runtime import contract passed across {len(visited)} API/core modules.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
