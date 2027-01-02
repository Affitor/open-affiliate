import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { networkRows } from "../src/lib/network-compare"
import { NETWORKS_POST, networkEntries, networksFaq } from "../src/lib/networks-post"
import { NETWORK_META, NOT_COMPARED, livePrograms, networkHowToJoin } from "../src/lib/programs"

const rows = networkRows()

test("the comparison holds every network in the registry but in-house and the ones we do not compare", () => {
  const want = [...new Set(livePrograms.map((p) => p.network ?? "in-house"))].filter((n) => n !== "in-house" && !NOT_COMPARED.includes(n)).sort()
  assert.deepEqual(rows.map((r) => r.network).sort(), want)
})

test("each row counts the registry's programs; categories that tie are all shown or none", () => {
  for (const r of rows) {
    const programs = livePrograms.filter((p) => p.network === r.network)
    const verified = programs.filter((p) => p.verified)
    assert.equal(r.programs, programs.length, r.name)
    assert.equal(r.recurring, verified.length < 5 ? null : `${verified.filter((p) => p.commission.type === "recurring").length} of ${verified.length} verified`, r.name)
    const count = (c: string) => programs.filter((p) => p.category === c).length
    assert.ok(r.categories.length <= 3, r.name)
    const least = Math.min(...r.categories.map(count))
    if (r.programs >= 20) assert.ok(r.categories.length > 0, `${r.name}: no category shown`)
    for (const c of new Set(programs.map((p) => p.category))) {
      if (!r.categories.includes(c)) assert.ok(r.categories.length === 0 || count(c) < least, `${r.name}: ${c} has as many programs as one shown`)
    }
  }
})

test("only a network with a source says how to join it", () => {
  for (const [n, meta] of Object.entries(NETWORK_META)) {
    const text = networkHowToJoin(n)
    assert.doesNotMatch(text, /apply once|request access|from inside it/i, n)
    if (meta.kind === "marketplace" && n !== "affitor") assert.equal(text, `For programs on ${meta.name}, check the brand's own page for how to join.`)
  }
  assert.match(networkHowToJoin("affitor"), /one partner account/)
})

test("one account for many brands is said of networks in general with \"usually\", and by name only of Affitor", () => {
  const ours = /(?<!usually gives you )(one|a single) (partner )?account/i
  const paid = /(?<!usually )pays you on their behalf|pay partners themselves/i
  for (const [n, meta] of Object.entries(NETWORK_META)) if (n !== "affitor") assert.doesNotMatch(meta.description, ours, n)
  const { networks, ...rest } = NETWORKS_POST
  for (const n of networks) if (n.network !== "affitor") assert.doesNotMatch(JSON.stringify(n), /(one|a single) (partner )?account/i, n.network)
  const general = JSON.stringify([rest, networksFaq(networkEntries())])
  assert.doesNotMatch(general, ours)
  assert.doesNotMatch(general, paid)
  assert.doesNotMatch(readFileSync("src/app/networks/page.tsx", "utf8"), ours)
})

test("a network we do not compare gets no word on how to join it", () => {
  for (const n of NOT_COMPARED) {
    for (const text of [NETWORK_META[n].description, networkHowToJoin(n)]) assert.doesNotMatch(text, /appl(y|ies)|marketplace|browse|join (store|them|it|once)|once/i, n)
    assert.ok(livePrograms.some((p) => p.network === n), `${n} has no live program left: remove it from NOT_COMPARED`)
  }
})
