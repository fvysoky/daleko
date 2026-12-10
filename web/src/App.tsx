import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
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

type AiRarityFeedback = 'agree' | 'disagree'
type FeedbackReason =
  | 'translation_mismatch'
  | 'outdated_disputed_data'
  | 'ambiguous_clue'

interface AuditFeedbackEntry {
  clueId: string
  ccn3: string
  clueTitleEn: string
  clueTitleSk: string
  countryNameEn: string
  countryNameSk: string
  aiRarity?: AiRarityFeedback
  suggestedTier?: Tier
  clueFlag?: {
    reasons: FeedbackReason[]
    note: string
  }
  updatedAt: number
}

type CountryFeature = Feature<Geometry, GeoJsonProperties>
type MapTransform = { scale: number; x: number; y: number }
type MapPoint = { x: number; y: number }

interface ActiveMapPointer {
  clientX: number
  clientY: number
  startClientX: number
  startClientY: number
  startMapX: number
  startMapY: number
  startTransform: MapTransform
  countryId: string | null
  dragging: boolean
}

interface PinchGesture {
  startDistance: number
  startMidpoint: MapPoint
  startTransform: MapTransform
}

const TIER_DETAILS: Record<Tier, { name_en: string; name_sk: string; color: string }> = {
  1: { name_en: 'Tourist', name_sk: 'Turista', color: '#E2D4AE' },
  2: { name_en: 'Wayfarer', name_sk: 'Pútnik', color: '#9AB396' },
  3: { name_en: 'Explorer', name_sk: 'Prieskumník', color: '#D4A24C' },
  4: { name_en: 'Cartographer', name_sk: 'Kartograf', color: '#C8643C' },
  5: { name_en: 'Navigator', name_sk: 'Moreplavec', color: '#8F2424' },
}

const FEEDBACK_STORAGE_KEY = 'daleko.communityAuditFeedback.v1'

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
    community: 'Community audit feedback',
    disagree: 'Disagree',
    yourTier: 'Suggested AI tier',
    voteSaved: 'Feedback saved',
    currentTier: 'Suggested tier',
    adjustedScore: 'AI-estimated score',
    mapLabel: 'WORLD MAP',
    mapHelp: 'Scroll to zoom · drag map to pan',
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
    communityVotes: 'feedback entries',
    dataNote: 'Clue validity is computed deterministically. AI is used only for subjective familiarity tiers.',
    loading: 'Preparing your map…',
    loadError: 'The game data could not be loaded.',
    language: 'Language',
    auditedClues: 'audited clues',
    voteFor: 'Vote tier',
    noCountry: 'No country selected',
    rank: 'Traveler rank',
    route: 'EXPEDITION ROUTE',
    averageMetrics: 'Average metrics across all clues',
    clueTitle: 'Clue',
    rho: 'Spearman ρ (EN/SK)',
    meanTierDiff: 'Mean tier diff',
    tokenTax: 'SK token tax',
    topDisagreement: 'Top EN vs. SK disagreement',
    aiRarityFeedback: 'AI Rarity Feedback',
    agree: 'Agree',
    suggestedTier: 'Suggested tier',
    flagClueOrAnswer: 'Flag clue or factual answer',
    translationMismatch: 'Translation mismatch',
    outdatedDisputedData: 'Outdated or disputed data',
    ambiguousClue: 'Ambiguous clue',
    optionalNote: 'Optional short note',
    notePlaceholder: 'Add context (max 240 characters)',
    saveFeedback: 'Save clue feedback',
    savedFeedback: 'Saved',
    noFeedbackEntries: 'No community audit feedback has been saved on this device.',
    downloadJson: 'Download JSON',
    clearLocalLog: 'Clear local log',
    aiEstimatedPoints: 'AI-est. pts',
    loggedAt: 'Updated',
    communityFeedbackLog: 'Community Audit Feedback',
    aiAgreeLabel: 'Agreed with AI rarity',
    aiDisagreeLabel: 'Disagreed with AI rarity',
    factualFlagLabel: 'Clue / answer flag',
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
    community: 'Spätná väzba komunity',
    disagree: 'Nesúhlasím',
    yourTier: 'Tvoja úroveň známosti',
    voteSaved: 'Hlas uložený',
    currentTier: 'Navrhovaná úroveň',
    adjustedScore: 'Body podľa AI odhadu',
    mapLabel: 'MAPA SVETA',
    mapHelp: 'Kolieskom približuj · potiahni mapu',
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
    communityVotes: 'záznamov spätnej väzby',
    dataNote: 'Platnosť hádaniek sa počíta deterministicky. AI odhaduje iba subjektívnu známosť.',
    loading: 'Pripravujeme mapu…',
    loadError: 'Herné dáta sa nepodarilo načítať.',
    language: 'Jazyk',
    auditedClues: 'auditovaných hádaniek',
    voteFor: 'Hlasovať za úroveň',
    noCountry: 'Nie je vybraná krajina',
    rank: 'Pútnická hodnosť',
    route: 'TRASA EXPEDÍCIE',
    averageMetrics: 'Priemerné metriky všetkých hádaniek',
    clueTitle: 'Hádanka',
    rho: 'Spearmanovo ρ (EN/SK)',
    meanTierDiff: 'Priemerný rozdiel úrovní',
    tokenTax: 'Daň za SK tokeny',
    topDisagreement: 'Najväčší rozdiel EN vs. SK',
    aiRarityFeedback: 'Spätná väzba k AI známosti',
    agree: 'Súhlasím',
    suggestedTier: 'Navrhovaná úroveň',
    flagClueOrAnswer: 'Označiť hádanku alebo faktickú odpoveď',
    translationMismatch: 'Nesúlad v preklade',
    outdatedDisputedData: 'Neaktuálne alebo sporné údaje',
    ambiguousClue: 'Nejednoznačná hádanka',
    optionalNote: 'Voliteľná krátka poznámka',
    notePlaceholder: 'Doplň kontext (max. 240 znakov)',
    saveFeedback: 'Uložiť spätnú väzbu',
    savedFeedback: 'Uložené',
    noFeedbackEntries: 'V tomto zariadení zatiaľ nie je uložená žiadna spätná väzba.',
    downloadJson: 'Stiahnuť JSON',
    clearLocalLog: 'Vymazať miestny záznam',
    aiEstimatedPoints: 'AI odhad bodov',
    loggedAt: 'Aktualizované',
    communityFeedbackLog: 'Spätná väzba auditu komunity',
    aiAgreeLabel: 'Súhlas s AI známosťou',
    aiDisagreeLabel: 'Nesúhlas s AI známosťou',
    factualFlagLabel: 'Označenie hádanky / odpovede',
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
    e2_c06_uw_exchange: 'Krajina je na oficiálnom zozname celouniverzitných výmenných dohôd UW Study Abroad (bez fakultných dohôd; Hongkong a Singapur chýbajú na mape 110m).',    
    e2_c07_spanish: 'Španielčina je jedným z úradných jazykov krajiny.',
    e2_c08_hyperscale_cloud: 'V krajine funguje aspoň jedna aktívna cloudová oblasť AWS, Microsoft Azure alebo Google Cloud k decembru 2026 (Bahrajn, Hongkong a Singapur chýbajú na mape 110m).',    
    e2_c09_islands: 'Krajina alebo územie nemá pozemné hranice a nie je vnútrozemské.',
    e2_c10_one_star_flag: 'Štátna vlajka členského štátu OSN má presne jednu samostatnú hviezdu (bez sĺnk a drobných hviezd v erboch; Marshallove ostrovy a Nauru chýbajú na mape 110m).',  }
  return language === 'sk'
    ? slovakRules[clue.id] ?? clue.rule_description
    : clue.rule_description
}

