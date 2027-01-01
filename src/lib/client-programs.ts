import { everyWordMatcher } from "./query-match"
import { fromColumns, type Columns } from "./client-columns"
import registryData from "./client-registry.json"
import { compareCommission, compareText } from "./commission-order"
import { compareByOas, shownOas, type OasCell } from "./oas-shown"
import { LONG_COOKIE_DAYS, paysBy, type PayoutMethodFilter } from "./payout-filters"

export const IN_HOUSE = "in-house"

export { commissionChip, commissionDisplay, commissionLabel, cookieChip } from "./program-chips"

export interface ClientProgram {
  slug: string
  name: string
  category: string
  tags: string[]
  commission: {
    type: "recurring" | "one-time" | "tiered" | "hybrid"
    rate: string | number
    mode: "percentage" | "flat" | "tiered" | "hybrid" | "unknown"
    value: number | null
    currency: string | null
    duration?: string | null
  }
  /** Left out for an unverified program (confirmed-terms.ts). */
  cookieDays?: number
  /** Left out for an unverified program, and when the terms name none. */
  payoutMethods?: string[]
  /** Left out for an unverified program. */
  payoutMinimum?: number
  shortDescription: string
  verified: boolean
  network?: string | null
  createdAt: string
  source?: string
  /** The program's OAS before the freshness check (oasCell in oas.ts); absent while not scored. */
  oas?: OasCell
  /**
   * Commission order key, computed at build time by commissionRank: it reads
   * `kind`, which this registry leaves out. 0 for unpublished, tiered, hybrid,
   * referral and non-USD flat commissions.
   */
  commissionRank: number
  status?: "paused" | "discontinued" | "no_program"
}

export type Program = ClientProgram
export type SortOption =
  | "relevance"
  | "az"
  | "za"
  | "commission_desc"
  | "newest"

interface SearchOptions {
  query?: string
  category?: string
  commissionType?: string
  network?: string
  sort?: SortOption
  verified?: boolean
  payout?: PayoutMethodFilter
  /** Only programs whose terms set no payout minimum. */
  noMinimum?: boolean
  /** Only programs with a cookie of LONG_COOKIE_DAYS or more. */
  longCookie?: boolean
}

// Paused, discontinued and no_program entries are not listed or ranked; their own page still renders.
// build-registry writes `status` only when it is not active. Through `unknown`:
// the committed client-registry.json can predate the columns or a field, and
// prebuild and predev regenerate it before anything reads it.
export const allPrograms = fromColumns(
  (registryData as unknown as { columns: Columns }).columns
) as unknown as ClientProgram[]
export const programs = allPrograms.filter((p) => !p.status)
export const categories = registryData.categories as string[]

export function getProgram(slug: string): ClientProgram | undefined {
  return programs.find((program) => program.slug === slug)
}

/** The OAS the program page shows, or null ("OAS in progress"): the same rule (oas-shown.ts). */
export function programOas(program: ClientProgram, today: Date = new Date()): number | null {
  return shownOas(program.oas, today)
}

/** OAS high to low, no OAS after, then commission: the server's byOas (programs.ts). */
export function byOas(a: ClientProgram, b: ClientProgram): number {
  return compareByOas(a, b, (p) => programOas(p), (p) => p.commissionRank)
}

/**
 * Commission order for the browser's sorts (/programs "Highest Commission",
 * the /rankings commission column): the order every commission surface shares
 * (commission-order.ts), on the commissionRank build-registry ships. `dir` -1
 * puts the largest first; programs it cannot rank stay last either way.
 */
export { compareText }

export function compareByCommission(a: ClientProgram, b: ClientProgram, dir = -1): number {
  return compareCommission(a, b, (p) => p.commissionRank, dir)
}

export function searchPrograms(query: string, category?: string): ClientProgram[]
export function searchPrograms(options: SearchOptions): ClientProgram[]
export function searchPrograms(
  queryOrOptions: string | SearchOptions,
  category?: string
): ClientProgram[] {
  const options =
    typeof queryOrOptions === "string"
      ? { query: queryOrOptions, category }
      : queryOrOptions
  let results = [...programs]

  if (options.category) {
    results = results.filter(
      (program) => program.category === options.category
    )
  }
  if (options.commissionType) {
    results = results.filter(
      (program) => program.commission.type === options.commissionType
    )
  }
  if (options.network) {
    results = results.filter(
      (program) => (program.network ?? IN_HOUSE) === options.network
    )
  }
  if (options.verified) {
    results = results.filter((program) => program.verified)
  }
  // Payout and cookie fields ship for confirmed terms only, so these keep unverified programs out.
  if (options.payout) {
    const filter = options.payout
    results = results.filter((program) => paysBy(program.payoutMethods, filter))
  }
  if (options.noMinimum) {
    results = results.filter((program) => program.payoutMinimum === 0)
  }
  if (options.longCookie) {
    results = results.filter((program) => (program.cookieDays ?? 0) >= LONG_COOKIE_DAYS)
  }
  // As in programs.ts: matches of the query as one string rank ahead of those with only its words.
  const asTyped = new Set<string>()
  if (options.query) {
    const query = options.query.toLowerCase()
    const everyWord = everyWordMatcher(options.query)
    for (const program of results) {
      if (
        program.name.toLowerCase().includes(query) ||
        program.shortDescription.toLowerCase().includes(query) ||
        program.tags.some((tag) => tag.includes(query)) ||
        program.category.toLowerCase().includes(query)
      ) asTyped.add(program.slug)
    }
    results = results.filter(
      (program) =>
        asTyped.has(program.slug) ||
        everyWord(() => [program.name, program.shortDescription, program.category, ...program.tags])
    )
  }

  switch (options.sort ?? "relevance") {
    case "az":
      return results.sort((a, b) => compareText(a.name, b.name))
    case "za":
      return results.sort((a, b) => compareText(b.name, a.name))
    case "commission_desc":
      return results.sort((a, b) => compareByCommission(a, b))
    case "newest": {
      const sourceWeight: Record<string, number> = {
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
      return results.sort(
        (a, b) =>
          compareText(b.createdAt, a.createdAt) ||
          (sourceWeight[b.source ?? ""] ?? 2) -
            (sourceWeight[a.source ?? ""] ?? 2) ||
          byOas(a, b)
      )
    }
    default:
      if (!options.query) {
        return results.sort(byOas)
      }
      {
        const query = options.query.toLowerCase()
        return results.sort(
          (a, b) =>
            Number(b.name.toLowerCase().includes(query)) -
              Number(a.name.toLowerCase().includes(query)) ||
            Number(asTyped.has(b.slug)) - Number(asTyped.has(a.slug)) ||
            byOas(a, b)
        )
      }
  }
}

export const commissionTypes = [
  ...new Set(programs.map((program) => program.commission.type)),
]
export const categoryCounts = Object.fromEntries(
  categories.map((category) => [
    category,
    programs.filter((program) => program.category === category).length,
  ])
)
export const networks = [
  ...new Set(programs.map((program) => program.network ?? IN_HOUSE)),
].sort()
export const networkCounts = Object.fromEntries(
  networks.map((network) => [
    network,
    programs.filter(
      (program) => (program.network ?? IN_HOUSE) === network
    ).length,
  ])
)
