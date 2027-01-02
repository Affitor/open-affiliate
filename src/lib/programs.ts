import { matchQuery, type SearchFields, wordsOnly } from "./query-match"
import { formatFlat, formatPercentage } from "./commission-mode"
import registryData from "./registry.json"
import { NOT_ON_RECORD, networkKind, networkName } from "./network-meta"
import { commissionUnknown, compareCommission, compareText } from "./commission-order"
import { programOas } from "./oas"
import { compareByOas } from "./oas-shown"
import { confirmedPitch, confirmedPrompt, confirmedProse, confirmedProseList, termsConfirmed, UNCONFIRMED, UNCONFIRMED_NOTE } from "./confirmed-terms"

/**
 * The network key of a program the brand runs itself. A program whose YAML
 * omits `network` is unknown (NOT_ON_RECORD), never in-house.
 *
 * Must stay lowercase: the schema documents network values as
 * "lowercase, hyphenated" and its enum carries "in-house". Using "In-house"
 * here instead once produced two buckets, "in-house" and "In-house", that both
 * slugify to /networks/in-house, so the networks index rendered the same
 * network as two separate cards pointing at one page.
 */
export const IN_HOUSE = "in-house"

export interface Program {
  slug: string
  name: string
  url: string
  logo: string
  category: string
  commission: {
    type: "recurring" | "one-time" | "tiered"
    /** Exactly what the source said. Kept verbatim; read mode and value. */
    rate: string | number
    /**
     * How to read `value`. `unknown` means no figure was ever published —
     * 198 of 760 programs. Rendering the raw string in those cases put the
     * word "varies" into a number column, and worse: two pages appended a
     * literal "%" to it, so a flat $36 program shipped as "$36%".
     */
    mode: "percentage" | "flat" | "tiered" | "hybrid" | "unknown"
    /** Percent, or currency amount when flat. Null when mode is unknown. */
    value: number | null
    currency: string | null
    duration?: string | null
    conditions?: string | null
  }
  cookieDays?: number
  payout: {
    minimum?: number
    currency?: string
    frequency?: string
    methods?: string[]
    /** When a commission becomes payable, as the brand's terms say ("paid 30 days after the subscription starts"). */
    conditions?: string
  }
  description: string
  shortDescription: string
  tags: string[]
  stars: number
  verified: boolean
  agentPrompt: string
  submittedBy: string
  createdAt: string
  updatedAt?: string
  // Extended fields from YAML
  signupUrl?: string
  approval?: string
  approvalTime?: string
  restrictions?: string[]
  commissionDuration?: string | null
  commissionConditions?: string | null
  attribution?: string
  trackingMethod?: string
  payoutMethods?: string[]
  marketingMaterials?: boolean
  apiAvailable?: boolean
  dedicatedManager?: boolean
  dashboardUrl?: string | null
  network?: string | null
  programAge?: string | null
  agentKeywords?: string[]
  agentUseCases?: string[]
  source?: string
  lastVerifiedAt?: string | null
  aliases?: string[]
  /**
   * "discontinued" (closed) and "no_program" (none found, no closure on record) keep the
   * page live so it can answer "does X have an affiliate program?" truthfully.
   */
  status?: "active" | "paused" | "discontinued" | "no_program"
  statusNote?: string | null
  /** Registrable domain whose owner verified the listing (claim flow). */
  claimedBy?: string | null
  /**
   * The same brand on Affitor too (schema `also_on`): its marketplace page, and
   * the commission scripts/sync-affitor.ts copies from the Affitor API, absent
   * when Affitor publishes none. One extra line on the page; never ranked.
   */
  alsoOn?: { affitor?: { url: string; commission?: Program["commission"] } } | null
  /** Type of income program as the YAML states it; undefined when the file leaves it out. */
  kind?: "affiliate" | "referral" | "creator-payout" | "revenue-share" | "cashback" | "partner-network"
}

