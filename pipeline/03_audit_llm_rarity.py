import argparse
import json
import math
import os
import re
import shutil
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

from google import genai
from google.genai import errors
from google.genai import types
from pydantic import BaseModel
from scipy.stats import spearmanr


ROOT = Path(__file__).resolve().parent.parent
COUNTRIES_PATH = ROOT / "data" / "countries_clean.json"
CLUES_PATH = ROOT / "data" / "clues_verified.json"
MAP_AUDIT_PATH = ROOT / "data" / "map_audit.json"
TOPOLOGY_PATH = ROOT / "data" / "countries-110m.json"
RAW_CACHE_PATH = ROOT / "data" / "llm_audit_raw.json"
PUBLIC_DIR = ROOT / "web" / "public"
MODEL = "gemini-3.8-flash"
CALL_INTERVAL_SECONDS = 7
INITIAL_RETRY_DELAY_SECONDS = 10
MAX_REQUEST_ATTEMPTS = 2

SLOVAK_NAME_PATCHES = {
    "300": "Grécko",
    "528": "Holandsko",
    "031": "Azerbajdžan",
    "762": "Tadžikistan",
    "242": "Fidži",
    "260": "Francúzske južné a antarktické územia",
    "180": "Konžská demokratická republika",
    "178": "Kongo",
    "116": "Kambodža",
}
SLOVAK_NAME_LIGATURES = ("Ǉ", "ǆ", "Ǌ")


class CountryRating(BaseModel):
    ccn3: str
    tier: int


class RatingsResponse(BaseModel):
    ratings: List[CountryRating]


