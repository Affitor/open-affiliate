/**
 * One phrase for figure, payment type and length, each said once. Needs registry.json:
 * run `npm run registry:build` first.
 *
 * Run with `npx tsx --test scripts/commission-words.test.ts`.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { termsPreview } from "../src/components/claims/program-fields"
import { termsText } from "../src/lib/best-lists"
import { EMPTY_VALUES } from "../src/lib/claims/form"
import { commissionWords } from "../src/lib/commission-mode"
import { earningPhrase } from "../src/lib/program-seo"
import { livePrograms } from "../src/lib/programs"

test("figure, type and length are each said once", () => {
  const cases: [string, string | null, string | null, string][] = [
    ["30%", "recurring", "12 months", "30% recurring for 12 months"],
    ["30%", "recurring", null, "30% recurring"],
    ["$50", "one-time", null, "$50 one-time"],
    ["30% recurring", "recurring", "12 months", "30% recurring for 12 months"],
    ["20% for 12 months", "recurring", "12 months", "20% for 12 months"],
    ["20% for one year", "recurring", "12 months", "20% for one year"],
    ["50% for six months, then 25% for life", "recurring", "lifetime", "50% for six months, then 25% for life"],
    ["30% recurring + 5% bonus", "recurring", "lifetime", "30% recurring + 5% bonus, for lifetime"],
    ["20%", "recurring", "For as long as the customer stays", "20% recurring for as long as the customer stays"],
    ["15%-50% tiered", "tiered", null, "15%-50% tiered"],
  ]
  for (const [amount, type, duration, want] of cases) assert.equal(commissionWords(amount, type, duration), want)
})

test("a length the figure states for something else is still added", () => {
  assert.equal(commissionWords("40% for 3 months, then 20%", "recurring", "12 months"), "40% for 3 months, then 20% recurring for 12 months")
  assert.equal(commissionWords("40% of the first year, plus 30%", "recurring", "12 months"), "40% of the first year, plus 30% recurring for 12 months")
  assert.equal(commissionWords("20% for 12 months", "recurring", "2 months"), "20% for 12 months recurring for 2 months")
})

test("no live program repeats its payment type or its length", () => {
  for (const p of livePrograms) {
    for (const text of [earningPhrase(p) ?? "", termsText(p), commissionWords(String(p.commission.rate), p.commission.type, p.commission.duration)]) {
      assert.doesNotMatch(text, /\b(recurring|tiered|hybrid|one-time|for) \1\b/i, `${p.slug}: ${text}`)
      if (p.commission.duration) assert.ok(text.split(`for ${p.commission.duration}`).length <= 2, `${p.slug}: ${text}`)
    }
  }
})

test("the claim form previews a range with both ends, in the program's currency", () => {
  const preview = (v: object) => termsPreview({ ...EMPTY_VALUES, type: "one-time", ...v }).split(" · ")[0]
  assert.equal(preview({ rate: "$15 to $1,000", currency: "USD" }), "$15 to $1,000 one-time")
  assert.equal(preview({ rate: "up to 30%", type: "recurring", duration: "12 months" }), "up to 30% recurring for 12 months")
  assert.equal(preview({ rate: "$50", currency: "AUD" }), "A$50 one-time")
})