// Map snake_case YAML fields to camelCase Program interface
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapYamlToProgram(yaml: any): Program {
  return {
    slug: yaml.slug,
    name: yaml.name,
    url: yaml.url,
    logo: yaml.name.charAt(0).toUpperCase(),
    category: yaml.category,
    commission: {
      type: yaml.commission.type as "recurring" | "one-time" | "tiered",
      rate: yaml.commission.rate,
      // Defaults cover a program authored before the migration or by hand.
      // Falling back to unknown is right: a missing mode means nobody has
      // said how to read the figure, which is exactly what unknown means.
      mode: yaml.commission.mode ?? "unknown",
      value: yaml.commission.value ?? null,
      currency: yaml.commission.currency ?? null,
      duration: yaml.commission.duration ?? null,
      conditions: yaml.commission.conditions ?? null,
    },
    cookieDays: yaml.cookie_days,
    payout: {
      minimum: yaml.payout?.minimum,
      currency: yaml.payout?.currency,
      frequency: yaml.payout?.frequency,
      methods: yaml.payout?.methods ?? [],
      conditions: yaml.payout?.conditions,
    },
    description: yaml.description?.trim() ?? "",
    shortDescription: yaml.short_description ?? "",
    tags: yaml.tags ?? [],
    stars: 0,
    verified: yaml.verified ?? false,
    agentPrompt: yaml.agents?.prompt?.trim() ?? "",
    submittedBy: yaml.submitted_by ?? "community",
    createdAt: yaml.created_at ?? "",
    updatedAt: yaml.updated_at ?? undefined,
    // Extended fields
    signupUrl: yaml.signup_url,
    approval: yaml.approval,
    approvalTime: yaml.approval_time,
    restrictions: yaml.restrictions ?? [],
    commissionDuration: yaml.commission.duration ?? null,
    commissionConditions: yaml.commission.conditions ?? null,
    attribution: yaml.attribution,
    trackingMethod: yaml.tracking_method,
    payoutMethods: yaml.payout?.methods ?? [],
    // Unstated stays undefined so the page shows nothing rather than a ✗ the
    // source never said. A listing synced from Affitor omits all three.
    marketingMaterials: yaml.marketing_materials,
    apiAvailable: yaml.api_available,
    dedicatedManager: yaml.dedicated_manager,
    dashboardUrl: yaml.dashboard_url ?? null,
    network: yaml.network ?? null,
    programAge: yaml.program_age ?? null,
    agentKeywords: yaml.agents?.keywords ?? [],
    agentUseCases: yaml.agents?.use_cases ?? [],
    source: yaml.source,
    lastVerifiedAt: yaml.last_verified_at ?? null,
    aliases: yaml.aliases ?? [],
    status: yaml.status ?? "active",
    statusNote: yaml.status_note ?? null,
    claimedBy: yaml.claimed_by ?? null,
    alsoOn: yaml.also_on ?? null,
    kind: yaml.kind,
  }
}

export const programs: Program[] = (registryData.programs as unknown[]).map(mapYamlToProgram)

/** Paused, discontinued and no_program entries keep their page (reachable by slug) but are never listed or ranked as live. */
export function isLive(p: { status?: string | null }): boolean {
  return (p.status ?? "active") === "active"
}
export const livePrograms: Program[] = programs.filter(isLive)

export const categories = registryData.categories as string[]

export function getProgram(slug: string): Program | undefined {
  return programs.find((p) => p.slug === slug)
}

export { confirmedPitch, confirmedPrompt, confirmedProse, confirmedProseList, termsConfirmed, UNCONFIRMED, UNCONFIRMED_NOTE }

/**
 * The program as a reader may see it: unconfirmed cookie window, payout and
 * approval left out, along with the sentences of free text that state them
 * (see confirmed-terms.ts). For display and API output only; list ranking
 * takes the stored program.
 */
