/**
 * A payout minimum is written in the program's own payout currency on every
 * surface that prints it: "$50" for US dollars, "50 EUR" for anything else, "no
 * minimum" for zero, and dollars when no currency is stored (the schema default).
 * /programs/kalyvox once read "Net 30, from a $50 minimum" for terms of 50 EUR.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import AFFITOR from "./sync-affitor.config.json"
import { minimumAmount, payoutMinText } from "../src/lib/rankings-terms"
import { payoutText as pagePayout } from "../src/lib/program-page"
import { buildFaq, seoDescription } from "../src/lib/program-seo"
import { payoutText as postPayout } from "../src/lib/best-posts"
import { payoutText as cliPayout } from "../packages/cli/src/format"
import { getProgram, programs, termsConfirmed, type Program } from "../src/lib/programs"

const base = getProgram("kalyvox")!
const withPayout = (payout: Program["payout"]): Program => ({ ...base, payout })

const EUR = withPayout({ minimum: 50, currency: "EUR", frequency: "net-30" })
const USD = withPayout({ minimum: 50, currency: "USD", frequency: "monthly" })
const ZERO = withPayout({ minimum: 0, currency: "EUR", frequency: "monthly" })
const NO_CURRENCY = withPayout({ minimum: 50, frequency: "monthly" })

test("the amount: dollars for USD or no currency, the code after the figure otherwise", () => {
  assert.equal(minimumAmount(50, "EUR"), "50 EUR")
  assert.equal(minimumAmount(50, "USD"), "$50")
  assert.equal(minimumAmount(50, undefined), "$50")
  assert.equal(minimumAmount(50, null), "$50")
  assert.equal(minimumAmount(1000, "AUD"), "1,000 AUD")
  assert.equal(payoutMinText(0, "EUR"), "None")
})

test("program page payout row and 'You get paid' step", () => {
  assert.equal(pagePayout(EUR), "Net 30, from a 50 EUR minimum")
  assert.equal(pagePayout(USD), "Monthly, from a $50 minimum")
  assert.equal(pagePayout(ZERO), "Monthly, no minimum")
  assert.equal(pagePayout(NO_CURRENCY), "Monthly, from a $50 minimum")
  assert.equal(pagePayout(withPayout({ minimum: 40, currency: "EUR" })), "From a 40 EUR minimum")
})

test("meta description and FAQ answer", () => {
  assert.ok(seoDescription(EUR).includes("50 EUR minimum payout"), seoDescription(EUR))
  assert.ok(!seoDescription(EUR).includes("$50"))
  assert.ok(seoDescription(NO_CURRENCY).includes("$50 minimum payout"))
  const paid = (p: Program) => buildFaq(p).find((f) => f.q.startsWith("When do"))?.a ?? ""
  assert.ok(paid(EUR).includes("once you reach the 50 EUR minimum"), paid(EUR))
  assert.ok(paid(USD).includes("once you reach the $50 minimum"), paid(USD))
  assert.ok(!paid(ZERO).includes("minimum"), paid(ZERO))
})

test("best-list and guide program blocks", () => {
  assert.equal(postPayout(EUR), "Net 30, 50 EUR minimum")
  assert.equal(postPayout(USD), "Monthly, $50 minimum")
  assert.equal(postPayout(ZERO), "Monthly, no minimum")
  assert.equal(postPayout(NO_CURRENCY), "Monthly, $50 minimum")
})

test("CLI info line", () => {
  assert.equal(cliPayout({ verified: true, payout: { minimum: 50, currency: "EUR", frequency: "net-30" } }), "50 EUR min / net-30")
  assert.equal(cliPayout({ verified: true, payout: { minimum: 50, currency: "USD", frequency: "monthly" } }), "$50 min / monthly")
  assert.equal(cliPayout({ verified: true, payout: { minimum: 0, currency: "USD" } }), "$0 min")
  assert.equal(cliPayout({ verified: true, payout: { minimum: 50 } }), "$50 min")
})

test("no verified program in another currency shows a dollar minimum", () => {
  const foreign = programs.filter((p) => termsConfirmed(p) && p.payout.minimum && p.payout.currency && p.payout.currency !== "USD")
  assert.ok(foreign.length >= 3, `expected verified non-USD minimums, found ${foreign.length}`)
  for (const p of foreign) {
    const want = `${p.payout.minimum!.toLocaleString("en-US")} ${p.payout.currency}`
    assert.ok(pagePayout(p)?.includes(want), `${p.slug}: ${pagePayout(p)}`)
    assert.ok(!pagePayout(p)?.includes("$"), `${p.slug}: ${pagePayout(p)}`)
    assert.ok(postPayout(p).includes(want), `${p.slug}: ${postPayout(p)}`)
  }
})

// ---------- Affitor pays on request ----------
// Affitor pays when the partner requests a withdrawal, so no Affitor page may
// say that reaching the $20 minimum pays by itself: not in the listing's own
// text, and not in the FAQ the page writes from payout.minimum (98 pages said
// "Net 30 by wise or bank, once you reach the $20 minimum").
const MINIMUM = /\$\s?\d|\b(?:minimum|threshold)\b/i
const REACHED = /\breach(?:es|ed|ing)?\b(?!\s+out\b)|\bpays? out (?:from|at|once|when)\b/i
const ON_REQUEST = /\b(?:request|withdraw)/i

/** The sentences of a text that tie being paid to reaching the minimum, with no word of a request. */
const paysByItself = (text: string): string[] =>
  text.split(/(?<=[.!?])\s+/).filter((s) => MINIMUM.test(s) && REACHED.test(s) && !ON_REQUEST.test(s))

const strings = (v: unknown): string[] =>
  typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : []

test("the wording check catches each form and leaves the right ones alone", () => {
  for (const said of [
    "Commissions are held 15 days after the sale, then paid once you reach the $20 minimum.",
    "Affitor holds each commission for 30 days and pays out from $20, combined across programs.",
    "Paid once the $20 minimum is reached.",
    "Payouts are sent when you reach $20.",
    "Paid after reaching the $20 minimum.",
    "Net 30 by wise or bank, once you reach the $20 minimum.",
  ]) assert.equal(paysByItself(said).length, 1, said)
  for (const fine of [
    AFFITOR.network_terms.payout_conditions,
    "Withdrawals are on request, once $20 is available across all your Affitor programs.",
    "The $20 minimum is combined across all your Affitor programs.",
    "You are paid when you reach out to us.",
  ]) assert.deepEqual(paysByItself(fine), [], fine)
})

test("no Affitor listing, or the FAQ on its page, says the minimum pays by itself", () => {
  const affitor = programs.filter((p) => p.network === "affitor")
  assert.ok(affitor.length > 50)
  assert.deepEqual(affitor.flatMap((p) => strings([p, buildFaq(p)]).flatMap(paysByItself).map((s) => `${p.slug}: ${s}`)), [])
})

test("the FAQ words the minimum as a request on Affitor, and as before elsewhere", () => {
  const paid = (slug: string) => buildFaq(getProgram(slug)!).find((f) => f.q.startsWith("When do"))?.a
  assert.equal(paid("appshotter"), "Net 30 by wise or bank, when you request a withdrawal with at least $20 ready.")
  assert.match(paid("kalyvox") ?? "", /once you reach the 50 EUR minimum/)
})
