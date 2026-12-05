import json
from pathlib import Path
from typing import Any, Callable, Dict, List, Set, Tuple


ROOT = Path(__file__).resolve().parent.parent
COUNTRIES_PATH = ROOT / "data" / "countries_clean.json"
TOPOLOGY_PATH = ROOT / "data" / "countries-110m.json"
AUDIT_PATH = ROOT / "data" / "map_audit.json"
CLUES_PATH = ROOT / "data" / "clues_verified.json"

# The downloaded snapshot predates Bulgaria's euro adoption. Apply both
# currency overrides explicitly before deriving any clue answer sets.
FACT_PATCHES = {
    "100": {
        "country": "Bulgaria",
        "currency": {"name": "Euro", "symbol": "€"},
    },
    "191": {
        "country": "Croatia",
        "currency": {"name": "Euro", "symbol": "€"},
    },
}

Country = Dict[str, Any]
Rule = Callable[[Country], bool]


def _normalized_map_id(value: Any) -> str:
    identifier = str(value)
    return identifier.zfill(3) if identifier.isdigit() else identifier


def extract_clickable_ids(
    topology: Dict[str, Any], countries: Dict[str, Country]
) -> Tuple[Set[str], List[str]]:
    geometries = topology["objects"]["countries"]["geometries"]
    clickable_ids = set()
    missing_id_names = []

    for geometry in geometries:
        if "id" not in geometry:
            missing_id_names.append(
                (geometry.get("properties") or {}).get("name")
            )
            continue
        clickable_ids.add(_normalized_map_id(geometry["id"]))

    if len(clickable_ids) != 174:
        raise ValueError(
            "Expected 174 distinct clickable map IDs, found {}".format(
                len(clickable_ids)
            )
        )
    unknown_ids = sorted(clickable_ids - set(countries))
    if unknown_ids:
        raise ValueError(
            "TopoJSON IDs are missing from countries_clean.json: {}".format(
                unknown_ids
            )
        )
    return clickable_ids, missing_id_names


def apply_fact_patches(countries: Dict[str, Country]) -> List[Dict[str, Any]]:
    patch_audit = []
    for ccn3, patch in FACT_PATCHES.items():
        if ccn3 not in countries:
            raise ValueError(
                "{} ({}) is missing from countries_clean.json".format(
                    patch["country"], ccn3
                )
            )
        country = countries[ccn3]
        if country.get("name_en") != patch["country"]:
            raise ValueError(
                "Expected {} at ccn3 {}".format(patch["country"], ccn3)
            )
        currencies = country.get("currencies")
        if not isinstance(currencies, dict):
            currencies = {}
            country["currencies"] = currencies
        was_stale = "EUR" not in currencies
        currencies.setdefault("EUR", patch["currency"])
        patch_audit.append(
            {
                "ccn3": ccn3,
                "country": patch["country"],
                "ensured_currency": "EUR",
                "snapshot_was_stale": was_stale,
            }
        )
    return patch_audit


def _uses_euro(country: Country) -> bool:
    currencies = country.get("currencies") or {}
    return "EUR" in currencies


def _landlocked_in_europe(country: Country) -> bool:
    return country.get("landlocked") is True and country.get("region") == "Europe"


def _borders_six_or_more(country: Country) -> bool:
    return len(country.get("borders") or []) >= 6


def _europe_population_under_six_million(country: Country) -> bool:
    population = country.get("population")
    return (
        country.get("region") == "Europe"
        and isinstance(population, (int, float))
        and population < 6_000_000
    )


def _capital_starts_with_b(country: Country) -> bool:
    capitals = country.get("capital") or []
    if isinstance(capitals, str):
        capitals = [capitals]
    return any(
        isinstance(capital, str) and capital.casefold().startswith("b")
        for capital in capitals
    )


def _landlocked_outside_europe(country: Country) -> bool:
    return country.get("landlocked") is True and country.get("region") != "Europe"


def _spanish_is_official(country: Country) -> bool:
    languages = country.get("languages") or {}
    return any(
        isinstance(language, str) and language.casefold() == "spanish"
        for language in languages.values()
    )


def _asia_population_over_fifty_million(country: Country) -> bool:
    population = country.get("population")
    return (
        country.get("region") == "Asia"
        and isinstance(population, (int, float))
        and population > 50_000_000
    )


def _zero_borders_and_not_landlocked(country: Country) -> bool:
    return (
        len(country.get("borders") or []) == 0
        and country.get("landlocked") is False
    )


def _africa_borders_five_or_more(country: Country) -> bool:
    return (
        country.get("region") == "Africa"
        and len(country.get("borders") or []) >= 5
    )


