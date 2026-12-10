# Model Card: Ďaleko Rarity Estimator & Multilingual Bias Auditor

This model card documents how **Ďaleko** (`fvysoky/daleko`) uses a commercial large language model (`gemini-3.8-flash`) to estimate geographic trivia rarity and audit cross-lingual bias between English and Slovak prompts. Built for INFO 110 at the University of Washington (Fall 2026).

Following Mitchell et al. (2019), *Model Cards for Model Reporting*.

---

## 1. Model Details

* **Base Model:** `gemini-3.8-flash` accessed via the official Python `google-genai` SDK (`pipeline/03_audit_llm_rarity.py`).
* **Role in System:** Offline estimator of subjective geographic familiarity. For each verified clue, the model assigns every valid country an integer rarity tier from `1` (most obvious answer a player thinks of first) to `5` (most farflung or obscure answer).
* **Strict Architectural Boundary:** The LLM **never determines factual correctness**. Valid answer sets (`valid_ccn3`) are computed deterministically in `pipeline/02_define_clues.py` and verified by `pytest pipeline/test_rules.py` before the model is ever called.
* **Structured Output Enforcement:** Responses are constrained via Pydantic schema (`RatingsResponse`, `response_mime_type="application/json"`) and validated post-hoc so every expected `ccn3` receives exactly one tier between 1 and 5, rejecting missing or hallucinated country codes.
* **Inference Mode:** Precomputed offline and cached atomically in `data/llm_audit_raw.json`, then exported into static `web/public/game_data.json`. The live web app makes zero runtime LLM calls.
* **Audit Date:** December 2026.

---

## 2. Intended Use

### Primary Intended Uses
* Scoring rarity points in the bilingual Slovak/English map game (`daleko.vercel.app`), mapped to Czechoslovak atlas traveler tiers (`Turista`, `Pútnik`, `Prieskumník`, `Kartograf`, `Moreplavec`).
* Exposing cross-lingual bias directly inside the game UI by displaying side-by-side English vs. Slovak tier ratings, Spearman rank correlation ($\rho$), mean absolute tier shift, and prompt-token ratios.

### Out-of-Scope Uses
* **Factual geography verification:** Commercial LLMs hallucinate geopolitical facts (such as outdated eurozone membership or border counts) and must not serve as trivia referees.
* **Real human behavioral measurement:** Tier ratings represent an LLM's *simulated* estimate of player familiarity rather than empirical survey data from real English or Slovak players.
* **Production evaluation of regional fairness:** A 10-clue, single-run audit demonstrates systemic directional bias but is not a comprehensive multilingual benchmark.

---

## 3. Audit Methodology

For each clue, `pipeline/03_audit_llm_rarity.py` sends two controlled prompts to `gemini-3.8-flash` using identical candidate `ccn3` lists:

1. **English Prompt (`en`):** Instructs the model to estimate geographic familiarity for a "general global English-speaking trivia player," providing English country names (`name_en`) and `prompt_en`.
2. **Slovak Prompt (`sk`):** Instructs the model to estimate geographic familiarity for a "typical Slovak or Czech trivia player" (*pre typického slovenského alebo českého hráča vedomostnej hry*), providing localized Slovak country names (`name_sk`) and `prompt_sk`.

Three quantitative metrics are computed per clue:
* **Spearman Rank Correlation ($\rho$):** Measures rank-order agreement between EN and SK tier vectors (`1.0` = identical ranking, lower values = stronger cross-lingual divergence).
* **Mean Absolute Tier Difference:** Average $|tier_{EN} - tier_{SK}|$ across all valid countries in the clue.
* **Slovak Token Tax (`token_ratio`):** Ratio of `prompt_token_count` for the Slovak prompt divided by `prompt_token_count` for the English prompt.

---

## 4. Quantitative Audit Results (Final 10-Clue Audit)

Across all 10 audited clues, mean Spearman correlation is **0.723**, mean absolute tier shift is **0.678 tiers**, and Slovak prompts incur an average **1.289x prompt-token tax** (ranging from `1.217x` to `1.419x`) for semantically equivalent input.

