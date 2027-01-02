import { type BaseSearchOptions, findPrograms } from "./program-search"
import { NOT_ON_RECORD } from "./network-meta"
import { fromColumns, type Columns } from "./client-columns"
import registryData from "./client-registry.json"
import { compareCommission, compareText } from "./commission-order"
import { compareByOas, shownOas, type OasCell } from "./oas-shown"
import { LONG_COOKIE_DAYS, paysBy, type PayoutMethodFilter } from "./payout-filters"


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
export type { SortOption } from "./program-search"

interface SearchOptions extends BaseSearchOptions {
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
  const { payout, noMinimum, longCookie } = options
  // Payout and cookie fields ship for confirmed terms only, so these keep unverified programs out.
  const items =
    payout || noMinimum || longCookie
      ? programs.filter(
          (program) =>
            (!payout || paysBy(program.payoutMethods, payout)) &&
            (!noMinimum || program.payoutMinimum === 0) &&
            (!longCookie || (program.cookieDays ?? 0) >= LONG_COOKIE_DAYS)
        )
      : programs
  // shortDescription is already the one a reader sees.
  return findPrograms(items, options, {
    fields: (program) => ({ labels: [program.name, program.category, ...program.tags], sentences: [program.shortDescription] }),
    typed: (program, q) => program.shortDescription.toLowerCase().includes(q),
    oas: programOas,
    commissionRank: (program) => program.commissionRank,
  })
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
  ...new Set(programs.map((program) => program.network ?? NOT_ON_RECORD)),
].sort()
export const networkCounts = Object.fromEntries(
  networks.map((network) => [
    network,
    programs.filter(
      (program) => (program.network ?? NOT_ON_RECORD) === network
    ).length,
  ])
)
