# Datasheet for Ďaleko Datasets

This datasheet documents the geographic ground-truth datasets, deterministic trivia answer sets, and precomputed LLM rarity audit outputs bundled in **Ďaleko** (`fvysoky/daleko`), a bilingual Slovak/English geographic trivia prototype and multilingual AI bias auditor built for INFO 110 at the University of Washington (Fall 2026).

Following Gebru et al. (2021), *Datasheets for Datasets*.

---

## 1. Motivation

### Why was the dataset created?
Ďaleko was created to separate **deterministic factual verification** from **probabilistic AI rarity scoring** inside an interactive map game modeled on *Farflung*. Most trivia apps treat popularity rankings as neutral ground truth. This dataset enables both gameplay and a reproducible audit of how a single large language model (`gemini-3.8-flash`) shifts its geographic familiarity ratings and token costs when prompted in English versus Slovak.

### Who created and funded the dataset?
Created by Filip Vysoký (`fvysoky`) as an individual course project for INFO 110 (Instructor: Prof. Ben Lee, University of Washington). The project was developed using zero-cost public geographic datasets, free-tier Gemini API credits, and Vercel Hobby static hosting.

---

## 2. Composition

The repository stores intermediate audit artifacts in `data/` and exports a single static frontend bundle to `web/public/game_data.json` alongside `web/public/countries-110m.json`.

### Core Files
* `data/countries_clean.json`: Metadata for 250 countries and territories indexed by 3-digit numeric ISO 3166-1 code (`ccn3`), containing `cca3`, `name_en`, `name_sk`, `region`, `subregion`, `borders`, `currencies`, `languages`, `landlocked`, `population`, `area`, and `capital`.
* `data/countries-110m.json` (mirrored to `web/public/countries-110m.json`): Natural Earth 1:110m world boundary geometry in `world-atlas` TopoJSON format.
* `data/map_audit.json`: Machine-generated cartographic reconciliation log listing the 174 clickable ISO IDs, 3 geometries lacking ISO IDs, and deterministic currency patches.
* `data/clues_verified.json`: 10 trivia clues across two 5-clue expeditions (*Europe & Central Europe* and *Global Contrasts*), each paired with a verified list of `valid_ccn3` answers.
* `data/llm_audit_raw.json`: Cached raw EN and SK rarity ratings (tiers 1 to 5) and prompt token counts returned by `gemini-3.8-flash` for each audited clue.
* `web/public/game_data.json`: Combined static payload served to the browser containing the 174 clickable countries, 10 verified clues, EN/SK rarity maps, Spearman rank correlation, mean absolute tier difference, and prompt-token ratios.

### Verified Clue Coverage (10 Clues)

| Clue ID | Expedition | Prompt (EN) | Valid Clickable Answers | Derivation Method |
| --- | --- | --- | ---: | --- |
| `e1_c01_euro` | Europe & Central Europe | Which countries use the euro? | 22 | Deterministic filter (`EUR` in `currencies`, post-patch) |
| `e1_c02_landlocked_europe` | Europe & Central Europe | Which European countries are landlocked? | 10 | Deterministic filter (`landlocked == True`, `region == "Europe"`) |
| `e1_c03_six_borders` | Europe & Central Europe | Which countries border at least six others? | 34 | Deterministic filter (`len(borders) >= 6`) |
| `e1_c04_small_europe` | Europe & Central Europe | Which European countries have fewer than 6 million people? | 17 | Deterministic filter (`region == "Europe"`, `population < 6,000,000`) |
| `e1_c05_capital_b` | Europe & Central Europe | Which countries have a capital beginning with B? | 24 | Deterministic filter (any listed `capital` starts with `B`) |
| `e2_c06_uw_exchange` | Global Contrasts | Which countries host a UW University-Wide Exchange partner? | 20 | Curated registry (UW Study Abroad University-Wide Exchanges) |
| `e2_c07_spanish` | Global Contrasts | Where is Spanish an official language? | 23 | Deterministic filter (`Spanish` in `languages`) |
| `e2_c08_hyperscale_cloud` | Global Contrasts | Which countries host a live AWS, Azure, or Google Cloud region? | 35 | Curated registry (AWS, Microsoft Azure, Google Cloud region lists, Dec 2026) |
| `e2_c09_islands` | Global Contrasts | Which island countries or territories have no land borders? | 22 | Deterministic filter (`len(borders) == 0`, `landlocked == False`) |
| `e2_c10_one_star_flag` | Global Contrasts | Which UN member states have exactly one star on their national flag? | 34 | Curated registry (single standalone star; excludes suns and coat-of-arms emblems) |

