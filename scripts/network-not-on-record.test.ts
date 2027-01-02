/** A program with no network in the registry is unknown (schema: null), never in-house. Run after the build steps that write the registry. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { IN_HOUSE, NOT_ON_RECORD, liveNetworks, livePrograms, getNetworkStats, networkCounts, networksByProgramCount, programs, searchPrograms, slugToNetwork } from "../src/lib/programs"
import { networkCounts as clientCounts, searchPrograms as searchPage } from "../src/lib/client-programs"
import { joinThrough } from "../src/lib/program-page"
import { leaderRows } from "../src/app/rankings/leaderboard/rows"
import NetworkPage from "../src/app/networks/[slug]/page"
import registryData from "../src/lib/registry.json"
import ComparePage from "../src/app/compare/page"
import ProgramPage from "../src/app/programs/[slug]/page"
import { RankedTable } from "../src/components/ranked-table"
import { PostProgramBlock } from "../src/components/post-program-block"
import { buildBestList, categoryList } from "../src/lib/best-lists"
import { bestListMd, leaderboardMd, llmsTxt, programMd } from "./generate-md"

const unknown = livePrograms.filter((p) => !p.network)
// Once every live program has a network on record, there is nothing left for the last two tests to show.
const skip = unknown.length === 0 && "every live program has a network on record"
const inHouse = livePrograms.filter((p) => p.network === IN_HOUSE)

test("the in-house group holds only programs filed as in-house", async () => {
  assert.ok(inHouse.length > 0)
  assert.equal(networksByProgramCount().find((n) => n.network === IN_HOUSE)!.programs.length, inHouse.length)
  assert.equal(getNetworkStats().find((n) => n.network === IN_HOUSE)!.programCount, inHouse.length)
  assert.equal(searchPrograms({ network: IN_HOUSE }).length, inHouse.length)
  assert.equal(searchPage({ network: IN_HOUSE }).length, inHouse.length)
  const html = renderToStaticMarkup(await NetworkPage({ params: Promise.resolve({ slug: IN_HOUSE }) }))
  assert.ok(html.includes(`${inHouse.length} programs are listed as in-house`))
  if (unknown.length) assert.ok(!html.includes(`href="/programs/${unknown[0].slug}"`))
})

test("an unknown network reads as not on record, can be filtered, and has no page", { skip }, () => {
  const p = unknown[0]
  assert.equal(joinThrough(p, null), "Not on record")
  assert.match(programMd(registryData.programs.find((r) => r.slug === p.slug) as unknown as Parameters<typeof programMd>[0]), /^Network: Not on record$/m)
  const row = leaderRows().rows.find((r) => unknown.some((u) => u.slug === r.slug))
  // The leaderboard may hold no such program.
  if (row) assert.equal(row.network, "Not on record")
  assert.equal(searchPrograms({ network: NOT_ON_RECORD }).length, unknown.length)
  assert.equal(searchPage({ network: NOT_ON_RECORD }).length, unknown.length)
  assert.equal(networkCounts[NOT_ON_RECORD], programs.filter((p) => !p.network).length)
  // The browser gets live programs only.
  assert.equal(clientCounts[NOT_ON_RECORD], unknown.length)
  assert.ok(!liveNetworks.includes(NOT_ON_RECORD))
  assert.equal(slugToNetwork(NOT_ON_RECORD), undefined)
})

test("every page and .md list that names a program's network says not on record for an unknown one", { skip }, async () => {
  const p = unknown[0]
  const list = categoryList(p.category)
  const view = (ComparePage().props.children as { props: { programs?: { slug: string; network: string }[] } }[]).find((c) => c.props.programs)!
  assert.equal(view.props.programs!.find((r) => r.slug === p.slug)!.network, "Not on record")
  const page = renderToStaticMarkup(await ProgramPage({ params: Promise.resolve({ slug: p.slug }) }))
  assert.match(page, /data-term="network"[^>]*><dt[^>]*>Network<\/dt><dd[^>]*>Not on record<\/dd>/)
  const blocks = {
    table: renderToStaticMarkup(createElement(RankedTable, { list, rows: [p] })),
    post: renderToStaticMarkup(createElement(PostProgramBlock, { program: p, copy: { slug: p.slug, bestFor: "x", why: "x" }, index: 0, campaign: "x" })),
  }
  for (const [name, html] of Object.entries(blocks)) {
    assert.match(html, />Not on record</, name)
    assert.doesNotMatch(html, /In-house|Its own program/, name)
  }
  assert.match(renderToStaticMarkup(createElement(PostProgramBlock, { program: inHouse[0], copy: { slug: inHouse[0].slug, bestFor: "x", why: "x" }, index: 0, campaign: "x" })), />Its own program</)

  // The .md rows, for an unknown program each list really shows.
  const lineOf = (md: string, slugs: string[]) => md.split("\n").find((l) => slugs.some((s) => l.includes(`/programs/${s}.md)`) || l.includes(`/programs/${s})`) || l.includes(`/programs/${s}/oas)`)))
  const shown = [...new Set(unknown.map((u) => u.category))].map(categoryList).map((l) => ({ l, slugs: buildBestList(l).rows.filter((r) => !r.network).map((r) => r.slug) })).find((x) => x.slugs.length)
  if (shown) assert.match(lineOf(bestListMd(shown.l, "/x"), shown.slugs)!, /network: Not on record/)
  const ranked = leaderRows().rows.filter((r) => unknown.some((u) => u.slug === r.slug)).map((r) => r.slug)
  if (ranked.length) assert.match(lineOf(leaderboardMd()!, ranked)!, /Not on record/)
  assert.match(llmsTxt(), new RegExp(`/networks/in-house\\.md\\) — ${inHouse.length} programs`))
})
