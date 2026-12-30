import { readFileSync } from "node:fs"
import { gzipSync } from "node:zlib"
import {
  commissionRank as fullCommissionRank,
  categories as fullCategories,
  commissionDisplay as fullCommissionDisplay,
  commissionLabel as fullCommissionLabel,
  livePrograms as fullPrograms, // client lists only live programs
  programs as allPrograms,
} from "../src/lib/programs"
import type { Columns } from "../src/lib/client-columns"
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
  clientPrograms.map((program) => [program.slug, program])
)

for (const fullProgram of fullPrograms) {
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
  }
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

const raw = JSON.parse(readFileSync(clientRegistryPath, "utf8")) as { count: number; columns: Columns }
for (const [name, values] of Object.entries(raw.columns)) {
  if (values.length !== raw.count) fail(`column ${name} has ${values.length} values for ${raw.count} programs`)
}

/**
 * The browser gets this file whole, paused and closed programs included, so
 * a row of an unverified program carries only the fields named here (no cookie
 * window, payout or approval) and no sentence of prose stating one.
 */
const UNVERIFIED_FIELDS = new Set([
  "slug", "name", "category", "tags", "commission", "shortDescription", "verified", "network", "createdAt", "source",
  "oas", "commissionRank", "status",
])
const COMMISSION_FIELDS = new Set(["type", "rate", "mode", "value", "currency", "duration"])
const fullBySlug = new Map(allPrograms.map((p) => [p.slug, p]))
for (const row of allClientPrograms) {
  const full = fullBySlug.get(row.slug)
  if (!full) fail(`client row ${row.slug} is not in the registry`)
  if (termsConfirmed(full)) continue
  const extra = [
    ...Object.keys(row).filter((key) => !UNVERIFIED_FIELDS.has(key)),
    ...Object.keys(row.commission).filter((key) => !COMMISSION_FIELDS.has(key)),
  ]
  if (extra.length) fail(`unverified ${full.slug} ships ${extra.join(", ")} to the browser`)
  if (row.shortDescription !== confirmedPitch(full, full.shortDescription)) {
    fail(`unverified ${full.slug} ships a shortDescription with terms in it`)
  }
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
