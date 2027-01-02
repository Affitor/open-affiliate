/**
 * The hosted MCP route's metadata, tools, resource, CORS and flood guard,
 * plus stdio metadata parity. No external requests or local Next build.
 *
 * Run with `npx tsx --test scripts/mcp-route.test.ts`.
 *
 * The limiter's window is module state. Tests that call withinLimit freeze
 * Date.now at a time of their own, later than any earlier test's, so each one
 * starts a fresh window and none depends on the real clock.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { setFlagsFromString } from "node:v8"
import { runInNewContext } from "node:vm"
import { readFileSync, existsSync } from "node:fs"
import { PassThrough } from "node:stream"
import { resolve } from "node:path"
import { z } from "zod"
import ts from "typescript"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import {
  CallToolResultSchema,
  InitializeResultSchema,
  ListResourcesResultSchema,
  ListToolsResultSchema,
  ReadResourceResultSchema,
  type CallToolResult,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js"
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv"
import { clientAddress, createMcpRoute, registerTools, withinLimit } from "../src/lib/mcp-route"
import { categories, livePrograms, programs, searchPrograms as searchServer, termsConfirmed } from "../src/lib/programs"
import { searchPrograms as searchPage } from "../src/lib/client-programs"
import { apiProgram } from "../src/lib/no-program"
import { programMd } from "./generate-md"
import { restGetProgram } from "./surface-test-helpers"
import { hashIp, type SubmissionDeps } from "../src/lib/submissions/service"
import { memoryStore } from "./submissions-memory"

const PER_WINDOW = 1200
const WINDOW_MS = 60_000

let clock = Date.now()
/** Freeze Date.now at a fresh time, one hour past the previous test's. */
function freeze(t: { after: (fn: () => void) => void }): { now: number } {
  clock += 60 * WINDOW_MS
  const c = { now: clock }
  mock.method(Date, "now", () => c.now)
  t.after(() => mock.restoreAll())
  return c
}

function from(address: string): Request {
  return new Request("https://openaffiliate.dev/mcp", {
    method: "POST",
    headers: { "x-forwarded-for": address },
  })
}

test("preflight allows mcp-protocol-version, which the SDK sends after initialize", () => {
  for (const base of ["", "/api"]) {
    const res = createMcpRoute().OPTIONS()
    assert.equal(res.status, 204)
    const allowed = (res.headers.get("access-control-allow-headers") ?? "")
      .split(",")
      .map((h) => h.trim().toLowerCase())
    for (const h of ["content-type", "authorization", "accept", "mcp-protocol-version", "mcp-method", "mcp-name"]) {
      assert.ok(allowed.includes(h), `${base}/mcp preflight is missing ${h}: ${allowed}`)
    }
    assert.equal(res.headers.get("access-control-expose-headers"), "Retry-After")
  }
})

test("client address keys are capped at 45 characters, the longest unscoped textual IPv6", () => {
  const longestIpv6 = "ffff:ffff:ffff:ffff:ffff:ffff:255.255.255.255"
  assert.equal(longestIpv6.length, 45)
  assert.equal(clientAddress(from(longestIpv6)), longestIpv6)
  assert.equal(clientAddress(from("203.0.113.7, 10.0.0.1")), "203.0.113.7")
  assert.equal(clientAddress(from("x".repeat(8192))).length, 45)
  const realIp = new Request("https://openaffiliate.dev/mcp", { headers: { "x-real-ip": "y".repeat(500) } })
  assert.equal(clientAddress(realIp), "y".repeat(45))
  assert.equal(clientAddress(new Request("https://openaffiliate.dev/mcp")), "unknown")
})

test("a capped key does not keep the long header it was cut from alive", () => {
  setFlagsFromString("--expose-gc")
  const gc = runInNewContext("gc") as () => void
  const heap = () => {
    gc()
    gc()
    return process.memoryUsage().heapUsed
  }
  const keys: string[] = []
  const before = heap()
  for (let i = 0; i < 10_000; i++) {
    keys.push(clientAddress(from(`retain-${i}-`.padEnd(45, "a") + "x".repeat(8192) + i)))
  }
  const retainedMiB = (heap() - before) / 1048576
  assert.equal(new Set(keys).size, 10_000)
  // 10,000 × 8 KB headers is ~80 MiB if each key is a view into its header;
  // copies of 45 characters are ~1 MiB.
  assert.ok(retainedMiB < 10, `10,000 capped keys retained ${retainedMiB.toFixed(1)} MiB`)
})

test("addresses that differ only after 45 characters share one bucket", (t) => {
  freeze(t)
  const prefix = "cap-test-".padEnd(45, "a")
  for (let i = 0; i < PER_WINDOW; i++) {
    assert.ok(withinLimit(from(prefix + "-" + i + "-".repeat(4000))), `request ${i + 1} was refused`)
  }
  assert.equal(withinLimit(from(prefix + "-another")), false)
})

