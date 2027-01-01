/** Words that end in "s" and are not the plural of the word without it. */
const NOT_PLURAL = new Set(["new", "news"])

/**
 * Whether every word of a query of several words appears in a program's text,
 * in any order and any field: "AI video tools" finds a program tagged "video"
 * in the AI category. Each caller adds this to its own match of the query as
 * one string, which stays as it was; a query of one word, "copy.ai" and
 * "developer-tools" included, never matches here. Words match whole, a plural
 * "s" aside, so "ai" does not find "email".
 */
export function everyWordMatcher(query: string): (fields: string[]) => boolean {
  const words = /\s/.test(query.trim()) ? query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean) : []
  if (words.length < 2) return () => false
  const edge = "[^\\p{L}\\p{N}]"
  const patterns = words.map((word) => {
    const plural = NOT_PLURAL.has(word) ? word : `${word.length > 2 ? word.replace(/([^s])s$/, "$1") : word}s?`
    return new RegExp(`(?:^|${edge})${plural}(?:$|${edge})`, "u")
  })
  return (fields) => {
    const text = fields.join("\n").toLowerCase()
    return patterns.every((pattern) => pattern.test(text))
  }
}
