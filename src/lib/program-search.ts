import { type CommissionOrdered, compareCommission, compareText } from "./commission-order"
import { NOT_ON_RECORD } from "./network-meta"
import { compareByOas } from "./oas-shown"
import { matchQuery, type SearchFields, wordsOnly } from "./query-match"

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
  /** What a words-only query reads: the labels, and the sentences a reader sees. */
  fields: (p: P) => SearchFields
  /** Whether a query with a number or a sign, in lower case, is in the program's sentences. */
  typed: (p: P, query: string) => boolean
  oas: (p: P, today: Date) => number | null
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
  let results = [...items]
  if (category) results = results.filter((p) => p.category === category)
  if (commissionType) results = results.filter((p) => p.commission.type === commissionType)
  if (network) results = results.filter((p) => (p.network ?? NOT_ON_RECORD) === network)
  if (verified) results = results.filter((p) => p.verified)

  let rank: (p: P) => number
  if (query && !wordsOnly(query)) {
    const q = query.toLowerCase()
    const named = (p: P) => p.name.toLowerCase().includes(q)
    results = results.filter(
      (p) => named(p) || p.category.toLowerCase().includes(q) || p.tags.some((t) => t.includes(q)) || reader.typed(p, q)
    )
    rank = (p) => (named(p) ? 0 : 1)
  } else {
    ({ results, rank } = matchQuery(results, query, reader.fields))
  }

  // Each score is read once, as of one moment: a sort asks for it many times.
  const byOas = () => {
    const today = new Date()
    const scores = new Map(results.map((p) => [p, reader.oas(p, today)]))
    return (a: P, b: P) => compareByOas(a, b, (p) => scores.get(p) ?? null, reader.commissionRank)
  }
  switch (sort) {
    case "az":
      return results.sort((a, b) => compareText(a.name, b.name))
    case "za":
      return results.sort((a, b) => compareText(b.name, a.name))
    case "commission_desc":
      return results.sort((a, b) => compareCommission(a, b, reader.commissionRank))
    case "newest": {
      const weight = (p: P) => SOURCE_WEIGHT[p.source ?? ""] ?? 2
      const oas = byOas()
      return results.sort((a, b) => compareText(b.createdAt ?? "", a.createdAt ?? "") || weight(b) - weight(a) || oas(a, b))
    }
    // The page passes ?sort= on unchecked, so an unknown value means relevance.
    default: {
      const oas = byOas()
      return results.sort((a, b) => rank(a) - rank(b) || oas(a, b))
    }
  }
}
