# Copilot Workspace Rules for Daleko (INFO 110 Prototype)

## Architecture
- Strict separation between `pipeline/` (Python) and `web/` (Vite + React + TypeScript + Tailwind CSS).
- NO backend server, NO database, NO user authentication.
- `web/` reads strictly from static `web/public/game_data.json`.
- Player history and community override votes persist in browser `localStorage` only.

## Geographic & AI Integrity Rules
- Country validity for every clue is computed deterministically in Python from REST Countries data. Never ask an LLM whether a country meets factual criteria.
- Every country record must include `cca3` (ISO-3), `ccn3` (ISO numeric string, zero-padded to 3 digits), `name_en`, and `name_sk`.
- LLMs are used ONLY in `pipeline/03_audit_llm_rarity.py` to estimate subjective rarity tiers (1 to 5) in English vs Slovak/Czech and log token counts.

## Frontend Rules
- Modern, clean trivia-game aesthetic (dark slate or crisp minimal theme, snappy hover states, mobile responsive).
- Use `@vnedyalk0v/react19-simple-maps` (or `d3-geo` + `topojson-client`) for the interactive world map. Do not install legacy `react-simple-maps`.
- Include a top-bar language toggle (`SK` / `EN`) that switches all UI labels, clue text, and country names instantly.