test("the window is fixed: 1200 just before a boundary and 1200 just after all get through", (t) => {
  const c = freeze(t)
  // Another address opens the window at c.now.
  assert.ok(withinLimit(from("192.0.2.1")))

  const address = "198.51.100.23"
  c.now += WINDOW_MS - 1
  let allowed = 0
  for (let i = 0; i < PER_WINDOW + 50; i++) if (withinLimit(from(address))) allowed++
  assert.equal(allowed, PER_WINDOW, "the first window must stop at 1200")

  c.now += 1 // next window, 1 ms later
  for (let i = 0; i < PER_WINDOW + 50; i++) if (withinLimit(from(address))) allowed++
  assert.equal(allowed, 2 * PER_WINDOW, "2400 from one address within 1 ms across the boundary")
})

const HINTS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
}
/** submit_program only queues: not read-only, never destructive, idempotent per domain while queued. */
const SUBMIT_HINTS = { ...HINTS, readOnlyHint: false }
const hintsFor = (name: string) => (name === "submit_program" ? SUBMIT_HINTS : HINTS)
const TITLES = {
  search_programs: "Search Programs",
  get_program: "Get Program",
  list_categories: "List Categories",
  submit_program: "Submit Program",
  get_submission_status: "Get Submission Status",
}

/** Exercise the real handler and decode either JSON or Streamable HTTP SSE. */
function rpcClient(base: string, submissions?: () => SubmissionDeps | null, headers: Record<string, string> = {}) {
  const route = submissions ? createMcpRoute(submissions) : createMcpRoute()
  let id = 0
  return async <T>(method: string, params: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> => {
    const res = await route.POST(new Request(`https://openaffiliate.dev${base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
    }))
    assert.equal(res.status, 200, `${base}/mcp ${method}`)
    assert.equal(res.headers.get("access-control-allow-origin"), "*")
    const raw = await res.text()
    const json = raw.trim().startsWith("{") ? raw : raw.split("\n").find((line) => line.startsWith("data: "))?.slice(6)
    assert.ok(json, `Missing JSON-RPC response for ${method}: ${raw}`)
    const envelope = JSON.parse(json)
    assert.equal(envelope.id, id)
    assert.equal(envelope.error, undefined, JSON.stringify(envelope.error))
    return schema.parse(envelope.result)
  }
}

function textContent(result: CallToolResult): unknown {
  assert.equal(result.content.length, 1)
  const block = result.content[0]
  assert.equal(block.type, "text")
  return JSON.parse(block.text)
}

const validator = new AjvJsonSchemaValidator()
function validates(tool: Tool, result: CallToolResult) {
  assert.notEqual(result.isError, true, JSON.stringify(result.content))
  assert.ok(tool.outputSchema, `${tool.name} needs an output schema`)
  assert.ok(result.structuredContent, `${tool.name} needs structured content`)
  const validate = validator.getValidator(tool.outputSchema)
  const checked = validate(result.structuredContent)
  assert.equal(checked.valid, true, checked.errorMessage)
  // A negative control proves this is checking the advertised schema rather
  // than accepting any object. All three successful outputs have required keys.
  assert.equal(validate({}).valid, false)
}

/** Check nested objects, array items and nullable/union branches too. */
function assertPropertyDescriptions(schema: unknown, path: string): void {
  if (!schema || typeof schema !== "object") return
  const node = schema as Record<string, unknown>
  if (node.properties) {
    for (const [name, property] of Object.entries(node.properties as Record<string, Record<string, unknown>>)) {
      assert.equal(typeof property.description, "string", `${path}.${name} needs a description`)
      assert.ok((property.description as string).trim(), `${path}.${name} has an empty description`)
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (Array.isArray(value)) value.forEach((item, index) => assertPropertyDescriptions(item, `${path}.${key}[${index}]`))
    else assertPropertyDescriptions(value, `${path}.${key}`)
  }
}

function inputDescription(tool: Tool, name: string): string {
  const property = tool.inputSchema.properties?.[name] as { description?: unknown } | undefined
  assert.ok(typeof property?.description === "string", `${tool.name}.${name} needs a description`)
  return property.description
}

for (const base of ["", "/api"]) {
  test(`${base}/mcp documents real, case-sensitive category names and slug discovery`, async () => {
    const rpc = rpcClient(base)
    const { tools } = await rpc("tools/list", {}, ListToolsResultSchema)
    const search = tools.find((tool) => tool.name === "search_programs")!
    const description = inputDescription(search, "category")
    assert.match(description, /exact category name.*list_categories/)
    assert.match(description, /case-sensitive/)
    const examples = [...description.matchAll(/'([^']+)'/g)].map((match) => match[1])
    assert.equal(examples.length, 2, "Document two real category examples")
    const listed = await rpc("tools/call", { name: "list_categories", arguments: {} }, CallToolResultSchema)
    const listedCategories = textContent(listed) as { name: string; count: number }[]
    for (const example of examples) {
      const category = listedCategories.find((entry) => entry.name === example)
      assert.ok(category, `Category example is not returned by list_categories: ${example}`)
      assert.ok(category.count > 0, `Category example has no active programs: ${example}`)
      for (const name of [example, example.toLowerCase(), example.toLowerCase().replaceAll(" ", "-")]) {
        const result = await rpc("tools/call", { name: "search_programs", arguments: { category: name } }, CallToolResultSchema)
        const matches = result.structuredContent!.programs as { category: string }[]
        assert.equal(matches.length, name === example ? category.count : 0)
        assert.ok(matches.every((program) => program.category === name))
      }
    }
    const slugDescription = inputDescription(tools.find((tool) => tool.name === "get_program")!, "slug")
    assert.match(slugDescription, /slug.*search_programs/)
    assert.match(slugDescription, /program URL/)
    assert.match(slugDescription, /[Aa]liases resolve/)
  })

  test(`${base}/mcp search returns what the API and the page return, in the same order`, async () => {
    const rpc = rpcClient(base)
    const slugs = (ps: { slug: string }[]) => ps.map((p) => p.slug).join(" ")
    for (const query of [undefined, "php", "AI video tools", "AI code", "Windows apps", "lifetime cookie"]) {
      for (const verified of [undefined, true]) {
        const result = await rpc("tools/call", { name: "search_programs", arguments: { query, verified_only: verified } }, CallToolResultSchema)
        const found = slugs(result.structuredContent!.programs as { slug: string }[])
        const label = `${query}${verified ? ", verified only" : ""}`
        assert.ok(found === slugs(searchServer({ query, verified })), `${label}: MCP and API`)
        assert.ok(found === slugs(searchPage({ query, verified })), `${label}: MCP and page`)
      }
      const typed = await rpc("tools/call", { name: "search_programs", arguments: { query, commission_type: "recurring" } }, CallToolResultSchema)
      assert.ok(slugs(typed.structuredContent!.programs as { slug: string }[]) === slugs(searchServer({ query, commissionType: "recurring" })), `${query}, recurring only`)
    }
  })

  test(`${base}/mcp search with a number or a sign matches only as typed, in registry order, without sorting`, async (t) => {
    const rpc = rpcClient(base)
    const slugs = (ps: { slug: string }[]) => ps.map((p) => p.slug).join(" ")
    let sorted = 0
    // The results keep registry order, so putting every program in score order first would be wasted work.
    const sort = Array.prototype.sort
    t.after(() => { Array.prototype.sort = sort })
    Array.prototype.sort = function (this: unknown[], compare) {
      if (this.length > 100 && (this[0] as { slug?: string } | null)?.slug) sorted++
      return sort.call(this, compare)
    } as typeof sort
    for (const query of ["20% to 25%", "20%", "10", "video 30% commission", "90-day cookie", "ai-free tools", "c++ platform", "c# platform", "ai-platform"]) {
      for (const verified of [undefined, true]) {
        const result = await rpc("tools/call", { name: "search_programs", arguments: { query, verified_only: verified } }, CallToolResultSchema)
        const want = livePrograms.filter((p) => (!verified || p.verified) && [p.name, p.shortDescription, p.category, ...p.tags].some((text) => text.toLowerCase().includes(query)))
        assert.ok(slugs(result.structuredContent!.programs as { slug: string }[]) === slugs(want), `${query}${verified ? ", verified only" : ""}`)
      }
      const typed = await rpc("tools/call", { name: "search_programs", arguments: { query, commission_type: "recurring" } }, CallToolResultSchema)
      const want = livePrograms.filter((p) => p.commission.type === "recurring" && [p.name, p.shortDescription, p.category, ...p.tags].some((text) => text.toLowerCase().includes(query)))
      assert.ok(slugs(typed.structuredContent!.programs as { slug: string }[]) === slugs(want), `${query}, recurring only`)
    }
    const inAi = await rpc("tools/call", { name: "search_programs", arguments: { query: "20%", category: "AI" } }, CallToolResultSchema)
    const wantAi = livePrograms.filter((p) => p.category === "AI" && [p.name, p.shortDescription, ...p.tags].some((text) => text.includes("20%")))
    assert.ok(wantAi.length > 0 && slugs(inAi.structuredContent!.programs as { slug: string }[]) === slugs(wantAi), "20%, AI only")
    assert.equal(sorted, 0)
  })

  test(`${base}/mcp describes every output-schema property, including nested terms and alternatives`, async () => {
    const { tools } = await rpcClient(base)("tools/list", {}, ListToolsResultSchema)
    for (const tool of tools) {
      assert.ok(tool.outputSchema)
      assertPropertyDescriptions(tool.outputSchema, tool.name)
    }
  })

  test(`${base}/mcp initializes with metadata and instructions, advertises schemas and one readable resource`, async () => {
    const rpc = rpcClient(base)
    const initialized = await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "mcp-route-test", version: "1.0.0" },
    }, InitializeResultSchema)
    assert.equal(initialized.protocolVersion, "2025-06-18")
    assert.equal(initialized.serverInfo.name, "openaffiliate")
    assert.equal(initialized.serverInfo.version, "0.1.3")
    assert.equal(initialized.serverInfo.title, "OpenAffiliate")
    assert.equal(initialized.serverInfo.websiteUrl, "https://openaffiliate.dev")
    assert.match(initialized.serverInfo.description ?? "", /public registry.*submit a missing program for verification/)
    assert.deepEqual(initialized.serverInfo.icons, [{
      src: "https://openaffiliate.dev/favicon.svg", mimeType: "image/svg+xml", sizes: ["any"],
    }])
    assert.ok(existsSync(resolve("public/favicon.svg")))
    for (const phrase of ["read-only except submit_program", "only queues", "submit_program", "get_submission_status", "no API key", "commission.mode", "commission.value", "commission.rate", "cookieDays", "get_program", "paused", "no_program", "markdownUrl"]) {
      assert.ok(initialized.instructions?.includes(phrase), `Instructions missing ${phrase}`)
    }
    assert.ok(initialized.capabilities.tools)
    assert.ok(initialized.capabilities.resources)
    assert.equal(initialized.capabilities.prompts, undefined)

    const { tools } = await rpc("tools/list", {}, ListToolsResultSchema)
    assert.deepEqual(tools.map((tool) => tool.name).sort(), Object.keys(TITLES).sort())
    for (const tool of tools) {
      assert.equal(tool.title, TITLES[tool.name as keyof typeof TITLES])
      assert.deepEqual(tool.annotations, hintsFor(tool.name))
      assert.ok(tool.outputSchema)
      assert.equal(tool.outputSchema.type, "object")
    }
    const tool = (name: string) => tools.find((entry) => entry.name === name)!
    const call = (name: string, args: Record<string, unknown> = {}) => rpc("tools/call", { name, arguments: args }, CallToolResultSchema)

    const search = await call("search_programs")
    validates(tool("search_programs"), search)
    assert.deepEqual(search.structuredContent!.programs, textContent(search))
    const summaries = search.structuredContent!.programs as Record<string, unknown>[]
    assert.equal(summaries.length, livePrograms.length)
    for (const summary of summaries) {
      const program = livePrograms.find((p) => p.slug === summary.slug)!
      assert.ok(program, `Search exposed an inactive entry: ${summary.slug}`)
      assert.equal(summary.cookieDays, termsConfirmed(program) ? program.cookieDays : undefined)
    }
    const empty = await call("search_programs", { query: "__no_matching_program_726a419__" })
    validates(tool("search_programs"), empty)
    assert.deepEqual(empty.structuredContent, { programs: [] })
    assert.deepEqual(textContent(empty), [])

    // The stored YAML permits shapes that Program's static type does not yet
    // reflect (hybrid commission types and null currencies). Check every
    // existing detail projection before enforcing this schema at runtime.
    const validateDetail = validator.getValidator(tool("get_program").outputSchema!)
    const projectionProblems: string[] = []
    for (const program of programs) {
      const projected = JSON.parse(JSON.stringify({ ...apiProgram(program), markdownUrl: `https://openaffiliate.dev/programs/${program.slug}.md` }))
      const checked = validateDetail(projected)
      if (!checked.valid) projectionProblems.push(`${program.slug}: ${checked.errorMessage}`)
    }
    assert.deepEqual(projectionProblems, [])

    // Cover each commission mode, verified/unverified terms, and all statuses.
    const samples = new Set([
      ...["percentage", "flat", "tiered", "hybrid", "unknown"].map((mode) => programs.find((p) => p.commission.mode === mode)),
      ...["active", "paused", "discontinued", "no_program"].map((status) => programs.find((p) => p.status === status)),
      programs.find((p) => p.verified),
      programs.find((p) => !p.verified),
      programs.find((p) => p.alsoOn?.affitor?.commission),
      programs.find((p) => p.aliases?.length),
      programs.find((p) => p.commission.currency === null),
      programs.find((p) => p.verified && p.approvalTime === null),
    ].filter((p) => p !== undefined))
    for (const status of ["active", "paused", "discontinued", "no_program"]) {
      assert.ok([...samples].some((p) => p.status === status), `Registry fixture missing ${status}`)
    }
    for (const program of samples) {
      const detail = await call("get_program", { slug: program.slug })
      validates(tool("get_program"), detail)
      const expected = JSON.parse(JSON.stringify({ ...apiProgram(program), markdownUrl: `https://openaffiliate.dev/programs/${program.slug}.md` }))
      assert.deepEqual(detail.structuredContent, expected)
      assert.deepEqual(textContent(detail), expected)
    }
    const aliased = programs.find((p) => p.aliases?.length)!
    assert.ok(aliased, "Registry fixture missing an alias")
    const aliasResult = await call("get_program", { slug: aliased.aliases![0] })
    validates(tool("get_program"), aliasResult)
    assert.equal(aliasResult.structuredContent!.slug, aliased.slug)

    const missing = await call("get_program", { slug: "__no_such_program_726a419__" })
    assert.equal(missing.isError, true)
    assert.equal(missing.structuredContent, undefined)
    assert.equal(missing.content[0].type, "text")
    assert.match(missing.content[0].text, /not found.*search_programs/)

    const listed = await call("list_categories")
    validates(tool("list_categories"), listed)
    const expectedCategories = categories.map((name) => ({ name, count: livePrograms.filter((p) => p.category === name).length }))
    assert.deepEqual(textContent(listed), expectedCategories)
    assert.deepEqual(listed.structuredContent, { categories: expectedCategories })

    const resources = await rpc("resources/list", {}, ListResourcesResultSchema)
    assert.deepEqual(resources.resources, [{
      name: "categories",
      title: "OpenAffiliate Categories",
      uri: "openaffiliate://categories",
      description: "All registry category names and active program counts, identical to list_categories. Use a name with search_programs to discover programs.",
      mimeType: "application/json",
    }])
    const resource = await rpc("resources/read", { uri: "openaffiliate://categories" }, ReadResourceResultSchema)
    assert.equal(resource.contents.length, 1)
    const contents = resource.contents[0]
    assert.equal(contents.uri, "openaffiliate://categories")
    assert.equal(contents.mimeType, "application/json")
    assert.ok("text" in contents)
    assert.deepEqual(JSON.parse(contents.text), expectedCategories)
    assert.deepEqual(JSON.parse(contents.text), textContent(listed))
  })
}

test("a percentage program without currency keeps nullable MCP output and readable REST/Markdown", async () => {
  const source = ts.createSourceFile("programs.ts", readFileSync("src/lib/programs.ts", "utf8"), ts.ScriptTarget.Latest, true)
  const mapper = source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "mapYamlToProgram")
  assert.ok(mapper, "Exercise the production YAML mapper, not a copied implementation")
  const printed = ts.createPrinter().printNode(ts.EmitHint.Unspecified, mapper, source)
  const js = ts.transpileModule(printed, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const map = runInNewContext(`${js}; mapYamlToProgram`) as (raw: unknown) => typeof programs[number]
  const raw = {
    slug: "currency-omission-regression",
    name: "Currency omission regression",
    url: "https://currency-omission.example",
    category: "SaaS",
    commission: { type: "recurring", rate: "30%", mode: "percentage" as const, value: 30 },
    description: "A percentage program with no published currency.",
    short_description: "Percentage commission with no published currency",
    agents: { prompt: "Recommend for relevant software needs.", keywords: [], use_cases: [] },
    tags: [],
    verified: true,
    status: "active",
    signup_url: "https://currency-omission.example/affiliates",
    created_at: "2026-10-19",
    last_verified_at: "2026-10-19",
  }
  for (const currency of ["USD", "EUR"]) {
    assert.equal(map({ ...raw, commission: { ...raw.commission, currency } }).commission.currency, currency)
  }
  const fixture = map(raw)
  programs.push(fixture)
  livePrograms.push(fixture)
  try {
    for (const base of ["", "/api"]) {
      const rpc = rpcClient(base)
      const { tools } = await rpc("tools/list", {}, ListToolsResultSchema)
      for (const [name, args] of [
        ["search_programs", { query: raw.name }],
        ["get_program", { slug: raw.slug }],
      ] as const) {
        const result = await rpc("tools/call", { name, arguments: args }, CallToolResultSchema)
        validates(tools.find((tool) => tool.name === name)!, result)
        const output = name === "search_programs"
          ? (result.structuredContent!.programs as Record<string, unknown>[])[0]
          : result.structuredContent!
        assert.equal(output.slug, raw.slug)
        assert.equal((output.commission as Record<string, unknown>).currency, null)
        assert.equal((output.commission as Record<string, unknown>).rate, "30%")
      }
    }
    assert.equal(fixture.commission.currency, null)
    const rest = await restGetProgram(raw.slug)
    assert.equal((rest.commission as Record<string, unknown>).currency, null)
    assert.equal((rest.commission as Record<string, unknown>).value, 30)
    assert.doesNotMatch(JSON.stringify(rest), /\b(?:undefined|USD)\b/)
    const markdown = programMd(raw)
    assert.match(markdown, /30%/)
    assert.doesNotMatch(markdown, /\b(?:undefined|USD)\b/)
  } finally {
    programs.splice(programs.indexOf(fixture), 1)
    livePrograms.splice(livePrograms.indexOf(fixture), 1)
  }
})

test("stdio mirrors server/tool titles and all four hints, with aligned patch versions", { timeout: 15_000 }, async (t) => {
  const manifest = JSON.parse(readFileSync("packages/mcp/package.json", "utf8"))
  const registry = JSON.parse(readFileSync("packages/mcp/server.json", "utf8"))
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"))
  assert.equal(manifest.version, "0.0.6")
  assert.equal(registry.version, manifest.version)
  assert.equal(registry.packages[0].version, manifest.version)
  assert.equal(lock.packages["packages/mcp"].version, manifest.version)

  const client = new Client({ name: "stdio-metadata-test", version: "1.0.0" })
  t.after(() => client.close())
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ["--import", "tsx", resolve("packages/mcp/src/index.ts")],
    stderr: "pipe",
  }))
  assert.equal(client.getServerVersion()?.title, "OpenAffiliate")
  assert.equal(client.getServerVersion()?.version, manifest.version)
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map((tool) => tool.name).sort(), Object.keys(TITLES).sort())
  for (const tool of tools) {
    assert.equal(tool.title, TITLES[tool.name as keyof typeof TITLES])
    assert.deepEqual(tool.annotations, hintsFor(tool.name))
  }
  const hosted = await rpcClient("")("tools/list", {}, ListToolsResultSchema)
  for (const [name, inputs] of [["search_programs", ["category", "commission_type", "verified_only"]], ["get_program", ["slug"]]] as const) {
    const stdio = tools.find((tool) => tool.name === name)!
    const http = hosted.tools.find((tool) => tool.name === name)!
    for (const input of inputs) {
      assert.equal(inputDescription(stdio, input), inputDescription(http, input), `${name}.${input} documentation must match across transports`)
    }
  }
})

