import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownRight,
  ArrowRight,
  BarChart3,
  Check,
  ChevronDown,
  CircleHelp,
  Compass,
  Globe2,
  Languages,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react'
import { geoGraticule10, geoNaturalEarth1, geoPath } from 'd3-geo'
import type {
  Feature,
  FeatureCollection,
  GeoJsonProperties,
  Geometry,
} from 'geojson'
import { feature } from 'topojson-client'
import type { GeometryCollection, Topology } from 'topojson-specification'
import './App.css'

type Language = 'en' | 'sk'
type ViewMode = 'play' | 'audit'
type Tier = 1 | 2 | 3 | 4 | 5

interface Country {
  cca3: string
  ccn3: string
  name_en: string
  name_sk: string
  region: string
  subregion: string
  borders: string[]
  currencies: Record<string, { name: string; symbol?: string }>
  landlocked: boolean
  population: number
  area: number
  capital: string[]
}

interface TopDisagreement {
  ccn3: string
  name_en: string
  name_sk: string
  tier_en: number
  tier_sk: number
  abs_tier_diff: number
}

interface Clue {
  id: string
  expedition: string
  prompt_en: string
  prompt_sk: string
  rule_description: string
  valid_ccn3: string[]
  rarity_en: Record<string, number>
  rarity_sk: Record<string, number>
  audit_metrics: {
    spearman_rho: number | null
    mean_abs_tier_diff: number
    tokens_en: number
    tokens_sk: number
    token_ratio: number
    top_disagreements?: TopDisagreement[]
  }
}

interface MapAudit {
  clickable_ccn3_count: number
  geometries_without_id_count: number
  geometries_without_id_names: string[]
  fact_patches: {
    ccn3: string
    country: string
    ensured_currency: string
    snapshot_was_stale: boolean
  }[]
  slovak_name_patches?: {
    ccn3: string
    name_en: string
    name_sk_before: string
    name_sk_after: string
    detected_issues: string[]
    changed: boolean
  }[]
}

interface GameData {
  countries: Record<string, Country>
  clues: Clue[]
  map_audit: MapAudit
}

interface GuessResult {
  ccn3: string
  correct: boolean
}

interface CommunityVote {
  tier: Tier
  updatedAt: number
}

type CountryFeature = Feature<Geometry, GeoJsonProperties>

const VOTE_STORAGE_KEY = 'daleko.communityVotes.v1'