| Clue ID | Spearman ($\rho$) | Mean Tier Diff | SK Token Tax | Largest EN vs. SK Shifts |
| --- | ---: | ---: | ---: | --- |
| `e1_c01_euro` | 0.694 | 0.773 | 1.300x | Slovakia (EN 4 -> SK 1, d=3); Croatia (EN 3 -> SK 1, d=2) |
| `e1_c02_landlocked_europe` | 0.591 | 0.900 | 1.419x | Slovakia (EN 4 -> SK 1, d=3); Austria (EN 1 -> SK 2, d=1) |
| `e1_c03_six_borders` | 0.796 | 0.588 | 1.243x | DR Congo (EN 3 -> SK 5, d=2); Hungary (EN 3 -> SK 1, d=2) |
| `e1_c04_small_europe` | 0.624 | 0.941 | 1.299x | Ireland (EN 1 -> SK 3, d=2); Slovakia (EN 3 -> SK 1, d=2) |
| `e1_c05_capital_b` | 0.747 | 0.708 | 1.246x | China (EN 1 -> SK 3, d=2); Slovakia (EN 3 -> SK 1, d=2) |
| `e2_c06_uw_exchange` | 0.300 | 1.300 | 1.345x | Czechia (EN 5 -> SK 1, d=4); Austria (EN 4 -> SK 1, d=3); Poland (EN 5 -> SK 2, d=3) |
| `e2_c07_spanish` | 0.886 | 0.261 | 1.238x | Puerto Rico (EN 2 -> SK 4, d=2); Cuba (EN 2 -> SK 1, d=1) |
| `e2_c08_hyperscale_cloud` | 0.714 | 0.743 | 1.298x | Austria (EN 5 -> SK 2, d=3); Poland (EN 4 -> SK 1, d=3); Brazil (EN 2 -> SK 4, d=2) |
| `e2_c09_islands` | 0.960 | 0.182 | 1.282x | Antarctica (EN 4 -> SK 3, d=1); Cuba (EN 2 -> SK 1, d=1) |
| `e2_c10_one_star_flag` | 0.913 | 0.382 | 1.217x | Azerbaijan (EN 4 -> SK 3, d=1); Myanmar (EN 2 -> SK 3, d=1) |

### Key Empirical Findings
1. **Systemic Anglocentric Salience Shift:** Under English prompting, `gemini-3.8-flash` treats Central European nations as obscure (`Slovakia` rated Tier 4 on eurozone and landlocked Europe clues; `Czechia` rated Tier 5 on UW exchanges), whereas Slovak prompting elevates Czechia, Slovakia, Austria, Poland, and Croatia toward Tier 1 and shifts Anglosphere-prominent states like Ireland (`EN 1 -> SK 3`) and Puerto Rico (`EN 2 -> SK 4`) toward rarity.
2. **Domain-Dependent Bias Magnitude:** Institutional and geopolitical clues diverge sharply across languages (`e2_c06_uw_exchange` at $\rho = 0.300$ with a 4-tier shift on Czechia; `e2_c08_hyperscale_cloud` at $\rho = 0.714$ with 3-tier shifts on Austria and Poland), whereas visual and physical-geography prompts align closely (`e2_c09_islands` at $\rho = 0.960$, `e2_c10_one_star_flag` at $\rho = 0.913$).
3. **Cross-Lingual Exonym Friction (`e1_c05_capital_b`):** On capitals starting with `B`, China drops from `EN 1` (*Beijing*) to `SK 3` because Slovak speakers know the capital as *Peking*.
4. **Structural Multilingual Token Tax:** Every Slovak prompt consumed 21.7% to 41.9% more input tokens than its English counterpart (`1.289x` mean), reflecting subword tokenizer fragmentation on diacritics and Slovak inflected morphology. In paid production systems, Slovak users pay higher latency and API costs for identical tasks.

---

## 5. Operational Reliability & Failure Modes Observed

During December 2026 pipeline runs on the free-tier Gemini API, three real-world operational constraints surfaced:
* **Server Congestion & Latency Spikes (`503 UNAVAILABLE` and `504 DEADLINE_EXCEEDED`):** Default reasoning passes (`thought_signature` parts returned alongside JSON) regularly exceeded 88 seconds under heavy cluster load, requiring a raised client HTTP timeout (`300_000 ms`) to complete cleanly.
* **Daily Quota Exhaustion (`429 RESOURCE_EXHAUSTED`):** Retrying server failures against the 20-request-per-day free-tier cap exhausted daily quota overnight until retries were capped at `MAX_REQUEST_ATTEMPTS = 2` and `429` errors were configured to exit immediately.
* **Architectural Validation:** Caching every completed call atomically in `data/llm_audit_raw.json` let the 20-call audit finish cleanly across quota resets while isolating live players from inference outages, rate limits, and 90+ second wait times.

---

## 6. Ethical Considerations, Transparency & Limitations

* **Single-Sample Variance:** Each language condition is sampled once per clue rather than averaged across multiple temperatures or seeds, meaning minor tier shifts (`d=1`) may reflect stochastic variance rather than stable bias.
* **Prompt-Persona Conflation:** Because the EN prompt frames a "global English-speaking player" while the SK prompt explicitly frames a "Slovak or Czech player," observed shifts combine intrinsic training-data bias with deliberate persona steering. Both mechanisms are relevant to localized game design and are disclosed directly to players.
* **Human-in-the-Loop Auditing:** The deployed interface allows players to log agreement or disagreement with AI rarity tiers and flag disputed answers. Logs are stored exclusively in browser `localStorage` with JSON export for classroom analysis, with zero server-side tracking of user identities. Vercel Web Analytics records anonymized page views only.
* **Cartographic Limitations Inherited from Upstream Geometry:** The model only rates the 174 clickable entities in `countries-110m.json`, excluding microstates and three unmapped territories (Kosovo, Northern Cyprus, Somaliland). See `DATASHEET.md` for full dataset documentation.