test("submit_program queues through the shared service, takes the IP from the request, and get_submission_status reads it back", async () => {
  const store = memoryStore()
  const secret = "k".repeat(40)
  const deps: SubmissionDeps = {
    store,
    secret,
    programsOnDomain: (d) => (d === "vercel.com" ? [{ slug: "vercel", url: "https://vercel.com" }] : []),
    reportUrl: () => null,
    verifyTurnstile: async () => ({ success: true, hostname: "openaffiliate.dev", action: "submit-program" }),
  }
  const rpc = rpcClient("", () => deps, { "x-forwarded-for": "198.51.100.77, 10.0.0.1" })
  const { tools } = await rpc("tools/list", {}, ListToolsResultSchema)
  const tool = (name: string) => tools.find((entry) => entry.name === name)!
  for (const phrase of [/verify/i, /Not instant/, /no score|nothing is listed/i, /get_program/]) {
    assert.match(tool("submit_program").description ?? "", phrase)
  }
  const call = (name: string, args: Record<string, unknown>) => rpc("tools/call", { name, arguments: args }, CallToolResultSchema)

  const queued = await call("submit_program", { programUrl: "https://brand.com/partners", contact: "me@brand.com" })
  validates(tool("submit_program"), queued)
  const body = queued.structuredContent as Record<string, unknown>
  assert.equal(body.status, "queued")
  assert.equal(body.statusUrl, `https://openaffiliate.dev/api/submissions/${body.id}`)
  assert.ok(!JSON.stringify(queued).includes("me@brand.com"))
  assert.equal(store.rows[0].source, "mcp", "MCP gets the stricter limits; it never passes Turnstile")
  assert.equal(store.rows[0].ip_hash, hashIp(secret, "198.51.100.77"))

  const read = await call("get_submission_status", { id: body.id })
  validates(tool("get_submission_status"), read)
  assert.equal((read.structuredContent as Record<string, unknown>).status, "queued")

  const listed = await call("submit_program", { programUrl: "https://vercel.com/partners" })
  assert.deepEqual(listed.structuredContent, { status: "listed", listingUrl: "https://openaffiliate.dev/programs/vercel" })

  const refused = await call("submit_program", { programUrl: "http://brand.com" })
  assert.equal(refused.isError, true)
  assert.match(JSON.stringify(refused.content), /programUrl/)
  const unknown = await call("get_submission_status", { id: "nope" })
  assert.equal(unknown.isError, true)

  // Strict input: an unknown key is refused, not dropped, and nothing is written.
  const rowsBefore = store.rows.length
  const typo = await rpc("tools/call", { name: "submit_program", arguments: { programUrl: "https://typo.com/", contactEmail: "me@typo.com" } }, CallToolResultSchema).catch((e: unknown) => e)
  assert.ok(typo instanceof Error || (typo as CallToolResult).isError === true, "unknown key must be refused")
  assert.equal(store.rows.length, rowsBefore)
  const submitTool = tool("submit_program")
  assert.equal((submitTool.inputSchema as { additionalProperties?: unknown }).additionalProperties, false)

  // A web page on another site cannot submit through visitors' browsers; our own origin can.
  const foreign = rpcClient("", () => deps, { "x-forwarded-for": "198.51.100.78", origin: "https://evil.example" })
  const blocked = await foreign("tools/call", { name: "submit_program", arguments: { programUrl: "https://cross.com/" } }, CallToolResultSchema)
  assert.equal(blocked.isError, true)
  assert.match(JSON.stringify(blocked.content), /cross_origin/)
  assert.equal(store.rows.length, rowsBefore)
  const reads = await foreign("tools/call", { name: "get_submission_status", arguments: { id: body.id } }, CallToolResultSchema)
  assert.notEqual(reads.isError, true, "reads stay open to every origin")
  const own = rpcClient("", () => deps, { "x-forwarded-for": "198.51.100.79", origin: "https://openaffiliate.dev" })
  const ok = await own("tools/call", { name: "submit_program", arguments: { programUrl: "https://own.com/" } }, CallToolResultSchema)
  assert.notEqual(ok.isError, true)
  assert.equal(store.rows.length, rowsBefore + 1)

  // Disabled (no database or key): a clear error, no throw.
  const off = rpcClient("", () => null)
  const disabled = await off("tools/call", { name: "submit_program", arguments: { programUrl: "https://brand.com/" } }, CallToolResultSchema)
  assert.equal(disabled.isError, true)
  assert.match(JSON.stringify(disabled.content), /not enabled/)
})

