from __future__ import annotations

import logging
import os
import time
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse


_PUBLIC_READ_PREFIXES = (
    "/api/v1/cities",
    "/api/v1/city-experiences",
    "/api/v1/bundled-packages",
    "/api/v1/scenarios",
    "/api/v1/cost-sources",
    "/api/v1/interventions",
    "/api/v1/robustness/lab",
)


def _cache_control_for_read(request: Request) -> str | None:
    """Return a bounded shared-cache policy for deterministic public reads.

    Vercel can serve these responses from its edge instead of invoking the
    Python function for every visitor. Explicitly exclude auth, mutations,
    live refresh, registration, and run state because those are user- or
    time-sensitive. Route handlers may provide a more specific policy first.
    """
    if request.method not in {"GET", "HEAD"}:
        return None
    path = request.url.path
    if not path.startswith(_PUBLIC_READ_PREFIXES):
        return None
    excluded_fragments = (
        "/live-thermal",
        "/data-registration",
        "/runs",
        "/export",
        "/reset",
        "/what-if",
    )
    if any(fragment in path for fragment in excluded_fragments):
        return None
    return "public, max-age=30, s-maxage=300, stale-while-revalidate=3600"


def build_api_logger() -> logging.Logger:
    logger = logging.getLogger("urban_heat_democratization.api")
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
        logger.addHandler(handler)
    logger.setLevel(getattr(logging, os.getenv("UHD_LOG_LEVEL", "INFO").upper(), logging.INFO))
    return logger


def install_http_middleware(app: FastAPI, logger: logging.Logger) -> None:
    # Install compression exactly once. A second gzip layer causes redundant
    # CPU work for large JSON responses, which is particularly expensive on a
    # serverless function where active CPU is metered. Level 1 preserves most
    # bandwidth savings while minimizing compression time.
    app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=1)

    @app.middleware("http")
    async def request_tracing_middleware(request: Request, call_next):
        request_id = request.headers.get("x-request-id") or uuid4().hex
        started_at = time.perf_counter()
        try:
            response = await call_next(request)
        except Exception as exc:
            elapsed_ms = round((time.perf_counter() - started_at) * 1000, 2)
            logger.exception(
                "request_failed request_id=%s method=%s path=%s elapsed_ms=%s error=%s",
                request_id,
                request.method,
                request.url.path,
                elapsed_ms,
                exc.__class__.__name__,
            )
            return JSONResponse(
                status_code=500,
                content={
                    "error": {
                        "code": "internal_server_error",
                        "message": "Unexpected server error. Retry or contact support with the request ID.",
                        "requestId": request_id,
                    }
                },
                headers={"x-request-id": request_id},
            )

        elapsed_ms = round((time.perf_counter() - started_at) * 1000, 2)
        response.headers["x-request-id"] = request_id
        response.headers["x-content-type-options"] = "nosniff"
        response.headers["x-frame-options"] = "DENY"
        response.headers["referrer-policy"] = "strict-origin-when-cross-origin"
        response.headers["permissions-policy"] = "camera=(), microphone=(), geolocation=()"
        if os.getenv("VERCEL") == "1" or os.getenv("UHD_RUNTIME_MODE", "").strip().lower() == "serverless":
            response.headers["strict-transport-security"] = "max-age=31536000; includeSubDomains"
        if "cache-control" not in response.headers:
            response.headers["cache-control"] = _cache_control_for_read(request) or "no-store"
        logger.info(
            "request_complete request_id=%s method=%s path=%s status=%s elapsed_ms=%s",
            request_id,
            request.method,
            request.url.path,
            response.status_code,
            elapsed_ms,
        )
        return response
