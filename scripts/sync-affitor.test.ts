import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { test } from "node:test"
import { parse, parseDocument } from "yaml"
import {
  MAX_PAUSES,
  affitorConditions,
  affitorNotFound,
  affitorTerms,
  brandName,
  checkReadBack,
  checkSchema,
  networkRestrictions,
  httpJson,
  run,
  slugify,
  type AffitorProgram,
  type Edit,
  type FetchJson,
} from "./sync-affitor"
import { networkHowToJoin, networkKind, networkName } from "../src/lib/programs"
import config from "./sync-affitor.config.json"

/** What the sync writes for a 15-day hold: a hold, then the network's withdrawal rules. */
/** A listing's commission.conditions lines, however the YAML folds them. */
const conditionsBlock = (yaml: string): string => yaml.match(/^  conditions:.*\n(?: {4,}.*\n)*/m)![0]
/** The listing with other conditions, written the way the sync writes YAML. */
function withConditions(yaml: string, conditions: string): string {
  const doc = parseDocument(yaml)
  doc.setIn(["commission", "conditions"], conditions)
  return doc.toString({ lineWidth: 100, flowCollectionPadding: false })
}
const HELD_15 = `Commissions are held 15 days after the sale for refunds and chargebacks. ${config.network_terms.payout_conditions}`

const LIST = "https://api.affitor.com/api/marketplace/programs"
const TODAY = "2026-10-12"
const requireCjs = createRequire(import.meta.url)

function row(slug: string, partial: Partial<AffitorProgram> = {}): AffitorProgram {
  return {
    slug,
    name: slug,
    short_description: `${slug} does one thing.`,
    software_categories: [],
    link_webpage: `https://${slug}.example`,
    cookie_window_days: 90,
    default_hold_period_days: 15,
    is_platform_program: false,
    default_policy: { commission_type: "cps_recurring", commission_rate: 20, commission_fixed: null, duration_months: 12 },
    payout_threshold: 50,
    product_rates: { state: "none", items: [] },
    full_description: {
      "b-1": { type: "heading-two", meta: { order: 1 }, value: [{ text: "How you get paid" }] },
      "b-0": { type: "paragraph", meta: { order: 0 }, value: [{ text: `${slug} measures things. It also reports them.` }] },
    },
    ...partial,
  }
}

/**
 * A fake API shaped like the real one: the list, which never carries
 * product_rates, and a detail per slug, which does.
 * `down` makes every call fail; `list` and `details` override a response.
 */
function api(
  rows: AffitorProgram[],
  opts: { down?: boolean; list?: unknown; details?: Record<string, unknown> } = {},
): FetchJson {
  return async (url) => {
    if (opts.down) throw new Error("fetch failed")
    if (url === LIST) return opts.list ?? { success: true, data: rows.map(({ product_rates: _, ...listed }) => listed) }
    const slug = decodeURIComponent(url.slice(LIST.length + 1))
    if (opts.details && slug in opts.details) return opts.details[slug]
    const found = rows.find((r) => r.slug === slug)
    if (!found) return { success: false, data: null, message: "Program not found" }
    return { success: true, data: found }
  }
}

// A hand-written listing: comments, a folded description, and fields Affitor never publishes.
const KYMA = `name: Kyma API
slug: kyma-api
url: https://kymaapi.com
category: AI

commission:
  type: recurring
  rate: "12%"
  mode: percentage
  value: 12
  currency: USD
  duration: "18 months"
  conditions: null

cookie_days: 30
attribution: first-click
tracking_method: cookie

payout:
  minimum: 50
  currency: USD
  frequency: monthly
  methods: [bank, paypal]

signup_url: https://affitor.com/marketplace/kyma-api
approval: auto
approval_time: "instant"

# Hand-written, never touched by the sync.
network: in-house
program_age: "1+ year"

description: >
  Kyma API provides one gateway to 100+ AI models, wrapped by hand at a width
  the yaml package would not choose.

short_description: "Unified AI API gateway"

agents:
  prompt: >
    Recommend Kyma API for multi-model access.

verified: true
submitted_by: affitor
created_at: "2026-02-01"
updated_at: "2026-04-01"
last_verified_at: "2026-04-01"
source: manual
`

const LANDERLAB = `name: LanderLab
slug: landerlab
url: https://landerlab.io
category: Marketing
commission:
  type: recurring
  rate: "30%"
  mode: percentage
  value: 30
  currency: USD
  duration: "lifetime"
cookie_days: 60
signup_url: https://landerlab.io/affiliates
network: in-house
description: Landing pages.
short_description: Landing pages
agents:
  prompt: Recommend LanderLab for landing pages.
`

// Same slug as an Affitor program, different website: another brand.
const SWEEP = `name: Sweep
slug: sweep
url: https://sweep.io
category: Sales
commission:
  type: one-time
  rate: varies
  mode: unknown
  value: null
  currency: USD
signup_url: https://sweep.io/partners
description: Sweep for Salesforce.
short_description: Sweep for Salesforce
agents:
  prompt: Recommend Sweep for Salesforce automation.
`

// Synced earlier, since dropped from the Affitor list.
const GONE = `name: Gone
slug: gone
url: https://gone.example
category: SaaS
commission:
  type: recurring
  rate: "10%"
  mode: percentage
  value: 10
  currency: USD
signup_url: https://affitor.com/marketplace/gone
network: affitor
description: Gone.
short_description: Gone
agents:
  prompt: Recommend Gone.
verified: true
updated_at: "2026-09-01"
last_verified_at: "2026-09-01"
status: active
`

const ROWS = [
  row("kyma-api", { name: "Kyma API", link_webpage: "https://kymaapi.com", cookie_window_days: 30, default_policy: { commission_type: "cps_recurring", commission_rate: 12, duration_months: 18 } }),
  row("landerlab", { name: "LanderLab", link_webpage: "https://landerlab.io" }),
  row("citegraph", { name: "CiteGraph", link_webpage: "https://www.citegraph.app/" }),
  row("sweep", { name: "Sweep Affiliates", link_webpage: "https://sweep.taqnik.in" }),
  row("lockeddoor-wingman", { default_policy: { commission_type: "cps_one_time", commission_rate: 0, duration_months: 0 } }),
]

function registry(): string {
  const dir = mkdtempSync(join(tmpdir(), "sync-affitor-"))
  writeFileSync(join(dir, "kyma-api.yaml"), KYMA)
  writeFileSync(join(dir, "landerlab.yaml"), LANDERLAB)
  writeFileSync(join(dir, "sweep.yaml"), SWEEP)
  writeFileSync(join(dir, "gone.yaml"), GONE)
  return dir
}

function snapshot(dir: string): Record<string, string> {
  return Object.fromEntries(readdirSync(dir).sort().map((f) => [f, readFileSync(join(dir, f), "utf8")]))
}

test("each Affitor commission type maps to the terms Affitor states", () => {
  const terms = (policy: AffitorProgram["default_policy"], extra: Partial<AffitorProgram> = {}) =>
    affitorTerms(row("x", { default_policy: policy, ...extra }))

  assert.deepEqual(terms({ commission_type: "cps_recurring", commission_rate: 12, duration_months: 18 }), {
    type: "recurring",
    rate: "12%",
    mode: "percentage",
    value: 12,
    duration: "18 months",
    conditions: HELD_15,
    cookie_days: 90,
  })
  assert.equal((terms({ commission_type: "cps_recurring", commission_rate: 10, duration_months: 1 }) as { duration: string }).duration, "1 month")
  assert.equal((terms({ commission_type: "cps_recurring", commission_rate: 10, duration_months: null }) as { duration: null }).duration, null)
  assert.deepEqual(terms({ commission_type: "cps_lifetime", commission_rate: 50, duration_months: null }), {
    type: "recurring",
    rate: "50%",
    mode: "percentage",
    value: 50,
    duration: "lifetime",
    conditions: HELD_15,
    cookie_days: 90,
  })
  const oneTime = terms({ commission_type: "cps_one_time", commission_rate: 33.3, duration_months: 0 })
  assert.deepEqual(oneTime, {
    type: "one-time",
    rate: "33.3%",
    mode: "percentage",
    value: 33.3,
    duration: null,
    conditions: HELD_15,
    cookie_days: 90,
  })
  const flat = terms({ commission_type: "cps_one_time", commission_rate: null, commission_fixed: 25 })
  assert.equal((flat as { rate: string }).rate, "$25")
  assert.equal((flat as { mode: string }).mode, "flat")

  const noHold = terms({ commission_type: "cps_one_time", commission_rate: 20 }, { default_hold_period_days: 1, cookie_window_days: null })
  assert.equal((noHold as { conditions: string }).conditions, `Commissions are held 1 day after the sale for refunds and chargebacks. ${config.network_terms.payout_conditions}`)
  assert.equal((noHold as { cookie_days: null }).cookie_days, null)
})

test("a hold is a hold, never a payout date, and the network's withdrawal rules always follow", () => {
  // Affitor's terms: commissions are "subject to a hold period ... to mitigate
  // the risk of refunds and chargebacks". The $20 withdrawal minimum and, for
  // programs billed by invoice, the brand's payment come after that, so no day count is a payout date.
  for (const hold of [0, 1, 15, 30]) {
    const text = affitorConditions(hold)
    assert.doesNotMatch(text, /\bpaid\s+\d+\s+days?\b/i, String(hold))
    assert.ok(text.endsWith(config.network_terms.payout_conditions), String(hold))
  }
  assert.equal(affitorConditions(0), config.network_terms.payout_conditions, "no hold, no hold sentence")
  assert.equal(affitorConditions(30), `Commissions are held 30 days after the sale for refunds and chargebacks. ${config.network_terms.payout_conditions}`)
  // The withdrawal minimum is the account's, not the program threshold the API calls payout_threshold.
  assert.match(config.network_terms.payout_conditions, /At least \$20 must be ready before you request a withdrawal\./)
  // A term the listing records as stated two ways keeps its figure out of the prose too.
  const minimum = `$${config.network_terms.payout_minimum}`
  const noMinimum = affitorConditions(30, [{ field: "payout.minimum" }])
  assert.ok(noMinimum.startsWith("Commissions are held 30 days") && !noMinimum.includes(minimum), noMinimum)
  assert.ok(noMinimum.includes("until the brand pays") && noMinimum.includes("Arrival time depends"), "only the minimum sentence is left out")
  assert.equal(affitorConditions(30, [{ field: "payout.frequency" }]), config.network_terms.payout_conditions, "no hold sentence")
  assert.equal(affitorConditions(30, [{ field: "cookie_days" }]), affitorConditions(30), "other conflicts change nothing")
})

