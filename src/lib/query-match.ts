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

/**
 * Whether every word of a query of several words appears in a program's text,
 * in any order and any field: "AI video tools" finds a program tagged "video"
 * in the AI category. Each caller adds this to its own match of the query as
 * one string, which stays as it was; a query of one word, "copy.ai" and
 * "developer-tools" included, never matches here. Words match whole, the
 * plurals above aside, so "ai" does not find "email", and "ads"
 * does not find "ad-free" unless the query has "free" in it. The fields come as
 * a function, so a query of one word never builds them.
 */
export function everyWordMatcher(query: string): (fields: () => string[]) => boolean {
  const words = /\s/.test(query.trim()) ? query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean) : []
  if (words.length < 2) return () => false
  const without = words.includes("free") ? "" : "(?!-free)"
  const edge = "[^\\p{L}\\p{N}]"
  const patterns = words.map((word) => new RegExp(`(?:^|${edge})${singularOrPlural(word)}${without}(?:$|${edge})`, "u"))
  return (fields) => {
    const text = fields().join("\n").toLowerCase()
    return patterns.every((pattern) => pattern.test(text))
  }
}
