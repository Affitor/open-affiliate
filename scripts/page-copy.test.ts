/**
 * Hand-written titles and descriptions (src/lib/page-copy.ts): they hold while the terms they
 * state hold, and give way to the generated text when a term changes. Needs registry.json:
 * run `npm run registry:build` first.
 *
 * Run with `npx tsx --test scripts/page-copy.test.ts`.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { getRelatedPrograms, ProgramCompare } from "../src/components/related-programs"
import { generateMetadata } from "../src/app/programs/[slug]/page"
import { ALSO_COMPARE, alsoCompare, PAGE_COPY, pageDescription, pageTitle, termsKey } from "../src/lib/page-copy"
import { seoDescription, seoTitle } from "../src/lib/program-seo"
import { getProgram, isLive, programs, type Program } from "../src/lib/programs"

const ACME: Program = {
  ...programs[0],
  slug: "acme-page-copy-fixture",
  name: "Acme",
  status: "active",
  verified: true,
  lastVerifiedAt: "2026-10-12",
  commission: { type: "one-time", rate: "50%", mode: "percentage", value: 50, currency: "USD", duration: null, conditions: "50% of the first invoice." },
  cookieDays: 30,
  payout: { minimum: 25, currency: "USD", frequency: "monthly", methods: ["paypal"] },
  restrictions: ["No paid ads"],
  network: "impact",
  approvalTime: "2 days",
}

function withCopy(run: () => void) {
  PAGE_COPY[ACME.slug] = {
    title: "Written title",
    description: "Written description",
    reads: ["cookieDays", "payout", "restrictions", "network", "approvalTime"],
    seen: termsKey(ACME, ["cookieDays", "payout", "restrictions", "network", "approvalTime"]),
  }
  try { run() } finally { delete PAGE_COPY[ACME.slug] }
}
const written = (p: Program) => pageTitle(p) === "Written title" && pageDescription(p) === "Written description"
const generated = (p: Program) => pageTitle(p) === seoTitle(p) && pageDescription(p) === seoDescription(p)

test("a written text survives a new verification date", () => withCopy(() => {
  assert.ok(written(ACME))
  assert.ok(written({ ...ACME, lastVerifiedAt: "2027-01-09", updatedAt: "2027-01-09" }))
}))

test("a written text gives way when a term it states changes", () => withCopy(() => {
  const changed: Partial<Program>[] = [
    { commission: { ...ACME.commission, value: 40, rate: "40%" } },
    { commission: { ...ACME.commission, conditions: "50% of the first invoice, up to $100." } },
    { commission: { ...ACME.commission, duration: "12 months" } },
    { cookieDays: 60 },
    { cookieDays: undefined },
    { payout: { ...ACME.payout, minimum: 50 } },
    { payout: { ...ACME.payout, methods: ["bank"] } },
    { restrictions: [] },
    { network: "awin" },
    { approvalTime: "5 days" },
    { verified: false },
    { status: "paused" },
    { status: "discontinued" },
  ]
  for (const c of changed) assert.ok(generated({ ...ACME, ...c }), JSON.stringify(c))
}))

test("a field the text does not state can change without losing the text", () => {
  PAGE_COPY[ACME.slug] = { description: "Written description", reads: [], seen: termsKey(ACME, []) }
  try {
    const p = { ...ACME, cookieDays: 60 }
    assert.equal(pageDescription(p), "Written description")
    assert.equal(pageTitle(p), seoTitle(p), "no written title: the generated one stays")
  } finally { delete PAGE_COPY[ACME.slug] }
})

test("written texts fit a search result and name a real program", () => {
  for (const [slug, c] of Object.entries(PAGE_COPY)) {
    const p = getProgram(slug)
    assert.ok(p, slug)
    assert.ok(c.description.length >= 120 && c.description.length <= 155, `${slug}: description ${c.description.length}`)
    if (c.title) assert.ok(c.title.length <= 60 && c.title.startsWith(`${p.name} Affiliate Program: `), `${slug}: ${c.title}`)
  }
})

test("every page outside the list keeps its generated text", () => {
  for (const p of programs) if (!Object.hasOwn(PAGE_COPY, p.slug)) assert.ok(generated(p), p.slug)
})

test("extra comparison rows come after the picked ones, live programs only", () => {
  for (const [slug, targets] of Object.entries(ALSO_COMPARE)) {
    const source = getProgram(slug)
    assert.ok(source, slug)
    for (const t of targets) assert.ok(getProgram(t), `${slug} → ${t}`)
    const picked = getRelatedPrograms(source)
    const rows = [...renderToStaticMarkup(createElement(ProgramCompare, { current: source, title: "x" })).matchAll(/href="\/programs\/([^"]+)"/g)].map((m) => m[1])
    const extra = isLive(source) ? targets.filter((t) => isLive(getProgram(t)!) && !picked.some((p) => p.slug === t)) : []
    assert.deepEqual(rows, [...picked.map((p) => p.slug), ...extra], slug)
    assert.deepEqual(alsoCompare({ ...source, status: "paused" }, picked), [], `${slug} paused`)
  }
})

test("the program page serves the written text, in its title, description and share card", async () => {
  for (const slug of Object.keys(PAGE_COPY)) {
    const p = getProgram(slug)!
    const meta = await generateMetadata({ params: Promise.resolve({ slug }) })
    assert.deepEqual([meta.title, meta.description], [pageTitle(p), pageDescription(p)], slug)
    assert.equal(meta.openGraph?.description, pageDescription(p), slug)
  }
})