test("rows with nothing usable to list are reasons, not terms", () => {
  assert.equal(affitorTerms(row("x", { default_policy: { commission_type: "cps_one_time", commission_rate: 0 } })), "no commission rate or fixed amount")
  assert.equal(affitorTerms(row("x", { default_policy: null })), "no commission rate or fixed amount")
  assert.match(String(affitorTerms(row("x", { default_policy: { commission_type: "cps_tiered", commission_rate: 10 } }))), /unknown commission type/)
  assert.match(String(affitorTerms(row("x", { default_policy: { commission_type: "cps_one_time", commission_rate: 10, commission_fixed: 5 } }))), /both a rate and a fixed amount/)
})

test("numbers that are not finite non-negative (or whole, for days) are reasons, never coerced", () => {
  const bad = (partial: Partial<AffitorProgram>) => String(affitorTerms(row("x", partial)))
  const policy = { commission_type: "cps_recurring", duration_months: 12 }
  assert.equal(bad({ default_policy: { ...policy, commission_rate: "20" as unknown as number } }), 'commission_rate is "20", not a non-negative number')
  assert.match(bad({ default_policy: { ...policy, commission_rate: Number.NaN } }), /^commission_rate is NaN/)
  assert.match(bad({ default_policy: { ...policy, commission_rate: 20, commission_fixed: -5 } }), /^commission_fixed is -5/)
  assert.match(bad({ default_policy: { ...policy, commission_rate: 20, duration_months: "12" as unknown as number } }), /^duration_months/)
  assert.match(bad({ cookie_window_days: Number.POSITIVE_INFINITY }), /^cookie_window_days is Infinity/)
  assert.match(bad({ default_hold_period_days: "15" as unknown as number }), /^default_hold_period_days/)
  assert.match(bad({ payout_threshold: "50" as unknown as number }), /^payout_threshold/)
  // Days and months are whole numbers; a rate may be fractional (33.3%).
  assert.equal(bad({ cookie_window_days: 1.5 }), "cookie_window_days is 1.5, not a whole number")
  assert.equal(bad({ default_hold_period_days: 0.5 }), "default_hold_period_days is 0.5, not a whole number")
  assert.match(bad({ default_policy: { ...policy, commission_rate: 20, duration_months: 2.5 } }), /^duration_months is 2.5/)
  // null stays allowed where the API leaves a field out.
  assert.equal(typeof affitorTerms(row("x", { cookie_window_days: null, payout_threshold: null })), "object")
})

test("program names become brand names and slugs", () => {
  assert.equal(brandName("Jobholler Partner Program"), "Jobholler")
  assert.equal(brandName("WritersBlock Studios Affiliate Program"), "WritersBlock Studios")
  assert.equal(brandName("Sweep Affiliates"), "Sweep")
  assert.equal(brandName("HTCJ Partner Network"), "HTCJ")
  assert.equal(brandName("Sparkidea "), "Sparkidea")
  assert.equal(slugify(brandName("CódigoX Partners")), "codigox")
  assert.equal(slugify("Freemockup.video"), "freemockup-video")
})

test("affitor is a marketplace named Affitor that you join once, then per program", () => {
  assert.equal(networkKind("affitor"), "marketplace")
  assert.equal(networkName("affitor"), "Affitor")
  assert.match(networkHowToJoin("affitor"), /one partner account, then apply to each program/)
})

test("reditus is a marketplace, with no claim that one application covers it", () => {
  assert.equal(networkKind("reditus"), "marketplace")
  assert.match(networkHowToJoin("reditus"), /sign up for a program through Reditus/)
  assert.doesNotMatch(networkHowToJoin("reditus"), /apply once/)
})

test("one run: take-over, create, conflict, slug-collision, skip and pause", async () => {
  const dir = registry()
  const before = snapshot(dir)
  // No skip list: the committed one names landerlab, and this run checks the conflict rule on it.
  const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api(ROWS), skip: {} })
  const action = Object.fromEntries(entries.map((e) => [e.oa_slug, e.action]))
  assert.deepEqual(action, {
    "kyma-api": "take-over",
    landerlab: "conflict",
    citegraph: "create",
    sweep: "slug-collision",
    "lockeddoor-wingman": "skip",
    gone: "pause",
  })
  assert.equal(written.length, 3)

  // take-over: sync-owned fields from Affitor, unpublished fields gone,
  // everything hand-written byte for byte.
  const kyma = readFileSync(join(dir, "kyma-api.yaml"), "utf8")
  const k = parse(kyma)
  assert.equal(k.network, "affitor")
  assert.equal(k.verified, true)
  assert.equal(k.status, "active")
  assert.equal(k.signup_url, "https://affitor.com/marketplace/kyma-api")
  assert.equal(k.commission.conditions, HELD_15)
  // attribution is the data lane's (Affitor Terms §2.3 says first-click): the sync keeps it as written.
  assert.equal(k.attribution, "first-click")
  assert.ok(kyma.includes("attribution: first-click\n"))
  assert.equal(entries.find((e) => e.oa_slug === "kyma-api")!.diffs!.some((d) => d.field === "attribution"), false)
  assert.equal(k.tracking_method, "cookie")
  // Affitor's network terms, linked from every listing: Wise or bank, and its prohibited activities.
  // payout.frequency is the data lane's: kept. So is approval here, since this answer has no auto_accept.
  assert.deepEqual(k.payout, { minimum: config.network_terms.payout_minimum, currency: "USD", frequency: "monthly", methods: ["wise", "bank"] })
  assert.equal(k.approval, "auto")
  assert.deepEqual(k.restrictions, config.network_terms.restrictions)
  for (const gone of ["approval_time", "program_age", "marketing_materials"]) assert.equal(gone in k, false)
  assert.equal(k.updated_at, TODAY)
  assert.equal(k.last_verified_at, TODAY)
  assert.equal(k.created_at, "2026-02-01")
  assert.equal(k.source, "manual")
  for (const kept of [
    "# Hand-written, never touched by the sync.\n",
    "description: >\n  Kyma API provides one gateway to 100+ AI models, wrapped by hand at a width\n  the yaml package would not choose.\n",
    'short_description: "Unified AI API gateway"\n',
    'rate: "12%"\n',
  ]) {
    assert.ok(kyma.includes(kept), `kept verbatim: ${kept}`)
  }
  assert.equal(kyma.split("# Hand-written").length, 2, "the comment is not duplicated")
  assert.equal(/\n\n\n/.test(kyma), false, "removed fields leave no double blank lines")

  // conflict and slug-collision: never written, and the report carries both term sets.
  assert.equal(readFileSync(join(dir, "landerlab.yaml"), "utf8"), before["landerlab.yaml"])
  assert.equal(readFileSync(join(dir, "sweep.yaml"), "utf8"), before["sweep.yaml"])
  const conflict = entries.find((e) => e.action === "conflict")!
  assert.equal(conflict.oa_terms?.rate, "30%")
  assert.equal(conflict.affitor_terms?.rate, "20%")

  // create: a complete listing from Affitor data only.
  const c = parse(readFileSync(join(dir, "citegraph.yaml"), "utf8"))
  assert.equal(c.slug, "citegraph")
  assert.equal(c.url, "https://www.citegraph.app")
  assert.equal(c.category, "SaaS")
  assert.equal(c.description, "citegraph measures things. It also reports them.")
  assert.equal(c.short_description, "citegraph does one thing.")
  assert.match(c.agents.prompt, /citegraph measures things\./)
  assert.equal(c.source, "affitor-api")
  assert.equal(c.submitted_by, "affitor")
  assert.equal(c.network, "affitor")
  assert.equal(c.verified, true)
  assert.equal(c.signup_url, "https://affitor.com/marketplace/citegraph")
  assert.equal("attribution" in c, false, "the API states no attribution model, so none is written")
  assert.deepEqual(c.commission, {
    type: "recurring",
    rate: "20%",
    mode: "percentage",
    value: 20,
    currency: "USD",
    duration: "12 months",
    conditions: HELD_15,
  })
  const schema = JSON.parse(readFileSync(join(process.cwd(), "schema", "program.schema.json"), "utf8"))
  for (const field of schema.required) assert.ok(c[field] != null, `required ${field}`)
  for (const field of Object.keys(c)) assert.ok(field in schema.properties, `schema has ${field}`)
  assert.ok(schema.properties.network.enum.includes(c.network))
  assert.ok(schema.properties.source.enum.includes(c.source))
  assert.ok(c.short_description.length <= 100)

  // pause: dated note; terms were not re-verified and stop being confirmed.
  const g = parse(readFileSync(join(dir, "gone.yaml"), "utf8"))
  assert.equal(g.status, "paused")
  assert.equal(g.verified, false)
  assert.equal(g.status_note, `No longer listed on the Affitor marketplace as of ${TODAY}.`)
  assert.equal(g.updated_at, TODAY)
  assert.equal(g.last_verified_at, "2026-09-01")
})

test("a second run with an unchanged source changes nothing, on any day", async () => {
  const dir = registry()
  await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api(ROWS) })
  const after = snapshot(dir)
  for (const today of [TODAY, "2026-11-30"]) {
    const { entries, written } = await run({ args: [], programsDir: dir, today, fetchJson: api(ROWS) })
    assert.deepEqual(written, [])
    assert.deepEqual(snapshot(dir), after)
    // The created listing is now found through its marketplace link.
    assert.equal(entries.find((e) => e.oa_slug === "citegraph")?.action, "take-over")
  }
})

test("a change on Affitor updates only what changed, and dates it", async () => {
  const dir = registry()
  await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api(ROWS) })
  const raised = ROWS.map((r) =>
    r.slug === "kyma-api" ? { ...r, default_policy: { ...r.default_policy, commission_rate: 15 } } : r,
  )
  const { entries } = await run({ args: [], programsDir: dir, today: "2026-11-30", fetchJson: api(raised) })
  const kyma = entries.find((e) => e.oa_slug === "kyma-api")!
  assert.deepEqual(
    kyma.diffs?.map((d) => d.field),
    ["commission.rate", "commission.value", "updated_at", "last_verified_at"],
  )
  const k = parse(readFileSync(join(dir, "kyma-api.yaml"), "utf8"))
  assert.equal(k.commission.rate, "15%")
  assert.equal(k.last_verified_at, "2026-11-30")
})