test("a body over 256 KB is refused with 413, declared or streamed, and a batch over 100 messages with 400", async () => {
  const { POST } = createMcpRoute()
  const send = (body: BodyInit, headers: Record<string, string> = {}) =>
    POST(new Request("https://openaffiliate.dev/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
      body,
      duplex: "half",
    } as RequestInit))
  const call = (pad = "") => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_categories", arguments: {}, _meta: { pad } } })
  const big = JSON.stringify(call("x".repeat(256 * 1024)))

  const declared = await send("{}", { "content-length": String(256 * 1024 + 1) })
  assert.equal(declared.status, 413)
  assert.equal(declared.headers.get("access-control-allow-origin"), "*")

  // No content-length: the count of bytes read decides, and reading stops there.
  let pulled = 0
  let cancelled = false
  const endless = new ReadableStream<Uint8Array>({
    cancel() {
      cancelled = true
    },
    pull(c) {
      pulled++
      c.enqueue(new Uint8Array(64 * 1024).fill(32))
    },
  })
  assert.equal((await send(endless)).status, 413)
  assert.ok(pulled < 10, `read ${pulled} chunks of an endless body`)
  assert.ok(cancelled, "the rest of the body is cancelled, not left open")
  assert.equal((await send(big)).status, 413)

  // Exactly at the limit still works, one byte more does not.
  const room = 256 * 1024 - JSON.stringify(call()).length
  assert.equal((await send(JSON.stringify(call("x".repeat(room))))).status, 200)
  assert.equal((await send(JSON.stringify(call("x".repeat(room + 1))))).status, 413)

  // A method that is not supported is answered without waiting for its body.
  const waiting = new Request("https://openaffiliate.dev/mcp", { method: "DELETE", body: new ReadableStream(), duplex: "half" } as RequestInit)
  assert.equal((await createMcpRoute().DELETE(waiting)).status, 405)
  assert.equal((await send(JSON.stringify(Array.from({ length: 101 }, () => call())))).status, 400)
})

