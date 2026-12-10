import json
import runpy
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"


def _load_outputs():
    clues = json.loads(
        (DATA_DIR / "clues_verified.json").read_text(encoding="utf-8")
    )
    audit = json.loads((DATA_DIR / "map_audit.json").read_text(encoding="utf-8"))
    return clues, set(audit["clickable_ccn3"])


def _clue_by_number(clues, number):
    return clues[number - 1]


def test_every_answer_is_a_clickable_map_country():
    clues, clickable_ids = _load_outputs()
    for clue in clues:
        assert set(clue["valid_ccn3"]) <= clickable_ids


def test_clue_one_euro_countries():
    clues, _ = _load_outputs()
    valid = set(_clue_by_number(clues, 1)["valid_ccn3"])
    assert {"703", "191", "100"} <= valid
    assert "203" not in valid


def test_clue_two_european_landlocked_countries():
    clues, _ = _load_outputs()
    valid = set(_clue_by_number(clues, 2)["valid_ccn3"])
    assert {"703", "203", "040", "348"} <= valid
    assert "191" not in valid


def test_clue_three_border_counts():
    clues, _ = _load_outputs()
    valid = set(_clue_by_number(clues, 3)["valid_ccn3"])
    assert {"040", "276", "616"} <= valid
    assert "703" not in valid


def test_clue_six_uw_exchange_partners():
    clues, _ = _load_outputs()
    clue = _clue_by_number(clues, 6)
    valid = set(clue["valid_ccn3"])
    assert clue["id"] == "e2_c06_uw_exchange"
    assert {"203", "705", "392", "826"} <= valid
    assert "703" not in valid
    assert "840" not in valid


def test_clue_eight_hyperscale_cloud_regions():
    clues, _ = _load_outputs()
    clue = _clue_by_number(clues, 8)
    valid = set(clue["valid_ccn3"])
    assert clue["id"] == "e2_c08_hyperscale_cloud"
    assert {"840", "276", "616", "040", "710"} <= valid
    assert "703" not in valid
    assert "203" not in valid


def test_clue_ten_one_star_flags():
    clues, _ = _load_outputs()
    clue = _clue_by_number(clues, 10)
    valid = set(clue["valid_ccn3"])
    assert clue["id"] == "e2_c10_one_star_flag"
    assert {"704", "152", "504", "792"} <= valid
    assert "840" not in valid
    assert "392" not in valid


def test_all_clues_have_balanced_answer_counts():
    clues, _ = _load_outputs()
    assert len(clues) == 10
    assert all(8 <= len(clue["valid_ccn3"]) <= 60 for clue in clues)


def test_fact_patches_are_audited():
    audit = json.loads((DATA_DIR / "map_audit.json").read_text(encoding="utf-8"))
    patches = {patch["ccn3"]: patch for patch in audit["fact_patches"]}
    assert set(patches) == {"100", "191"}
    assert all(
        isinstance(patch["snapshot_was_stale"], bool)
        for patch in patches.values()
    )


def test_clues_are_generated_from_deterministic_filters():
    namespace = runpy.run_path(str(ROOT / "pipeline" / "02_define_clues.py"))
    countries = json.loads(
        (DATA_DIR / "countries_clean.json").read_text(encoding="utf-8")
    )
    topology = json.loads(
        (DATA_DIR / "countries-110m.json").read_text(encoding="utf-8")
    )
    clickable_ids, _ = namespace["extract_clickable_ids"](topology, countries)
    namespace["apply_fact_patches"](countries)
    rebuilt_clues = namespace["build_clues"](countries, clickable_ids)
    generated_clues, _ = _load_outputs()
    assert rebuilt_clues == generated_clues