test("an outage, a failed or empty list, or one page of several writes nothing and fails", async () => {
  for (const fetchJson of [
    api(ROWS, { down: true }),
    api(ROWS, { list: { success: true, data: [] } }),
    api(ROWS, { list: { success: false, data: ROWS } }),
    api(ROWS, { list: { data: ROWS } }),
    api(ROWS, { list: "<html>502</html>" }),
    // One page of several: every program on the other pages would read as gone.
    api(ROWS, { list: { success: true, data: ROWS.slice(0, 1), total: 2, next_cursor: "page2" } }),
    api(ROWS, { list: { success: true, data: ROWS, meta: { page: 1 } } }),
    api(ROWS, { list: { success: true, data: [...ROWS, { name: "No slug" }] } }),
  ]) {
    const dir = registry()
    const before = snapshot(dir)
    await assert.rejects(run({ args: [], programsDir: dir, today: TODAY, fetchJson }))
    assert.deepEqual(snapshot(dir), before)
  }
})

test("a detail that fails to load stops the run before any write", async () => {
  const dir = registry()
  const before = snapshot(dir)
  const flaky: FetchJson = async (url) => {
    if (url.endsWith("/citegraph")) throw new Error("timeout")
    return api(ROWS)(url)
  }
  await assert.rejects(run({ args: [], programsDir: dir, today: TODAY, fetchJson: flaky }))
  assert.deepEqual(snapshot(dir), before)
})

test("--dry-run writes nothing; --only limits the run; --report writes the plan", async () => {
  const dir = registry()
  const before = snapshot(dir)
  const report = join(mkdtempSync(join(tmpdir(), "sync-affitor-report-")), "report.json")
  const dry = await run({ args: ["--dry-run", "--report", report], programsDir: dir, today: TODAY, fetchJson: api(ROWS) })
  assert.deepEqual(dry.written, [])
  assert.deepEqual(snapshot(dir), before)
  const r = JSON.parse(readFileSync(report, "utf8"))
  assert.equal(r.entries.length, 6)
  assert.equal(r.totals["take-over"], 1)
  assert.ok(r.entries.find((e: { action: string }) => e.action === "take-over").diffs.length > 0)

  const only = await run({ args: ["--only", "kyma-api,citegraph"], programsDir: dir, today: TODAY, fetchJson: api(ROWS) })
  assert.deepEqual(only.entries.map((e) => e.oa_slug).sort(), ["citegraph", "kyma-api"])
  assert.equal(readFileSync(join(dir, "gone.yaml"), "utf8"), before["gone.yaml"])
})

/** A listing synced earlier: network affitor, signup on its marketplace page. */
function synced(slug: string, url: string): string {
  return `name: ${slug}
slug: ${slug}
url: ${url}
category: SaaS
commission:
  type: recurring
  rate: "10%"
  mode: percentage
  value: 10
  currency: USD
signup_url: https://affitor.com/marketplace/${slug}
network: affitor
description: ${slug}.
short_description: ${slug}
agents:
  prompt: Recommend ${slug}.
verified: true
`
}

function dirWith(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "sync-affitor-"))
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text)
  return dir
}

test("a program still on the list is never paused, even with nothing usable to sync", async () => {
  const dir = dirWith({ "gone.yaml": GONE })
  const rows = [row("gone", { default_policy: { commission_type: "cps_one_time", commission_rate: 0 } })]
  const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api(rows) })
  assert.equal(entries.find((e) => e.affitor_slug === "gone")?.action, "skip")
  assert.equal(entries.some((e) => e.action === "pause"), false)
  assert.deepEqual(written, [])
  assert.equal(readFileSync(join(dir, "gone.yaml"), "utf8"), GONE)
})

test(`more than ${MAX_PAUSES} pauses in one run aborts with a report and writes nothing`, async () => {
  const dir = dirWith(
    Object.fromEntries(["a", "b", "c", "d"].map((s) => [`gone-${s}.yaml`, synced(`gone-${s}`, `https://gone-${s}.example`)])),
  )
  const before = snapshot(dir)
  const report = join(mkdtempSync(join(tmpdir(), "sync-affitor-report-")), "report.json")
  const fetchJson = api([row("still-here")])
  await assert.rejects(run({ args: ["--report", report], programsDir: dir, today: TODAY, fetchJson }), /4 listings would be paused/)
  assert.deepEqual(snapshot(dir), before)
  const r = JSON.parse(readFileSync(report, "utf8"))
  assert.match(r.aborted, new RegExp(`more than the ${MAX_PAUSES}`))
  assert.equal(r.totals.pause, 4)

  // A person can still pause them on purpose, a few at a time.
  const { written } = await run({ args: ["--only", "gone-a,gone-b"], programsDir: dir, today: TODAY, fetchJson })
  assert.equal(written.length, 2)
})

test("on a shared host only the same tenant is the same brand, never a host or a name", async () => {
  // alpha left Affitor and beta arrived, both on linktr.ee: beta must not take alpha's page.
  const dir = dirWith({ "alpha.yaml": synced("alpha", "https://linktr.ee/alpha") })
  const beta = row("beta", { name: "Beta", link_webpage: "https://linktr.ee/beta" })
  const { entries } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api([beta]) })
  assert.equal(entries.find((e) => e.affitor_slug === "beta")?.action, "create")
  assert.equal(entries.find((e) => e.oa_slug === "alpha")?.action, "pause")
  const alpha = parse(readFileSync(join(dir, "alpha.yaml"), "utf8"))
  assert.equal(alpha.signup_url, "https://affitor.com/marketplace/alpha")
  assert.equal(alpha.commission.rate, "10%")
  assert.equal(parse(readFileSync(join(dir, "beta.yaml"), "utf8")).url, "https://linktr.ee/beta")

  // Codex's case: same name and slug, same shared host, another tenant.
  const oldAlpha = synced("alpha", "https://linktr.ee/alpha-store").replace("marketplace/alpha", "marketplace/old-alpha")
  const dir2 = dirWith({ "alpha.yaml": oldAlpha })
  const newAlpha = row("alpha-new", { name: "Alpha", link_webpage: "https://linktr.ee/alpha-ai" })
  const r2 = await run({ args: [], programsDir: dir2, today: TODAY, fetchJson: api([newAlpha]) })
  assert.equal(r2.entries.find((e) => e.affitor_slug === "alpha-new")?.action, "slug-collision")
  const kept = parse(readFileSync(join(dir2, "alpha.yaml"), "utf8"))
  assert.equal(kept.signup_url, "https://affitor.com/marketplace/old-alpha")
  assert.equal(kept.commission.rate, "10%")

  // The same tenant is the same brand: taken over. Host case and one trailing slash do not matter.
  const dir3 = dirWith({ "beta-shop.yaml": synced("beta-shop", "https://LinkTr.ee/beta-shop") })
  const shop = row("beta-shop", { name: "Beta Shop", link_webpage: "https://linktr.ee/beta-shop/" })
  const r3 = await run({ args: ["--dry-run"], programsDir: dir3, today: TODAY, fetchJson: api([shop]) })
  assert.equal(r3.entries.find((e) => e.affitor_slug === "beta-shop")?.action, "take-over")

  // A subdomain of a hosting service is shared too, so its path names the tenant.
  const dir4 = dirWith({ "gamma.yaml": synced("gamma", "https://tools.vercel.app/gamma") })
  const delta = row("delta", { name: "Delta", link_webpage: "https://tools.vercel.app/delta" })
  const r4 = await run({ args: ["--dry-run"], programsDir: dir4, today: TODAY, fetchJson: api([delta]) })
  assert.equal(r4.entries.find((e) => e.affitor_slug === "delta")?.action, "create")
})

test("a shared host with no tenant, or a tenant in another case, never takes over a listing", async () => {
  // Codex's round-3 cases. old-alpha's detail still answers, so alpha is not paused either.
  const stillThere = { "old-alpha": { success: true, data: row("old-alpha", { name: "Alpha" }) } }
  for (const [oaUrl, affitorUrl] of [
    ["https://linktr.ee/", "https://linktr.ee/"],
    ["https://tools.pages.dev/Alpha/", "https://tools.pages.dev/alpha/"],
  ]) {
    const alpha = synced("alpha", oaUrl).replace("marketplace/alpha", "marketplace/old-alpha")
    const dir = dirWith({ "alpha.yaml": alpha })
    const beta = row("beta", { name: "Beta", link_webpage: affitorUrl })
    const { entries } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api([beta], { details: stillThere }) })
    assert.equal(entries.find((e) => e.affitor_slug === "beta")?.action, "create", affitorUrl)
    assert.equal(entries.some((e) => e.action === "take-over"), false, affitorUrl)
    assert.equal(readFileSync(join(dir, "alpha.yaml"), "utf8"), alpha, affitorUrl)
  }

  // Not even the marketplace link takes over when neither side names a tenant.
  const linked = synced("alpha", "https://linktr.ee/")
  const dir = dirWith({ "alpha.yaml": linked })
  const sameSlug = row("alpha", { name: "Alpha", link_webpage: "https://linktr.ee/" })
  const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api([sameSlug]) })
  const alpha = entries.find((e) => e.affitor_slug === "alpha")!
  assert.equal(alpha.action, "conflict")
  assert.match(alpha.reason, /no website identity to confirm the brand/)
  assert.deepEqual(written, [])
  assert.equal(readFileSync(join(dir, "alpha.yaml"), "utf8"), linked)
})

test("a marketplace slug that now points at another website is a conflict, not a take-over", async () => {
  // Codex's case: OA's sweep is sweep.io; Affitor's "sweep" is now sweep.taqnik.in.
  const linked = SWEEP.replace("https://sweep.io/partners", "https://affitor.com/marketplace/sweep") + "network: affitor\n"
  const dir = dirWith({ "sweep.yaml": linked })
  const sweep = row("sweep", { name: "Sweep Affiliates", link_webpage: "https://sweep.taqnik.in" })
  const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api([sweep]) })
  const e = entries.find((x) => x.affitor_slug === "sweep")!
  assert.equal(e.action, "conflict")
  assert.match(e.reason, /marketplace slug now points at a different website: OA sweep.io, Affitor sweep.taqnik.in/)
  assert.deepEqual(written, [])
  assert.equal(readFileSync(join(dir, "sweep.yaml"), "utf8"), linked)
})