### What is missing or excluded?
1. **Cartographic microstate exclusions (76 of 250 entities):** Natural Earth 1:110m TopoJSON prioritizes lightweight browser rendering (~105 KB) over fine borders. As a result, small sovereign states and territories including Andorra, Liechtenstein, Monaco, San Marino, Vatican City, Singapore, Hong Kong, Bahrain, Marshall Islands, and Nauru are absent from the 174 clickable polygons. Every clue's `valid_ccn3` list is intersected with the 174 clickable IDs so players are never scored against unclickable targets.
2. **Disputed territories without ISO numeric IDs:** Three rendered polygons in `countries-110m.json` carry geometry names but no ISO numeric `id` field: **Northern Cyprus (`N. Cyprus`)**, **Somaliland**, and **Kosovo**. They remain visible on the map but cannot be selected or scored.
3. **Personal or sensitive data:** The dataset contains zero personal data, user accounts, or demographic records about individuals.

---

## 3. Collection Process

### How were the source datasets acquired?
* **Country attributes & geometry:** Fetched programmatically by `pipeline/01_fetch_countries.py` from public open country metadata and `world-atlas` (`countries-110m.json`) snapshots in December 2026.
* **Curated registries (`e2_c06`, `e2_c08`, `e2_c10`):** Hand-compiled from official institutional sources in December 2026:
  * UW Study Abroad University-Wide Exchange partner directory (excluding departmental-only agreements).
  * Official AWS, Microsoft Azure, and Google Cloud live geographic region tables (as of December 2026).
  * UN member state national flag specifications, explicitly excluding solar emblems (such as Japan, Uruguay, and Argentina) and tiny coat-of-arms stars (such as Moldova and Paraguay).
* **LLM rarity annotations:** Collected via `pipeline/03_audit_llm_rarity.py` using structured JSON output calls to `gemini-3.8-flash` (one English prompt and one Slovak prompt per clue) and cached atomically to `data/llm_audit_raw.json`.

### Known Data Edge Cases Identified During Collection
* **Cross-lingual capital mismatch (`e1_c05_capital_b`):** Upstream capital names are stored in English. China qualifies because *Beijing* starts with `B`, even though its Slovak exonym is *Peking*. This mismatch is retained and surfaced as an explicit audit talking point.
* **Antarctica as a borderless territory (`e2_c09_islands`):** Because upstream metadata encodes Antarctica with zero land borders and `landlocked: false`, it appears in the island/borderless territory answer set.
* **Global inequality in exchange and cloud registries:** Every UW University-Wide Exchange partner sits in Europe, East Asia, Canada, or Oceania (zero in Africa or South America), and South Africa is the sole African nation in the hyperscale cloud region set.

---

## 4. Preprocessing, Cleaning, and Labeling

All transformations are deterministic, version-controlled in `pipeline/`, and verified by automated unit tests (`pytest pipeline/test_rules.py`, 10/10 checks passing).

1. **ID Normalization:** Numeric TopoJSON IDs are zero-padded to 3-digit strings (`zfill(3)`) and verified to match 174 distinct keys in `countries_clean.json`.
2. **Explicit Currency Fact Patches (`FACT_PATCHES` in `02_define_clues.py`):**
   * **Bulgaria (`100`):** Patched `EUR` into `currencies`. `map_audit.json` confirms `snapshot_was_stale: true`, reflecting that the upstream snapshot predated Bulgaria's euro adoption.
   * **Croatia (`191`):** Verified `EUR` presence (`snapshot_was_stale: false`).
