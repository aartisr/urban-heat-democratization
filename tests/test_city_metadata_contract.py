from api.main import _profile_to_city_response


def test_city_metadata_contract_preserves_registered_values_on_repeated_normalization():
    payload = _profile_to_city_response({
        "key": "example",
        "name": "Example",
        "region": "Example region",
        "population": "1.2M",
        "baseline_temp_c": 34.5,
        "canopy_coverage": "21%",
    })
    repeated = _profile_to_city_response(payload)
    assert repeated["baselineTempC"] == 34.5
    assert repeated["canopyCoverage"] == "21%"
    assert repeated["metadataStatus"]["baselineTempC"]["status"] == "registered"


def test_city_metadata_contract_explains_missing_values_without_inference():
    payload = _profile_to_city_response({
        "key": "example",
        "name": "Example",
        "population": "Not registered",
        "baseline_temp_c": None,
        "canopy_coverage": "Unknown",
    })
    metadata = payload["metadataStatus"]
    assert metadata["population"]["status"] == "unavailable"
    assert metadata["baselineTempC"]["status"] == "unavailable"
    assert metadata["canopyCoverage"]["status"] == "unavailable"
    assert all("not registered" in str(item["reason"]).lower() for item in metadata.values())
