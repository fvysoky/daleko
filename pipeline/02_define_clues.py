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

# Official University of Washington University-Wide Exchange partner countries
# (excludes departmental-only exchanges). Source:
# https://www.washington.edu/studyabroad/visitingexchange/application-2/exchange-partners/
# Hong Kong (344) and Singapore (702) are listed officially but absent from countries-110m.json.
UW_UNIVERSITY_WIDE_EXCHANGE_CCN3 = {
    "036",  # Australia
    "040",  # Austria
    "124",  # Canada
    "156",  # China
    "158",  # Taiwan
    "203",  # Czechia
    "208",  # Denmark
    "250",  # France
    "276",  # Germany
    "344",  # Hong Kong (not in 110m map)
    "352",  # Iceland
    "372",  # Ireland
    "392",  # Japan
    "410",  # South Korea
    "528",  # Netherlands
    "554",  # New Zealand
    "578",  # Norway
    "616",  # Poland
    "702",  # Singapore (not in 110m map)
    "705",  # Slovenia
    "752",  # Sweden
    "826",  # United Kingdom
}

# Countries/territories hosting at least one live AWS, Microsoft Azure, or
# Google Cloud geographic region (checked against official vendor lists, Dec 2026).
# Bahrain (048), Hong Kong (344), and Singapore (702) are absent from countries-110m.json.
HYPERSCALE_CLOUD_REGION_CCN3 = {
    "036",  # Australia (AWS, Azure, GCP)
    "040",  # Austria (Azure)
    "048",  # Bahrain (AWS; not in 110m map)
    "056",  # Belgium (Azure, GCP)
    "076",  # Brazil (AWS, Azure, GCP)
    "124",  # Canada (AWS, Azure, GCP)
    "152",  # Chile (Azure, GCP)
    "156",  # China (AWS China, Azure China)
    "158",  # Taiwan (AWS, Azure, GCP)
    "208",  # Denmark (Azure)
    "246",  # Finland (GCP)
    "250",  # France (AWS, Azure, GCP)
    "276",  # Germany (AWS, Azure, GCP)
    "344",  # Hong Kong (AWS, Azure, GCP; not in 110m map)
    "356",  # India (AWS, Azure, GCP)
    "360",  # Indonesia (AWS, Azure, GCP)
    "372",  # Ireland (AWS, Azure)
    "376",  # Israel (AWS, Azure, GCP)
    "380",  # Italy (AWS, Azure, GCP)
    "392",  # Japan (AWS, Azure, GCP)
    "410",  # South Korea (AWS, Azure, GCP)
    "458",  # Malaysia (AWS, Azure)
    "484",  # Mexico (AWS, Azure, GCP)
    "528",  # Netherlands (Azure, GCP)
    "554",  # New Zealand (AWS, Azure)
    "578",  # Norway (Azure)
    "616",  # Poland (Azure, GCP)
    "634",  # Qatar (Azure, GCP)
    "682",  # Saudi Arabia (Azure, GCP)
    "702",  # Singapore (AWS, Azure, GCP; not in 110m map)
    "710",  # South Africa (AWS, Azure, GCP)
    "724",  # Spain (AWS, Azure, GCP)
    "752",  # Sweden (AWS, Azure, GCP)
    "756",  # Switzerland (AWS, Azure, GCP)
    "764",  # Thailand (AWS, GCP)
    "784",  # United Arab Emirates (AWS, Azure)
    "826",  # United Kingdom (AWS, Azure, GCP)
    "840",  # United States (AWS, Azure, GCP)
}

# UN member states whose national flag features exactly one standalone star
# (excludes suns such as Japan/Uruguay/Argentina and tiny coat-of-arms stars
# such as Moldova/Paraguay). Marshall Islands (584) and Nauru (520) are absent from 110m.
ONE_STAR_FLAG_CCN3 = {
    "012",  # Algeria
    "024",  # Angola
    "031",  # Azerbaijan
    "104",  # Myanmar
    "120",  # Cameroon
    "140",  # Central African Republic
    "152",  # Chile
    "180",  # DR Congo
    "192",  # Cuba
    "231",  # Ethiopia
    "262",  # Djibouti
    "288",  # Ghana
    "376",  # Israel
    "400",  # Jordan
    "408",  # North Korea
    "430",  # Liberia
    "434",  # Libya
    "458",  # Malaysia
    "478",  # Mauritania
    "504",  # Morocco
    "508",  # Mozambique
    "520",  # Nauru (not in 110m map)
    "584",  # Marshall Islands (not in 110m map)
    "586",  # Pakistan
    "624",  # Guinea-Bissau
    "626",  # Timor-Leste
    "686",  # Senegal
    "704",  # Vietnam
    "706",  # Somalia
    "716",  # Zimbabwe
    "728",  # South Sudan
    "740",  # Suriname
    "768",  # Togo
    "788",  # Tunisia
    "792",  # Turkey
    "854",  # Burkina Faso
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


def _uw_university_wide_exchange(country: Country) -> bool:
    return country.get("ccn3") in UW_UNIVERSITY_WIDE_EXCHANGE_CCN3


def _spanish_is_official(country: Country) -> bool:
    languages = country.get("languages") or {}
    return any(
        isinstance(language, str) and language.casefold() == "spanish"
        for language in languages.values()
    )


def _has_hyperscale_cloud_region(country: Country) -> bool:
    return country.get("ccn3") in HYPERSCALE_CLOUD_REGION_CCN3


def _zero_borders_and_not_landlocked(country: Country) -> bool:
    return (
        len(country.get("borders") or []) == 0
        and country.get("landlocked") is False
    )


def _has_one_star_on_flag(country: Country) -> bool:
    return country.get("ccn3") in ONE_STAR_FLAG_CCN3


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
        "id": "e2_c06_uw_exchange",
        "expedition": "Global Contrasts",
        "prompt_en": "Which countries host a UW University-Wide Exchange partner?",
        "prompt_sk": "V ktorých krajinách má UW celouniverzitnú výmennú dohodu?",
        "rule_description": "Country appears on the official UW Study Abroad University-Wide Exchanges registry (excludes departmental-only partners; Hong Kong and Singapore are absent from the 110m map).",
        "filter": _uw_university_wide_exchange,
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
        "id": "e2_c08_hyperscale_cloud",
        "expedition": "Global Contrasts",
        "prompt_en": "Which countries host a live AWS, Azure, or Google Cloud region?",
        "prompt_sk": "V ktorých krajinách funguje cloudová oblasť AWS, Azure alebo Google Cloud?",
        "rule_description": "Country hosts at least one active geographic cloud region listed by AWS, Microsoft Azure, or Google Cloud as of Dec 2026 (Bahrain, Hong Kong, and Singapore are absent from the 110m map).",
        "filter": _has_hyperscale_cloud_region,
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
        "id": "e2_c10_one_star_flag",
        "expedition": "Global Contrasts",
        "prompt_en": "Which UN member states have exactly one star on their national flag?",
        "prompt_sk": "Ktoré členské štáty OSN majú na štátnej vlajke presne jednu hviezdu?",
        "rule_description": "UN member state national flag displays exactly one standalone star (excludes suns and tiny coat-of-arms emblems; Marshall Islands and Nauru are absent from the 110m map).",
        "filter": _has_one_star_on_flag,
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