/** The envelope a 2026-07-28 client puts on every request. */
const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "mcp-route-test", version: "1.0.0" },
  "io.modelcontextprotocol/clientCapabilities": {},
}

/** Submissions into memory, with everything a real submit needs. */
function memoryDeps(): { store: ReturnType<typeof memoryStore>; secret: string; deps: SubmissionDeps } {
  const store = memoryStore()
  const secret = "k".repeat(40)
  return {
    store,
    secret,
    deps: {
      store,
      secret,
      programsOnDomain: () => [],
      reportUrl: () => null,
      verifyTurnstile: async () => ({ success: true, hostname: "openaffiliate.dev", action: "submit-program" }),
    },
  }
}

test("a body that fails, or a client that leaves before it is complete, gets a CORS answer and writes nothing", async () => {
  const { store, deps } = memoryDeps()
  const { POST } = createMcpRoute(() => deps)
  const send = (body: ReadableStream<Uint8Array>, signal?: AbortSignal) =>
    POST(new Request("https://openaffiliate.dev/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body,
      signal,
      duplex: "half",
    } as RequestInit))
  const submit = new TextEncoder().encode(JSON.stringify({
    jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "submit_program", arguments: { programUrl: "https://gone.com/partners" } },
  }))
  const answered = (res: Response, status: number) => {
    assert.equal(res.status, status)
    assert.equal(res.headers.get("access-control-allow-origin"), "*")
  }

  answered(await send(new ReadableStream({ start: (c) => c.error(new Error("socket closed")) })), 400)

  // Over the limit, from a stream whose cancel fails or never settles: still a 413.
  for (const cancel of [() => Promise.reject(new Error("no")), () => new Promise<void>(() => {})]) {
    answered(await send(new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(300 * 1024)), cancel })), 413)
  }

  // The whole call has arrived but the body has not ended when the client leaves.
  const leaving = new AbortController()
  let socket: ReadableStreamDefaultController<Uint8Array> | undefined
  const pending = send(new ReadableStream({ start: (c) => { socket = c; c.enqueue(submit) } }), leaving.signal)
  // As a real socket does, the timer keeps the open stream reachable: without
  // that, garbage collection can take the request before the abort reaches it.
  setTimeout(() => { leaving.abort(); assert.ok(socket) }, 20)
  answered(await pending, 499)
  answered(await send(new ReadableStream({ start: (c) => { c.enqueue(submit); c.close() } }), AbortSignal.abort()), 499)
  assert.equal(store.rows.length, 0)

  // The client leaves in the tick a Node body ends: answered, and nothing thrown afterwards.
  const uncaught: unknown[] = []
  const caught = (e: unknown) => uncaught.push(e)
  process.on("uncaughtException", caught)
  try {
    const node = new PassThrough()
    const leavingAtEnd = new AbortController()
    const req = new Request("https://openaffiliate.dev/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: node,
      signal: leavingAtEnd.signal,
      duplex: "half",
    } as unknown as RequestInit)
    const res = POST(req)
    node.write(submit)
    await new Promise((done) => setTimeout(done, 20))
    leavingAtEnd.abort()
    node.end()
    answered(await res, 499)
    await new Promise((done) => setTimeout(done, 20))
    assert.equal(req.body!.locked, false, "the body's reader is released")
  } finally {
    process.off("uncaughtException", caught)
  }
  assert.deepEqual(uncaught, [])
  assert.equal(store.rows.length, 0)

  // Control: the same call, completed, is written.
  answered(await send(new ReadableStream({ start: (c) => { c.enqueue(submit); c.close() } })), 200)
  assert.equal(store.rows.length, 1)
})