export function confirmedTerms(p: Program): Program {
  if (termsConfirmed(p)) return p
  const conditions = confirmedProse(p, p.commission.conditions) || null
  // An unverified entry's last_verified_at is a check that confirmed nothing,
  // and in a response next to its terms it reads as a verification date, so
  // the key is left out (not null), like the other unconfirmed fields. A brand
  // with no program keeps it: there it dates the status check its page states.
  const noProgram = p.status === "no_program" || p.status === "discontinued"
  const { lastVerifiedAt, ...rest } = p
  return {
    ...rest,
    ...(noProgram ? { lastVerifiedAt } : {}),
    commission: { ...p.commission, conditions },
    commissionConditions: conditions,
    cookieDays: undefined,
    payout: {},
    payoutMethods: undefined,
    approval: undefined,
    approvalTime: undefined,
    description: confirmedPitch(p, p.description),
    shortDescription: confirmedPitch(p, p.shortDescription),
    agentPrompt: confirmedPrompt(p, p.agentPrompt),
    agentUseCases: confirmedProseList(p, p.agentUseCases),
    restrictions: confirmedProseList(p, p.restrictions),
  }
}

/** Short label for commission type, e.g. "recurring/12mo", "rec/lifetime", "one-time" */
export function commissionLabel(c: Program["commission"], short = false): string {
  const type = c.type === "recurring" ? (short ? "rec" : "recurring") : c.type;
  if (c.type !== "recurring" || !c.duration) return type;
  const d = String(c.duration).toLowerCase().trim();
  if (d === "lifetime") return `${type}/lifetime`;
  const m = d.match(/^(\d+)\s*months?$/);
  if (m) return `${type}/${m[1]}mo`;
  return `${type}/${d}`;
}

export type SortOption = "relevance" | "az" | "za" | "commission_desc" | "newest"

export interface SearchOptions {
  query?: string
  category?: string
  commissionType?: string
  network?: string
  sort?: SortOption
  verified?: boolean
  includeDescription?: boolean
}

/**
 * How a commission should be written for a reader.
 *
 * Every call site used to interpolate `commission.rate` directly, which is how
 * "varies" ended up in commission columns and how two pages shipped "$36%" by
 * appending a percent sign to a flat amount. One helper, one set of rules.
 */
export function commissionDisplay(c: Program["commission"]): string {
  switch (c.mode) {
    case "percentage":
      return formatPercentage(c.rate, c.value)
    case "flat":
      return formatFlat(c)
    case "tiered":
    case "hybrid":
      // A band or a two-part deal — the raw string carries nuance a single
      // number would throw away ("$5 per lead + 30%").
      return String(c.rate)
    case "unknown":
    default:
      return "Not published"
  }
}

/** Reward paid as product credit, not cash (e.g. "$20 in Replit credits"). */
export function isCreditReward(c: Program["commission"]): boolean {
  return /credit/i.test(String(c.rate))
}

export { commissionUnknown, compareCommission }

/** A percentage a group of programs is summed up by: "30%", "12.5%". */
export function formatRate(value: number): string {
  if (!isFinite(value) || value <= 0) return "—"
  return `${value % 1 === 0 ? value : value.toFixed(1)}%`
}

/**
 * The figure of a group's top program. A flat payout is chosen by its stored
 * value and shown as everywhere else ("$3.60 to $108", "up to $300"), since the
 * value alone would state one end of it.
 */
export function topFigure({ value, program }: PaidBy): string {
  return program.commission.mode === "flat" ? commissionDisplay(program.commission) : formatRate(value)
}

/**
 * The commission a ranking may count, from structured fields only: a single
 * percentage (mode "percentage"), or a flat amount in explicit US dollars
 * (mode "flat", currency "USD"). Null for everything else: tiered, hybrid and
 * unknown modes, a flat amount in another or no currency, and referral rewards
 * (kind "referral": credit or gift cards). The rate text is never read.
 * listScore (best-lists.ts) and commissionRank both go through here, so every
 * list agrees on what counts as cash.
 */