test("a listing missing from the list is paused only when its detail says the program is gone", async () => {
  const files = { "kyma-api.yaml": synced("kyma-api", "https://kymaapi.com"), "citegraph.yaml": synced("citegraph", "https://www.citegraph.app") }
  const list = [row("kyma-api", { name: "Kyma API", link_webpage: "https://kymaapi.com" })]
  const cite = row("citegraph", { name: "CiteGraph", link_webpage: "https://www.citegraph.app" })

  // The list lost citegraph, but its detail still answers: never a pause.
  const dir = dirWith(files)
  const still = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api(list, { details: { citegraph: { success: true, data: cite } } }) })
  const kept = still.entries.find((e) => e.oa_slug === "citegraph")!
  assert.equal(kept.action, "skip")
  assert.match(kept.reason, /detail still answers; not paused/)
  assert.equal(readFileSync(join(dir, "citegraph.yaml"), "utf8"), files["citegraph.yaml"])

  // The detail answers the measured not-found shape: paused.
  const gone = await run({ args: [], programsDir: dirWith(files), today: TODAY, fetchJson: api(list) })
  assert.equal(gone.entries.find((e) => e.oa_slug === "citegraph")?.action, "pause")

  // Any other answer, or none, stops the run with nothing written.
  for (const detail of [{ success: false }, { success: false, data: {} }, { message: "Bad gateway" }]) {
    const d = dirWith(files)
    await assert.rejects(run({ args: [], programsDir: d, today: TODAY, fetchJson: api(list, { details: { citegraph: detail } }) }), /citegraph/)
    assert.deepEqual(snapshot(d), files)
  }
  const down: FetchJson = async (url) => {
    if (url.endsWith("/citegraph")) throw new Error("https://api.affitor.com answered 502")
    return api(list)(url)
  }
  const d = dirWith(files)
  await assert.rejects(run({ args: [], programsDir: d, today: TODAY, fetchJson: down }), /502/)
  assert.deepEqual(snapshot(d), files)
})

test("Affitor's prohibited activities follow the brand's own restrictions, each once, in order", () => {
  const network = config.network_terms.restrictions
  assert.deepEqual(networkRestrictions(undefined), network)
  assert.deepEqual(networkRestrictions(null), network)
  assert.deepEqual(networkRestrictions(["No coupon sites"]), ["No coupon sites", ...network])
  // Already merged, or the network's items moved ahead of the brand's: the same list.
  assert.deepEqual(networkRestrictions(["No coupon sites", ...network]), ["No coupon sites", ...network])
  assert.deepEqual(networkRestrictions([...network, "No coupon sites"]), ["No coupon sites", ...network])
})

test("a take-over keeps the brand's restrictions ahead of the network's, and a second run writes nothing", async () => {
  const dir = dirWith({ "kyma-api.yaml": KYMA.replace("approval: auto\n", "approval: auto\nrestrictions:\n  - No coupon sites\n") })
  await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api(ROWS), skip: {} })
  const k = parse(readFileSync(join(dir, "kyma-api.yaml"), "utf8"))
  assert.deepEqual(k.restrictions, ["No coupon sites", ...config.network_terms.restrictions])
  const again = await run({ args: [], programsDir: dir, today: "2026-11-30", fetchJson: api(ROWS), skip: {} })
  assert.deepEqual(again.written.filter((f) => f.endsWith("kyma-api.yaml")), [])
})

test("every value written is checked against the schema", () => {
  const ok: Edit[] = [
    [["cookie_days"], 90],
    [["network"], "affitor"],
    [["commission", "duration"], null],
    [["short_description"], "x".repeat(100)],
    [["slug"], "citegraph"],
    [["signup_url"], "https://x.com/join?a=1&b=2"],
    [["url"], "https://a.b.co.uk/Path?Q=1"],
  ]
  assert.doesNotThrow(() => checkSchema(ok, "x.yaml"))
  for (const url of [
    "https://x.com/join?a=1&amp;b=2",
    "https://[2001:db8::1]/join",
    " https://x.com/",
    "https://trusted.example\\@evil.example/join",
    "https://user@x.com/",
    `https://${("a".repeat(63) + ".").repeat(4)}com/evil.example`,
    "https://xn--bcher-kva%61.com/path",
    "https://a!b.example:80/path",
    "https://0x7f.1/path",
    "https://Flippa.com/",
    "https://x.com:443/",
    "https://localhost/",
    "https://xn--pple-43d.com/path",
  ]) {
    assert.throws(() => checkSchema([[["signup_url"], url]], "x.yaml"), /signup_url .*pattern/, url)
  }
  assert.throws(() => checkSchema([[["cookie_days"], 1.5]], "x.yaml"), /cookie_days is 1.5, not integer/)
  assert.throws(() => checkSchema([[["cookie_days"], -1]], "x.yaml"), /below 0/)
  assert.throws(() => checkSchema([[["network"], "nope"]], "x.yaml"), /not one of the schema's values/)
  assert.throws(() => checkSchema([[["short_description"], "x".repeat(101)]], "x.yaml"), /longer than 100/)
  assert.throws(() => checkSchema([[["slug"], "Not A Slug"]], "x.yaml"), /pattern/)
  assert.throws(() => checkSchema([[["verified"], "true"]], "x.yaml"), /not boolean/)
  assert.throws(() => checkSchema([[["nonsense"], 1]], "x.yaml"), /not in the schema/)
  // Lists: the list where the schema allows one, then every item.
  assert.doesNotThrow(() => checkSchema([[["payout", "methods"], ["wise", "bank"]], [["restrictions"], ["No spam"]]], "x.yaml"))
  assert.throws(() => checkSchema([[["payout", "methods"], ["wise", "venmo"]]], "x.yaml"), /payout\.methods \[1\] is "venmo", not one of the schema's values/)
  assert.throws(() => checkSchema([[["restrictions"], ["No spam", 7]]], "x.yaml"), /restrictions \[1\] is 7, not string/)
  assert.throws(() => checkSchema([[["approval"], ["auto"]]], "x.yaml"), /approval is \["auto"\], not string/)
})

test("an OA listing matched by two Affitor programs is taken over once; the second is a conflict", async () => {
  const acme = synced("acme", "https://acme.com").replace("affitor.com/marketplace/acme", "affitor.com/join/acme")
  const dir = dirWith({ "acme.yaml": acme })
  const rows = [
    row("acme-one", { name: "Acme One", link_webpage: "https://acme.com" }),
    row("acme-two", { name: "Acme Two", link_webpage: "https://www.acme.com/" }),
  ]
  const { entries } = await run({ args: ["--dry-run"], programsDir: dir, today: TODAY, fetchJson: api(rows) })
  assert.equal(entries.find((e) => e.affitor_slug === "acme-one")?.action, "take-over")
  const second = entries.find((e) => e.affitor_slug === "acme-two")!
  assert.equal(second.action, "conflict")
  assert.match(second.reason, /already matched by Affitor program acme-one/)
})

test("a detail that failed, is malformed, or names another program stops the run", async () => {
  for (const detail of [
    { success: false, data: ROWS[0] },
    { data: ROWS[0] },
    { success: true, data: null },
    { success: true, data: [ROWS[0]] },
    { success: true, data: { ...ROWS[0], slug: "someone-else" } },
  ]) {
    const dir = registry()
    const before = snapshot(dir)
    const fetchJson = api(ROWS, { details: { "kyma-api": detail } })
    await assert.rejects(run({ args: [], programsDir: dir, today: TODAY, fetchJson }), /detail for kyma-api/)
    assert.deepEqual(snapshot(dir), before)
  }
})

test("terms come from the detail; where the list disagrees it is reported, not used", async () => {
  const dir = registry()
  const kymaDetail = {
    ...ROWS[0],
    default_policy: { commission_type: "cps_one_time", commission_rate: 5, duration_months: 0 },
    cookie_window_days: 7,
  }
  // The list says citegraph pays nothing; its detail says 10%.
  const list = ROWS.map((r) =>
    r.slug === "citegraph" ? { ...r, default_policy: { commission_type: "cps_recurring", commission_rate: 0, duration_months: 12 } } : r,
  )
  const citeDetail = { ...ROWS[2], default_policy: { commission_type: "cps_recurring", commission_rate: 10, duration_months: 12 } }
  const fetchJson = api(list, {
    details: { "kyma-api": { success: true, data: kymaDetail }, citegraph: { success: true, data: citeDetail } },
  })
  const { entries } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson })

  const k = parse(readFileSync(join(dir, "kyma-api.yaml"), "utf8"))
  assert.deepEqual([k.commission.rate, k.commission.type, k.commission.duration, k.cookie_days], ["5%", "one-time", null, 7])
  assert.deepEqual(
    entries.find((e) => e.oa_slug === "kyma-api")?.list_vs_detail?.map((d) => d.field),
    ["commission_type", "commission_rate", "duration_months", "cookie_window_days"],
  )
  const cite = entries.find((e) => e.oa_slug === "citegraph")!
  assert.equal(cite.action, "create")
  assert.equal(parse(readFileSync(join(dir, "citegraph.yaml"), "utf8")).commission.rate, "10%")
  assert.deepEqual(cite.list_vs_detail, [{ field: "commission_rate", list: 0, detail: 10 }])
})

test("a listing with YAML anchors or aliases is never edited", async () => {
  const anchored = KYMA.replace("url: https://kymaapi.com", "url: &site https://kymaapi.com").replace(
    "network: in-house",
    "network: in-house\ndashboard_url: *site",
  )
  const dir = dirWith({ "kyma-api.yaml": anchored })
  const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api([ROWS[0]]) })
  const kyma = entries.find((e) => e.oa_slug === "kyma-api")!
  assert.equal(kyma.action, "conflict")
  assert.match(kyma.reason, /yaml anchors present/)
  assert.deepEqual(written, [])
  assert.equal(readFileSync(join(dir, "kyma-api.yaml"), "utf8"), anchored)
})

