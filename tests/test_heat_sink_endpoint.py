"""Regression tests for the deployed heat-sink API contract."""

import asyncio
import json
from pathlib import Path

import httpx

from api.main import app


def test_vercel_rewrites_api_requests_to_python_function():
    config = json.loads((Path(__file__).parents[1] / "vercel.json").read_text())
    api_rewrite = next(item for item in config["rewrites"] if item["source"] == "/api/:path*")
    assert config["cleanUrls"] is True
    # cleanUrls routes extensionless destinations; retaining `.py` here makes
    # Vercel treat the rewrite as a static path instead of the Python function.
    assert api_rewrite["destination"] == "/api/main"


def test_vercel_includes_only_registered_runtime_city_assets():
    config = json.loads((Path(__file__).parents[1] / "vercel.json").read_text())
    include_files = config["functions"]["api/main.py"]["includeFiles"]
    assert len(include_files) <= 256
    assert "data/cities/**/{boundary,context,guides,metadata,overlays,thermal}/**/*" in include_files
    assert "/raw/" not in include_files
    assert "valid_mask" not in include_files


def test_heat_sink_analysis_route_returns_boston_payload():
    async def request():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.get(
                "/api/v1/heat-sink-analysis",
                params={
                    "cityId": "boston",
                    "tau": "1.2",
                    "fiedlerWeight": "0.55",
                    "seamPermeability": "0.65",
                },
            )

    response = asyncio.run(request())
    payload = response.json()
    assert response.status_code == 200
    assert payload["available"] is True
    assert payload["summary"]["totalCells"] == 117
    assert payload["cellsGeojson"]["type"] == "FeatureCollection"
    centroids = {
        (feature["properties"]["centroid_lng"], feature["properties"]["centroid_lat"])
        for feature in payload["cellsGeojson"]["features"]
    }
    assert len(centroids) == 117


def test_deployed_catalog_routes_return_cities_and_onboarding_contracts():
    async def request():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            cities_response = await client.get("/api/v1/cities")
            contract_response = await client.get("/api/v1/cities/boston/onboarding-contract")
            return cities_response, contract_response

    cities_response, contract_response = asyncio.run(request())
    assert cities_response.status_code == 200
    city_ids = {city["id"] for city in cities_response.json()["cities"]}
    assert {"boston", "new-york-city", "chicago"}.issubset(city_ids)
    assert contract_response.status_code == 200
    assert contract_response.json()["cityId"] == "boston"


def test_city_map_exposes_static_full_overlay_assets():
    async def request():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.get("/api/v1/cities/new-york-city/map")

    response = asyncio.run(request())
    assert response.status_code == 200
    assets = response.json()["overlayAssets"]
    assert assets["coolingAccessUrl"] == "/city-data/new-york-city/overlays/landsat_composite_2024/cooling_access.geojson"
    assert assets["cheegerUrl"] == "/city-data/new-york-city/overlays/landsat_composite_2024/cheeger_bottleneck.geojson"


def test_vercel_caches_static_city_overlay_assets():
    config = json.loads((Path(__file__).parents[1] / "vercel.json").read_text())
    city_data_header = next(item for item in config["headers"] if item["source"] == "/city-data/(.*)")
    cache_header = next(item for item in city_data_header["headers"] if item["key"] == "Cache-Control")
    assert cache_header["value"] == "public, max-age=31536000, immutable"


def test_vercel_includes_registered_city_thermal_arrays():
    config = json.loads((Path(__file__).parents[1] / "vercel.json").read_text())
    include_files = config["functions"]["api/main.py"]["includeFiles"]
    assert "data/cities/**/thermal/**/*.npy" in include_files
    assert "data/cities/**/metadata/thermal_sources.json" in include_files


def test_boston_exposes_the_same_static_overlay_contract():
    async def request():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.get("/api/v1/cities/boston/map")

    response = asyncio.run(request())
    assert response.status_code == 200
    assets = response.json()["overlayAssets"]
    assert assets["coolingAccessUrl"] == "/city-data/boston/overlays/cooling_access.geojson"
    assert assets["cheegerUrl"] == "/city-data/boston/overlays/cheeger_bottleneck.geojson"
    assert assets["actionReadinessUrl"] == "/city-data/boston/overlays/legacy_pre_componentwise_20261202/cooling_access.geojson"

