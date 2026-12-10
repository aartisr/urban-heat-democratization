import json
from pathlib import Path

from scripts.init_city import init_city


def test_init_city_registers_canonical_upload_first_identity(tmp_path: Path):
    catalog = tmp_path / "data" / "city_catalog.json"
    catalog.parent.mkdir(parents=True)
    catalog.write_text(json.dumps({"version": 1, "cities": [
        {"id": "custom", "name": "Custom City", "aliases": []},
    ]}))

    created = init_city(
        tmp_path,
        "santa-fe",
        "Santa Fe",
        "New Mexico, USA",
        population="Unknown",
        expected_bounds=[-106.8, 35.5, -106.3, 35.8],
        aliases=["santa-fe-nm"],
    )

    payload = json.loads(catalog.read_text())
    city = next(record for record in payload["cities"] if record["id"] == "santa-fe")
    assert city["requiresUploadedBoundary"] is True
    assert city["bundled"] is False
    assert city["expectedBounds"] == [-106.8, 35.5, -106.3, 35.8]
    assert city["aliases"] == ["santa-fe-nm"]
    assert created["catalog"] == "data/city_catalog.json"
    assert created["preflight"] == "upload_first"
    assert not (tmp_path / "data/cities/santa-fe/metadata/boundary_promotion.json").exists()