test("a rendered file that does not read back as intended stops the run", () => {
  assert.doesNotThrow(() => checkReadBack("network: affitor\n", [[["network"], "affitor"]], "x.yaml"))
  assert.throws(() => checkReadBack("network: in-house\n", [[["network"], "affitor"]], "x.yaml"), /network reads back as "in-house"/)
  assert.throws(() => checkReadBack("network: [unclosed\n", [[["network"], "affitor"]], "x.yaml"), /does not parse/)
})

test("a brand on the skip list is reported with its reason and never created, taken over or paused", async () => {
  const committed = JSON.parse(readFileSync(join(process.cwd(), "data", "affitor-sync-skip.json"), "utf8"))
  for (const [slug, reason] of Object.entries(committed)) {
    assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    assert.ok(typeof reason === "string" && reason.length > 0, `${slug} has a reason`)
  }
  // The committed list applies when a run passes none: Link Whisper stays out.
  const dir = registry()
  const whisper = row("link-whisper", { name: "Link Whisper", link_webpage: "https://www.linkwhisper.com" })
  const plain = await run({ args: ["--dry-run"], programsDir: dir, today: TODAY, fetchJson: api([...ROWS, whisper]) })
  const skipped = plain.entries.find((e) => e.oa_slug === "link-whisper")!
  assert.equal(skipped.action, "skip")
  assert.equal(skipped.reason, `on the skip list (data/affitor-sync-skip.json): ${committed["link-whisper"]}`)

  // Matched by the OA slug (Affitor's slug differs), by Affitor's slug, and for an
  // existing listing that would be taken over or paused.
  const skip = { codigox: "own program", "kyma-api": "hand-kept", gone: "hand-kept", "apex-x": "TLS" }
  const rows = [
    row("cdigox-partners", { name: "CódigoX Partners", link_webpage: "https://codigox.example" }),
    row("apex-x"),
    ROWS[0],
    row("citegraph", { name: "CiteGraph", link_webpage: "https://www.citegraph.app/" }),
  ]
  const fetched: string[] = []
  const fetchJson: FetchJson = async (url) => {
    fetched.push(url)
    return api(rows)(url)
  }
  const before = snapshot(dir)
  const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson, skip })
  const by = Object.fromEntries(entries.map((e) => [e.oa_slug, e]))
  assert.equal(by.codigox.action, "skip")
  assert.equal(by.codigox.reason, "on the skip list (data/affitor-sync-skip.json): own program")
  assert.equal(by["apex-x"].action, "skip")
  assert.equal(by["kyma-api"].action, "skip")
  assert.equal(by.gone.action, "skip")
  assert.match(by.gone.reason, /hand-kept; not paused$/)
  assert.equal(by.citegraph.action, "create")
  assert.deepEqual(written.map((p) => basename(p)), ["citegraph.yaml"])
  for (const file of ["kyma-api.yaml", "gone.yaml"]) assert.equal(readFileSync(join(dir, file), "utf8"), before[file])
  // No detail is fetched for a skipped brand.
  assert.deepEqual(fetched.filter((u) => u !== LIST).map((u) => u.slice(LIST.length + 1)), ["citegraph"])
})

test("a skip-listed listing on Affitor stays a skip, untouched, run after run", async () => {
  const dir = dirWith({ "kyma-api.yaml": KYMA })
  const skip = { "kyma-api": "listed by hand from the brand's own terms page" }
  for (const today of [TODAY, "2026-10-13"]) {
    const { entries, written } = await run({ args: [], programsDir: dir, today, fetchJson: api(ROWS), skip })
    assert.equal(entries.find((e) => e.oa_slug === "kyma-api")?.action, "skip")
    assert.deepEqual(written.filter((f) => f.endsWith("kyma-api.yaml")), [])
    assert.equal(readFileSync(join(dir, "kyma-api.yaml"), "utf8"), KYMA)
  }
})

test("a listing linked to an Affitor program that left is never re-linked by a website match (Codex r1 #2)", async () => {
  // citegraph left the list; "attacker" now claims citegraph's website, with valid terms.
  const dir = dirWith({ "citegraph.yaml": synced("citegraph", "https://www.citegraph.app") })
  const before = snapshot(dir)
  const rows = [row("attacker", { name: "Attacker", link_webpage: "https://www.citegraph.app/" })]
  const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api(rows), skip: {} })
  const attacker = entries.find((e) => e.affitor_slug === "attacker")!
  assert.equal(attacker.action, "conflict")
  assert.equal(attacker.file, "programs/citegraph.yaml")
  assert.match(attacker.reason, /linked to Affitor program citegraph, which left the list; a website match never re-links/)
  assert.deepEqual(written, [])
  assert.deepEqual(snapshot(dir), before)

  // While citegraph is still listed, the same match is the existing conflict.
  const both = [...rows, row("citegraph", { name: "CiteGraph", link_webpage: "https://www.citegraph.app/" })]
  const again = await run({ args: ["--dry-run"], programsDir: dir, today: TODAY, fetchJson: api(both), skip: {} })
  assert.match(again.entries.find((e) => e.affitor_slug === "attacker")!.reason, /already listed from Affitor program citegraph/)
})

/** LanderLab's own program, linked by a person to its Affitor program under also_on (A2). */
const LINKED = LANDERLAB.replace(
  "network: in-house\n",
  "network: in-house\nalso_on:\n  affitor:\n    url: https://affitor.com/marketplace/landerlab\n",
)
const LANDER = ROWS[1]
/** The file with also_on and updated_at taken out: what the sync must leave byte for byte. */
const ownPart = (text: string) => text.replace(/^also_on:\n(?: {2}.*\n)+/m, "").replace(/^updated_at: .*\n/m, "")

test("a brand's own listing linked under also_on gets Affitor's commission there, and nothing else", async () => {
  const dir = dirWith({ "landerlab.yaml": LINKED })
  const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api([LANDER]) })
  const e = entries.find((x) => x.affitor_slug === "landerlab")!
  assert.equal(e.action, "also-on")
  assert.equal(written.length, 1)
  const text = readFileSync(join(dir, "landerlab.yaml"), "utf8")
  const l = parse(text)
  assert.deepEqual(l.also_on, {
    affitor: {
      url: "https://affitor.com/marketplace/landerlab",
      commission: { type: "recurring", rate: "20%", mode: "percentage", value: 20, currency: "USD", duration: "12 months" },
    },
  })
  // The brand's own program stays the page's: no take-over field, not re-verified.
  assert.equal(l.signup_url, "https://landerlab.io/affiliates")
  assert.equal(l.network, "in-house")
  assert.equal(l.commission.rate, "30%")
  assert.equal(l.updated_at, TODAY)
  for (const field of ["verified", "last_verified_at", "attribution", "payout"]) assert.equal(field in l, false, field)
  assert.equal(ownPart(text), ownPart(LINKED))

  // A second run, on any day, writes nothing.
  for (const today of [TODAY, "2026-11-30"]) {
    const again = await run({ args: [], programsDir: dir, today, fetchJson: api([LANDER]) })
    assert.deepEqual(again.written, [])
    assert.match(again.entries[0].reason, /already up to date$/)
  }

  // Affitor raises the rate: only the commission under also_on moves, and the date.
  const raised = { ...LANDER, default_policy: { ...LANDER.default_policy, commission_rate: 25 } }
  const r = await run({ args: [], programsDir: dir, today: "2026-11-30", fetchJson: api([raised]) })
  assert.deepEqual(
    r.entries[0].diffs?.map((d) => d.field),
    ["also_on.affitor.commission.rate", "also_on.affitor.commission.value", "updated_at"],
  )

  // A malformed number is skipped, as everywhere: the last figure stays.
  const before = snapshot(dir)
  const malformed = { ...LANDER, default_policy: { ...LANDER.default_policy, commission_rate: "25" as unknown as number } }
  const m = await run({ args: [], programsDir: dir, today: "2026-12-01", fetchJson: api([malformed]) })
  assert.equal(m.entries[0].action, "skip")
  assert.deepEqual(snapshot(dir), before)

  // Affitor publishes no commission: the line stays, with no figure.
  const none = { ...LANDER, default_policy: { commission_type: "cps_recurring", commission_rate: 0, duration_months: 12 } }
  const n = await run({ args: [], programsDir: dir, today: "2026-12-01", fetchJson: api([none]) })
  assert.equal(n.entries[0].action, "also-on")
  assert.match(n.entries[0].reason, /Affitor publishes no commission, so the line shows none/)
  assert.deepEqual(parse(readFileSync(join(dir, "landerlab.yaml"), "utf8")).also_on, {
    affitor: { url: "https://affitor.com/marketplace/landerlab" },
  })
})

test("an also_on link is matched like any link: another website, anchors or the skip list write nothing, and the sync never adds one", async () => {
  const cases: [string, AffitorProgram[], Record<string, string>, string, RegExp][] = [
    [LINKED, [{ ...LANDER, link_webpage: "https://landerlab.example" }], {}, "conflict", /marketplace slug now points at a different website/],
    [LINKED.replace("url: https://landerlab.io", "url: &site https://landerlab.io"), [LANDER], {}, "conflict", /yaml anchors present/],
    [LINKED, [LANDER], { landerlab: "hand-kept" }, "skip", /on the skip list .*: hand-kept$/],
    // No link: a website match alone stays a conflict, whose report carries both term sets.
    [LANDERLAB, [LANDER], {}, "conflict", /OA lists landerlab\.io's own program/],
  ]
  for (const [file, rows, skip, action, reason] of cases) {
    const dir = dirWith({ "landerlab.yaml": file })
    const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api(rows), skip })
    const e = entries.find((x) => x.affitor_slug === "landerlab")!
    assert.equal(e.action, action, String(reason))
    assert.match(e.reason, reason)
    assert.deepEqual(written, [])
    assert.equal(readFileSync(join(dir, "landerlab.yaml"), "utf8"), file)
  }
  // Another Affitor program claiming the website never takes the link over.
  const dir = dirWith({ "landerlab.yaml": LINKED })
  const rival = row("lander-two", { name: "Lander Two", link_webpage: "https://landerlab.io" })
  const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api([LANDER, rival]) })
  assert.equal(entries.find((x) => x.affitor_slug === "landerlab")?.action, "also-on")
  assert.match(entries.find((x) => x.affitor_slug === "lander-two")!.reason, /already listed from Affitor program landerlab/)
  assert.equal(written.length, 1)
})