export function rankedCommission(p: Pick<Program, "commission" | "kind">): Program["commission"] | null {
  const c = p.commission
  if (p.kind === "referral") return null
  if (c.mode === "percentage" || (c.mode === "flat" && c.currency === "USD")) return c
  return null
}

/**
 * The order every ranked list shares: OAS, the one public score, high to low;
 * programs with no OAS after; then the commission order (commission-order.ts).
 */
export function byOas(a: Program, b: Program): number {
  return compareByOas(a, b, programOas, commissionRank)
}

type SearchTexts = { short: SearchFields; full: SearchFields }

/** A program's text as a reader sees it: what we hide as unconfirmed, no search finds. */
function readableTexts(p: Program): SearchTexts {
  const labels: SearchFields["labels"] = [p.name, p.category, ...p.tags]
  const pitch = confirmedPitch(p, p.shortDescription)
  return { short: { labels, sentences: [pitch] }, full: { labels, sentences: [pitch, confirmedPitch(p, p.description)] } }
}

let searchTexts: Map<string, SearchTexts> | undefined

/**
 * Filtering is slow, so the first search by words prepares every program, with
 * and without its description, whatever its other filters leave. No later
 * search pays for it.
 */
function preparedTexts(): Map<string, SearchTexts> {
  return (searchTexts ??= new Map(livePrograms.map((p) => [p.slug, readableTexts(p)])))
}

export function searchPrograms(query: string, category?: string): Program[]
export function searchPrograms(options: SearchOptions): Program[]
export function searchPrograms(queryOrOptions: string | SearchOptions, category?: string): Program[] {
  const opts: SearchOptions = typeof queryOrOptions === "string"
    ? { query: queryOrOptions, category }
    : queryOrOptions

  // A copy: sorting livePrograms itself reordered it for every later caller.
  let results = [...livePrograms]

  if (opts.category) {
    results = results.filter((p) => p.category === opts.category)
  }

  if (opts.commissionType) {
    results = results.filter((p) => p.commission.type === opts.commissionType)
  }

  if (opts.network) {
    results = results.filter((p) => (p.network ?? NOT_ON_RECORD) === opts.network)
  }

  if (opts.verified) {
    results = results.filter((p) => p.verified)
  }

  let rank: (p: Program) => number
  if (opts.query && !wordsOnly(opts.query)) {
    const q = opts.query.toLowerCase()
    results = results.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.shortDescription.toLowerCase().includes(q) ||
        p.tags.some((t) => t.includes(q)) ||
        p.category.toLowerCase().includes(q) ||
        (opts.includeDescription && p.description.toLowerCase().includes(q))
    )
    rank = (p) => (p.name.toLowerCase().includes(q) ? 0 : 1)
  } else {
    const texts = opts.query ? preparedTexts() : new Map<string, SearchTexts>();
    ({ results, rank } = matchQuery(results, opts.query, (p) => {
      let text = texts.get(p.slug)
      if (!text) texts.set(p.slug, (text = readableTexts(p)))
      return opts.includeDescription ? text.full : text.short
    }))
  }

  const sort = opts.sort ?? "relevance"
  switch (sort) {
    case "az":
      results.sort((a, b) => compareText(a.name, b.name))
      break
    case "za":
      results.sort((a, b) => compareText(b.name, a.name))
      break
    case "commission_desc":
      // The order every commission surface shares (commission-order.ts).
      results.sort((a, b) => compareCommission(a, b, commissionRank))
      break
    case "newest":
      // Many existing programs share a backfill date of 2026-04-18. To give
      // users a meaningful "what arrived most recently" view, tiebreak by:
      //   (1) source priority — recently-added batches use community /
      //       yc-directory; the original bulk import used partnerstack-api
      //       or legacy. Newer source > older source.
      //   (2) OAS, then commission (byOas).
      {
        const sourceWeight = (s: string | undefined): number => {
          // Higher = shown first when created_at ties.
          const map: Record<string, number> = {
            community: 9,
            manual: 9,
            "yc-directory": 8,
            firstpromoter: 7,
            rewardful: 7,
            tolt: 7,
            dub: 7,
            impact: 6,
            awin: 6,
            "partnerstack-api": 5,
            "product-hunt": 4,
            "hacker-news": 4,
            theresanaiforthat: 3,
            futuretools: 3,
            legacy: 1,
          }
          return map[s ?? ""] ?? 2
        }
        results.sort((a, b) => {
          const byDate = compareText(b.createdAt || "", a.createdAt || "")
          if (byDate !== 0) return byDate
          const bySource = sourceWeight(b.source) - sourceWeight(a.source)
          if (bySource !== 0) return bySource
          return byOas(a, b)
        })
      }
      break
    case "relevance":
    default: {
      // The byOas order, with each score read once: a sort asks for it many times.
      const today = new Date()
      const scores = new Map(results.map((p) => [p, programOas(p, today)]))
      const score = (p: Program) => scores.get(p) ?? null
      results.sort((a, b) => rank(a) - rank(b) || compareByOas(a, b, score, commissionRank))
      break
    }
  }

  return results
}