function feedbackReasonLabel(reason: FeedbackReason, language: Language) {
  const labels = copy[language]
  if (reason === 'translation_mismatch') return labels.translationMismatch
  if (reason === 'outdated_disputed_data') return labels.outdatedDisputedData
  return labels.ambiguousClue
}

function getTier(value: number | undefined): Tier | null {
  if (!value || value < 1 || value > 5) return null
  return value as Tier
}

function readFeedbackLog(): AuditFeedbackEntry[] {
  try {
    const stored = localStorage.getItem(FEEDBACK_STORAGE_KEY)
    return stored ? (JSON.parse(stored) as AuditFeedbackEntry[]) : []
  } catch (error) {
    console.error('Could not read Daleko audit feedback from localStorage.', error)
    return []
  }
}

function tierPoints(tier: Tier | null) {
  return tier ? tier * 20 : 0
}

function clampMapTransform(
  transform: MapTransform,
  bounds: [[number, number], [number, number]],
  size: { width: number; height: number },
): MapTransform {
  const scale = Math.min(12, Math.max(1, transform.scale))
  const clampAxis = (offset: number, min: number, max: number, frame: number) => {
    const scaledMin = min * scale
    const scaledMax = max * scale
    const contentSize = scaledMax - scaledMin
    const lower = contentSize > frame ? frame - scaledMax : -scaledMin
    const upper = contentSize > frame ? -scaledMin : frame - scaledMax
    return Math.min(upper, Math.max(lower, offset))
  }
  return {
    ...transform,
    scale,
    x: clampAxis(transform.x, bounds[0][0], bounds[1][0], size.width),
    y: clampAxis(transform.y, bounds[0][1], bounds[1][1], size.height),
  }
}