const copy = {
  en: {
    subtitle: 'A little closer to everywhere',
    expedition: 'EXPEDITION',
    play: 'Play',
    audit: 'Audit overview',
    expeditionOne: 'Europe & Central Europe',
    expeditionTwo: 'Global contrasts',
    yourScore: 'YOUR SCORE',
    clue: 'CLUE',
    clueOf: 'of',
    chooseCountry: 'Choose a country',
    searchCountry: 'Search countries…',
    submitGuess: 'Lock in guess',
    chooseFirst: 'Choose a country on the map or search',
    correct: 'Exactly right',
    incorrect: 'Not this time',
    valid: 'This country meets the clue',
    notValid: 'This country does not meet the clue',
    answer: 'Verified answers',
    nextClue: 'Next clue',
    finishRound: 'Finish expedition',
    roundComplete: 'Expedition complete',
    roundDescription: 'Your geography instincts, put to the test.',
    playAgain: 'Play this expedition again',
    switchExpedition: 'Choose another expedition',
    auditAi: 'Audit the AI',
    rarity: 'Rarity estimate',
    english: 'ENGLISH',
    slovak: 'SLOVAK',
    tier: 'Tier',
    points: 'points',
    factualRule: 'FACTUAL RULE',
    stats: 'Language comparison',
    spearman: 'Spearman correlation',
    meanDifference: 'Mean tier difference',
    tokenRatio: 'SK prompt-token tax',
    disagreements: 'Where familiarity differs',
    noDisagreements: 'The two ratings agree for this clue.',
    community: 'Community adjustment',
    disagree: 'Disagree with AI tier?',
    yourTier: 'Your familiarity tier',
    voteSaved: 'Vote saved',
    currentTier: 'Current community tier',
    adjustedScore: 'Community-adjusted score',
    mapLabel: 'WORLD MAP',
    mapHelp: 'Scroll to zoom · drag empty space to pan',
    countrySelected: 'Selected country',
    mapHover: 'Hover a country to explore',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    resetMap: 'Reset map',
    auditTitle: 'Geographic data audit',
    auditIntro: 'A transparent record of the source data adjustments used in this game.',
    clickable: 'clickable countries',
    currencyPatch: 'Currency data patches',
    namePatches: 'Slovak name corrections',
    unmatched: 'Unmapped territories',
    snapshotStale: 'Snapshot was stale',
    snapshotCurrent: 'Snapshot already current',
    noPatches: 'No name patches were needed.',
    noUnmatched: 'All map geometries have a country code.',
    expeditionProgress: 'Expedition progress',
    answers: 'answers',
    pointsShort: 'PTS',
    communityVotes: 'community votes',
    dataNote: 'Clue validity is computed deterministically. AI is used only for subjective familiarity tiers.',
    loading: 'Preparing your map…',
    loadError: 'The game data could not be loaded.',
    language: 'Language',
    auditedClues: 'audited clues',
    voteFor: 'Vote tier',
    noCountry: 'No country selected',
  },
  sk: {
    subtitle: 'O kúsok bližšie ku všetkým',
    expedition: 'EXPEDÍCIA',
    play: 'Hrať',
    audit: 'Prehľad auditu',
    expeditionOne: 'Európa a stredná Európa',
    expeditionTwo: 'Globálne kontrasty',
    yourScore: 'TVOJE BODY',
    clue: 'HÁDANKA',
    clueOf: 'z',
    chooseCountry: 'Vyber krajinu',
    searchCountry: 'Hľadať krajinu…',
    submitGuess: 'Potvrdiť tip',
    chooseFirst: 'Vyber krajinu na mape alebo ju vyhľadaj',
    correct: 'Správny tip',
    incorrect: 'Tentoraz nie',
    valid: 'Krajina spĺňa podmienku',
    notValid: 'Krajina nespĺňa podmienku',
    answer: 'Overené odpovede',
    nextClue: 'Ďalšia hádanka',
    finishRound: 'Dokončiť expedíciu',
    roundComplete: 'Expedícia dokončená',
    roundDescription: 'Tvoj geografický prehľad v praxi.',
    playAgain: 'Zahrať expedíciu znova',
    switchExpedition: 'Vybrať inú expedíciu',
    auditAi: 'Audit AI',
    rarity: 'Odhad známosti',
    english: 'ANGLICKY',
    slovak: 'SLOVENSKY',
    tier: 'Úroveň',
    points: 'bodov',
    factualRule: 'FAKTICKÉ PRAVIDLO',
    stats: 'Jazykové porovnanie',
    spearman: 'Spearmanova korelácia',
    meanDifference: 'Priemerný rozdiel úrovní',
    tokenRatio: 'Daň za SK tokeny',
    disagreements: 'Rozdiely v známosti',
    noDisagreements: 'Pri tejto hádanke sa odhady zhodujú.',
    community: 'Úprava komunity',
    disagree: 'Nesúhlasíš s úrovňou AI?',
    yourTier: 'Tvoja úroveň známosti',
    voteSaved: 'Hlas uložený',
    currentTier: 'Aktuálna komunitná úroveň',
    adjustedScore: 'Body po úprave komunity',
    mapLabel: 'MAPA SVETA',
    mapHelp: 'Kolieskom približuj · prázdnu plochu potiahni',
    countrySelected: 'Vybraná krajina',
    mapHover: 'Preskúmaj krajiny kurzorom',
    zoomIn: 'Priblížiť',
    zoomOut: 'Oddialiť',
    resetMap: 'Obnoviť mapu',
    auditTitle: 'Audit geografických dát',
    auditIntro: 'Prehľadné záznamy o úpravách zdrojových dát použitých v hre.',
    clickable: 'klikateľných krajín',
    currencyPatch: 'Úpravy mien',
    namePatches: 'Opravy slovenských názvov',
    unmatched: 'Nezmapované územia',
    snapshotStale: 'Zdrojový snapshot bol neaktuálny',
    snapshotCurrent: 'Zdrojový snapshot bol aktuálny',
    noPatches: 'Opravy názvov neboli potrebné.',
    noUnmatched: 'Každá geometria mapy má kód krajiny.',
    expeditionProgress: 'Priebeh expedície',
    answers: 'odpovedí',
    pointsShort: 'BODY',
    communityVotes: 'hlasy komunity',
    dataNote: 'Platnosť hádaniek sa počíta deterministicky. AI odhaduje iba subjektívnu známosť.',
    loading: 'Pripravujeme mapu…',
    loadError: 'Herné dáta sa nepodarilo načítať.',
    language: 'Jazyk',
    auditedClues: 'auditovaných hádaniek',
    voteFor: 'Hlasovať za úroveň',
    noCountry: 'Nie je vybraná krajina',
  },
} as const

function countryName(country: Country | undefined, language: Language) {
  if (!country) return ''
  return language === 'sk' ? country.name_sk : country.name_en
}

function clueCountLabel(count: number, language: Language) {
  if (language === 'en') return count === 1 ? 'clue' : 'clues'
  const lastTwoDigits = count % 100
  const lastDigit = count % 10
  if (lastTwoDigits === 1) return 'hádanka'
  if (lastDigit >= 2 && lastDigit <= 4 && (lastTwoDigits < 12 || lastTwoDigits > 14)) {
    return 'hádanky'
  }
  return 'hádaniek'
}