export const commissionTypes = [...new Set(programs.map((p) => p.commission.type))] as string[]

export const categoryCounts: Record<string, number> = programs.reduce(
  (acc, p) => {
    acc[p.category] = (acc[p.category] || 0) + 1
    return acc
  },
  {} as Record<string, number>
)

export const networks = [...new Set(programs.map((p) => p.network ?? NOT_ON_RECORD))].sort() as string[]

/**
 * Networks with at least one live program: the only ones that get a page, a
 * Markdown twin or a sitemap entry. A network whose programs are all paused or
 * discontinued would otherwise publish an empty page. A program with no
 * network on record is on none of them.
 */
export const liveNetworks = [...new Set(livePrograms.flatMap((p) => p.network ?? []))].sort() as string[]

export const networkCounts: Record<string, number> = programs.reduce(
  (acc, p) => {
    const net = p.network ?? NOT_ON_RECORD
    acc[net] = (acc[net] || 0) + 1
    return acc
  },
  {} as Record<string, number>
)

export function categoryToSlug(category: string): string {
  return category.toLowerCase().replace(/\s+/g, "-").replace(/[&]/g, "and").replace(/[^a-z0-9-]/g, "")
}

export function slugToCategory(slug: string): string | undefined {
  return categories.find((c) => categoryToSlug(c) === slug)
}

export {
  NETWORK_META,
  NETWORK_KIND_LABEL,
  NOT_COMPARED,
  NOT_ON_RECORD,
  networkHeading,
  networkKind,
  networkName,
  type NetworkKind,
  type NetworkMeta,
} from "./network-meta"

/**
 * How a reader joins programs here. A marketplace's own steps are stated only from
 * a page we may read, quoted here. Today that is Affitor's; the terms of the others
 * bar automated reading, or are not settled, so their text says where to look instead.
 */
export function networkHowToJoin(network: string): string {
  // Affitor has no network-level application to pass: you sign up as a
  // partner, then apply per program, approved instantly or by the brand
  // (affitor.com/docs/partners).
  // "Browse the Marketplace without an account. To apply, choose a product, review its terms
  // and confirm the account you want to use." "Look at the Marketplace with the same account
  // you used to apply." (affitor.com/docs/partners/quickstart/find-and-join-programs, checked 2027-01-01)
  // "An Affitor account gives you access to the Marketplace. You still need to join a program."
  // (affitor.com/docs/partners/faq, checked 2027-01-01)
  if (network === "affitor") {
    return "Affitor runs a marketplace: you create one partner account, then apply to each program inside it."
  }
  // Brands send partners to Reditus to join their own program; no page we read
  // describes one network-wide application.
  if (network === "reditus") {
    return "Reditus runs a marketplace: brands run their own affiliate programs on it, and you sign up for a program through Reditus."
  }
  const name = networkName(network)
  switch (networkKind(network)) {
    case "marketplace":
      return `For programs on ${name}, check the brand's own page for how to join.`
    case "direct":
      return "These brands run their own programs — you sign up with each one directly, on their site."
    case "software":
    default:
      return `${name} is affiliate software rather than a marketplace. Brands run their own programs on it, so there is no directory to browse — you join through the brand.`
  }
}

