import { readFileSync } from "node:fs"
import { isDeepStrictEqual } from "node:util"
import { gzipSync } from "node:zlib"
import {
  commissionRank as fullCommissionRank,
  categories as fullCategories,
  commissionDisplay as fullCommissionDisplay,
  commissionLabel as fullCommissionLabel,
  livePrograms as fullPrograms, // client lists only live programs
  programs as allPrograms,
} from "../src/lib/programs"
import { toColumns, type Columns } from "../src/lib/client-columns"
import { confirmedPitch, termsConfirmed } from "../src/lib/confirmed-terms"
import { getOasScore, oasCell, programOas as fullProgramOas } from "../src/lib/oas"
import {
  programOas as clientProgramOas,
  categories as clientCategories,
  commissionDisplay as clientCommissionDisplay,
  commissionLabel as clientCommissionLabel,
  allPrograms as allClientPrograms,
  programs as clientPrograms,
} from "../src/lib/client-programs"

// The projection grows with the registry, which is the point of the product, so
// the shape is budgeted per program: a field that bloats every row trips it.
// 13 Oct 2026: 68,992 gzip bytes for 926 programs (74.5 per program). The
// ceiling caps total weight far below the ~205 KB full-registry chunk that
// #104 took off the catalog pages.
// 30 Dec 2026: measured without the file's indentation, which the browser never
// gets (134,864 gzip bytes for the built chunk, 149,994 for the file). The
// per-program budget moves with the measure; the ceiling stays.
// Same day, one array per field (client-columns.ts): 64.1 bytes per program (111,169 for 1,733).
const CLIENT_REGISTRY_GZIP_PER_PROGRAM = 66
const CLIENT_REGISTRY_GZIP_CEILING = 150_000
const clientRegistryPath = new URL(
  "../src/lib/client-registry.json",
  import.meta.url
)

function fail(message: string): never {
  throw new Error(`[client-registry] ${message}`)
}

if (clientPrograms.length !== fullPrograms.length) {
  fail(
    `program count differs: client=${clientPrograms.length}, full=${fullPrograms.length}`
  )
}

if (clientCategories.join("\n") !== fullCategories.join("\n")) {
  fail("category list differs from the full registry")
}

const clientBySlug = new Map(
  allClientPrograms.map((program) => [program.slug, program])
)

// Every row, paused and closed programs included: the browser downloads the
// whole file. The projection leaves the cookie window, payout and any prose
// stating a term out of an unverified row, so an exact match keeps them out.
if (allClientPrograms.length !== allPrograms.length) {
  fail(`row count differs: client=${allClientPrograms.length}, full=${allPrograms.length}`)
}
const expectedRows: object[] = []
for (const fullProgram of allPrograms) {
  const clientProgram = clientBySlug.get(fullProgram.slug)
  if (!clientProgram) fail(`missing ${fullProgram.slug}`)

  const expectedProjection = {
    slug: fullProgram.slug,
    name: fullProgram.name,
    category: fullProgram.category,
    tags: fullProgram.tags,
    commission: {
      type: fullProgram.commission.type,
      rate: fullProgram.commission.rate,
      mode: fullProgram.commission.mode,
      value: fullProgram.commission.value,
      currency: fullProgram.commission.currency,
      duration: fullProgram.commission.duration ?? undefined,
    },
    // Unverified: no cookie window, in figures or prose (confirmed-terms.ts).
    cookieDays: termsConfirmed(fullProgram) ? fullProgram.cookieDays : undefined,
    shortDescription: confirmedPitch(fullProgram, fullProgram.shortDescription),
    verified: fullProgram.verified,
    network: fullProgram.network ?? null,
    createdAt: fullProgram.createdAt,
    source: fullProgram.source,
    oas: oasCell(getOasScore(fullProgram.slug)),
    commissionRank: fullCommissionRank(fullProgram),
    payoutMethods: termsConfirmed(fullProgram) && fullProgram.payoutMethods?.length ? fullProgram.payoutMethods : undefined,
    payoutMinimum: termsConfirmed(fullProgram) ? fullProgram.payout.minimum : undefined,
    status: fullProgram.status && fullProgram.status !== "active" ? fullProgram.status : undefined,
  }
  expectedRows.push(expectedProjection)
  const normalizedClientProgram = {
    ...clientProgram,
    commission: {
      ...clientProgram.commission,
      duration: clientProgram.commission.duration ?? undefined,
    },
  }

  if (
    JSON.stringify(normalizedClientProgram) !== JSON.stringify(expectedProjection)
  ) {
    fail(`${fullProgram.slug} projection differs from the full registry`)
  }

  const checks: Array<[string, unknown, unknown]> = [
    ["name", clientProgram.name, fullProgram.name],
    ["category", clientProgram.category, fullProgram.category],
    ["cookieDays", clientProgram.cookieDays, termsConfirmed(fullProgram) ? fullProgram.cookieDays : undefined],
    ["verified", clientProgram.verified, fullProgram.verified],
    ["network", clientProgram.network, fullProgram.network],
    ["oas", clientProgramOas(clientProgram), fullProgramOas(fullProgram)],
    ["commissionRank", clientProgram.commissionRank, fullCommissionRank(fullProgram)],
    [
      "commissionDisplay",
      clientCommissionDisplay(clientProgram.commission),
      fullCommissionDisplay(fullProgram.commission),
    ],
    [
      "commissionLabel",
      clientCommissionLabel(clientProgram.commission),
      fullCommissionLabel(fullProgram.commission),
    ],
  ]

  for (const [field, clientValue, fullValue] of checks) {
    if (!Object.is(clientValue, fullValue)) {
      fail(
        `${fullProgram.slug}.${field} differs: client=${String(clientValue)}, full=${String(fullValue)}`
      )
    }
  }
}

// The file itself, not only what the reader makes of it: nothing in it but the
// packed projection.
const raw = JSON.parse(readFileSync(clientRegistryPath, "utf8")) as { columns: Columns }
const { generated_at } = JSON.parse(readFileSync(new URL("../src/lib/registry.json", import.meta.url), "utf8")) as { generated_at: string }
const expected = { generated_at, count: allPrograms.length, categories: fullCategories, columns: toColumns(expectedRows) }
if (!isDeepStrictEqual(raw, expected)) {
  const names = [...new Set([...Object.keys(raw.columns), ...Object.keys(expected.columns)])]
  const off = names.filter((name) => !isDeepStrictEqual(raw.columns[name], expected.columns[name]))
  fail(`the file differs from the packed full registry: ${off.length ? `column ${off.join(", ")}` : "outside the columns"}`)
}

// The bundler ships the JSON without the indentation the committed file has.
const gzipBytes = gzipSync(JSON.stringify(raw)).byteLength
const gzipBudget = Math.min(
  CLIENT_REGISTRY_GZIP_PER_PROGRAM * clientPrograms.length,
  CLIENT_REGISTRY_GZIP_CEILING
)
if (gzipBytes > gzipBudget) {
  fail(
    `gzip size ${gzipBytes} exceeds ${gzipBudget} byte budget (${CLIENT_REGISTRY_GZIP_PER_PROGRAM} per program, ceiling ${CLIENT_REGISTRY_GZIP_CEILING})`
  )
}

console.log(
  `Client registry verified: ${clientPrograms.length} programs, ${gzipBytes} gzip bytes`
)