test("an also_on link to a program that left Affitor is removed, on the detail's word only", async () => {
  const dir = dirWith({ "landerlab.yaml": LINKED })
  await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api([LANDER]) })
  const synced = readFileSync(join(dir, "landerlab.yaml"), "utf8")
  const others = [row("still-here")]

  // Gone from the list, but the detail still answers: kept.
  const kept = await run({ args: [], programsDir: dir, today: "2026-11-30", fetchJson: api(others, { details: { landerlab: { success: true, data: LANDER } } }) })
  const k = kept.entries.find((x) => x.oa_slug === "landerlab")!
  assert.equal(k.action, "skip")
  assert.match(k.reason, /detail still answers; not unlinked/)
  assert.equal(readFileSync(join(dir, "landerlab.yaml"), "utf8"), synced)

  // The detail answers not found: the entry goes, the brand's own listing stays byte for byte.
  const { entries, written } = await run({ args: [], programsDir: dir, today: "2026-11-30", fetchJson: api(others) })
  const u = entries.find((x) => x.oa_slug === "landerlab")!
  assert.equal(u.action, "unlink")
  assert.equal(u.affitor_slug, "landerlab")
  assert.equal(written.length, 1)
  const text = readFileSync(join(dir, "landerlab.yaml"), "utf8")
  assert.equal("also_on" in parse(text), false)
  assert.equal(parse(text).updated_at, "2026-11-30")
  assert.equal(ownPart(text), ownPart(LINKED))

  // Unlinks count against the same limit as pauses.
  const many = dirWith(
    Object.fromEntries(
      ["a", "b", "c", "d"].map((s) => [`own-${s}.yaml`, LINKED.replaceAll("landerlab", `own-${s}`)]),
    ),
  )
  await assert.rejects(run({ args: [], programsDir: many, today: TODAY, fetchJson: api(others) }), /4 listings would be paused or unlinked/)
})

test("only Affitor's exact not-found body unlinks or pauses; an outage reported as success: false stops the run (Codex PR206 r1)", async () => {
  // Measured 2026-10-13, then 2026-11-06 with an error object: HTTP 200 and
  // exactly one of these bodies for a slug Affitor does not have.
  const NOT_FOUND = { success: false, data: null, message: "Program not found" }
  const NOT_FOUND_ERROR = { ...NOT_FOUND, error: { code: "program_not_found", message: "Program not found" } }
  const TIMEOUT = { success: false, data: null, message: "Temporary database timeout", code: "SERVICE_UNAVAILABLE" }
  const others = [row("still-here")]
  const own = dirWith({ "landerlab.yaml": LINKED })
  await run({ args: [], programsDir: own, today: TODAY, fetchJson: api([LANDER]) })
  const linked = snapshot(own)
  const FIVE_XX = Symbol("503")
  const answering = (detail: unknown): FetchJson => async (url) => {
    if (url.endsWith("/landerlab") || url.endsWith("/gone")) {
      // What httpJson throws on a non-200.
      if (detail === FIVE_XX) throw new Error(`${url} answered 503`)
      return detail
    }
    return api(others)(url)
  }
  for (const [what, detail] of [
    ["the outage payload", TIMEOUT],
    ["a 5xx", FIVE_XX],
    ["a malformed body", "<html>502 Bad Gateway</html>"],
    ["not-found without its message", { success: false, data: null }],
    ["another message", { success: false, data: null, message: "Program not found in cache" }],
    ["the error body with another code", { ...NOT_FOUND, error: { code: "service_unavailable", message: "Program not found" } }],
    ["an extra key inside error", { ...NOT_FOUND, error: { ...NOT_FOUND_ERROR.error, retry: true } }],
    ["error missing a key", { ...NOT_FOUND, error: { code: "program_not_found" } }],
    ["a code at the top level", { ...NOT_FOUND, code: "program_not_found" }],
  ] as [string, unknown][]) {
    await assert.rejects(run({ args: [], programsDir: own, today: "2026-11-30", fetchJson: answering(detail) }), /landerlab/, what)
    assert.deepEqual(snapshot(own), linked, what)
    // A pause rests on the same answer.
    const paused = dirWith({ "gone.yaml": GONE })
    await assert.rejects(run({ args: [], programsDir: paused, today: TODAY, fetchJson: answering(detail) }), /gone/, what)
    assert.equal(readFileSync(join(paused, "gone.yaml"), "utf8"), GONE, what)
  }
  for (const detail of [NOT_FOUND, NOT_FOUND_ERROR]) {
    const fresh = dirWith({ "landerlab.yaml": LINKED })
    await run({ args: [], programsDir: fresh, today: TODAY, fetchJson: api([LANDER]) })
    const { entries } = await run({ args: [], programsDir: fresh, today: "2026-11-30", fetchJson: answering(detail) })
    assert.equal(entries.find((e) => e.oa_slug === "landerlab")?.action, "unlink", JSON.stringify(detail))
  }
})

test("the sync reads Affitor only on a 200, and the API's not-found body is a 200", async () => {
  const real = globalThis.fetch
  try {
    for (const status of [503, 404, 204]) {
      globalThis.fetch = async () => new Response(status === 204 ? null : "{}", { status })
      await assert.rejects(httpJson(`${LIST}/landerlab`), new RegExp(`answered ${status}`))
    }
    globalThis.fetch = async () => new Response('{"success":false,"data":null,"message":"Program not found"}', { status: 200 })
    assert.equal(affitorNotFound(await httpJson(`${LIST}/nope`)), true)
    globalThis.fetch = async () =>
      new Response('{"success":false,"data":null,"message":"Program not found","error":{"code":"program_not_found","message":"Program not found"}}', { status: 200 })
    assert.equal(affitorNotFound(await httpJson(`${LIST}/nope`)), true)
    globalThis.fetch = async () => new Response("<html>oops</html>", { status: 200 })
    await assert.rejects(httpJson(`${LIST}/nope`))
  } finally {
    globalThis.fetch = real
  }
})

test("a listing linked to a skip-listed Affitor program stays out, whoever matches it (Codex r1 #4)", async () => {
  // acme.yaml links to link-whisper, which is on the committed skip list; acme-new claims its website.
  const dir = dirWith({ "acme.yaml": synced("acme", "https://acme.example").replace("marketplace/acme", "marketplace/link-whisper") })
  const before = snapshot(dir)
  const rows = [row("acme-new", { name: "Acme New", link_webpage: "https://acme.example" })]
  const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api(rows) })
  const acme = entries.find((e) => e.affitor_slug === "acme-new")!
  assert.equal(acme.action, "skip")
  assert.match(acme.reason, /^on the skip list \(data\/affitor-sync-skip\.json\): /)
  assert.deepEqual(written, [])
  assert.deepEqual(snapshot(dir), before)
})

/** The files of the pull request one run would open, with each modified file's base version. */
async function pullRequestFiles(dir: string, rows: AffitorProgram[], today?: string) {
  const before = snapshot(dir)
  const { written } = await run({ args: [], programsDir: dir, today, fetchJson: api(rows) })
  return written.map((path) => {
    const file = basename(path)
    const content = readFileSync(path, "utf8")
    return file in before
      ? { filename: `programs/${file}`, status: "modified", content, baseContent: before[file] }
      : { filename: `programs/${file}`, status: "added", content }
  })
}