export function networkToSlug(network: string): string {
  return network.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "")
}

export function slugToNetwork(slug: string): string | undefined {
  return liveNetworks.find((n) => networkToSlug(n) === slug)
}

/**
 * Where a program sits when a list orders by commission, from rankedCommission
 * only (0 when it gives nothing: unpublished, tiered, hybrid, referral, a flat
 * amount in another currency). A percentage scores itself; a flat US-dollar
 * amount scores $1 ≈ 1 point up to $50, then 0.1 per dollar ($550 = 100,
 * $10,000 = 1,045). A heuristic that places a rate next to a flat fee: fine
 * for an order, wrong for a "best" figure, which is why commissionStats never
 * uses it.
 *
 * listScore (best-lists.ts) is this capped at 100, for filters such as
 * high-paying's 30. Ordering on the uncapped value is ordering on listScore
 * with ties at the cap going to the larger figure: $10,000 before $550.
 */
export function commissionRank(p: Pick<Program, "commission" | "kind">): number {
  const c = rankedCommission(p)
  const n = c?.value ?? 0
  if (!c || !Number.isFinite(n) || n <= 0) return 0
  return c.mode === "flat" ? (n < 50 ? n : 50 + (n - 50) * 0.1) : n
}

/** A commission figure and the program that pays it. */
export interface PaidBy {
  value: number
  program: Program
}

/**
 * Commission figures for a group of programs (a network, a category), from
 * rankedCommission only. A percentage and a dollar amount are never averaged
 * or compared with each other: without the sale price there is no honest
 * exchange rate between "30%" and "$150". So a group has a rate side and a
 * flat side:
 *   - avgRate, topRate: mean and highest single percentage rate;
 *   - topFlatUsd: highest flat payout in US dollars.
 * Credit and gift-card rewards, tiered and hybrid deals, flat amounts in
 * another or no currency, and unpublished rates count on neither side (a
 * tiered "up to $150" was shown as a 150% rate). A percentage counts in any
 * currency. Each is null when nothing in the group counts. A tie goes to the
 * verified program, then to the earlier one in the group.
 *
 * Unverified commissions count, as everywhere else on the site, so every
 * surface that shows these figures says so: the average with rateBasis, a
 * named top program with the "unconfirmed" marker when !termsConfirmed.
 */
export interface CommissionStats {
  avgRate: number | null
  /** The single rates the average is taken over, and how many are unconfirmed. */
  rateCount: number
  unconfirmedRates: number
  topRate: PaidBy | null
  topFlatUsd: PaidBy | null
}

export function commissionStats(progs: Program[]): CommissionStats {
  const side = (mode: "percentage" | "flat"): PaidBy[] =>
    progs.flatMap((program) => {
      const c = rankedCommission(program)
      const value = c?.value
      return c?.mode === mode && typeof value === "number" && Number.isFinite(value) && value > 0 ? [{ value, program }] : []
    })
  const top = (paid: PaidBy[]): PaidBy | null =>
    paid.reduce<PaidBy | null>(
      (best, x) =>
        !best || x.value > best.value || (x.value === best.value && x.program.verified && !best.program.verified) ? x : best,
      null
    )
  const rates = side("percentage")
  return {
    avgRate: rates.length ? rates.reduce((sum, r) => sum + r.value, 0) / rates.length : null,
    rateCount: rates.length,
    unconfirmedRates: rates.filter((r) => !termsConfirmed(r.program)).length,
    topRate: top(rates),
    topFlatUsd: top(side("flat")),
  }
}