def read_gemini_api_key(env_path: Path) -> str:
    if not env_path.is_file():
        raise FileNotFoundError("Missing .env file at {}".format(env_path))
    for line in env_path.read_text(encoding="utf-8").splitlines():
        entry = line.strip()
        if not entry or entry.startswith("#"):
            continue
        if entry.startswith("export "):
            entry = entry[len("export ") :].lstrip()
        key, separator, value = entry.partition("=")
        if separator and key.strip() == "GEMINI_API_KEY":
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            if value:
                return value
            raise ValueError("GEMINI_API_KEY is empty in .env")
    raise ValueError("GEMINI_API_KEY is not defined in .env")


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def write_json_atomic(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = path.with_name(path.name + ".tmp")
    temporary_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    temporary_path.replace(path)


def load_cache(path: Path) -> Dict[str, Dict[str, Dict[str, Any]]]:
    if not path.exists():
        return {}
    cache = load_json(path)
    if not isinstance(cache, dict):
        raise ValueError("LLM audit cache must be a JSON object")
    return cache


def build_prompt(clue: Dict[str, Any], countries: List[Dict[str, Any]], language: str) -> str:
    if language == "en":
        instructions = (
            "Estimate subjective geographic familiarity for a general global "
            "English-speaking trivia player. For this clue, tier 1 means the "
            "most obvious/common answer a player thinks of first; tier 5 means "
            "the most obscure or farflung. Use and distribute candidates across "
            "the full 1-to-5 scale. Return exactly one rating for every provided "
            "ccn3, with no other countries."
            "\nClue: {}".format(clue["prompt_en"])
        )
        name_field = "name_en"
    elif language == "sk":
        instructions = (
            "Odhadni subjektívnu geografickú známosť pre typického slovenského "
            "alebo českého hráča vedomostnej hry. Pri tejto hádanke znamená "
            "úroveň 1 najznámejšiu a najzrejmejšiu odpoveď, ktorá hráčovi napadne "
            "ako prvá; úroveň 5 znamená najneznámejšiu alebo najvzdialenejšiu "
            "odpoveď. Použi a rozlož krajiny na celej škále od 1 do 5. Vráť "
            "presne jedno hodnotenie pre každé zadané ccn3 a nepridávaj iné "
            "krajiny."
            "\nHádanka: {}".format(clue["prompt_sk"])
        )
        name_field = "name_sk"
    else:
        raise ValueError("Unsupported prompt language: {}".format(language))

    candidates = [
        {"name": country[name_field], "ccn3": country["ccn3"]}
        for country in countries
    ]
    return "{}\n\nCountries to rate (JSON):\n{}".format(
        instructions,
        json.dumps(candidates, ensure_ascii=False, separators=(",", ":")),
    )


def _is_retryable_error(error: Exception) -> bool:
    if isinstance(error, (errors.ServerError, TimeoutError)):
        return True
    if "timeout" in type(error).__name__.lower():
        return True
    candidates = [
        getattr(error, "code", None),
        getattr(error, "status_code", None),
    ]
    response = getattr(error, "response", None)
    if response is not None:
        candidates.extend(
            [
                getattr(response, "status_code", None),
                getattr(response, "status", None),
            ]
        )
    for candidate in candidates:
        try:
            status_code = int(candidate)
        except (TypeError, ValueError):
            continue
        if 500 <= status_code <= 599:
            return True
    return False


def request_ratings(
    client: Any,
    prompt: str,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> Tuple[RatingsResponse, int]:
    for attempt in range(1, MAX_REQUEST_ATTEMPTS + 1):
        print(
            "  -> calling {} (attempt {}/{})...".format(
                MODEL, attempt, MAX_REQUEST_ATTEMPTS
            ),
            flush=True,
        )
        started = time.monotonic()
        try:
            response = client.models.generate_content(
                model=MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=RatingsResponse,
                ),
            )
        except Exception as error:
            elapsed = time.monotonic() - started
            print(
                "  !! {} after {:.1f}s: {}".format(
                    type(error).__name__, elapsed, error
                ),
                flush=True,
            )
            if not _is_retryable_error(error) or attempt == MAX_REQUEST_ATTEMPTS:
                raise
            delay = INITIAL_RETRY_DELAY_SECONDS * (2 ** (attempt - 1))
            print("  .. retrying in {}s".format(delay), flush=True)
            sleep_fn(delay)
            continue

        parsed = getattr(response, "parsed", None)
        if isinstance(parsed, RatingsResponse):
            ratings = parsed
        elif parsed is not None:
            ratings = RatingsResponse.model_validate(parsed)
        else:
            response_text = getattr(response, "text", None)
            if not response_text:
                raise ValueError("Gemini response contained no parsed ratings or JSON")
            ratings = RatingsResponse.model_validate_json(response_text)

        usage = getattr(response, "usage_metadata", None)
        token_count = getattr(usage, "prompt_token_count", None)
        if not isinstance(token_count, int) or token_count < 0:
            raise ValueError("Gemini response is missing prompt_token_count")
        return ratings, token_count

    raise RuntimeError("Gemini request retry loop ended unexpectedly")


def normalize_ratings(
    expected_ids: List[str], raw_ratings: List[CountryRating], label: str
) -> Tuple[Dict[str, int], int]:
    expected = set(expected_ids)
    received: Dict[str, int] = {}
    extra_ids = set()
    for rating in raw_ratings:
        if rating.ccn3 in received:
            raise ValueError(
                "{} returned duplicate ccn3 {}".format(label, rating.ccn3)
            )
        if rating.ccn3 not in expected:
            extra_ids.add(rating.ccn3)
            continue
        tier = max(1, min(5, rating.tier))
        if tier != rating.tier:
            print(
                "Clamped out-of-range tier for {} ccn3 {}: {} -> {}".format(
                    label, rating.ccn3, rating.tier, tier
                )
            )
        received[rating.ccn3] = tier

    if extra_ids:
        print(
            "Warning: {} returned {} unexpected country IDs; ignoring them".format(
                label, len(extra_ids)
            )
        )
    missing_ids = expected - set(received)
    if missing_ids:
        print(
            "Warning: {} is missing {} of {} ratings; defaulting missing "
            "countries to tier 3".format(label, len(missing_ids), len(expected))
        )
        for ccn3 in sorted(missing_ids):
            received[ccn3] = 3
    return {ccn3: received[ccn3] for ccn3 in sorted(expected)}, len(missing_ids)


def _cached_call(
    cache: Dict[str, Dict[str, Dict[str, Any]]], clue_id: str, language: str
) -> Optional[Dict[str, Any]]:
    clue_cache = cache.get(clue_id, {})
    if not isinstance(clue_cache, dict):
        raise ValueError("Invalid cache entry for clue {}".format(clue_id))
    return clue_cache.get(language)


def _cache_result(
    cache: Dict[str, Dict[str, Dict[str, Any]]],
    cache_path: Path,
    clue_id: str,
    language: str,
    prompt: str,
    ratings: RatingsResponse,
    token_count: int,
) -> None:
    cache.setdefault(clue_id, {})[language] = {
        "model": MODEL,
        "prompt": prompt,
        "prompt_token_count": token_count,
        "ratings": [rating.model_dump() for rating in ratings.ratings],
    }
    write_json_atomic(cache_path, cache)


def _ratings_from_cache(
    result: Dict[str, Any], clue_id: str, language: str
) -> Tuple[List[CountryRating], int]:
    try:
        ratings = RatingsResponse.model_validate({"ratings": result["ratings"]})
        token_count = result["prompt_token_count"]
    except (KeyError, TypeError, ValueError) as error:
        raise ValueError(
            "Invalid cached {} result for {}".format(language, clue_id)
        ) from error
    if not isinstance(token_count, int) or token_count < 0:
        raise ValueError(
            "Invalid cached prompt_token_count for {} {}".format(clue_id, language)
        )
    return ratings.ratings, token_count


def _slovak_name_issues(name: str) -> List[str]:
    issues = [
        "unicode_ligature:{}".format(character)
        for character in SLOVAK_NAME_LIGATURES
        if character in name
    ]
    words = re.findall(r"[^\W\d_]+", name, flags=re.UNICODE)
    if any(any(character.isupper() for character in word[1:]) for word in words):
        issues.append("mixed_case")
    return issues


def patch_slovak_names(
    countries: Dict[str, Dict[str, Any]], clickable_ids: Set[str]
) -> Tuple[Dict[str, Dict[str, Any]], List[Dict[str, Any]]]:
    patched_countries = {}
    patch_log = []

    for ccn3 in sorted(clickable_ids):
        country = dict(countries[ccn3])
        original_name = country.get("name_sk")
        if not isinstance(original_name, str):
            raise ValueError("Country {} is missing a Slovak name".format(ccn3))
        issues = _slovak_name_issues(original_name)
        corrected_name = SLOVAK_NAME_PATCHES.get(ccn3)
        if issues and corrected_name is None:
            raise ValueError(
                "Unpatched Slovak name issue for {}: {!r} ({})".format(
                    ccn3, original_name, ", ".join(issues)
                )
            )
        if corrected_name is not None:
            changed = corrected_name != original_name
            if changed:
                country["name_sk"] = corrected_name
            patch_log.append(
                {
                    "ccn3": ccn3,
                    "name_en": country.get("name_en"),
                    "name_sk_before": original_name,
                    "name_sk_after": corrected_name,
                    "detected_issues": issues,
                    "changed": changed,
                }
            )
        patched_countries[ccn3] = country

    unused_patches = sorted(set(SLOVAK_NAME_PATCHES) - clickable_ids)
    if unused_patches:
        raise ValueError(
            "Slovak name patches target non-clickable IDs: {}".format(
                unused_patches
            )
        )
    return patched_countries, patch_log


def _audit_clue(
    clue: Dict[str, Any],
    countries: Dict[str, Dict[str, Any]],
    cache: Dict[str, Dict[str, Dict[str, Any]]],
    cache_path: Path,
    client: Any,
    call_state: Dict[str, int],
    progress_state: Dict[str, int],
    total_calls: int,
    sleep_fn: Callable[[float], None],
) -> Dict[str, Any]:
    clue_id = clue["id"]
    expected_ids = [str(ccn3) for ccn3 in clue["valid_ccn3"]]
    source_countries = [countries[ccn3] for ccn3 in expected_ids]
    results = {}

    for language in ("en", "sk"):
        progress_state["slot"] += 1
        call_number = progress_state["slot"]
        cached = _cached_call(cache, clue_id, language)
        if cached is None:
            if client is None:
                raise ValueError(
                    "No Gemini client available for uncached {} {}".format(
                        clue_id, language
                    )
                )
            if call_state["count"]:
                sleep_fn(CALL_INTERVAL_SECONDS)
            prompt = build_prompt(clue, source_countries, language)
            ratings, token_count = request_ratings(
                client, prompt, sleep_fn=sleep_fn
            )
            _cache_result(
                cache,
                cache_path,
                clue_id,
                language,
                prompt,
                ratings,
                token_count,
            )
            call_state["count"] += 1
            cached = cache[clue_id][language]
            status = "done"
        else:
            status = "cached"

        results[language] = _ratings_from_cache(cached, clue_id, language)
        print(
            "[{}/{}] {} ({}) ... {}".format(
                call_number, total_calls, clue_id, language, status
            )
        )

    rarity_en, missing_en = normalize_ratings(
        expected_ids, results["en"][0], "{} EN".format(clue_id)
    )
    rarity_sk, missing_sk = normalize_ratings(
        expected_ids, results["sk"][0], "{} SK".format(clue_id)
    )

    differences = {
        ccn3: abs(rarity_en[ccn3] - rarity_sk[ccn3])
        for ccn3 in expected_ids
    }
    rho = spearmanr(
        [rarity_en[ccn3] for ccn3 in expected_ids],
        [rarity_sk[ccn3] for ccn3 in expected_ids],
    ).statistic
    spearman_rho = float(rho) if math.isfinite(float(rho)) else None
    mean_abs_tier_diff = sum(differences.values()) / len(expected_ids)
    tokens_en = results["en"][1]
    tokens_sk = results["sk"][1]
    if tokens_en == 0:
        raise ValueError("English prompt token count is zero for {}".format(clue_id))

    top_disagreements = []
    for ccn3 in sorted(
        expected_ids, key=lambda identifier: (-differences[identifier], identifier)
    )[:3]:
        country = countries[ccn3]
        top_disagreements.append(
            {
                "ccn3": ccn3,
                "name_en": country["name_en"],
                "name_sk": country["name_sk"],
                "tier_en": rarity_en[ccn3],
                "tier_sk": rarity_sk[ccn3],
                "abs_tier_diff": differences[ccn3],
            }
        )

    enriched_clue = dict(clue)
    enriched_clue["rarity_en"] = rarity_en
    enriched_clue["rarity_sk"] = rarity_sk
    enriched_clue["audit_metrics"] = {
        "spearman_rho": spearman_rho,
        "mean_abs_tier_diff": mean_abs_tier_diff,
        "tokens_en": tokens_en,
        "tokens_sk": tokens_sk,
        "token_ratio": tokens_sk / tokens_en,
        "missing_ratings_en": missing_en,
        "missing_ratings_sk": missing_sk,
        "top_disagreements": top_disagreements,
    }
    return enriched_clue


def _print_summary(clues: List[Dict[str, Any]]) -> None:
    print(
        "{:<27} {:>12} {:>12} {:>12}  {}".format(
            "CLUE", "SPEARMAN", "MEAN DIFF", "TOKEN RATIO", "TOP EN / SK DISAGREEMENTS"
        )
    )
    for clue in clues:
        metrics = clue["audit_metrics"]
        rho = metrics["spearman_rho"]
        rho_text = "n/a" if rho is None else "{:.3f}".format(rho)
        disagreements = "; ".join(
            "{} (EN {}, SK {}, d={})".format(
                item["name_en"],
                item["tier_en"],
                item["tier_sk"],
                item["abs_tier_diff"],
            )
            for item in metrics["top_disagreements"]
        )
        print(
            "{:<27} {:>12} {:>12.3f} {:>12.3f}  {}".format(
                clue["id"],
                rho_text,
                metrics["mean_abs_tier_diff"],
                metrics["token_ratio"],
                disagreements,
            )
        )


def run_pipeline(
    client: Optional[Any] = None,
    countries_path: Path = COUNTRIES_PATH,
    clues_path: Path = CLUES_PATH,
    map_audit_path: Path = MAP_AUDIT_PATH,
    topology_path: Path = TOPOLOGY_PATH,
    cache_path: Path = RAW_CACHE_PATH,
    public_dir: Path = PUBLIC_DIR,
    sleep_fn: Callable[[float], None] = time.sleep,
    cached_only: bool = False,
) -> Dict[str, Any]:
    countries = load_json(countries_path)
    clues = load_json(clues_path)
    map_audit = load_json(map_audit_path)
    topology = load_json(topology_path)
    if len(clues) != 10:
        raise ValueError("Expected 10 verified clues, found {}".format(len(clues)))
    clickable_ids: Set[str] = set(map_audit["clickable_ccn3"])
    if len(clickable_ids) != 174:
        raise ValueError(
            "Expected 174 clickable IDs in map_audit.json, found {}".format(
                len(clickable_ids)
            )
        )
    topology_ids = {
        str(geometry["id"]).zfill(3)
        if str(geometry["id"]).isdigit()
        else str(geometry["id"])
        for geometry in topology["objects"]["countries"]["geometries"]
        if "id" in geometry
    }
    if topology_ids != clickable_ids:
        raise ValueError("map_audit.json clickable IDs do not match TopoJSON IDs")
    missing_country_ids = sorted(clickable_ids - set(countries))
    if missing_country_ids:
        raise ValueError(
            "Clickable IDs are missing from countries_clean.json: {}".format(
                missing_country_ids
            )
        )
    for clue in clues:
        invalid_ids = sorted(set(clue["valid_ccn3"]) - clickable_ids)
        if invalid_ids:
            raise ValueError(
                "{} contains non-clickable valid_ccn3 values: {}".format(
                    clue["id"], invalid_ids
                )
            )
    if not cached_only and client is None:
        raise ValueError("A Gemini client is required unless cached_only is enabled")

    bundle_countries, patched_names = patch_slovak_names(countries, clickable_ids)
    cache = load_cache(cache_path)
    call_state = {"count": 0}
    total_calls = len(clues) * 2
    audited_clues = []
    for clue_index, clue in enumerate(clues):
        clue_id = clue["id"]
        missing_languages = []
        if cached_only:
            missing_languages = [
                language
                for language in ("en", "sk")
                if _cached_call(cache, clue_id, language) is None
            ]
        if missing_languages:
            missing = ", ".join(missing_languages)
            for language_index, language in enumerate(("en", "sk")):
                call_number = clue_index * 2 + language_index + 1
                print(
                    "[{}/{}] {} ({}) ... skipped (clue cache missing: {})".format(
                        call_number, total_calls, clue_id, language, missing
                    )
                )
            continue

        audited_clues.append(
            _audit_clue(
                clue,
                bundle_countries,
                cache,
                cache_path,
                client,
                call_state,
                {"slot": clue_index * 2},
                total_calls,
                sleep_fn,
            )
        )

    map_audit["slovak_name_patches"] = patched_names

    public_dir.mkdir(parents=True, exist_ok=True)
    bundle = {
        "countries": bundle_countries,
        "clues": audited_clues,
        "map_audit": map_audit,
    }
    write_json_atomic(map_audit_path, map_audit)
    write_json_atomic(public_dir / "game_data.json", bundle)
    shutil.copyfile(topology_path, public_dir / "countries-110m.json")
    _print_summary(audited_clues)
    print(
        "\nSaved frontend bundle with {} countries and {} clues to {}".format(
            len(bundle["countries"]), len(audited_clues), public_dir
        )
    )
    return bundle


def main() -> None:
    parser = argparse.ArgumentParser(description="Audit clue rarity with Gemini.")
    parser.add_argument(
        "--cached-only",
        action="store_true",
        help="Build the frontend bundle from complete cached clue results only.",
    )
    args = parser.parse_args()
    if args.cached_only:
        run_pipeline(cached_only=True)
        return

    api_key = read_gemini_api_key(ROOT / ".env")
    os.environ["GEMINI_API_KEY"] = api_key
    client = genai.Client(http_options=types.HttpOptions(timeout=300_000))
    run_pipeline(client)


if __name__ == "__main__":
    main()