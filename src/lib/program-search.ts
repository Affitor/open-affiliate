import { type CommissionOrdered, compareCommission, compareText } from "./commission-order"
import { NOT_ON_RECORD } from "./network-meta"
import { compareByOas } from "./oas-shown"
import { matchQuery, wordsOnly } from "./query-match"

export type SortOption = "relevance" | "az" | "za" | "commission_desc" | "newest"

/** The filters and sorts every search has. */
export interface BaseSearchOptions {
  query?: string
  category?: string
  commissionType?: string
  network?: string
  sort?: SortOption
  verified?: boolean
}

interface Searchable extends CommissionOrdered {
  category: string
  tags: string[]
  network?: string | null
  verified: boolean
  createdAt?: string
  source?: string
}

/** What a search needs to know of a program that the server and the browser store differently. */
export interface ProgramReader<P> {
  /** The sentences a words-only query reads: the ones a reader sees. */
  sentences: (p: P) => string[]
  /** The sentences a query with a number or a sign is matched in, as typed. */
  typedSentences: (p: P) => string[]
  oas: (p: P) => number | null
  commissionRank: (p: P) => number
}

/**
 * Many programs share the backfill date 2026-04-18, so "newest" breaks ties by
 * source: batches added one by one (community, yc-directory) come before the
 * first bulk imports (partnerstack-api, legacy). Higher is newer; 2 when unlisted.
 */
const SOURCE_WEIGHT: Record<string, number> = {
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

/**
 * The one search behind the REST API, the hosted MCP server and the /programs
 * page: filters, match and order. Returns a new list; `items` keeps its order.
 */
export function findPrograms<P extends Searchable>(items: readonly P[], options: BaseSearchOptions, reader: ProgramReader<P>): P[] {
  const { query, category, commissionType, network, verified, sort } = options
  let results = items.filter(
    (p) =>
      (!category || p.category === category) &&
      (!commissionType || p.commission.type === commissionType) &&
      (!network || (p.network ?? NOT_ON_RECORD) === network) &&
      (!verified || p.verified)
  )

  let rank: (p: P) => number
  if (query && !wordsOnly(query)) {
    const q = query.toLowerCase()
    const named = (p: P) => p.name.toLowerCase().includes(q)
    results = results.filter(
      (p) => named(p) || p.category.toLowerCase().includes(q) || p.tags.some((t) => t.includes(q)) || reader.typedSentences(p).some((s) => s.toLowerCase().includes(q))
    )
    rank = (p) => (named(p) ? 0 : 1)
  } else {
    ({ results, rank } = matchQuery(results, query, (p) => ({ labels: [p.name, p.category, ...p.tags], sentences: reader.sentences(p) })))
  }

  // Each score is read once: a sort asks for it many times.
  const scores = new Map<P, number | null>()
  const oas = (p: P) => {
    if (!scores.has(p)) scores.set(p, reader.oas(p))
    return scores.get(p)!
  }
  const byOas = (a: P, b: P) => compareByOas(a, b, oas, reader.commissionRank)
  const weight = (p: P) => SOURCE_WEIGHT[p.source ?? ""] ?? 2
  const relevance = (a: P, b: P) => rank(a) - rank(b) || byOas(a, b)
  // The page passes ?sort= on unchecked, so an unknown value means relevance.
  const orders = new Map<string | undefined, typeof relevance>([
    ["az", (a, b) => compareText(a.name, b.name)],
    ["za", (a, b) => compareText(b.name, a.name)],
    ["commission_desc", (a, b) => compareCommission(a, b, reader.commissionRank)],
    ["newest", (a, b) => compareText(b.createdAt ?? "", a.createdAt ?? "") || weight(b) - weight(a) || byOas(a, b)],
  ])
  return results.sort(orders.get(sort) ?? relevance)
}
