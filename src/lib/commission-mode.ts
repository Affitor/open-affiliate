export type CommissionMode = "percentage" | "flat" | "tiered" | "hybrid" | "unknown"
export type ParsedCommission = { mode: CommissionMode; value: number | null; why: string }

/**
 * Read `commission.mode` and `commission.value` from the free-text rate.
 * Moved here from scripts/migrate-commission.ts so the claim owner panel can
 * preview its reading with the same rules; the script keeps its per-program
 * rulings for bare numbers and calls this for everything else.
 */
export function parseCommissionMode(raw: string): ParsedCommission {
  const r = raw.trim()

  if (!r || /^(varies|unknown|n\/a|tbd)$/i.test(r)) {
    return { mode: "unknown", value: null, why: "no figure recorded" }
  }

  // A bare number carries no unit and cannot be read without evidence.
  if (/^\d+(\.\d+)?$/.test(r)) {
    return { mode: "unknown", value: null, why: "bare number with no unit and no ruling" }
  }

  const hasPct = /%/.test(r)
  const hasDollar = /\$/.test(r)

  // Both symbols means two components — a flat bounty plus a share, or a choice
  // between them. Neither number alone describes the deal.
  if (hasPct && hasDollar) {
    const pct = r.match(/(\d+(?:\.\d+)?)\s*%/)
    return {
      mode: "hybrid",
      value: pct ? parseFloat(pct[1]) : null,
      why: "contains both a flat amount and a percentage",
    }
  }

  if (hasPct) {
    // "20-30%" and "75-125% CPA + 25% annual" — a band, not a single rate.
    // Take the top of the band, which is what a reader compares on, and say so.
    const range = r.match(/(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*%/)
    if (range) {
      return { mode: "tiered", value: parseFloat(range[2]), why: "range, using the upper bound" }
    }
    const one = r.match(/(\d+(?:\.\d+)?)\s*%/)
    if (one) {
      return { mode: "percentage", value: parseFloat(one[1]), why: "single percentage" }
    }
  }

  if (hasDollar) {
    const range = r.match(/\$\s*(\d[\d,]*(?:\.\d+)?)\s*[-–]\s*\$?\s*(\d[\d,]*(?:\.\d+)?)/)
    if (range) {
      return {
        mode: "tiered",
        value: parseFloat(range[2].replace(/,/g, "")),
        why: "flat range, using the upper bound",
      }
    }
    const one = r.match(/\$\s*(\d[\d,]*(?:\.\d+)?)/)
    if (one) {
      return { mode: "flat", value: parseFloat(one[1].replace(/,/g, "")), why: "single flat amount" }
    }
  }

  return { mode: "unknown", value: null, why: "unrecognised format" }
}

/** Keep a percentage qualifier as stored; a missing value never becomes a claim. */
export function formatPercentage(rate: string | number | null | undefined, value: number | null | undefined): string {
  if (value == null) return "Not published"
  if (typeof rate !== "string") return `${value}%`
  const stored = rate.trim()
  return /\d/.test(stored) && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?\s*%?$/i.test(stored)
    ? stored
    : `${value}%`
}

type FlatCommission = { mode?: string | null; rate?: string | number | null; value?: number | null; currency?: string | null }

/** The two ends of a flat rate that states a range or a choice: "$15 to $1,000", "$50 or $150", "$100 to $200+". */
function rangeEnds(rate: FlatCommission["rate"]): { low: string; word: "to" | "or"; high: string } | null {
  const m = /^\s*(?:from\s+)?[$€£]?(\d(?:[\d,.]*\d)?)\s*(to|or|-|–)\s*[$€£]?(\d(?:[\d,.]*\d)?\+?)(?![\d,.]*\s*%)/i.exec(String(rate ?? ""))
  return m && { low: m[1], word: m[2].toLowerCase() === "or" ? "or" : "to", high: m[3] }
}

/** True when a flat rate states two amounts, where the stored value holds one of them. */
export function isFlatRange(c: FlatCommission): boolean {
  return c.mode === "flat" && c.value != null && rangeEnds(c.rate) !== null
}

/**
 * The stored rate without the customer it is paid for: "$200 per qualified host"
 * is $200 for each referred customer, as plain a figure as "$200". A lead or a
 * demo call is not a customer, so those keep their unit.
 */
export function withoutCustomerUnit(rate: string): string {
  return rate.replace(/\s+per (?:(?:new|qualified|referred) )*(?:host|business|customer)$/i, "")
}

/**
 * A flat amount in the program's own currency: "$250", "€200", "A$100", "$20 in
 * credits", or both ends of a range. With no currency the stored rate as the
 * source wrote it, never an assumed dollar sign.
 */
export function formatFlat(c: FlatCommission): string {
  if (c.value == null) return "Not published"
  const code = c.currency?.trim().toUpperCase()
  if (!code) return String(c.rate ?? "").trim() || "Not published"
  const credits = /credit/i.test(String(c.rate)) ? " in credits" : ""
  // "up to $350" is a ceiling, "from £10" a floor: the figure alone would promise more or less than the source.
  const qualifier = String(c.rate ?? "").match(/^\s*(up to|from|at least)\b/i)?.[1].toLowerCase()
  const q = qualifier ? `${qualifier} ` : ""
  const ends = rangeEnds(c.rate)
  const range = (mark: string) => ends && `${mark}${ends.low} ${ends.word} ${mark}${ends.high}${credits}`
  if (code === "USD") return range("$") ?? `${q}$${c.value.toLocaleString()}${credits}`
  try {
    const amount = new Intl.NumberFormat("en-US", { style: "currency", currency: code, minimumFractionDigits: 0, maximumFractionDigits: 3 }).format(c.value).replace(/ /g, " ")
    return range(amount.replace(/\d.*$/, "")) ?? `${q}${amount}${credits}`
  } catch {
    return `${q}${c.value.toLocaleString()} ${code}${credits}`
  }
}

/** True when the figure already says how long it is paid: "20% for one year" for 12 months, "50%, then 25% for life" for lifetime. */
export function saysLength(amount: string, duration: string | null | undefined): boolean {
  const d = duration?.trim().toLowerCase()
  if (!d) return false
  const text = amount.toLowerCase()
  if (d === "lifetime") return /\blifetime\b|\bfor life\b/.test(text)
  if (d === "12 months" && /\bfor (?:the )?(?:first|one|1) year\b/.test(text)) return true
  return text.includes(`for ${d}`) || text.includes(`for the first ${d}`)
}

/**
 * Figure, payment type and length in one phrase, each said once: "30% recurring for
 * 12 months". A rate that states its own length keeps its wording, and says it repeats
 * when the figure does not: "20% for 12 months (recurring)".
 */
export function commissionWords(amount: string, type?: string | null, duration?: string | null): string {
  const saysType = !type || new RegExp(`\\b${type}\\b`, "i").test(amount)
  if (saysLength(amount, duration)) return type === "recurring" && !saysType ? `${amount} (recurring)` : amount
  const typed = saysType ? amount : `${amount} ${type}`
  const d = duration?.trim().replace(/^for /i, "")
  if (!d) return typed
  return `${typed}${!type || typed.toLowerCase().endsWith(type) ? "" : ","} for ${d}`
}
