#!/usr/bin/env python3
"""
Generic City Initialization Script
Initializes a new city with standard directory structure and mandatory metadata.

Usage:
  python scripts/init_city.py --city <city-id> --name "<City Name>" --region "<Region>"
  
Example:
  python scripts/init_city.py --city santa-fe --name "Santa Fe" --region "New Mexico, USA"
"""

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
import re
from typing import Iterable


CITY_ID_PATTERN = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def _utc_timestamp() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _register_catalog_entry(
    repo_root: Path,
    *,
    city_id: str,
    city_name: str,
    region: str,
    population: str,
    default_crs: str,
    expected_bounds: list[float] | None,
    aliases: Iterable[str],
    description: str,
) -> str:
    """Register identity in the one canonical catalog used by all runtimes."""
    catalog_path = repo_root / "data" / "city_catalog.json"
    payload = json.loads(catalog_path.read_text(encoding="utf-8"))
    records = payload.get("cities")
    if not isinstance(records, list):
        raise ValueError("data/city_catalog.json must contain a cities array")
    existing_ids = {str(record.get("id")) for record in records if isinstance(record, dict)}
    existing_aliases = {
        str(alias)
        for record in records
        if isinstance(record, dict)
        for alias in record.get("aliases", [])
        if isinstance(alias, str)
    }
    if city_id in existing_ids:
        raise ValueError(f"City {city_id} already exists in data/city_catalog.json")
    normalized_aliases = list(dict.fromkeys(alias.strip().lower() for alias in aliases if alias.strip()))
    if any(not CITY_ID_PATTERN.fullmatch(alias) for alias in normalized_aliases):
        raise ValueError("aliases must be lowercase kebab-case identifiers")
    collisions = (set(normalized_aliases) & (existing_ids | existing_aliases)) | ({city_id} & existing_aliases)
    if collisions:
        raise ValueError(f"City id or alias already exists in the catalog: {sorted(collisions)}")
    entry = {
        "id": city_id,
        "name": city_name,
        "region": region,
        "population": population,
        "baselineTempC": None,
        "canopyCoverage": "Unknown",
        "planningCostMultiplier": 1.0,
        "defaultCrs": default_crs,
        "boundaryCandidates": [],
        "expectedBounds": expected_bounds,
        "aliases": normalized_aliases,
        "description": description,
        "requiresUploadedBoundary": True,
        "bundled": False,
    }
    insert_at = next((index for index, record in enumerate(records) if isinstance(record, dict) and record.get("id") == "custom"), len(records))
    records.insert(insert_at, entry)
    catalog_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return str(catalog_path.relative_to(repo_root))


