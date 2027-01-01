/** Pairs a final "s" separates by meaning, not by number. */
const NOT_PLURAL = new Set(["new", "news", "canva", "canvas", "short", "shorts"])

/**
 * A pattern for a word and its plural: "tool" and "tools", "app" and "apps".
 * Very short words stay as typed, because "ios" is not two "io", nor "ats" an
 * "at"; "ad" and "ads" are the exception people search for.
 */
function singularOrPlural(word: string): string {
  if (word === "ad" || word === "ads") return "ads?"
  if (NOT_PLURAL.has(word) || word.length < 3 || (word.length === 3 && word.endsWith("s"))) return word
  return `${word.replace(/([^s])s$/, "$1")}s?`
}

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
  const patterns = words.map((word) => new RegExp(`(?:^|${edge})${singularOrPlural(word)}(?:$|${edge})`, "u"))
  return (fields) => {
    const text = fields.join("\n").toLowerCase()
    return patterns.every((pattern) => pattern.test(text))
  }
}