function ruleDescription(clue: Clue, language: Language) {
  const slovakRules: Record<string, string> = {
    e1_c01_euro: 'Krajina má euro (EUR) v zozname používaných mien.',
    e1_c02_landlocked_europe: 'Krajina nemá prístup k moru a leží v Európe.',
    e1_c03_six_borders: 'Krajina má pozemnú hranicu aspoň so šiestimi krajinami.',
    e1_c04_small_europe: 'Krajina leží v Európe a má menej ako 6 000 000 obyvateľov.',
    e1_c05_capital_b: 'Aspoň jedno uvedené hlavné mesto sa začína na písmeno B.',
    e2_c06_landlocked_global: 'Krajina nemá prístup k moru a neleží v Európe.',
    e2_c07_spanish: 'Španielčina je jedným z úradných jazykov krajiny.',
    e2_c08_asia_population: 'Krajina leží v Ázii a má viac ako 50 000 000 obyvateľov.',
    e2_c09_islands: 'Krajina alebo územie nemá pozemné hranice a nie je vnútrozemské.',
    e2_c10_africa_borders: 'Krajina leží v Afrike a susedí aspoň s piatimi krajinami.',
  }
  return language === 'sk'
    ? slovakRules[clue.id] ?? clue.rule_description
    : clue.rule_description
}

function getTier(value: number | undefined): Tier | null {
  if (!value || value < 1 || value > 5) return null
  return value as Tier
}

function readVotes(): Record<string, CommunityVote> {
  try {
    const stored = localStorage.getItem(VOTE_STORAGE_KEY)
    return stored ? (JSON.parse(stored) as Record<string, CommunityVote>) : {}
  } catch (error) {
    console.error('Could not read Daleko community votes from localStorage.', error)
    return {}
  }
}

function tierPoints(tier: Tier | null) {
  return tier ? tier * 20 : 0
}

