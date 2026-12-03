"""FastAPI router for bundled and run artifact inspection & downloads."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse


def create_artifacts_router(
    *,
    artifact_catalog: Callable[[], list[dict[str, object]]],
    artifact_path_by_id: Callable[[str], Path | None],
) -> APIRouter:
    router = APIRouter(tags=["artifacts"])

    @router.get("/api/v1/artifacts")
    async def list_artifacts():
        return artifact_catalog()

    @router.get("/api/v1/artifacts/{artifact_id}")
    async def artifact_download(artifact_id: str):
        path = artifact_path_by_id(artifact_id)
        if path is None:
            raise HTTPException(status_code=404, detail="Artifact not found")
        return FileResponse(
            path,
            filename=path.name,
            headers={"cache-control": "public, max-age=3600"},
        )

    return router