3. **Slovak Localization & Character Corruption Patches (`SLOVAK_NAME_PATCHES` in `03_audit_llm_rarity.py`):** Upstream Slovak translations contained broken Croatian/Bosnian Unicode digraph ligatures (`Ǉ`, `ǆ`, `Ǌ`, producing corrupted strings such as `AzerbajǇan`) and awkward phrasing. Nine country names were patched deterministically: `031` (*Azerbajdžan*), `116` (*Kambodža*), `178` (*Kongo*), `180` (*Konžská demokratická republika*), `242` (*Fidži*), `260` (*Francúzske južné a antarktické územia*), `300` (*Grécko*), `528` (*Holandsko*), and `762` (*Tadžikistan*).
4. **Clue Balance Guardrail:** `build_clues()` enforces `8 <= len(valid_ccn3) <= 60` for every clue so prompts are neither trivially broad nor overly narrow.
5. **LLM Rarity Labeling:** Gemini rarity ratings are constrained via Pydantic schema (`RatingsResponse`) to integer tiers `1` (most common) through `5` (most farflung), validated to cover every `valid_ccn3` with no hallucinated IDs.

---

## 5. Uses

### Intended Uses
* Interactive educational geography gameplay in Slovak and English (`daleko.vercel.app`).
* Classroom auditing of Anglocentric bias, cross-lingual salience shifts, and multilingual prompt-token taxes in commercial LLMs.
* Demonstrating hybrid architecture where factual correctness stays deterministic while subjective popularity scoring is isolated and auditable.

### Out-of-Scope Uses
* **Not an authoritative diplomatic or geopolitical boundary reference:** Exclusions of Kosovo, Northern Cyprus, Somaliland, and microstates reflect 1:110m map geometry limits, not political endorsements.
* **Not a ground-truth measure of real human trivia behavior:** The tier 1 to 5 labels measure an LLM's *simulated* estimate of player familiarity rather than surveyed player frequencies.
* **Not suitable for real-time infrastructure or policy decisions:** Cloud region availability, currency unions, and university exchange agreements change over time and reflect a December 2026 snapshot.

### Player Feedback Data (Client-Side Only)
Players can agree or disagree with AI rarity tiers and flag ambiguous clues or disputed answers in the UI. These entries are stored strictly in browser `localStorage` and can be exported as JSON from the *Audit Overview* panel. No backend database collects player responses. Vercel Web Analytics is enabled on the deployed site solely for anonymized page-view counts.

---

## 6. Distribution

* **License & Access:** Distributed publicly via GitHub (`https://github.com/fvysoky/daleko`) and deployed as static JSON assets on Vercel (`https://daleko.vercel.app`).
* **Upstream Attribution:** Inherits open-data attribution requirements from Natural Earth / `world-atlas` and the upstream country metadata snapshot referenced in `pipeline/01_fetch_countries.py`.
* **API Credential Safety:** No API keys or `.env` files are stored in the repository or frontend bundle.

---

## 7. Maintenance

* **Maintainer:** Filip Vysoký (`fvysoky`, University of Washington).
* **Update Cadence:** Frozen as a reproducible December 2026 snapshot for the INFO 110 in-class audit (December 10, 2026) and final submission (December 13, 2026).
* **Reproducibility & Re-auditing:** Any contributor can regenerate `clues_verified.json` via `python pipeline/02_define_clues.py`, validate integrity via `pytest pipeline/test_rules.py`, and rebuild the frontend bundle from cached LLM outputs without spending API calls via `python pipeline/03_audit_llm_rarity.py --cached-only`.
* **Planned Post-Course Improvements:** Upgrading base geometry from 1:110m SVG to vector tiles (MapLibre GL) to restore European and global microstates, and replacing `localStorage` feedback logs with an opt-in shared audit store.