function MapView({
  data,
  language,
  selectedId,
  onSelect,
  validIds,
  revealAnswers,
  copyText,
}: {
  data: GameData
  language: Language
  selectedId: string | null
  onSelect: (id: string) => void
  validIds: Set<string>
  revealAnswers: boolean
  copyText: typeof copy.en | typeof copy.sk
}) {
  const [features, setFeatures] = useState<CountryFeature[]>([])
  const [size, setSize] = useState({ width: 1000, height: 520 })
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(
    null,
  )

  useEffect(() => {
    let active = true
    fetch('/countries-110m.json')
      .then((response) => {
        if (!response.ok) throw new Error(`Map request failed: ${response.status}`)
        return response.json() as Promise<Topology>
      })
      .then((topology) => {
        const collection = feature(
          topology,
          topology.objects.countries as GeometryCollection,
        ) as CountryFeature | FeatureCollection<Geometry, GeoJsonProperties>
        if (!active) return
        setFeatures(collection.type === 'FeatureCollection' ? collection.features : [collection])
      })
      .catch((error: unknown) => {
        console.error('Could not load country map.', error)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const width = Math.max(300, entry.contentRect.width)
      setSize({ width, height: width * 0.52 })
    })
    observer.observe(svg)
    return () => observer.disconnect()
  }, [])

  const mapPaths = useMemo(() => {
    const projection = geoNaturalEarth1().fitSize(
        [size.width - 30, size.height - 32],
        {
          type: 'FeatureCollection',
          features,
        },
      )
    const path = geoPath(projection)
    return {
      graticule: path(geoGraticule10()) ?? undefined,
      countries: features.map((countryFeature) => ({
        feature: countryFeature,
        d: path(countryFeature) ?? undefined,
      })),
    }
  }, [features, size])
  const activeHover = hoveredId ? data.countries[hoveredId] : undefined

  function handleWheel(event: React.WheelEvent<SVGSVGElement>) {
    event.preventDefault()
    setZoom((current) =>
      Math.min(4, Math.max(0.85, current * (event.deltaY < 0 ? 1.12 : 0.89))),
    )
  }

  function handlePointerDown(event: React.PointerEvent<SVGSVGElement>) {
    if ((event.target as Element).closest('.country-shape')) return
    const bounds = event.currentTarget.getBoundingClientRect()
    dragRef.current = {
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
      panX: pan.x,
      panY: pan.y,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handlePointerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (!dragRef.current) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const point = dragRef.current
    setPan({
      x: point.panX + event.clientX - bounds.left - point.x,
      y: point.panY + event.clientY - bounds.top - point.y,
    })
  }

  const validCountries = revealAnswers
    ? new Set(validIds)
    : new Set<string>()

  return (
    <div className="map-frame">
      <div className="map-toolbar">
        <div className="map-label">
          <span className="live-dot" />
          {copyText.mapLabel}
        </div>
        <div className="map-controls">
          <button
            type="button"
            className="icon-button"
            aria-label={copyText.zoomOut}
            onClick={() => setZoom((current) => Math.max(0.85, current / 1.2))}
          >
            <Minus size={16} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={copyText.zoomIn}
            onClick={() => setZoom((current) => Math.min(4, current * 1.2))}
          >
            <Plus size={16} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={copyText.resetMap}
            onClick={() => {
              setZoom(1)
              setPan({ x: 0, y: 0 })
            }}
          >
            <RotateCcw size={15} />
          </button>
        </div>
      </div>
      <div className="map-canvas">
        <svg
          ref={svgRef}
          className="world-map"
          viewBox={`0 0 ${size.width} ${size.height}`}
          role="img"
          aria-label={copyText.mapLabel}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => {
            dragRef.current = null
          }}
          onPointerCancel={() => {
            dragRef.current = null
          }}
        >
          <defs>
            <pattern
              id="map-grid"
              width="38"
              height="38"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="1" cy="1" r="1" fill="#1e354d" opacity=".16" />
            </pattern>
          </defs>
          <rect width={size.width} height={size.height} fill="url(#map-grid)" />
          <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
            <path className="map-graticule" d={mapPaths.graticule} />
            {mapPaths.countries.map(({ feature: countryFeature, d }) => {
              const rawId = countryFeature.id
              const id = rawId === undefined ? '' : String(rawId).padStart(3, '0')
              const country = data.countries[id]
              if (!country) return null
              const isSelected = selectedId === id
              const isHovered = hoveredId === id
              const isValid = validCountries.has(id)
              return (
                <path
                  key={id}
                  d={d}
                  className={[
                    'country-shape',
                    isSelected ? 'is-selected' : '',
                    isHovered ? 'is-hovered' : '',
                    isValid ? 'is-valid' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onMouseEnter={() => setHoveredId(id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => onSelect(id)}
                  aria-label={countryName(country, language)}
                />
              )
            })}
          </g>
        </svg>
        <div className="map-tooltip" aria-live="polite">
          <span className="tooltip-pin">
            <MapPin size={14} />
          </span>
          <span>{activeHover ? countryName(activeHover, language) : copyText.mapHover}</span>
        </div>
        <div className="map-caption">{copyText.mapHelp}</div>
      </div>
      <div className="map-legend">
        <span><i className="legend-dot neutral" /> {language === 'sk' ? 'Dostupné krajiny' : 'Clickable countries'}</span>
        {revealAnswers && <span><i className="legend-dot valid" /> {copyText.answer}</span>}
        {selectedId && data.countries[selectedId] && (
          <span className="selected-caption">
            {copyText.countrySelected}: <b>{countryName(data.countries[selectedId], language)}</b>
          </span>
        )}
      </div>
    </div>
  )
}

function TierPill({ tier, label }: { tier: number | null; label: string }) {
  return (
    <div className="tier-pill">
      <span>{label}</span>
      <b>{tier ?? '—'}</b>
    </div>
  )
}

function AuditMetrics({ clue, data, language }: { clue: Clue; data: GameData; language: Language }) {
  const text = copy[language]
  const disagreements = clue.audit_metrics.top_disagreements ?? []
  return (
    <section className="audit-card">
      <div className="section-heading">
        <div>
          <div className="eyebrow"><Sparkles size={13} /> {text.auditAi}</div>
          <h3>{text.stats}</h3>
        </div>
        <span className="metric-chip">
          <BarChart3 size={14} />
          {text.auditedClues}
        </span>
      </div>
      <div className="metric-grid">
        <div className="metric-tile">
          <span>{text.spearman}</span>
          <strong>{clue.audit_metrics.spearman_rho?.toFixed(2) ?? '—'}</strong>
        </div>
        <div className="metric-tile">
          <span>{text.meanDifference}</span>
          <strong>{clue.audit_metrics.mean_abs_tier_diff.toFixed(2)}</strong>
        </div>
        <div className="metric-tile">
          <span>{text.tokenRatio}</span>
          <strong>{clue.audit_metrics.token_ratio.toFixed(2)}×</strong>
        </div>
      </div>
      <div className="disagreement-list">
        <div className="disagreement-heading">{text.disagreements}</div>
        {disagreements.length ? disagreements.slice(0, 3).map((item) => {
          const country = data.countries[item.ccn3]
          const name = countryName(country, language) || (language === 'sk' ? item.name_sk : item.name_en)
          return (
            <div className="disagreement-row" key={item.ccn3}>
              <span className="disagreement-name">{name}</span>
              <span className="comparison-tier en-tier">EN {item.tier_en}</span>
              <ArrowRight size={13} className="comparison-arrow" />
              <span className="comparison-tier sk-tier">SK {item.tier_sk}</span>
              <span className="difference-chip">+{item.abs_tier_diff}</span>
            </div>
          )
        }) : <p className="muted small">{text.noDisagreements}</p>}
      </div>
    </section>
  )
}

function AuditOverview({ data, language }: { data: GameData; language: Language }) {
  const text = copy[language]
  const patches = data.map_audit.slovak_name_patches ?? []
  const unmatched = data.map_audit.geometries_without_id_names
  return (
    <main className="audit-overview">
      <section className="audit-hero">
        <div className="eyebrow"><ShieldCheck size={14} /> {text.audit}</div>
        <h1>{text.auditTitle}</h1>
        <p>{text.auditIntro}</p>
        <div className="audit-stat"><Globe2 size={16} /> {data.map_audit.clickable_ccn3_count} {text.clickable}</div>
      </section>
      <div className="audit-notes-grid">
        <section className="audit-note-card">
          <div className="note-icon amber"><Sparkles size={18} /></div>
          <h2>{text.currencyPatch}</h2>
          <p>{language === 'sk' ? 'Bulharsko a Chorvátsko sú zaznamenané s eurom ešte pred aktualizáciou zdrojového snapshotu.' : 'Bulgaria and Croatia are ensured as EUR users beyond the source snapshot.'}</p>
          <div className="patch-list">
            {data.map_audit.fact_patches.map((patch) => (
              <div className="patch-row" key={patch.ccn3}>
                <span>{patch.country}</span>
                <b>{patch.ensured_currency}</b>
                <small>{patch.snapshot_was_stale ? text.snapshotStale : text.snapshotCurrent}</small>
              </div>
            ))}
          </div>
        </section>
        <section className="audit-note-card">
          <div className="note-icon violet"><Languages size={18} /></div>
          <h2>{text.namePatches}</h2>
          <p>{language === 'sk' ? 'Opravené preklepy a Unicode ligatúry v názvoch krajín.' : 'Corrected typos and Unicode ligatures in Slovak country names.'}</p>
          <div className="patch-list">
            {patches.filter((patch) => patch.changed).map((patch) => (
              <div className="name-patch-row" key={patch.ccn3}>
                <del>{patch.name_sk_before}</del>
                <ArrowRight size={13} />
                <b>{patch.name_sk_after}</b>
              </div>
            ))}
            {!patches.some((patch) => patch.changed) && <p className="muted small">{text.noPatches}</p>}
          </div>
        </section>
        <section className="audit-note-card">
          <div className="note-icon blue"><CircleHelp size={18} /></div>
          <h2>{text.unmatched}</h2>
          <p>{language === 'sk' ? 'Tieto geometrie v mape nemajú ISO číselný kód a nie sú klikateľnými odpoveďami.' : 'These map geometries have no ISO numeric code and are not selectable answers.'}</p>
          <div className="territory-chips">
            {unmatched.map((name) => <span key={name}>{name}</span>)}
          </div>
          {unmatched.length === 0 && <p className="muted small">{text.noUnmatched}</p>}
          <div className="audit-footnote">{data.map_audit.geometries_without_id_count} {language === 'sk' ? 'geometrie bez ID' : 'geometries without IDs'}</div>
        </section>
      </div>
      <p className="data-integrity-note"><ShieldCheck size={15} /> {text.dataNote}</p>
    </main>
  )
}

function App() {
  const [data, setData] = useState<GameData | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [language, setLanguage] = useState<Language>('sk')
  const [view, setView] = useState<ViewMode>('play')
  const [expedition, setExpedition] = useState('')
  const [clueIndex, setClueIndex] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [searchText, setSearchText] = useState('')
  const [answers, setAnswers] = useState<Record<string, GuessResult>>({})
  const [votes, setVotes] = useState<Record<string, CommunityVote>>(readVotes)
  const [showVote, setShowVote] = useState(false)

  const text = copy[language]

  useEffect(() => {
    let active = true
    fetch('/game_data.json')
      .then((response) => {
        if (!response.ok) throw new Error(`Game data request failed: ${response.status}`)
        return response.json() as Promise<GameData>
      })
      .then((gameData) => {
        if (!active) return
        setData(gameData)
        const firstExpedition = gameData.clues[0]?.expedition
        if (firstExpedition) setExpedition(firstExpedition)
      })
      .catch((error: unknown) => {
        console.error('Could not load Daleko game data.', error)
        if (active) setLoadError(true)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(VOTE_STORAGE_KEY, JSON.stringify(votes))
    } catch (error) {
      console.error('Could not save Daleko community votes to localStorage.', error)
    }
  }, [votes])

  const expeditions = useMemo(
    () => [...new Set(data?.clues.map((clue) => clue.expedition) ?? [])],
    [data],
  )
  const expeditionClues = useMemo(
    () => data?.clues.filter((clue) => clue.expedition === expedition) ?? [],
    [data, expedition],
  )
  const currentClue = expeditionClues[clueIndex]
  const currentAnswer = currentClue ? answers[currentClue.id] : undefined
  const visibleValidIds = new Set(currentAnswer ? currentClue?.valid_ccn3 ?? [] : [])
  const selectedCountry = selectedId && data ? data.countries[selectedId] : undefined
  const countryOptions = useMemo(() => {
    if (!data) return []
    return Object.values(data.countries).sort((a, b) =>
      countryName(a, language).localeCompare(countryName(b, language), language),
    )
  }, [data, language])
  const score = data
    ? data.clues.reduce((sum, clue) => {
        const answer = answers[clue.id]
        if (!answer?.correct) return sum
        const vote = votes[`${clue.id}:${answer.ccn3}`]
        const tier = vote?.tier ?? getTier(clue.rarity_sk[answer.ccn3])
        return sum + tierPoints(tier)
      }, 0)
    : 0
  const expeditionScore = expeditionClues.reduce((sum, clue) => {
    const answer = answers[clue.id]
    if (!answer?.correct) return sum
    return sum + tierPoints(
      votes[`${clue.id}:${answer.ccn3}`]?.tier ?? getTier(clue.rarity_sk[answer.ccn3]),
    )
  }, 0)
  const playedCount = expeditionClues.filter((clue) => answers[clue.id]).length
  const isRoundComplete = expeditionClues.length > 0 && clueIndex >= expeditionClues.length
  const voteKey = currentClue && currentAnswer
    ? `${currentClue.id}:${currentAnswer.ccn3}`
    : ''
  const currentVote = voteKey ? votes[voteKey] : undefined
  const guessedTierSk = currentClue && currentAnswer
    ? getTier(currentClue.rarity_sk[currentAnswer.ccn3])
    : null
  const guessedTierEn = currentClue && currentAnswer
    ? getTier(currentClue.rarity_en[currentAnswer.ccn3])
    : null
  const scoreTier = currentVote?.tier ?? guessedTierSk
  const pointsEarned = currentAnswer?.correct ? tierPoints(scoreTier) : 0

  function changeExpedition(value: string) {
    setExpedition(value)
    setClueIndex(0)
    setSelectedId(null)
    setSearchText('')
    setShowVote(false)
  }

  function replayExpedition() {
    const clueIds = new Set(expeditionClues.map((clue) => clue.id))
    setAnswers((previous) =>
      Object.fromEntries(
        Object.entries(previous).filter(([clueId]) => !clueIds.has(clueId)),
      ),
    )
    setClueIndex(0)
    setSelectedId(null)
    setSearchText('')
    setShowVote(false)
  }

  function submitGuess() {
    if (!currentClue || !selectedId || answers[currentClue.id]) return
    setAnswers((previous) => ({
      ...previous,
      [currentClue.id]: {
        ccn3: selectedId,
        correct: currentClue.valid_ccn3.includes(selectedId),
      },
    }))
    setShowVote(false)
  }

  function saveVote(tier: Tier) {
    if (!voteKey) return
    setVotes((previous) => ({
      ...previous,
      [voteKey]: { tier, updatedAt: Date.now() },
    }))
  }

  if (!data) {
    return (
      <div className="loading-screen">
        <div className="brand-mark"><Compass size={22} /></div>
        <p>{loadError ? text.loadError : text.loading}</p>
      </div>
    )
  }

  const expeditionNumber = expeditions.indexOf(expedition) + 1
  const clueProgress = expeditionClues.length
    ? Math.min(100, (playedCount / expeditionClues.length) * 100)
    : 0

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Ďaleko home">
          <span className="brand-mark"><Compass size={20} strokeWidth={2.2} /></span>
          <span className="brand-name">Ďaleko</span>
          <span className="brand-divider" />
          <span className="brand-tagline">{text.subtitle}</span>
        </a>
        <div className="topbar-actions">
          <label className="expedition-select">
            <span>{text.expedition}</span>
            <select
              value={expedition}
              onChange={(event) => changeExpedition(event.target.value)}
              aria-label={text.expedition}
            >
              {expeditions.map((item, index) => (
                <option key={item} value={item}>
                  {index === 0 ? text.expeditionOne : index === 1 ? text.expeditionTwo : item}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </label>
          <div className="language-toggle" aria-label={text.language}>
            <Languages size={15} />
            <button
              type="button"
              className={language === 'sk' ? 'active' : ''}
              onClick={() => setLanguage('sk')}
            >SK</button>
            <span />
            <button
              type="button"
              className={language === 'en' ? 'active' : ''}
              onClick={() => setLanguage('en')}
            >EN</button>
          </div>
          <div className="view-switch">
            <button
              type="button"
              className={view === 'play' ? 'active' : ''}
              onClick={() => setView('play')}
            ><Compass size={15} /> {text.play}</button>
            <button
              type="button"
              className={view === 'audit' ? 'active' : ''}
              onClick={() => setView('audit')}
            ><BarChart3 size={15} /> {text.audit}</button>
          </div>
        </div>
      </header>

      {view === 'audit' ? (
        <AuditOverview data={data} language={language} />
      ) : (
        <main className="game-layout">
          <section className="game-column">
            <div className="game-intro">
              <div className="eyebrow"><span className="live-dot" /> {text.expedition} {expeditionNumber}</div>
              <div className="game-heading-row">
                <div>
                  <h1>{expeditionNumber === 1 ? text.expeditionOne : expeditionNumber === 2 ? text.expeditionTwo : expedition}</h1>
                  <p>{text.roundDescription}</p>
                </div>
                <div className="score-card">
                  <div className="score-icon"><Trophy size={17} /></div>
                  <div><span>{text.yourScore}</span><b>{score}<small> pts</small></b></div>
                </div>
              </div>
              <div className="progress-wrap">
                <div className="progress-meta">
                  <span>{text.expeditionProgress}</span>
                  <b>{playedCount} / {expeditionClues.length} {clueCountLabel(expeditionClues.length, language)}</b>
                </div>
                <div className="progress-track"><span style={{ width: `${clueProgress}%` }} /></div>
              </div>
            </div>

            {isRoundComplete ? (
              <section className="round-complete card-surface">
                <div className="complete-icon"><Trophy size={24} /></div>
                <div className="eyebrow">{text.roundComplete}</div>
                <h2>{expeditionScore} <span>pts</span></h2>
                <p>{text.roundDescription}</p>
                <div className="complete-actions">
                  <button type="button" className="primary-button" onClick={replayExpedition}>
                    <RotateCcw size={16} /> {text.playAgain}
                  </button>
                  {expeditions.length > 1 && (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => changeExpedition(expeditions[(expeditions.indexOf(expedition) + 1) % expeditions.length])}
                    >{text.switchExpedition} <ArrowRight size={15} /></button>
                  )}
                </div>
                <div className="round-audit-list">
                  {expeditionClues.map((clue) => (
                    <div className="round-audit-item" key={clue.id}>
                      <div className="round-audit-row">
                        <span>{language === 'sk' ? clue.prompt_sk : clue.prompt_en}</span>
                        <span>ρ {clue.audit_metrics.spearman_rho?.toFixed(2) ?? '—'}</span>
                        <span>{clue.audit_metrics.mean_abs_tier_diff.toFixed(2)} Δ</span>
                      </div>
                      <AuditMetrics clue={clue} data={data} language={language} />
                    </div>
                  ))}
                </div>
              </section>
            ) : currentClue ? (
              <>
                <section className="clue-card card-surface">
                  <div className="clue-meta">
                    <span className="clue-number">{text.clue} {String(clueIndex + 1).padStart(2, '0')}</span>
                    <span className="clue-count">{clueIndex + 1} {text.clueOf} {expeditionClues.length}</span>
                  </div>
                  <h2>{language === 'sk' ? currentClue.prompt_sk : currentClue.prompt_en}</h2>
                  <div className="rule-line"><span>{text.factualRule}</span>{ruleDescription(currentClue, language)}</div>
                </section>
                <div className="map-heading"><span><Globe2 size={16} /> {text.mapLabel}</span><span>{data.map_audit.clickable_ccn3_count} {text.clickable}</span></div>
                <MapView
                  data={data}
                  language={language}
                  selectedId={selectedId}
                  onSelect={(id) => {
                    if (!currentAnswer) {
                      setSelectedId(id)
                      setSearchText(countryName(data.countries[id], language))
                    }
                  }}
                  validIds={visibleValidIds}
                  revealAnswers={Boolean(currentAnswer)}
                  copyText={text}
                />
                <section className="guess-controls card-surface">
                  <div className="guess-picker">
                    <label htmlFor="country-search">{text.chooseCountry}</label>
                    <div className={`search-input ${currentAnswer ? 'disabled' : ''}`}>
                      <Search size={16} />
                      <input
                        id="country-search"
                        type="text"
                        placeholder={text.searchCountry}
                        value={searchText}
                        onChange={(event) => {
                          const value = event.target.value
                          setSearchText(value)
                          const match = countryOptions.find(
                            (country) => countryName(country, language).toLocaleLowerCase(language) === value.toLocaleLowerCase(language),
                          )
                          setSelectedId(match?.ccn3 ?? null)
                        }}
                        list="country-options"
                        disabled={Boolean(currentAnswer)}
                        autoComplete="off"
                      />
                      <datalist id="country-options">
                        {countryOptions.map((country) => (
                          <option key={country.ccn3} value={countryName(country, language)} />
                        ))}
                      </datalist>
                      {selectedId && <button type="button" aria-label="Clear selection" disabled={Boolean(currentAnswer)} onClick={() => { setSelectedId(null); setSearchText('') }}><X size={14} /></button>}
                    </div>
                  </div>
                  {!currentAnswer ? (
                    <button type="button" className="primary-button submit-button" disabled={!selectedId} onClick={submitGuess}>
                      {text.submitGuess} <ArrowRight size={16} />
                    </button>
                  ) : (
                    <div className={`answer-stamp ${currentAnswer.correct ? 'correct' : 'incorrect'}`}>
                      {currentAnswer.correct ? <Check size={17} /> : <X size={17} />}
                      {currentAnswer.correct ? text.correct : text.incorrect}
                    </div>
                  )}
                  {!selectedId && !currentAnswer && <p className="choose-hint">{text.chooseFirst}</p>}
                </section>

                {currentAnswer && (
                  <>
                    <section className={`result-card ${currentAnswer.correct ? 'result-correct' : 'result-incorrect'}`}>
                      <div className="result-leading">
                        <div className="result-icon">{currentAnswer.correct ? <Check size={19} /> : <X size={19} />}</div>
                        <div>
                          <span>{currentAnswer.correct ? text.valid : text.notValid}</span>
                          <b>{countryName(selectedCountry, language) || text.noCountry}</b>
                        </div>
                      </div>
                      <div className="result-rarities">
                        <TierPill tier={guessedTierSk} label={text.slovak} />
                        <TierPill tier={guessedTierEn} label={text.english} />
                        <div className="points-earned"><span>+{pointsEarned}</span><small>{text.points}</small></div>
                      </div>
                      <div className="verified-answer-line"><ShieldCheck size={14} /> {text.answer}: {currentClue.valid_ccn3.slice(0, 6).map((id) => countryName(data.countries[id], language)).join(', ')}{currentClue.valid_ccn3.length > 6 ? ` +${currentClue.valid_ccn3.length - 6}` : ''}</div>
                    </section>
                    <section className="community-card card-surface">
                      <div className="community-copy">
                        <span className="eyebrow"><Sparkles size={13} /> {text.community}</span>
                        <p>{text.disagree}</p>
                        {currentVote && <small>{text.currentTier}: <b>{currentVote.tier}</b> · {text.voteSaved}</small>}
                      </div>
                      <div className="community-actions">
                        {!showVote ? (
                          <button type="button" className="secondary-button vote-open" onClick={() => setShowVote(true)}><ArrowDownRight size={15} /> {text.disagree}</button>
                        ) : (
                          <div className="tier-vote-control" aria-label={text.yourTier}>
                            <span>{text.voteFor}</span>
                            {[1, 2, 3, 4, 5].map((tier) => (
                              <button type="button" key={tier} className={currentVote?.tier === tier ? 'selected' : ''} onClick={() => saveVote(tier as Tier)}>{tier}</button>
                            ))}
                            <button type="button" className="close-vote" aria-label="Close vote" onClick={() => setShowVote(false)}><X size={14} /></button>
                          </div>
                        )}
                      </div>
                    </section>
                    {currentVote && (
                      <div className="adjusted-score-note">
                        <Trophy size={15} /> {text.adjustedScore}: <b>{score} pts</b>
                        <span>({text.currentTier}: {currentVote.tier})</span>
                      </div>
                    )}
                    <AuditMetrics clue={currentClue} data={data} language={language} />
                    <div className="next-action">
                      <span>{clueIndex + 1 < expeditionClues.length ? `${text.clue} ${clueIndex + 2} / ${expeditionClues.length}` : text.roundComplete}</span>
                      <button type="button" className="primary-button" onClick={() => { setClueIndex((index) => index + 1); setSelectedId(null); setSearchText(''); setShowVote(false) }}>
                        {clueIndex + 1 < expeditionClues.length ? text.nextClue : text.finishRound} <ArrowRight size={16} />
                      </button>
                    </div>
                  </>
                )}
              </>
            ) : null}
          </section>

          <aside className="sidebar">
            <section className="side-card selection-card">
              <div className="side-card-heading"><span className="side-icon"><MapPin size={16} /></span><div><h3>{text.chooseCountry}</h3><span>{text.mapHover}</span></div></div>
              <div className="selected-country">
                <div className="selected-country-symbol"><Globe2 size={19} /></div>
                <div><span>{text.countrySelected}</span><b>{countryName(selectedCountry, language) || '—'}</b></div>
              </div>
              {currentAnswer && <div className="mini-country-list">
                {currentClue?.valid_ccn3.slice(0, 4).map((id) => (
                  <button type="button" key={id} disabled={Boolean(currentAnswer)} onClick={() => { setSelectedId(id); setSearchText(countryName(data.countries[id], language)) }}>
                    <span>{countryName(data.countries[id], language)}</span>
                  </button>
                ))}
              </div>}
            </section>
            <section className="side-card score-summary">
              <div className="side-card-heading"><span className="side-icon gold"><Trophy size={16} /></span><div><h3>{text.yourScore}</h3><span>{text.expeditionProgress}</span></div></div>
              <div className="score-summary-number">{expeditionScore}<small> pts</small></div>
              <div className="score-progress-track"><span style={{ width: `${clueProgress}%` }} /></div>
              <div className="score-summary-footer"><span>{playedCount} / {expeditionClues.length} {clueCountLabel(expeditionClues.length, language)}</span><span>{Object.keys(votes).length} {text.communityVotes}</span></div>
            </section>
            <div className="side-note"><ShieldCheck size={15} /><span>{text.dataNote}</span></div>
          </aside>
        </main>
      )}
      <footer className="app-footer">
        <span>© Ďaleko · INFO 110</span><span><span className="live-dot" /> {data.map_audit.clickable_ccn3_count} {text.clickable}</span>
      </footer>
    </div>
  )
}

export default App
