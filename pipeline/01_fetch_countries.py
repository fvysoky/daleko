import json
from pathlib import Path
from typing import Any, Dict, List
from urllib.parse import urlencode
from urllib.request import Request, urlopen


COUNTRIES_URL = "https://restcountries.com/v3.1/all"
MAP_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json"
DATASET_URL = (
    "https://raw.githubusercontent.com/restcountries/restcountries/master/"
    "src/main/resources/countriesV3.1.json"
)
REQUEST_FIELDS = (
    (
        "cca3",
        "ccn3",
        "name",
        "translations",
        "region",
        "subregion",
        "borders",
        "currencies",
        "landlocked",
        "population",
    ),
    (
        "cca3",
        "area",
        "capital",
        "languages",
        "continents",
        "independent",
        "unMember",
    ),
)


class LegacyApiDeprecatedError(RuntimeError):
    pass


def fetch_json(url: str) -> Any:
    request = Request(url, headers={"User-Agent": "Daleko country-data pipeline"})
    with urlopen(request, timeout=30) as response:
        return json.loads(response.read().decode("utf-8"))


def fetch_country_data(fields: tuple) -> List[Dict[str, Any]]:
    query = urlencode({"fields": ",".join(fields)})
    data = fetch_json("{}?{}".format(COUNTRIES_URL, query))
    if isinstance(data, dict) and data.get("errors"):
        if any(
            isinstance(error, dict)
            and error.get("code") == "countries.version_deprecated"
            for error in data["errors"]
        ):
            raise LegacyApiDeprecatedError(
                "The REST Countries v3.1 endpoint has been deprecated"
            )
        messages = [
            error.get("message", str(error)) if isinstance(error, dict) else str(error)
            for error in data["errors"]
        ]
        raise RuntimeError("REST Countries API error: {}".format("; ".join(messages)))
    if not isinstance(data, list):
        raise ValueError("REST Countries response was not a list")
    return data


def index_by_cca3(countries: List[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    indexed = {}
    for country in countries:
        cca3 = country.get("cca3")
        if not cca3:
            raise ValueError("REST Countries record is missing cca3")
        if cca3 in indexed:
            raise ValueError("Duplicate REST Countries cca3: {}".format(cca3))
        indexed[cca3] = country
    return indexed


def clean_countries(
    first_response: List[Dict[str, Any]],
    second_response: List[Dict[str, Any]],
) -> Dict[str, Dict[str, Any]]:
    first_by_cca3 = index_by_cca3(first_response)
    second_by_cca3 = index_by_cca3(second_response)
    if first_by_cca3.keys() != second_by_cca3.keys():
        missing_second = sorted(first_by_cca3.keys() - second_by_cca3.keys())
        missing_first = sorted(second_by_cca3.keys() - first_by_cca3.keys())
        raise ValueError(
            "REST Countries responses do not contain the same cca3 records "
            "(missing from request 2: {}; missing from request 1: {})".format(
                missing_second, missing_first
            )
        )

    cleaned = {}
    for cca3, first in first_by_cca3.items():
        second = second_by_cca3[cca3]
        numeric_code = first.get("ccn3")
        if numeric_code is None:
            raise ValueError("REST Countries record {} is missing ccn3".format(cca3))
        ccn3 = str(numeric_code).zfill(3)
        name = first.get("name") or {}
        translations = first.get("translations") or {}
        slovak_translation = translations.get("slk") or {}
        if ccn3 in cleaned:
            raise ValueError("Duplicate REST Countries ccn3: {}".format(ccn3))
        cleaned[ccn3] = {
            "cca3": cca3,
            "ccn3": ccn3,
            "name_en": name.get("common"),
            "name_sk": slovak_translation.get("common") or name.get("common"),
            "region": first.get("region"),
            "subregion": first.get("subregion"),
            "borders": first.get("borders"),
            "currencies": first.get("currencies"),
            "landlocked": first.get("landlocked"),
            "population": first.get("population"),
            "area": second.get("area"),
            "capital": second.get("capital"),
            "languages": second.get("languages"),
            "continents": second.get("continents"),
            "independent": second.get("independent"),
            "unMember": second.get("unMember"),
        }
    return cleaned


def main() -> None:
    project_root = Path(__file__).resolve().parent.parent
    data_dir = project_root / "data"
    data_dir.mkdir(parents=True, exist_ok=True)

    map_request = Request(MAP_URL, headers={"User-Agent": "Daleko country-data pipeline"})
    with urlopen(map_request, timeout=30) as response:
        map_contents = response.read()
    topology = json.loads(map_contents.decode("utf-8"))
    geometries = topology["objects"]["countries"]["geometries"]
    (data_dir / "countries-110m.json").write_bytes(map_contents)

    api_responses = []
    api_deprecated = False
    for fields in REQUEST_FIELDS:
        try:
            api_responses.append(fetch_country_data(fields))
        except LegacyApiDeprecatedError as error:
            api_deprecated = True
            print(str(error))

    if api_deprecated:
        dataset = fetch_json(DATASET_URL)
        if not isinstance(dataset, list):
            raise ValueError("REST Countries GitHub dataset was not a list")
        countries = clean_countries(dataset, dataset)
        print("Using public REST Countries v3.1 snapshot: {}".format(DATASET_URL))
    else:
        countries = clean_countries(api_responses[0], api_responses[1])

    map_ids = [
        str(geometry["id"]) for geometry in geometries if "id" in geometry
    ]
    normalized_map_ids = [
        map_id.zfill(3) if map_id.isdigit() else map_id for map_id in map_ids
    ]
    country_ids = set(countries)
    matched_count = sum(map_id in country_ids for map_id in normalized_map_ids)
    unmatched_ids = [
        map_id
        for map_id, normalized_id in zip(map_ids, normalized_map_ids)
        if normalized_id not in country_ids
    ]

    countries_path = data_dir / "countries_clean.json"
    countries_path.write_text(
        json.dumps(countries, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    print("Saved {} countries to {}".format(len(countries), countries_path))
    print(
        "Map polygon IDs matched: {}/{}".format(matched_count, len(map_ids))
    )
    print("Map geometries without an ID: {}".format(len(geometries) - len(map_ids)))
    print("Unmatched map IDs: {}".format(unmatched_ids))
    slovakia = next(
        (country for country in countries.values() if country["cca3"] == "SVK"),
        None,
    )
    if slovakia is None:
        raise ValueError("Slovakia (SVK) was not present in the REST Countries data")
    print("Slovakia:")
    print(json.dumps(slovakia, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