function ScoreCounter({ value }: { value: number }) {
  const [displayed, setDisplayed] = useState(value)
  const displayedRef = useRef(value)

  useEffect(() => {
    const startValue = displayedRef.current
    let startTime: number | null = null
    let frame = 0
    const animate = (time: number) => {
      startTime ??= time
      const progress = Math.min(1, (time - startTime) / 420)
      const eased = 1 - (1 - progress) ** 3
      const next = Math.round(startValue + (value - startValue) * eased)
      displayedRef.current = next
      setDisplayed(next)
      if (progress < 1) frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [value])

  return <>{displayed}</>
}

interface MapPolygonsProps {
  countries: { feature: CountryFeature; d: string | undefined }[]
  countryData: Record<string, Country>
  graticule: string | undefined
  language: Language
  selectedId: string | null
  validIds: Set<string>
  revealAnswers: boolean
  guessCorrect?: boolean
  rarity: Record<string, number>
  onHover: (id: string | null) => void
  groupRef: React.RefObject<SVGGElement | null>
}

const MapPolygons = memo(function MapPolygons({
  countries,
  countryData,
  graticule,
  language,
  selectedId,
  validIds,
  revealAnswers,
  guessCorrect,
  rarity,
  onHover,
  groupRef,
}: MapPolygonsProps) {
  return (
    <g ref={groupRef} className="map-content-group">
      <path className="map-graticule" d={graticule} />
      {countries.map(({ feature: countryFeature, d }) => {
        const rawId = countryFeature.id
        const id = rawId === undefined ? '' : String(rawId).padStart(3, '0')
        const country = countryData[id]
        if (!country) return null
        const isSelected = selectedId === id
        const isValid = revealAnswers && validIds.has(id)
        const isWrongGuess = revealAnswers && isSelected && !guessCorrect
        const tier = isValid ? getTier(rarity[id]) : null
        return (
          <path
            key={id}
            d={d}
            className={[
              'country-shape',
              isSelected ? 'is-selected' : '',
              isValid ? 'is-valid' : '',
              isWrongGuess ? 'is-wrong-guess' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            data-country-id={id}
            style={tier ? { fill: TIER_DETAILS[tier].color } : undefined}
            vectorEffect="non-scaling-stroke"
            onMouseEnter={() => onHover(id)}
            onMouseLeave={() => onHover(null)}
            aria-label={countryName(country, language)}
          />
        )
      })}
    </g>
  )
})

function MapView({
  data,
  language,
  selectedId,
  onSelect,
  validIds,
  revealAnswers,
  guessCorrect,
  rarity,
  copyText,
}: {
  data: GameData
  language: Language
  selectedId: string | null
  onSelect: (id: string) => void
  validIds: Set<string>
  revealAnswers: boolean
  guessCorrect?: boolean
  rarity: Record<string, number>
  copyText: typeof copy.en | typeof copy.sk
}) {
  const [features, setFeatures] = useState<CountryFeature[]>([])
  const [size, setSize] = useState({ width: 1000, height: 520 })
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const groupRef = useRef<SVGGElement>(null)
  const transformRef = useRef<MapTransform>({ scale: 1, x: 0, y: 0 })
  const pendingTransformRef = useRef<MapTransform | null>(null)
  const transformFrameRef = useRef<number | null>(null)
  const activePointersRef = useRef(new Map<number, ActiveMapPointer>())
  const pinchRef = useRef<PinchGesture | null>(null)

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
    const updateSize = (measuredWidth: number) => {
      const width = Math.max(1, measuredWidth)
      const mobileHeight = Math.max(260, Math.min(440, window.innerHeight * 0.52))
      const height = window.innerWidth <= 640
        ? Math.max(width * 0.52, mobileHeight)
        : width * 0.52
      setSize((current) => (
        current.width === width && current.height === height
          ? current
          : { width, height }
      ))
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry) updateSize(entry.contentRect.width)
    })
    const handleResize = () => updateSize(svg.getBoundingClientRect().width)
    observer.observe(svg)
    window.addEventListener('resize', handleResize)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', handleResize)
    }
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
    const collection: FeatureCollection<Geometry, GeoJsonProperties> = {
      type: 'FeatureCollection',
      features,
    }
    const bounds: [[number, number], [number, number]] = features.length
      ? path.bounds(collection)
      : [[15, 16], [size.width - 15, size.height - 16]]
    return {
      graticule: path(geoGraticule10()) ?? undefined,
      bounds,
      countries: features.map((countryFeature) => ({
        feature: countryFeature,
        d: path(countryFeature) ?? undefined,
      })),
    }
  }, [features, size])
  const queueTransform = useCallback((next: MapTransform) => {
    const clamped = clampMapTransform(next, mapPaths.bounds, size)
    transformRef.current = clamped
    pendingTransformRef.current = clamped
    if (transformFrameRef.current !== null) return
    transformFrameRef.current = requestAnimationFrame(() => {
      transformFrameRef.current = null
      const pending = pendingTransformRef.current
      const group = groupRef.current
      if (!pending || !group) return
      group.style.transform = `translate3d(${pending.x}px, ${pending.y}px, 0) scale(${pending.scale})`
    })
  }, [mapPaths.bounds, size])

  useEffect(() => {
    queueTransform(transformRef.current)
  }, [queueTransform])

  useEffect(() => () => {
    if (transformFrameRef.current !== null) {
      cancelAnimationFrame(transformFrameRef.current)
    }
  }, [])

  const onHover = useCallback((id: string | null) => {
    setHoveredId(id)
  }, [])

  function toMapPoint(clientX: number, clientY: number): MapPoint {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect || !rect.width || !rect.height) return { x: 0, y: 0 }
    return {
      x: ((clientX - rect.left) / rect.width) * size.width,
      y: ((clientY - rect.top) / rect.height) * size.height,
    }
  }

  function beginPinch() {
    const pointers = [...activePointersRef.current.values()].slice(0, 2)
    if (pointers.length < 2) return
    const midpoint = toMapPoint(
      (pointers[0].clientX + pointers[1].clientX) / 2,
      (pointers[0].clientY + pointers[1].clientY) / 2,
    )
    pinchRef.current = {
      startDistance: Math.hypot(
        pointers[1].clientX - pointers[0].clientX,
        pointers[1].clientY - pointers[0].clientY,
      ),
      startMidpoint: midpoint,
      startTransform: clampMapTransform(transformRef.current, mapPaths.bounds, size),
    }
    activePointersRef.current.forEach((pointer) => {
      pointer.countryId = null
      pointer.dragging = true
    })
  }

  function updatePointer(event: React.PointerEvent<SVGSVGElement>) {
    const pointer = activePointersRef.current.get(event.pointerId)
    if (!pointer) return
    pointer.clientX = event.clientX
    pointer.clientY = event.clientY

    if (activePointersRef.current.size >= 2) {
      if (!pinchRef.current) beginPinch()
      const gesture = pinchRef.current
      const pointers = [...activePointersRef.current.values()].slice(0, 2)
      if (!gesture || pointers.length < 2) return
      const distance = Math.hypot(
        pointers[1].clientX - pointers[0].clientX,
        pointers[1].clientY - pointers[0].clientY,
      )
      const midpoint = toMapPoint(
        (pointers[0].clientX + pointers[1].clientX) / 2,
        (pointers[0].clientY + pointers[1].clientY) / 2,
      )
      const scale = Math.min(
        12,
        Math.max(1, gesture.startTransform.scale * distance / Math.max(1, gesture.startDistance)),
      )
      const ratio = scale / gesture.startTransform.scale
      queueTransform({
        scale,
        x: midpoint.x - (gesture.startMidpoint.x - gesture.startTransform.x) * ratio,
        y: midpoint.y - (gesture.startMidpoint.y - gesture.startTransform.y) * ratio,
      })
      return
    }

    if (!pointer.dragging && Math.hypot(
      event.clientX - pointer.startClientX,
      event.clientY - pointer.startClientY,
    ) < 5) return
    pointer.dragging = true
    const currentPoint = toMapPoint(event.clientX, event.clientY)
    queueTransform({
      ...pointer.startTransform,
      x: pointer.startTransform.x + currentPoint.x - pointer.startMapX,
      y: pointer.startTransform.y + currentPoint.y - pointer.startMapY,
    })
  }

  function resetPointersAfterGesture() {
    if (activePointersRef.current.size >= 2) {
      beginPinch()
      return
    }
    pinchRef.current = null
    const remaining = activePointersRef.current.values().next().value as ActiveMapPointer | undefined
    if (!remaining) return
    const point = toMapPoint(remaining.clientX, remaining.clientY)
    remaining.startClientX = remaining.clientX
    remaining.startClientY = remaining.clientY
    remaining.startMapX = point.x
    remaining.startMapY = point.y
    remaining.startTransform = clampMapTransform(transformRef.current, mapPaths.bounds, size)
    remaining.countryId = null
    remaining.dragging = true
  }

  function handlePointerDown(event: React.PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    const countryId = (event.target as Element)
      .closest('.country-shape')
      ?.getAttribute('data-country-id') ?? null
    const point = toMapPoint(event.clientX, event.clientY)
    activePointersRef.current.set(event.pointerId, {
      clientX: event.clientX,
      clientY: event.clientY,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startMapX: point.x,
      startMapY: point.y,
      startTransform: clampMapTransform(transformRef.current, mapPaths.bounds, size),
      countryId,
      dragging: false,
    })
    event.currentTarget.setPointerCapture(event.pointerId)
    if (activePointersRef.current.size >= 2) beginPinch()
  }

  function handlePointerUp(event: React.PointerEvent<SVGSVGElement>) {
    const pointer = activePointersRef.current.get(event.pointerId)
    if (!pointer) return
    const wasPinching = pinchRef.current !== null
    updatePointer(event)
    if (!wasPinching && !pointer.dragging && pointer.countryId) onSelect(pointer.countryId)
    activePointersRef.current.delete(event.pointerId)
    resetPointersAfterGesture()
  }

  function handlePointerCancel(event: React.PointerEvent<SVGSVGElement>) {
    activePointersRef.current.delete(event.pointerId)
    resetPointersAfterGesture()
  }

  function zoomAtCenter(factor: number) {
    const current = clampMapTransform(transformRef.current, mapPaths.bounds, size)
    const scale = Math.min(12, Math.max(1, current.scale * factor))
    const ratio = scale / current.scale
    const centerX = size.width / 2
    const centerY = size.height / 2
    queueTransform({
      scale,
      x: centerX - (centerX - current.x) * ratio,
      y: centerY - (centerY - current.y) * ratio,
    })
  }

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault()
      if (!event.deltaY) return
      const rect = svg.getBoundingClientRect()
      const anchorX = ((event.clientX - rect.left) / rect.width) * size.width
      const anchorY = ((event.clientY - rect.top) / rect.height) * size.height
      const current = clampMapTransform(transformRef.current, mapPaths.bounds, size)
      const factor = Math.exp(-Math.max(-120, Math.min(120, event.deltaY)) * 0.002)
      const scale = Math.min(12, Math.max(1, current.scale * factor))
      const ratio = scale / current.scale
      queueTransform({
        scale,
        x: anchorX - (anchorX - current.x) * ratio,
        y: anchorY - (anchorY - current.y) * ratio,
      })
    }
    svg.addEventListener('wheel', handleWheel, { passive: false })
    return () => svg.removeEventListener('wheel', handleWheel)
  }, [mapPaths.bounds, queueTransform, size])

  const activeHover = hoveredId ? data.countries[hoveredId] : undefined

  return (
    <div className="map-frame">
      <div className="map-toolbar">
        <div className="map-controls">
          <button
            type="button"
            className="icon-button"
            aria-label={copyText.zoomOut}
            onClick={() => zoomAtCenter(1 / 1.2)}
          >
            <Minus size={16} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={copyText.zoomIn}
            onClick={() => zoomAtCenter(1.2)}
          >
            <Plus size={16} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={copyText.resetMap}
            onClick={() => queueTransform({ scale: 1, x: 0, y: 0 })}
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
          onPointerDown={handlePointerDown}
          onPointerMove={updatePointer}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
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
          <MapPolygons
            countries={mapPaths.countries}
            countryData={data.countries}
            graticule={mapPaths.graticule}
            language={language}
            selectedId={selectedId}
            validIds={validIds}
            revealAnswers={revealAnswers}
            guessCorrect={guessCorrect}
            rarity={rarity}
            onHover={onHover}
            groupRef={groupRef}
          />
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
          {data.clues.length} {text.auditedClues}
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

function AuditOverview({
  data,
  language,
  feedbackLog,
  onDownloadFeedback,
  onClearFeedback,
}: {
  data: GameData
  language: Language
  feedbackLog: AuditFeedbackEntry[]
  onDownloadFeedback: () => void
  onClearFeedback: () => void
}) {
  const text = copy[language]
  const patches = data.map_audit.slovak_name_patches ?? []
  const unmatched = data.map_audit.geometries_without_id_names
  const rhoValues = data.clues
    .map((clue) => clue.audit_metrics.spearman_rho)
    .filter((value): value is number => value !== null)
  const average = (values: number[]) =>
    values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
  const averageRho = average(rhoValues)
  const averageTierDiff = average(data.clues.map((clue) => clue.audit_metrics.mean_abs_tier_diff))
  const averageTokenRatio = average(data.clues.map((clue) => clue.audit_metrics.token_ratio))
  const sortedFeedback = [...feedbackLog].sort((a, b) => b.updatedAt - a.updatedAt)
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
      <section className="audit-table-card">
        <div className="audit-table-heading">
          <div className="eyebrow"><BarChart3 size={14} /> {text.auditAi}</div>
          <h2>{language === 'sk' ? 'Porovnanie jazykových odhadov' : 'Language bias by clue'}</h2>
        </div>
        <div className="audit-average-heading">{text.averageMetrics}</div>
        <div className="audit-average-grid">
          <div><span>{text.rho}</span><b>{averageRho?.toFixed(2) ?? '—'}</b></div>
          <div><span>{text.meanTierDiff}</span><b>{averageTierDiff?.toFixed(2) ?? '—'}</b></div>
          <div><span>{text.tokenTax}</span><b>{averageTokenRatio?.toFixed(2) ?? '—'}×</b></div>
        </div>
        <div className="audit-table-scroll">
          <table className="audit-bias-table">
            <thead>
              <tr>
                <th>{text.clueTitle}</th>
                <th>{text.rho}</th>
                <th>{text.meanTierDiff}</th>
                <th>{text.tokenTax}</th>
                <th>{text.topDisagreement}</th>
              </tr>
            </thead>
            <tbody>
              {data.clues.map((clue) => {
                const disagreement = clue.audit_metrics.top_disagreements?.reduce(
                  (top, item) => item.abs_tier_diff > top.abs_tier_diff ? item : top,
                )
                const country = disagreement ? data.countries[disagreement.ccn3] : undefined
                const disagreementName = countryName(country, language) || (
                  disagreement
                    ? language === 'sk' ? disagreement.name_sk : disagreement.name_en
                    : '—'
                )
                return (
                  <tr key={clue.id}>
                    <td>{language === 'sk' ? clue.prompt_sk : clue.prompt_en}</td>
                    <td>{clue.audit_metrics.spearman_rho?.toFixed(2) ?? '—'}</td>
                    <td>{clue.audit_metrics.mean_abs_tier_diff.toFixed(2)}</td>
                    <td>{clue.audit_metrics.token_ratio.toFixed(2)}×</td>
                    <td>{disagreement ? `${disagreementName} · EN ${disagreement.tier_en} / SK ${disagreement.tier_sk}` : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section className="feedback-log-card">
        <div className="feedback-log-heading">
          <div>
            <div className="eyebrow"><Sparkles size={14} /> {text.community}</div>
            <h2>{text.communityFeedbackLog}</h2>
          </div>
          <div className="feedback-log-actions">
            <button type="button" className="secondary-button" onClick={onDownloadFeedback}>
              {text.downloadJson}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={onClearFeedback}
              disabled={!feedbackLog.length}
            >
              {text.clearLocalLog}
            </button>
          </div>
        </div>
        {sortedFeedback.length ? (
          <ul className="feedback-log-list">
            {sortedFeedback.map((entry) => (
              <li className="feedback-log-entry" key={`${entry.clueId}:${entry.ccn3}`}>
                <div className="feedback-log-entry-heading">
                  <div>
                    <strong>{language === 'sk' ? entry.clueTitleSk : entry.clueTitleEn}</strong>
                    <span>{language === 'sk' ? entry.countryNameSk : entry.countryNameEn} · {entry.ccn3}</span>
                  </div>
                  <time>{text.loggedAt} · {new Date(entry.updatedAt).toLocaleString(language === 'sk' ? 'sk-SK' : 'en-US')}</time>
                </div>
                <div className="feedback-log-details">
                  {entry.aiRarity && (
                    <span className={`feedback-log-chip ${entry.aiRarity}`}>
                      {entry.aiRarity === 'agree' ? text.aiAgreeLabel : text.aiDisagreeLabel}
                      {entry.suggestedTier ? ` · ${text.suggestedTier} ${entry.suggestedTier}` : ''}
                    </span>
                  )}
                  {entry.clueFlag && (
                    <div className="feedback-log-flag">
                      <b>{text.factualFlagLabel}</b>
                      <span>{entry.clueFlag.reasons.map((reason) => feedbackReasonLabel(reason, language)).join(' · ')}</span>
                      {entry.clueFlag.note && <p>{entry.clueFlag.note}</p>}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="feedback-log-empty">{text.noFeedbackEntries}</p>
        )}
      </section>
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
  const [feedbackLog, setFeedbackLog] = useState<AuditFeedbackEntry[]>(readFeedbackLog)
  const [showClueFeedback, setShowClueFeedback] = useState(false)
  const [feedbackReasons, setFeedbackReasons] = useState<FeedbackReason[]>([])
  const [feedbackNote, setFeedbackNote] = useState('')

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
      localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(feedbackLog))
    } catch (error) {
      console.error('Could not save Daleko audit feedback to localStorage.', error)
    }
  }, [feedbackLog])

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
        return sum + tierPoints(getTier(clue.rarity_sk[answer.ccn3]))
      }, 0)
    : 0
  const expeditionScore = expeditionClues.reduce((sum, clue) => {
    const answer = answers[clue.id]
    if (!answer?.correct) return sum
    return sum + tierPoints(getTier(clue.rarity_sk[answer.ccn3]))
  }, 0)
  const playedCount = expeditionClues.filter((clue) => answers[clue.id]).length
  const isRoundComplete = expeditionClues.length > 0 && clueIndex >= expeditionClues.length
  const currentFeedback = currentClue && currentAnswer
    ? feedbackLog.find((entry) => (
      entry.clueId === currentClue.id && entry.ccn3 === currentAnswer.ccn3
    ))
    : undefined
  const guessedTierSk = currentClue && currentAnswer
    ? getTier(currentClue.rarity_sk[currentAnswer.ccn3])
    : null
  const guessedTierEn = currentClue && currentAnswer
    ? getTier(currentClue.rarity_en[currentAnswer.ccn3])
    : null
  const scoreTier = guessedTierSk
  const pointsEarned = currentAnswer?.correct ? tierPoints(scoreTier) : 0

  function updateFeedback(
    patch: Partial<Pick<AuditFeedbackEntry, 'aiRarity' | 'suggestedTier' | 'clueFlag'>>,
  ) {
    if (!data || !currentClue || !currentAnswer) return
    const country = data.countries[currentAnswer.ccn3]
    if (!country) {
      console.error(`Cannot save feedback for unknown country ${currentAnswer.ccn3}.`)
      return
    }
    setFeedbackLog((previous) => {
      const existing = previous.find((entry) => (
        entry.clueId === currentClue.id && entry.ccn3 === currentAnswer.ccn3
      ))
      const updated: AuditFeedbackEntry = {
        clueId: currentClue.id,
        ccn3: currentAnswer.ccn3,
        clueTitleEn: currentClue.prompt_en,
        clueTitleSk: currentClue.prompt_sk,
        countryNameEn: country.name_en,
        countryNameSk: country.name_sk,
        ...existing,
        ...patch,
        updatedAt: Date.now(),
      }
      return [
        ...previous.filter((entry) => (
          entry.clueId !== currentClue.id || entry.ccn3 !== currentAnswer.ccn3
        )),
        updated,
      ]
    })
  }

  function resetFeedbackDraft() {
    setShowClueFeedback(false)
    setFeedbackReasons([])
    setFeedbackNote('')
  }

  function changeExpedition(value: string) {
    setExpedition(value)
    setClueIndex(0)
    setSelectedId(null)
    setSearchText('')
    resetFeedbackDraft()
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
    resetFeedbackDraft()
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
    resetFeedbackDraft()
  }

  function downloadFeedbackLog() {
    const blob = new Blob([JSON.stringify(feedbackLog, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'daleko-community-audit-feedback.json'
    link.click()
    URL.revokeObjectURL(url)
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
        <AuditOverview
          data={data}
          language={language}
          feedbackLog={feedbackLog}
          onDownloadFeedback={downloadFeedbackLog}
          onClearFeedback={() => setFeedbackLog([])}
        />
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
                    <div><span>{text.yourScore}</span><b><ScoreCounter value={score} /><small> pts</small></b></div>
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
                  guessCorrect={currentAnswer?.correct}
                  rarity={language === 'sk' ? currentClue.rarity_sk : currentClue.rarity_en}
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
                        <TierPill tier={guessedTierSk} label={language === 'sk' ? 'SK AI úroveň' : 'SK AI Tier'} />
                        <TierPill tier={guessedTierEn} label={language === 'sk' ? 'EN AI úroveň' : 'EN AI Tier'} />
                        {currentAnswer.correct && scoreTier && (
                          <div
                            className="rank-badge"
                            style={{ backgroundColor: TIER_DETAILS[scoreTier].color }}
                          >
                            <Compass size={14} />
                            <span>{text.rank}</span>
                            <b>{language === 'sk' ? TIER_DETAILS[scoreTier].name_sk : TIER_DETAILS[scoreTier].name_en}</b>
                          </div>
                        )}
                        <div className="points-earned"><span>+{pointsEarned}</span><small>{text.aiEstimatedPoints}</small></div>
                      </div>
                      <div className="verified-answer-line"><ShieldCheck size={14} /> {text.answer}: {currentClue.valid_ccn3.slice(0, 6).map((id) => countryName(data.countries[id], language)).join(', ')}{currentClue.valid_ccn3.length > 6 ? ` +${currentClue.valid_ccn3.length - 6}` : ''}</div>
                    </section>
                    <section className="community-card feedback-card card-surface">
                      <div className="feedback-block">
                        <div className="eyebrow"><Sparkles size={13} /> {text.aiRarityFeedback}</div>
                        <div className="feedback-action-row">
                          <button
                            type="button"
                            className={`feedback-action ${currentFeedback?.aiRarity === 'agree' ? 'selected' : ''}`}
                            aria-pressed={currentFeedback?.aiRarity === 'agree'}
                            onClick={() => updateFeedback({ aiRarity: 'agree', suggestedTier: undefined })}
                          >
                            {text.agree}
                          </button>
                          <button
                            type="button"
                            className={`feedback-action ${currentFeedback?.aiRarity === 'disagree' ? 'selected' : ''}`}
                            aria-pressed={currentFeedback?.aiRarity === 'disagree'}
                            onClick={() => updateFeedback({ aiRarity: 'disagree' })}
                          >
                            {text.disagree}
                          </button>
                          {currentFeedback?.aiRarity && <small className="feedback-saved">{text.savedFeedback}</small>}
                        </div>
                        {currentFeedback?.aiRarity === 'disagree' && (
                          <div className="suggested-tier-picker" aria-label={text.suggestedTier}>
                            <span>{text.suggestedTier}</span>
                            {([1, 2, 3, 4, 5] as Tier[]).map((tier) => (
                              <button
                                type="button"
                                key={tier}
                                className={currentFeedback.suggestedTier === tier ? 'selected' : ''}
                                aria-pressed={currentFeedback.suggestedTier === tier}
                                onClick={() => updateFeedback({ aiRarity: 'disagree', suggestedTier: tier })}
                              >
                                {tier}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="feedback-block clue-feedback-block">
                        <button
                          type="button"
                          className="feedback-toggle"
                          aria-expanded={showClueFeedback}
                          onClick={() => {
                            if (!showClueFeedback) {
                              setFeedbackReasons(currentFeedback?.clueFlag?.reasons ?? [])
                              setFeedbackNote(currentFeedback?.clueFlag?.note ?? '')
                            }
                            setShowClueFeedback((open) => !open)
                          }}
                        >
                          <ShieldCheck size={14} /> {text.flagClueOrAnswer}
                          <ChevronDown size={14} />
                        </button>
                        {showClueFeedback && (
                          <div className="clue-feedback-form">
                            <div className="feedback-reason-chips">
                              {([
                                'translation_mismatch',
                                'outdated_disputed_data',
                                'ambiguous_clue',
                              ] as FeedbackReason[]).map((reason) => (
                                <button
                                  type="button"
                                  key={reason}
                                  className={feedbackReasons.includes(reason) ? 'selected' : ''}
                                  aria-pressed={feedbackReasons.includes(reason)}
                                  onClick={() => setFeedbackReasons((selected) => (
                                    selected.includes(reason)
                                      ? selected.filter((item) => item !== reason)
                                      : [...selected, reason]
                                  ))}
                                >
                                  {feedbackReasonLabel(reason, language)}
                                </button>
                              ))}
                            </div>
                            <label className="feedback-note-label">
                              {text.optionalNote}
                              <textarea
                                value={feedbackNote}
                                maxLength={240}
                                placeholder={text.notePlaceholder}
                                onChange={(event) => setFeedbackNote(event.target.value)}
                              />
                            </label>
                            <div className="feedback-form-footer">
                              {currentFeedback?.clueFlag && <small>{text.savedFeedback}</small>}
                              <button
                                type="button"
                                className="primary-button"
                                disabled={!feedbackReasons.length && !feedbackNote.trim()}
                                onClick={() => updateFeedback({
                                  clueFlag: {
                                    reasons: feedbackReasons,
                                    note: feedbackNote.trim(),
                                  },
                                })}
                              >
                                {text.saveFeedback}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </section>
                    <AuditMetrics clue={currentClue} data={data} language={language} />
                    <div className="next-action">
                      <span>{clueIndex + 1 < expeditionClues.length ? `${text.clue} ${clueIndex + 2} / ${expeditionClues.length}` : text.roundComplete}</span>
                      <button type="button" className="primary-button" onClick={() => { setClueIndex((index) => index + 1); setSelectedId(null); setSearchText(''); resetFeedbackDraft() }}>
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
              <div className="score-summary-number"><ScoreCounter value={expeditionScore} /><small> pts</small></div>
              <div className="expedition-route">
                <div className="route-track" aria-label={`${text.route}: 0–500 points`}>
                  <span className="route-dash-line" />
                  {[0, 20, 40, 60, 80, 100].map((milestone) => (
                    <i className="route-milestone" key={milestone} style={{ left: `${milestone}%` }} />
                  ))}
                  <span className="route-pin" style={{ left: `${Math.min(100, expeditionScore / 5)}%` }}>
                    <Compass size={15} />
                  </span>
                </div>
                <div className="route-labels"><span>0</span><span>100</span><span>200</span><span>300</span><span>400</span><span>500 pts</span></div>
              </div>
              <div className="score-progress-track"><span style={{ width: `${clueProgress}%` }} /></div>
              <div className="score-summary-footer"><span>{playedCount} / {expeditionClues.length} {clueCountLabel(expeditionClues.length, language)}</span><span>{feedbackLog.length} {text.communityVotes}</span></div>
            </section>
            <section className="side-card tier-legend-card">
              <div className="tier-legend-title">{language === 'sk' ? 'Pútnické hodnosti' : 'Traveler tiers'}</div>
              <div className="tier-legend-list">
                {([1, 2, 3, 4, 5] as Tier[]).map((tier) => (
                  <div className="tier-legend-row" key={tier}>
                    <i style={{ backgroundColor: TIER_DETAILS[tier].color }} />
                    <span>{tier}. {language === 'sk' ? TIER_DETAILS[tier].name_sk : TIER_DETAILS[tier].name_en}</span>
                    <b>{tier * 20}</b>
                  </div>
                ))}
              </div>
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
