/**
 * Whether a program's text matches a search. The whole query anywhere is a
 * match, as it always was; a query of several words also matches when every
 * word appears, in any order and any field ("AI video tools" finds a program
 * tagged "video" in the AI category). Words match whole, a plural "s" aside,
 * so "ai" does not find "email".
 */
export function queryMatcher(query: string): (fields: string[]) => boolean {
  const q = query.toLowerCase()
  const words = q.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const phrase = (fields: string[]) => fields.some((f) => f.toLowerCase().includes(q))
  // One word as typed, "copy.ai" and "developer-tools" included, matches as it always did.
  if (words.length < 2 || !/\s/.test(q.trim())) return phrase
  const singular = (w: string) => (w.length > 3 ? w.replace(/s$/, "") : w)
  const wanted = words.map(singular)
  return (fields) => {
    if (phrase(fields)) return true
    const have = new Set(fields.flatMap((f) => f.toLowerCase().split(/[^\p{L}\p{N}]+/u)).map(singular))
    return wanted.every((w) => have.has(w))
  }
}