CLUE_DEFINITIONS: List[Dict[str, Any]] = [
    {
        "id": "e1_c01_euro",
        "expedition": "Europe & Central Europe",
        "prompt_en": "Which countries use the euro?",
        "prompt_sk": "Ktoré krajiny používajú euro?",
        "rule_description": "EUR is present in the country's currencies.",
        "filter": _uses_euro,
    },
    {
        "id": "e1_c02_landlocked_europe",
        "expedition": "Europe & Central Europe",
        "prompt_en": "Which European countries are landlocked?",
        "prompt_sk": "Ktoré európske krajiny nemajú prístup k moru?",
        "rule_description": "landlocked is true and region is Europe.",
        "filter": _landlocked_in_europe,
    },
    {
        "id": "e1_c03_six_borders",
        "expedition": "Europe & Central Europe",
        "prompt_en": "Which countries border at least six others?",
        "prompt_sk": "Ktoré krajiny susedia aspoň so šiestimi ďalšími krajinami?",
        "rule_description": "The country has at least six land borders.",
        "filter": _borders_six_or_more,
    },
    {
        "id": "e1_c04_small_europe",
        "expedition": "Europe & Central Europe",
        "prompt_en": "Which European countries have fewer than 6 million people?",
        "prompt_sk": "Ktoré európske krajiny majú menej ako 6 miliónov obyvateľov?",
        "rule_description": "region is Europe and population is under 6,000,000.",
        "filter": _europe_population_under_six_million,
    },
    {
        "id": "e1_c05_capital_b",
        "expedition": "Europe & Central Europe",
        "prompt_en": "Which countries have a capital beginning with B?",
        "prompt_sk": "Ktoré krajiny majú hlavné mesto začínajúce sa na B?",
        "rule_description": "At least one listed capital starts with B, ignoring case.",
        "filter": _capital_starts_with_b,
    },
    {
        "id": "e2_c06_landlocked_global",
        "expedition": "Global Contrasts",
        "prompt_en": "Which landlocked countries are outside Europe?",
        "prompt_sk": "Ktoré vnútrozemské krajiny ležia mimo Európy?",
        "rule_description": "landlocked is true and region is not Europe.",
        "filter": _landlocked_outside_europe,
    },
    {
        "id": "e2_c07_spanish",
        "expedition": "Global Contrasts",
        "prompt_en": "Where is Spanish an official language?",
        "prompt_sk": "V ktorých krajinách je úradným jazykom španielčina?",
        "rule_description": "Spanish appears among the country's official languages.",
        "filter": _spanish_is_official,
    },
    {
        "id": "e2_c08_asia_population",
        "expedition": "Global Contrasts",
        "prompt_en": "Which Asian countries have over 50 million people?",
        "prompt_sk": "Ktoré ázijské krajiny majú viac ako 50 miliónov obyvateľov?",
        "rule_description": "region is Asia and population is over 50,000,000.",
        "filter": _asia_population_over_fifty_million,
    },
    {
        "id": "e2_c09_islands",
        "expedition": "Global Contrasts",
        "prompt_en": "Which island countries or territories have no land borders?",
        "prompt_sk": "Ktoré ostrovné krajiny alebo územia nemajú pozemné hranice?",
        "rule_description": "There are no listed land borders and landlocked is false.",
        "filter": _zero_borders_and_not_landlocked,
    },
    {
        "id": "e2_c10_africa_borders",
        "expedition": "Global Contrasts",
        "prompt_en": "Which African countries border at least five others?",
        "prompt_sk": "Ktoré africké krajiny susedia aspoň s piatimi ďalšími?",
        "rule_description": "region is Africa and there are at least five land borders.",
        "filter": _africa_borders_five_or_more,
    },
]


def build_clues(
    countries: Dict[str, Country], clickable_ids: Set[str]
) -> List[Dict[str, Any]]:
    clickable_countries = [
        countries[ccn3] for ccn3 in sorted(clickable_ids)
    ]
    clues = []
    for definition in CLUE_DEFINITIONS:
        rule = definition["filter"]
        valid_ccn3 = sorted(
            country["ccn3"]
            for country in clickable_countries
            if rule(country)
        )
        if not 8 <= len(valid_ccn3) <= 60:
            raise ValueError(
                "{} has {} answers; expected 8 to 60".format(
                    definition["id"], len(valid_ccn3)
                )
            )
        clues.append(
            {
                key: value
                for key, value in definition.items()
                if key != "filter"
            }
            | {"valid_ccn3": valid_ccn3}
        )
    return clues


def main() -> None:
    countries = json.loads(COUNTRIES_PATH.read_text(encoding="utf-8"))
    topology = json.loads(TOPOLOGY_PATH.read_text(encoding="utf-8"))
    clickable_ids, missing_id_names = extract_clickable_ids(topology, countries)
    patch_audit = apply_fact_patches(countries)

    audit = {
        "clickable_ccn3_count": len(clickable_ids),
        "clickable_ccn3": sorted(clickable_ids),
        "geometries_without_id_count": len(missing_id_names),
        "geometries_without_id_names": missing_id_names,
        "fact_patches": patch_audit,
    }
    AUDIT_PATH.write_text(
        json.dumps(audit, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    clues = build_clues(countries, clickable_ids)
    CLUES_PATH.write_text(
        json.dumps(clues, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    print("Map audit: {} clickable IDs".format(len(clickable_ids)))
    print("Geometries without IDs: {}".format(missing_id_names))
    print("FACT_PATCHES: {}".format(patch_audit))
    print()
    print("{:<26} {:>7}  {}".format("CLUE", "VALID", "SAMPLE SLOVAK NAMES"))
    for clue in clues:
        samples = [
            countries[ccn3]["name_sk"] for ccn3 in clue["valid_ccn3"][:5]
        ]
        print(
            "{:<26} {:>7}  {}".format(
                clue["id"], len(clue["valid_ccn3"]), ", ".join(samples)
            )
        )
    print("\nSaved {} verified clues to {}".format(len(clues), CLUES_PATH))


if __name__ == "__main__":
    main()