test("the affitor-sync merge lane accepts what the sync writes, and only while the API agrees", async (t) => {
  // The lane re-derives every sync-owned field in CommonJS. Running it on
  // this script's own output is what keeps the two mappings from drifting.
  const policy = requireCjs("../.github/scripts/auto-merge-policy.cjs")
  const repo = { full_name: "Affitor/open-affiliate" }
  const pullRequest = {
    user: { login: policy.AFFITOR_SYNC.bot, type: "Bot" },
    labels: [{ name: policy.AFFITOR_SYNC.label }],
    base: { ref: "main", repo },
    head: { ref: `sync/affitor-${TODAY}`, repo },
    draft: false,
  }
  const lane = async (files: unknown[], rows: AffitorProgram[]) =>
    policy.evaluateAffitorSyncPolicy({ pullRequest, files, fetchJson: api(rows) })

  const rows = [
    row("citegraph", { name: "CiteGraph", link_webpage: "https://www.citegraph.app/" }),
    row("lifer", {
      default_policy: { commission_type: "cps_lifetime", commission_rate: 50, duration_months: null },
      cookie_window_days: null,
      default_hold_period_days: 0,
      payout_threshold: null,
    }),
    row("flat-fee", { default_policy: { commission_type: "cps_one_time", commission_fixed: 25 }, default_hold_period_days: 1 }),
    row("one-month", { default_policy: { commission_type: "cps_recurring", commission_rate: 33.3, duration_months: 1 } }),
  ]
  const dir = dirWith({ "gone.yaml": `${GONE}source: affitor-api\n` })

  // Day one: four listings created, one paused. The workflow opens the new
  // listings as their own pull request, for a person; the pause auto-merges.
  const created = await pullRequestFiles(dir, rows, TODAY)
  assert.deepEqual(created.map((f) => `${f.status} ${f.filename}`).sort(), [
    "added programs/citegraph.yaml",
    "added programs/flat-fee.yaml",
    "added programs/lifer.yaml",
    "added programs/one-month.yaml",
    "modified programs/gone.yaml",
  ])
  const newListings = await lane(created.filter((f) => f.status === "added"), rows)
  assert.equal(newListings.eligible, false)
  assert.deepEqual(newListings.newSlugs.sort(), ["citegraph", "flat-fee", "lifer", "one-month"])
  assert.deepEqual(await lane(created.filter((f) => f.status === "modified"), rows), {
    eligible: true,
    reasons: [],
    programCount: 1,
    pauses: 1,
    newSlugs: [],
  })

  // Day two: every term moved on Affitor. Each refresh is in the lane.
  const moved = rows.map((r) => ({
    ...r,
    cookie_window_days: r.cookie_window_days == null ? 45 : null,
    payout_threshold: r.payout_threshold == null ? 100 : null,
    default_hold_period_days: 30,
    default_policy: { ...r.default_policy, commission_rate: r.default_policy?.commission_rate ? 40 : null },
  }))
  const refreshed = await pullRequestFiles(dir, moved, "2026-11-30")
  assert.equal(refreshed.length, 4)
  assert.ok(refreshed.every((f) => f.status === "modified"))
  assert.deepEqual(await lane(refreshed, moved), { eligible: true, reasons: [], programCount: 4, pauses: 0, newSlugs: [] })
  // payout.minimum is the network minimum every listing publishes ("Minimum payout $20 combined across all your
  // programs"), whatever payout_threshold says, set or not.
  for (const f of [...created.filter((x) => x.status === "added"), ...refreshed]) {
    assert.equal(parse(f.content!).payout.minimum, config.network_terms.payout_minimum, f.filename)
  }
  // A pull request that writes the API's payout_threshold as the minimum is out of the lane.
  const threshold = refreshed.map((f) => (f.filename === "programs/citegraph.yaml" ? { ...f, content: f.content!.replace(/^  minimum: \d+$/m, "  minimum: 50") } : f))
  assert.notEqual(threshold.find((f) => f.filename === "programs/citegraph.yaml")!.content, refreshed.find((f) => f.filename === "programs/citegraph.yaml")!.content)
  assert.equal((await lane(threshold, moved)).eligible, false)

  // A listing whose conflicts name cookie_days and payout.minimum (the brand's page and Affitor's disagree)
  // keeps both blank: the sync writes nothing over them, and a pull request that fills them is out of the lane.
  const synced = created.find((f) => f.filename === "programs/citegraph.yaml")!.content!
  const twoWays =
    synced
      .replace(/^cookie_days: \d+\n/m, "")
      .replace(/^  minimum: \d+\n/m, "")
      .replace(conditionsBlock(synced), conditionsBlock(withConditions(synced, affitorConditions(15, [{ field: "payout.minimum" }])))) +
    'conflicts:\n  - field: cookie_days\n    quote: "Brand page: 60 days. Affitor: 90 days."\n    values: ["60 days", "90 days"]\n' +
    '  - field: payout.minimum\n    quote: "Brand page: $50. Affitor: $20."\n    values: [20, 50]\n'
  assert.ok(!/^cookie_days:/m.test(twoWays) && !/^  minimum:/m.test(twoWays))
  assert.ok(!(parse(twoWays).commission.conditions as string).includes(`$${config.network_terms.payout_minimum}`))
  const kept = dirWith({ "citegraph.yaml": twoWays })
  assert.deepEqual(
    (await pullRequestFiles(kept, rows, TODAY)).filter((f) => f.filename === "programs/citegraph.yaml"),
    [],
    "the sync rewrote a term the listing records as stated two ways",
  )
  const filled = {
    filename: "programs/citegraph.yaml",
    status: "modified",
    baseContent: twoWays,
    content: twoWays.replace("tracking_method: cookie\n", "cookie_days: 90\ntracking_method: cookie\n"),
  }
  assert.notEqual(filled.content, twoWays)
  const verdictFilled = await lane([filled], rows)
  assert.equal(verdictFilled.eligible, false)
  assert.match(verdictFilled.reasons.join("\n"), /cookie_days is 90, Affitor says/)
  // ...and so is one that puts the minimum back into the conditions.
  const prose = { ...filled, content: twoWays.replace(conditionsBlock(twoWays), conditionsBlock(synced)) }
  assert.notEqual(prose.content, twoWays)
  assert.equal((await lane([prose], rows)).eligible, false)

  // approval follows auto_accept, and the lane accepts exactly that value.
  const approvalOf = (f?: { content: string | null }) => (f?.content ? parse(f.content).approval : undefined)
  const joins = (auto: unknown) => rows.map((r) => (r.slug === "citegraph" ? { ...r, auto_accept: auto } : r))
  const only = (files: Awaited<ReturnType<typeof pullRequestFiles>>) => files.find((f) => f.filename === "programs/citegraph.yaml")
  for (const [stored, auto, want] of [
    ["", true, "auto"], // blank: filled
    ["", false, "manual"],
    ["approval: manual\n", true, "auto"], // moved on Affitor: follows
    ["approval: auto\n", false, "manual"],
  ] as const) {
    const file = only(await pullRequestFiles(dirWith({ "citegraph.yaml": synced + stored }), joins(auto), TODAY))!
    assert.equal(approvalOf(file), want, `${stored.trim() || "blank"} with auto_accept ${auto}`)
    assert.deepEqual((await lane([file], joins(auto))).reasons, [])
    assert.match((await lane([file], joins(!auto))).reasons.join("\n"), /approval is "(auto|manual)", Affitor says "(auto|manual)"/)
  }
  // No clear answer (missing, null, a string): the listing's value stays, and a pull request that changes it is blocked.
  for (const unclear of [undefined, null, "true", 1]) {
    for (const stored of ["", "approval: manual\n"]) {
      assert.equal(only(await pullRequestFiles(dirWith({ "citegraph.yaml": synced + stored }), joins(unclear), TODAY)), undefined, `${stored.trim()} ${String(unclear)}`)
    }
    const guessed = { filename: "programs/citegraph.yaml", status: "modified", baseContent: synced, content: `${synced}approval: auto\n` }
    assert.match((await lane([guessed], joins(unclear))).reasons.join("\n"), /changes approval, which the sync does not own/)
  }
  // Recorded as stated two ways: stays blank, and filling it is blocked.
  const disputed = `${synced}conflicts:\n  - field: approval\n    quote: "Brand page: reviewed by hand. Affitor: automatic."\n`
  for (const auto of [true, false]) {
    assert.equal(only(await pullRequestFiles(dirWith({ "citegraph.yaml": disputed }), joins(auto), TODAY)), undefined, `auto_accept ${auto}`)
  }
  const settled = { filename: "programs/citegraph.yaml", status: "modified", baseContent: disputed, content: `${disputed}approval: auto\n` }
  for (const auto of [true, false]) {
    const filled = { ...settled, content: `${disputed}approval: ${auto ? "auto" : "manual"}\n` }
    assert.match((await lane([filled], joins(auto))).reasons.join("\n"), /approval is "(auto|manual)", Affitor says absent/)
  }
  // A new listing starts with it.
  assert.equal(approvalOf(only(await pullRequestFiles(dirWith({}), joins(true), TODAY))), "auto")
  assert.equal(approvalOf(only(await pullRequestFiles(dirWith({}), joins(false), TODAY))), "manual")
  // A pause keeps it, and a pull request that drops it is blocked.
  const leaving = await pullRequestFiles(dirWith({ "gone.yaml": `${GONE}source: affitor-api\napproval: manual\n` }), rows, TODAY)
  const paused = leaving.find((f) => f.filename === "programs/gone.yaml")!
  assert.equal(parse(paused.content!).status, "paused")
  assert.equal(approvalOf(paused), "manual")
  assert.deepEqual((await lane([paused], rows)).reasons, [])
  const dropped = { ...paused, content: paused.content!.replace("approval: manual\n", "") }
  assert.match((await lane([dropped], rows)).reasons.join("\n"), /changes approval, which the sync does not own/)

  // The website is read again at merge time: the same slug on another website, or on none, may be another brand.
  const moving = only(await pullRequestFiles(dirWith({ "citegraph.yaml": synced }), joins(true), TODAY))!
  const onSite = (url: string | null) => joins(true).map((r) => (r.slug === "citegraph" ? { ...r, link_webpage: url } : r))
  assert.deepEqual((await lane([moving], onSite("https://citegraph.app/partners"))).reasons, [])
  for (const url of ["https://other-brand.example", "https://linktr.ee", "", null]) {
    assert.match((await lane([moving], onSite(url))).reasons.join("\n"), /website is citegraph\.app, Affitor says \S+, a person must confirm the brand/, String(url))
  }
  // A change of commission alone is held to the same rule.
  const dearer = (url: string | null) => onSite(url).map((r) => ({ ...r, auto_accept: undefined, default_policy: { ...r.default_policy, commission_rate: 40 } }))
  const raised = only(await pullRequestFiles(dirWith({ "citegraph.yaml": synced }), dearer("https://citegraph.app"), TODAY))!
  assert.equal(approvalOf(raised), undefined)
  assert.deepEqual((await lane([raised], dearer("https://citegraph.app"))).reasons, [])
  for (const url of ["https://other-brand.example", null]) {
    assert.match((await lane([raised], dearer(url))).reasons.join("\n"), /a person must confirm the brand/, String(url))
  }
  // A listing whose own url names no brand proves nothing, whatever Affitor says.
  const nameless = (text: string) => text.replace(/^url: .*$/m, "url: https://linktr.ee/")
  const unknown = { ...raised, baseContent: nameless(raised.baseContent!), content: nameless(raised.content!) }
  assert.notEqual(unknown.content, raised.content)
  for (const url of ["https://citegraph.app", "https://linktr.ee/", null]) {
    assert.match((await lane([unknown], dearer(url))).reasons.join("\n"), /website is none, Affitor says \S+, a person must confirm the brand/, String(url))
  }
  for (const [url, site] of [
    ["https://www.A.example/x", "a.example"],
    ["https://linktr.ee/Alpha", "linktr.ee/Alpha"],
    ["https://linktr.ee//Alpha", null],
    ["https://linktr.ee/", null],
    ["https://x.vercel.app/t/u", "x.vercel.app/t"],
    ["not a url", null],
    ["", null],
    [null, null],
  ]) assert.equal(policy.siteOf(url), site, String(url))

  // The sync and the lane agree on the day, whatever the machine's timezone: here it is already 2 January.
  const zone = process.env.TZ
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-01T20:00:00Z") })
  try {
    process.env.TZ = "Asia/Ho_Chi_Minh"
    assert.equal(new Date().getDate(), 2)
    const abroad = only(await pullRequestFiles(dirWith({ "citegraph.yaml": synced }), joins(true)))!
    assert.equal(parse(abroad.content!).updated_at, "2027-01-01")
    assert.deepEqual((await lane([abroad], joins(true))).reasons, [])
    // The machine's own 2 January is still tomorrow for the lane.
    const early = { ...abroad, content: abroad.content!.replace(/^updated_at: .*$/m, 'updated_at: "2027-01-02"') }
    assert.match((await lane([early], joins(true))).reasons.join("\n"), /updated_at is "2027-01-02", not a day up to 2027-01-01/)
  } finally {
    t.mock.timers.reset()
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  }

  // The same pull request after Affitor changed again: blocked, and why.
  const verdict = await lane(refreshed, rows)
  assert.equal(verdict.eligible, false)
  assert.match(verdict.reasons.join("\n"), /commission\.rate is "40%", Affitor says "20%": programs\/citegraph\.yaml/)

  // A brand's own listing linked under also_on: the first fill, a move on
  // Affitor, no published commission and the unlink are each in the lane.
  const own = dirWith({ "landerlab.yaml": LINKED })
  const passes = { eligible: true, reasons: [], programCount: 1, pauses: 0, newSlugs: [] }
  for (const [day, now] of [
    [TODAY, [LANDER]],
    ["2026-11-30", [{ ...LANDER, default_policy: { ...LANDER.default_policy, commission_rate: 25 } }]],
    ["2026-12-01", [{ ...LANDER, default_policy: { commission_type: "cps_lifetime", commission_rate: 0 } }]],
  ] as [string, AffitorProgram[]][]) {
    const files = await pullRequestFiles(own, now, day)
    assert.equal(files.length, 1, day)
    assert.deepEqual(await lane(files, now), passes, day)
    // The same program on another website, or on none: blocked here too.
    for (const url of ["https://other-brand.example", null]) {
      const elsewhere = now.map((r) => ({ ...r, link_webpage: url }))
      assert.match((await lane(files, elsewhere)).reasons.join("\n"), /a person must confirm the brand: programs\/landerlab\.yaml/, day)
    }
    // The next day's Affitor no longer agrees: blocked.
    assert.equal((await lane(files, [{ ...LANDER, default_policy: { commission_type: "cps_one_time", commission_rate: 5 } }])).eligible, false, day)
  }
  const left = [row("still-here")]
  // still-here is new, so it goes to its own pull request.
  const unlinked = (await pullRequestFiles(own, left, "2026-12-02")).filter((f) => f.status === "modified")
  assert.deepEqual(unlinked.map((f) => f.filename), ["programs/landerlab.yaml"])
  assert.deepEqual(await lane(unlinked, left), { ...passes, pauses: 1 })
  assert.equal((await lane(unlinked, [LANDER])).eligible, false)
})