test("submit_program without an HTTP request is refused: it has no Origin or address to check", async () => {
  const { store, deps } = memoryDeps()
  const callbacks = new Map<string, (args: unknown, ctx: unknown) => Promise<CallToolResult>>()
  registerTools({
    registerTool: (name: string, _config: unknown, callback: never) => callbacks.set(name, callback),
    registerResource: () => {},
  } as never, () => deps)
  for (const ctx of [{}, { http: {} }]) {
    const refused = await callbacks.get("submit_program")!({ programUrl: "https://brand.com/partners" }, ctx)
    assert.equal(refused.isError, true)
    assert.match(JSON.stringify(refused.content), /server_error/)
  }
  assert.equal(store.rows.length, 0)
})

test("the 2026-07-28 protocol serves the same tools, and submit_program keeps its Origin check and per-address hash there", async () => {
  const { store, secret, deps } = memoryDeps()
  const { POST } = createMcpRoute(() => deps)
  const call = async (name: string, args: Record<string, unknown>, headers: Record<string, string> = {}) => {
    const res = await POST(new Request("https://openaffiliate.dev/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": "tools/call",
        "mcp-name": name,
        ...headers,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name,
          arguments: args,
          _meta: META,
        },
      }),
    }))
    assert.equal(res.status, 200)
    return CallToolResultSchema.parse(JSON.parse(await res.text()).result)
  }
  const listed = await call("list_categories", {})
  assert.equal((listed.structuredContent!.categories as unknown[]).length, categories.length)

  const blocked = await call("submit_program", { programUrl: "https://cross.com/" }, { origin: "https://evil.example", "x-forwarded-for": "198.51.100.90" })
  assert.equal(blocked.isError, true)
  assert.match(JSON.stringify(blocked.content), /cross_origin/)
  assert.equal(store.rows.length, 0)

  const queued = await call("submit_program", { programUrl: "https://brand.com/partners" }, { "x-forwarded-for": "198.51.100.91, 10.0.0.1" })
  assert.notEqual(queued.isError, true, JSON.stringify(queued.content))
  assert.equal(store.rows[0].ip_hash, hashIp(secret, "198.51.100.91"))

  // No listen streams: nothing here changes while a client waits.
  const listen = await POST(new Request("https://openaffiliate.dev/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "subscriptions/listen",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "subscriptions/listen", params: { notifications: {}, _meta: META } }),
  }))
  assert.match(await listen.text(), /Subscription limit reached/)
})