def init_city(
    repo_root: Path,
    city_id: str,
    city_name: str,
    region: str,
    *,
    population: str = "Unknown",
    default_crs: str = "EPSG:4326",
    expected_bounds: list[float] | None = None,
    aliases: Iterable[str] = (),
    description: str | None = None,
) -> dict[str, str]:
    """
    Initialize a new city with standard directory structure.
    
    Returns: dict with paths created
    """
    
    # Validate city_id
    if not city_id:
        raise ValueError("city_id cannot be empty")
    if not CITY_ID_PATTERN.fullmatch(city_id):
        raise ValueError("city_id must be lowercase kebab-case (for example, santa-fe)")
    if not city_name.strip() or not region.strip():
        raise ValueError("city name and region cannot be empty")
    if not re.fullmatch(r"EPSG:[0-9]+", default_crs):
        raise ValueError("default_crs must be an EPSG code")
    if expected_bounds is not None and (
        len(expected_bounds) != 4
        or expected_bounds[0] >= expected_bounds[2]
        or expected_bounds[1] >= expected_bounds[3]
    ):
        raise ValueError("expected_bounds must be [minLongitude, minLatitude, maxLongitude, maxLatitude]")
    
    city_root = repo_root / "data" / "cities" / city_id
    
    # Check if already exists
    if city_root.exists():
        raise ValueError(f"City {city_id} already exists at {city_root}")
    
    # Create directory structure
    dirs_to_create = [
        "boundary/candidates",
        "boundary/registered",
        "thermal/candidates",
        "thermal/processed",
        "overlays/candidates",
        "overlays/promoted",
        "overlays/archive",
        "metadata",
        "guides",
        "sources",
    ]
    
    created_paths = {}
    
    for subdir in dirs_to_create:
        dir_path = city_root / subdir
        dir_path.mkdir(parents=True, exist_ok=True)
        created_paths[subdir] = str(dir_path.relative_to(repo_root))
    
    # Create city_profile.json (MANDATORY)
    city_profile = {
        "id": city_id,
        "name": city_name,
        "region": region,
        "population": population,
        "timezone": "UTC",
        "baselineTempC": None,
        "canopyCoverage": "Unknown",
        "planningCostMultiplier": 1.0,
        "description": description or f"{city_name} identity registered for evidence-gated onboarding.",
        "releaseStage": "research",
        "onboardingStage": 1,
        "lastUpdated": _utc_timestamp(),
        "keywords": ["urban_heat", "equity"]
    }
    
    profile_path = city_root / "metadata" / "city_profile.json"
    profile_path.write_text(json.dumps(city_profile, indent=2))
    created_paths["city_profile.json"] = str(profile_path.relative_to(repo_root))
    created_paths["catalog"] = _register_catalog_entry(
        repo_root,
        city_id=city_id,
        city_name=city_name,
        region=region,
        population=population,
        default_crs=default_crs,
        expected_bounds=expected_bounds,
        aliases=aliases,
        description=description or f"{city_name} identity registered for evidence-gated onboarding. Local boundary and evidence remain unavailable until supplied and reviewed.",
    )
    # Fail fast if the generated identity/workspace does not satisfy the same
    # contract used by the API and UI. A new city should enter upload_first,
    # never a silently malformed state.
    from core.city_onboarding_contract import validate_city_onboarding

    preflight = validate_city_onboarding(repo_root, city_id)
    if preflight.get("status") == "blocked":
        raise ValueError(f"Generated city failed onboarding preflight: {preflight.get('errors', [])}")
    created_paths["preflight"] = str(preflight.get("status", "upload_first"))
    
    # Create README.md for city
    readme = f"""# {city_name}

**Region**: {region}  
**Status**: Research phase  
**Last Updated**: {_utc_timestamp()}

## Overview

Urban heat study for {city_name}.

## Data Structure

- `boundary/` - Study boundary (administrative or custom)
- `thermal/` - Surface temperature data (satellite sensors)
- `overlays/` - Supporting analysis layers (cooling access, etc.)
- `metadata/` - Onboarding records and decision logs
- `guides/` - Public documentation

## Study Guide

See [guides/study_guide.md](guides/study_guide.md) for methodology and interpretation guidance.

## Data Sources

For data attribution and licensing, see [guides/data_sources.md](guides/data_sources.md).
"""
    
    readme_path = city_root / "README.md"
    readme_path.write_text(readme)
    created_paths["README.md"] = str(readme_path.relative_to(repo_root))
    
    # Create guides/study_guide.md (TEMPLATE)
    study_guide = f"""# {city_name} Study Guide

## Methodology

This study analyzes urban heat in {city_name} using satellite thermal imagery and supplementary data layers.

## Data Sources

### Thermal Surface Temperature
- **Primary**: [To be populated]
- **Resolution**: [To be populated]
- **Date Range**: [To be populated]

### Boundary
- **Source**: [To be populated]
- **Date**: [To be populated]

## Interpretation

[To be populated with guidance on data usage and limitations]

## Limitations

[To be populated with known limitations, biases, and gaps]
"""
    
    guide_path = city_root / "guides" / "study_guide.md"
    guide_path.write_text(study_guide)
    created_paths["guides/study_guide.md"] = str(guide_path.relative_to(repo_root))
    
    # Create guides/data_sources.md (TEMPLATE)
    data_sources = f"""# Data Sources and Attribution

## {city_name}

### Boundary
[Attribution and licensing information]

### Thermal Data
[Attribution and licensing information]

### Supporting Data
[Attribution and licensing information]
"""
    
    sources_path = city_root / "guides" / "data_sources.md"
    sources_path.write_text(data_sources)
    created_paths["guides/data_sources.md"] = str(sources_path.relative_to(repo_root))
    
    # Create sources/README.md
    sources_readme = """# Data Acquisition Records

This directory contains the acquisition logs and provider responses for all data sources used in this city study.

## Directory Structure

Each provider has a subdirectory containing:
- Acquisition query parameters
- Download manifests
- Provider receipts
- Metadata responses

## Naming Convention

- `{provider-name}/` - Provider-specific directory
- `acquisition_logs.json` - Query parameters and results
- `download_manifest.json` - Files acquired
- `provider_response.json` - Provider metadata
"""
    
    sources_readme_path = city_root / "sources" / "README.md"
    sources_readme_path.write_text(sources_readme)
    created_paths["sources/README.md"] = str(sources_readme_path.relative_to(repo_root))
    
    return created_paths