/** What an average rate is taken over: "289 rates (214 unconfirmed)". */
export function rateBasis(s: CommissionStats): string {
  const n = s.rateCount
  return `${n} ${n === 1 ? "rate" : "rates"}${s.unconfirmedRates > 0 ? ` (${s.unconfirmedRates} unconfirmed)` : ""}`
}

/** A figure on a /rankings networks or categories row, as the browser shows it. */
export interface PaidFigure {
  display: string
  slug: string
  name: string
  /** The program's terms are not verified: shown with the UNCONFIRMED marker. */
  unconfirmed: boolean
}

/**
 * A /rankings networks or categories row, built on the server as display
 * strings: the browser's copy of the registry has no `kind`, so it could not
 * leave referral rewards out.
 */
export interface GroupRow {
  /** The network id or the category name. */
  name: string
  programCount: number
  /** Mean single percentage rate, "23.4%", or "—". */
  avgRate: string
  /** rateBasis, or null when no rate counts. */
  avgBasis: string | null
  topRate: PaidFigure | null
  topFlatUsd: PaidFigure | null
}

export function groupRow(name: string, programCount: number, s: CommissionStats): GroupRow {
  const figure = (x: PaidBy | null): PaidFigure | null =>
    x
      ? {
          display: topFigure(x),
          slug: x.program.slug,
          name: x.program.name,
          unconfirmed: !termsConfirmed(x.program),
        }
      : null
  return {
    name,
    programCount,
    avgRate: s.avgRate != null ? `${s.avgRate.toFixed(1)}%` : "—",
    avgBasis: s.avgRate != null ? rateBasis(s) : null,
    topRate: figure(s.topRate),
    topFlatUsd: figure(s.topFlatUsd),
  }
}

export interface NetworkStats extends CommissionStats {
  network: string
  programCount: number
}

/**
 * Live networks with their live programs, most programs first (name on ties),
 * in-house last since it is no network: the order of the /networks intro and FAQ.
 */
export function networksByProgramCount(): { network: string; programs: Program[] }[] {
  return liveNetworks
    .map((network) => ({ network, programs: livePrograms.filter((p) => p.network === network) }))
    .sort((a, b) =>
      Number(a.network === IN_HOUSE) - Number(b.network === IN_HOUSE) ||
      b.programs.length - a.programs.length ||
      a.network.localeCompare(b.network),
    )
}

/** A to Z by display name, ignoring case: how /networks lays out its grid. */
export function byNetworkName(a: string, b: string): number {
  return networkName(a).localeCompare(networkName(b), "en", { sensitivity: "base" })
}

/** Every live network A to Z (byNetworkName), in-house last: the homepage band. */
export function networksByName(): { network: string; programs: Program[] }[] {
  return networksByProgramCount().sort((a, b) => Number(a.network === IN_HOUSE) - Number(b.network === IN_HOUSE) || byNetworkName(a.network, b.network))
}

export function getNetworkStats(): NetworkStats[] {
  const networkMap = new Map<string, Program[]>()
  for (const p of livePrograms) {
    const net = p.network
    if (!net) continue
    if (!networkMap.has(net)) networkMap.set(net, [])
    networkMap.get(net)!.push(p)
  }

  return Array.from(networkMap.entries())
    .map(([network, progs]) => ({ network, programCount: progs.length, ...commissionStats(progs) }))
    .sort((a, b) => b.programCount - a.programCount)
}

export interface CategoryStats extends CommissionStats {
  category: string
  programCount: number
}

export function getCategoryStats(): CategoryStats[] {
  const catMap = new Map<string, Program[]>()
  for (const p of livePrograms) {
    if (!catMap.has(p.category)) catMap.set(p.category, [])
    catMap.get(p.category)!.push(p)
  }

  return Array.from(catMap.entries())
    .map(([category, progs]) => ({ category, programCount: progs.length, ...commissionStats(progs) }))
    .sort((a, b) => b.programCount - a.programCount)
}
