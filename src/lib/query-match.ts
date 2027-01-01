/**
 * Words whose plural means the same thing in a search. A fixed list, because a
 * final "s" often changes the meaning: Windows and a cookie window, iOS and io,
 * Teams and a team, news and new. Any other word matches only as typed.
 */
const PLURALS = new Set(["ad", "agent", "app", "brand", "creator", "developer", "llm", "tool", "video", "workflow"])

/** A pattern for a word, and for its other number when it is in PLURALS. */
function singularOrPlural(word: string): string {
  const singular = word.replace(/s$/, "")
  return PLURALS.has(singular) ? `${singular}s?` : word
}

/** A pattern that finds one word of a query in lowercase text, whole. */
function wordPattern(word: string, next: string | undefined): RegExp {
  // "ad free" as typed also finds "ad-free"; "ads free" does not.
  const forms = `${singularOrPlural(word)}(?!-free)${next === "free" ? `|${word}` : ""}`
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${forms})(?:$|[^\\p{L}\\p{N}])`, "u")
}

/** The text one search reads: the name first, then the other fields, as a reader sees them. */
export type SearchFields = [name: string, ...others: string[]]

/**
 * Words only: letters and spaces. Any other character can carry the meaning
 * ("20%", "C++", "AI-free"), and as loose words "$20" would find "20%". Each
 * search keeps its plain match, the query as typed, for a query that is not
 * words only; the others go through matchQuery.
 */
export function wordsOnly(query: string): boolean {
  return /^\p{L}[\p{L}\s]*$/u.test(query.trim())
}

/**
 * The one match every search shares for a wordsOnly query: the REST API, the hosted MCP server and
 * the /programs page. It gives a program's rank for a query, or null for no match:
 *
 *   0  the query, as one string, is in the name
 *   1  the query, as one string, is in another field
 *   2  every word of it is in the text, in any order and any field, so
 *      "AI video tools" finds a program tagged "video" in the AI category
 *
 * Rank 2 needs a query of several words. Words match whole, the plurals above
 * aside, so "ai" does not find "email". A word before "-free" means the opposite: "ads" does not find
 * "ad-free" unless the query says "ad free".
 */
export function queryRanker(query: string): (fields: SearchFields) => 0 | 1 | 2 | null {
  const q = query.toLowerCase()
  const split = q.trim().split(/\s+/)
  const words = split.length > 1 ? split : []
  const patterns = words.map((word, i) => wordPattern(word, words[i + 1]))
  return (fields) => {
    const text = fields.map((field) => field.toLowerCase())
    if (text[0].includes(q)) return 0
    if (text.some((field) => field.includes(q))) return 1
    if (patterns.length === 0) return null
    const all = text.join("\n")
    return patterns.every((pattern) => pattern.test(all)) ? 2 : null
  }
}

/** The items a query finds, with each one's rank for the relevance order. No query: every item, all ranked alike. */
export function matchQuery<T>(items: T[], query: string | undefined, fields: (item: T) => SearchFields): { results: T[]; rank: (item: T) => number } {
  if (!query) return { results: items, rank: () => 0 }
  const rankOf = queryRanker(query)
  const ranks = new Map<T, number>()
  for (const item of items) {
    const rank = rankOf(fields(item))
    if (rank !== null) ranks.set(item, rank)
  }
  return { results: items.filter((item) => ranks.has(item)), rank: (item) => ranks.get(item)! }
}
