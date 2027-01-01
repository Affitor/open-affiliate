/** A program with no network in the registry is unknown (schema: null), never in-house. Run after the build steps that write the registry. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { renderToStaticMarkup } from "react-dom/server"
import { IN_HOUSE, NOT_ON_RECORD, liveNetworks, livePrograms, getNetworkStats, networkCounts, networksByProgramCount, programs, searchPrograms, slugToNetwork } from "../src/lib/programs"
import { networkCounts as clientCounts, searchPrograms as searchPage } from "../src/lib/client-programs"
import { joinThrough } from "../src/lib/program-page"
import { leaderRows } from "../src/app/rankings/leaderboard/rows"
import NetworkPage from "../src/app/networks/[slug]/page"
import registryData from "../src/lib/registry.json"
import { programMd } from "./generate-md"

const unknown = livePrograms.filter((p) => !p.network)
const inHouse = livePrograms.filter((p) => p.network === IN_HOUSE)

test("the in-house group holds only programs filed as in-house", async () => {
  assert.ok(unknown.length > 0 && inHouse.length > 0)
  assert.equal(networksByProgramCount().find((n) => n.network === IN_HOUSE)!.programs.length, inHouse.length)
  assert.equal(getNetworkStats().find((n) => n.network === IN_HOUSE)!.programCount, inHouse.length)
  assert.equal(searchPrograms({ network: IN_HOUSE }).length, inHouse.length)
  assert.equal(searchPage({ network: IN_HOUSE }).length, inHouse.length)
  const html = renderToStaticMarkup(await NetworkPage({ params: Promise.resolve({ slug: IN_HOUSE }) }))
  assert.ok(html.includes(`${inHouse.length} programs are listed as in-house`))
  assert.ok(!html.includes(`href="/programs/${unknown[0].slug}"`))
})

test("an unknown network reads as not on record, can be filtered, and has no page", () => {
  const p = unknown[0]
  assert.equal(joinThrough(p, null), "Not on record")
  assert.match(programMd(registryData.programs.find((r) => r.slug === p.slug) as unknown as Parameters<typeof programMd>[0]), /^Network: Not on record$/m)
  const row = leaderRows().rows.find((r) => unknown.some((u) => u.slug === r.slug))
  if (row) assert.equal(row.network, "Not on record")
  assert.equal(searchPrograms({ network: NOT_ON_RECORD }).length, unknown.length)
  assert.equal(searchPage({ network: NOT_ON_RECORD }).length, unknown.length)
  assert.equal(networkCounts[NOT_ON_RECORD], programs.filter((p) => !p.network).length)
  // The browser gets live programs only.
  assert.equal(clientCounts[NOT_ON_RECORD], unknown.length)
  assert.ok(!liveNetworks.includes(NOT_ON_RECORD))
  assert.equal(slugToNetwork(NOT_ON_RECORD), undefined)
})