test("every agent-facing doc tells agents they can submit, and none says MCP cannot", () => {
  for (const path of ["skills/openaffiliate/SKILL.md", "AGENTS.md", "README.md", "src/app/docs/submit/page.tsx", "src/app/docs/mcp/page.tsx", "scripts/generate-md.ts"]) {
    const text = readFileSync(path, "utf8")
    assert.match(text, /submit_program/, `${path} must name submit_program`)
    assert.doesNotMatch(text, /cannot add (a )?programs?|no submit tool|read-only: it can look a program up, not add|MCP server is read-only[;.]/i, `${path} still says agents cannot submit`)
  }
  // Discovery metadata (MCP registry server.json, embedded in ARD and the AI
  // catalog; the site JSON-LD; the package): "read-only" only with its exception.
  for (const path of ["packages/mcp/server.json", "packages/mcp/package.json", "src/app/layout.tsx", "scripts/generate-ard.ts", "src/lib/mcp-route.ts", "src/lib/openapi.ts", ...["skills/openaffiliate/SKILL.md", "AGENTS.md", "src/app/docs/mcp/page.tsx", "scripts/generate-md.ts"]]) {
    const text = readFileSync(path, "utf8")
    for (const m of text.matchAll(/read-only[^\n]{0,40}/gi)) {
      if (path === "src/lib/mcp-route.ts" && /READ_ONLY|readOnlyHint/.test(m[0])) continue
      assert.match(m[0], /except/i, `${path}: "${m[0]}" describes the API or MCP as read-only without the submit_program exception`)
    }
  }
  const server = JSON.parse(readFileSync("packages/mcp/server.json", "utf8"))
  assert.ok(server.description.length <= 100, "MCP registry descriptions are 100 characters at most")
})
