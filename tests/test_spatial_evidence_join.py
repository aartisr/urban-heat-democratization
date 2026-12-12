from core.spatial_evidence_join import join_cheeger_properties


def square(left: float, bottom: float, size: float = 1.0):
    return {
        "type": "Feature",
        "geometry": {"type": "Polygon", "coordinates": [[
            [left, bottom], [left + size, bottom],
            [left + size, bottom + size], [left, bottom + size], [left, bottom],
        ]]},
        "properties": {},
    }


def test_exact_cell_id_is_preferred_for_cheeger_join():
    primary = square(0, 0)
    primary["properties"] = {"cell_id": "cell-a"}
    authority = square(10, 10)
    authority["properties"] = {"cell_id": "cell-a", "cheegerPriority": 91}

    joined = join_cheeger_properties([primary], [authority])[0]

    assert joined["properties"]["cheegerPriority"] == 91
    assert joined["properties"]["cheegerJoinMethod"] == "cell_id"


def test_different_grids_join_only_on_positive_area_overlap():
    primary = square(0, 0, 2)
    authority = square(1, 1, 2)
    authority["properties"] = {"cheegerPriority": 73}

    joined = join_cheeger_properties([primary], [authority])[0]

    assert joined["properties"]["cheegerPriority"] == 73
    assert joined["properties"]["cheegerJoinMethod"] == "geometry_overlap"


def test_edge_touching_does_not_create_spectral_evidence():
    primary = square(0, 0)
    authority = square(1, 0)
    authority["properties"] = {"cheegerPriority": 73}

    joined = join_cheeger_properties([primary], [authority])[0]

    assert "cheegerPriority" not in joined["properties"]