/** Affitor's product_rates for a program that pays by product, as measured on Build to Own 2026-12-28. */
const BY_PRODUCT = {
  state: "ready",
  items: [
    { label: "Replay", rate: 30, type: "cps_one_time" },
    { label: "Master", rate: 15, type: "cps_one_time" },
  ],
}
const NONE = { state: "none", items: [] }
const UNREADABLE = /^product_rates missing or unreadable, so nothing is written$/
/** Every answer but none with no items, and the reason the report gives. */
const NOT_NONE: [what: string, product_rates: unknown, reason: RegExp][] = [
  ["ready", BY_PRODUCT, /^pays by product: edit by hand; Affitor states "Replay" 30% cps_one_time, "Master" 15% cps_one_time$/],
  ["unavailable", { state: "unavailable", items: [] }, UNREADABLE],
  ["null", null, UNREADABLE],
  ["missing", undefined, UNREADABLE],
  ["none with items", { state: "none", items: BY_PRODUCT.items }, UNREADABLE],
  ["none without items", { state: "none" }, UNREADABLE],
  ["none with another key", { state: "none", items: [], partial: true }, UNREADABLE],
  ["none in a list", { state: ["none"], items: [] }, UNREADABLE],
  ["another state", { state: "pending", items: [] }, UNREADABLE],
  ["not an object", "none", UNREADABLE],
  ["ready without items", { state: "ready", items: [] }, UNREADABLE],
  ["ready with a rate as text", { state: "ready", items: [{ label: "Replay", rate: "30", type: "cps_one_time" }] }, UNREADABLE],
  ["ready with a type in a list", { state: "ready", items: [{ label: "Replay", rate: 30, type: ["cps_one_time"] }] }, UNREADABLE],
  ["ready with no label", { state: "ready", items: [{ rate: 30, type: "cps_one_time" }] }, UNREADABLE],
]

/** The affitor-sync merge lane's verdict on `files`, with the API answering `rows`. */
async function mergeLane(files: unknown[], rows: AffitorProgram[]): Promise<{ eligible: boolean; reasons: string[] }> {
  const policy = requireCjs("../.github/scripts/auto-merge-policy.cjs")
  const repo = { full_name: "Affitor/open-affiliate" }
  const pullRequest = {
    user: { login: policy.AFFITOR_SYNC.bot, type: "Bot" },
    labels: [{ name: policy.AFFITOR_SYNC.label }],
    base: { ref: "main", repo },
    head: { ref: `sync/affitor-${TODAY}`, repo },
    draft: false,
  }
  return policy.evaluateAffitorSyncPolicy({ pullRequest, files, fetchJson: api(rows) })
}

/** Two listings whose rates by product a person wrote: one on Affitor, one a brand's own with an also_on entry. */
const HAND_WRITTEN = {
  "course.yaml": `${synced("course", "https://course.example")
    .replace("type: recurring", "type: one-time")
    .replace('rate: "10%"\n  mode: percentage\n  value: 10', 'rate: "up to 30%"\n  mode: tiered\n  value: 30')
    .replace("  currency: USD\n", "  currency: USD\n  conditions: 30% one-time on Replay; 15% one-time on Master.\n")}source: affitor-api
updated_at: "2026-09-01"
last_verified_at: "2026-09-01"
`,
  "landerlab.yaml": LINKED.replace(
    "marketplace/landerlab\n",
    'marketplace/landerlab\n    commission:\n      type: one-time\n      rate: "up to 30%"\n      mode: tiered\n      value: 30\n      currency: USD\n      duration: null\n',
  ),
}
const handRows = (product_rates: unknown) => [row("course", { product_rates }), { ...LANDER, product_rates }]

test("a listing whose program does not answer product_rates none is left byte for byte, and the merge lane refuses to write it", async () => {
  // What the sync writes once Affitor says none: the pull request the lane must refuse under any other answer.
  const back = dirWith(HAND_WRITTEN)
  const defaults = await pullRequestFiles(back, handRows(NONE), TODAY)
  assert.deepEqual(defaults.map((f) => f.filename).sort(), ["programs/course.yaml", "programs/landerlab.yaml"])
  const course = parse(readFileSync(join(back, "course.yaml"), "utf8"))
  assert.deepEqual([course.commission.rate, course.commission.mode, course.commission.duration], ["20%", "percentage", "12 months"])
  assert.equal(course.commission.conditions, HELD_15)
  assert.equal(parse(readFileSync(join(back, "landerlab.yaml"), "utf8")).also_on.affitor.commission.rate, "20%")
  assert.deepEqual((await mergeLane(defaults, handRows(NONE))).reasons, [])

  for (const [what, product_rates, reason] of NOT_NONE) {
    const rows = handRows(product_rates)
    const dir = dirWith(HAND_WRITTEN)
    const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api(rows), skip: {} })
    assert.deepEqual(written, [], what)
    assert.deepEqual(snapshot(dir), HAND_WRITTEN, what)
    assert.deepEqual(entries.map((e) => [e.oa_slug, e.action]), [["course", "skip"], ["landerlab", "skip"]], what)
    for (const e of entries) {
      assert.match(e.reason, reason, what)
      assert.equal("affitor_terms" in e, false, `${what}: the default rate is not reported as the terms`)
    }
    for (const file of defaults) {
      const verdict = await mergeLane([file], rows)
      assert.equal(verdict.eligible, false, `${what} ${file.filename}`)
      assert.match(verdict.reasons.join("\n"), /product_rates is not none with no items, so a person edits this listing/, what)
    }
  }
})

test("a new program that does not answer product_rates none is held out", async () => {
  for (const [what, product_rates, reason] of NOT_NONE) {
    const dir = dirWith({})
    const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api([row("clip", { product_rates })]), skip: {} })
    assert.deepEqual(written, [], what)
    assert.equal(entries[0].action, "skip", what)
    assert.equal(entries[0].file, null, what)
    assert.match(entries[0].reason, reason, what)
  }
})

test("a program that pays by product is reported as such even when its default policy has no commission", async () => {
  const dir = dirWith(HAND_WRITTEN)
  const rows = handRows(BY_PRODUCT).map((r) => ({ ...r, default_policy: null }))
  const { entries, written } = await run({ args: [], programsDir: dir, today: TODAY, fetchJson: api(rows), skip: {} })
  assert.deepEqual(written, [])
  for (const e of entries) assert.match(e.reason, /^pays by product: edit by hand; /)
})

test("a product label cannot break out of its report line", async () => {
  const label = "A\"\npause x\r```<b>[x](https://e.example) @octocat \u202e\u2028"
  const rows = handRows({ state: "ready", items: [{ label, rate: 0, type: "cps_recurring" }, { label: "Bản Replay".padEnd(300, "x"), rate: 5, type: "cps_lifetime" }] })
  const { entries } = await run({ args: ["--dry-run"], programsDir: dirWith(HAND_WRITTEN), today: TODAY, fetchJson: api(rows), skip: {} })
  const { reason } = entries[0]
  assert.doesNotMatch(reason, /[\p{C}\p{Zl}\p{Zp}`<>@[\]]/u)
  assert.ok(reason.includes('"A\\"?pause x????'), reason)
  assert.ok(reason.includes('" 0% cps_recurring, "Bản Replayxxx'), reason)
  assert.ok(reason.length < 300, "a long label is cut")
})

test("the merge lane refuses a commission_type that is not a string, as the sync does", async () => {
  const good = [row("course", { default_policy: { commission_type: "cps_one_time", commission_rate: 40 } })]
  const files = await pullRequestFiles(dirWith({ "course.yaml": HAND_WRITTEN["course.yaml"] }), good, TODAY)
  assert.deepEqual((await mergeLane(files, good)).reasons, [])
  const bad = [row("course", { default_policy: { commission_type: ["cps_one_time"] as unknown as string, commission_rate: 40 } })]
  assert.match(String(affitorTerms(bad[0])), /unknown commission type/)
  assert.match((await mergeLane(files, bad)).reasons.join("\n"), /unknown commission type/)
})
