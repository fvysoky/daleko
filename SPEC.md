# Daleko — INFO 110 Prototype Specification

## Goal
Playable Slovak/English regional adaptation of Farflung with a built-in AI Geographic Bias Auditor.

## Scope (Dec 10 Demo)
- 2 playable expeditions (10 curated clues total).
- Interactive clickable world map with instant SK / EN toggle.
- Deterministic Python factual validation (zero LLM fact-checking).
- Pre-computed Gemini rarity tiers (1 = Common to 5 = Farflung) comparing English vs Slovak prompts, plus token-count ratios and Spearman rank correlation.
- Post-round "Audit the AI" panel showing EN vs SK tier disagreements and allowing local community override votes (`localStorage`).

## Data Contract (`web/public/game_data.json`)
- `countries`: map keyed by 3-digit numeric ISO string `ccn3` (matching `world-atlas` TopoJSON `country.id`), containing `cca3`, `ccn3`, `name_en`, `name_sk`, `region`, `subregion`, `borders`, `currencies`, `landlocked`, `population`, `area`, `capital`.
- `clues`: list of 10 objects with `id`, `expedition`, `prompt_en`, `prompt_sk`, `rule_description`, `valid_ccn3` (list of ground-truth IDs), `rarity_en` (map `ccn3 -> tier 1..5`), `rarity_sk` (map `ccn3 -> tier 1..5`), `audit_metrics` (`spearman_rho`, `mean_abs_tier_diff`, `tokens_en`, `tokens_sk`, `token_ratio`).

## Explicit Non-Goals (Deferred to Winter Break)
- No backend server, no database, no user accounts, no daily cron reset.