def main():
    parser = argparse.ArgumentParser(
        description="Initialize a new city with standard directory structure and metadata."
    )
    parser.add_argument(
        "--city", required=True,
        help="City ID (lowercase, use - for spaces, e.g., 'santa-fe')"
    )
    parser.add_argument(
        "--name", required=True,
        help="City name (e.g., 'Santa Fe')"
    )
    parser.add_argument(
        "--region", required=True,
        help="Region/location (e.g., 'New Mexico, USA')"
    )
    parser.add_argument("--population", default="Unknown", help="Population label; defaults to Unknown.")
    parser.add_argument("--default-crs", default="EPSG:4326", help="Default source CRS, e.g. EPSG:4326.")
    parser.add_argument(
        "--expected-bounds", nargs=4, type=float, metavar=("MIN_LON", "MIN_LAT", "MAX_LON", "MAX_LAT"),
        help="Optional catalog envelope in WGS84 order: minLon minLat maxLon maxLat.",
    )
    parser.add_argument("--alias", action="append", default=[], help="Optional lowercase kebab-case alias; repeatable.")
    parser.add_argument("--description", help="Optional honest upload-first description.")
    parser.add_argument(
        "--repo-root", default=".",
        help="Repository root path (default: current directory)"
    )
    
    args = parser.parse_args()
    
    repo_root = Path(args.repo_root).resolve()
    
    try:
        created = init_city(
            repo_root, args.city, args.name, args.region,
            population=args.population,
            default_crs=args.default_crs,
            expected_bounds=args.expected_bounds,
            aliases=args.alias,
            description=args.description,
        )
        
        print(f"\n✅ City '{args.city}' initialized successfully!\n")
        print(f"📍 Location: {repo_root / 'data' / 'cities' / args.city}\n")
        print("📋 Created files and directories:")
        for key, path in sorted(created.items()):
            print(f"   {path}")
        
        print(f"\n📝 Next steps:")
        print(f"   1. Record the legal study scope and owner in metadata/.")
        print(f"   2. Capture a source receipt, then inspect a boundary candidate:")
        print(f"      PYTHONPATH=. .venv/bin/python scripts/inspect_city_boundary_candidate.py --city-id {args.city} --input <candidate.geojson>")
        print(f"   3. Prepare the shared review package and complete accountable reviews.")
        print(f"   4. Validate onboarding: make validate-city-onboarding ONBOARD_CITY={args.city}")
        print(f"   5. Acquire and review thermal/spectral evidence only after the boundary gate passes.")
        print(f"\n✨ City is ready for onboarding!")
        
    except Exception as e:
        print(f"❌ Error: {e}")
        exit(1)


if __name__ == "__main__":
    main()
