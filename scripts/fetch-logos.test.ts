import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { deflateSync } from "node:zlib"
import { declaredIcons, logoProblem, programsWithoutLogo, safeSvg } from "./fetch-logos"

/** A complete PNG of noise, so that it does not compress under the 1KB floor. */
function png(w: number, h: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const b = Buffer.alloc(data.length + 12)
    b.writeUInt32BE(data.length)
    b.write(type, 4, "latin1")
    data.copy(b, 8)
    return b // the CRC is left at 0: nothing here reads it
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w)
  head.writeUInt32BE(h, 4)
  head[8] = 8 // one grey byte a pixel
  const rows = Uint8Array.from({ length: h * (w + 1) }, (_, i) => (i % (w + 1) ? Math.sin(i) * 1e6 : 0))
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))])
}

/** An ICO that holds one image. */
function ico(edge: number, image: Buffer): Buffer {
  const b = Buffer.alloc(22)
  b.writeUInt16LE(1, 2)
  b.writeUInt16LE(1, 4)
  b[6] = b[7] = edge
  b.writeUInt32LE(image.length, 14)
  b.writeUInt32LE(22, 18)
  return Buffer.concat([b, image])
}

type Route = { status?: number; type?: string; location?: string; body?: string | Buffer; cut?: boolean; endless?: boolean }

/**
 * Runs the script itself, as a process, on a root with these programs (slug ->
 * url) and a registry.json that knows none of them. fetch answers from `routes`
 * and 404s the rest, so nothing reaches the network.
 */
function run(t: TestContext, programs: Record<string, string>, routes: Record<string, Route>, okHosts: string[] = []) {
  const root = mkdtempSync(join(tmpdir(), "logos-"))
  t.after(() => rmSync(root, { recursive: true }))
  for (const dir of ["programs", "public/logos", "src/lib"]) mkdirSync(join(root, dir), { recursive: true })
  for (const [slug, url] of Object.entries(programs)) {
    writeFileSync(join(root, "programs", `${slug}.yaml`), `name: ${slug}\nslug: ${slug}\nurl: ${url}\nsignup_url: https://affitor.com/marketplace/${slug}\n`)
  }
  writeFileSync(join(root, "src", "lib", "registry.json"), JSON.stringify({ programs: [{ slug: "old", name: "old", url: "https://old.example" }] }))
  writeFileSync(join(root, "ok-hosts"), okHosts.join("\n"))
  const table = Object.fromEntries(Object.entries(routes).map(([url, r]) => [url, { ...r, body: Buffer.from(r.body ?? "").toString("base64") }]))
  writeFileSync(
    join(root, "fake-fetch.mjs"),
    `import { appendFileSync } from "node:fs"
    const routes = ${JSON.stringify(table)}
    const log = (line) => appendFileSync(${JSON.stringify(join(root, "requests"))}, line + "\\n")
    globalThis.fetch = async (url) => {
      log(String(url))
      const r = routes[url] ?? { status: 404, body: "" }
      let sent = 0
      const body = new ReadableStream({
        pull(c) {
          if (r.endless) { log("chunk"); return c.enqueue(new Uint8Array(16384)) }
          if (sent++ === 0 && r.body) return c.enqueue(Buffer.from(r.body, "base64"))
          if (r.cut) return c.error(new Error("socket closed"))
          c.close()
        },
      })
      return new Response(body, { status: r.status ?? 200, headers: { "content-type": r.type ?? "text/html", ...(r.location && { location: r.location }) } })
    }`
  )
  const done = spawnSync(
    fileURLToPath(new URL("../node_modules/.bin/tsx", import.meta.url)),
    ["--import", pathToFileURL(join(root, "fake-fetch.mjs")).href, fileURLToPath(new URL("./fetch-logos.ts", import.meta.url)), "--ok-hosts=ok-hosts"],
    { cwd: root, encoding: "utf8", timeout: 60_000 }
  )
  assert.equal(done.status, 0, done.stderr)
  return {
    has: (slug: string) => existsSync(join(root, "public", "logos", `${slug}.png`)),
    requests: existsSync(join(root, "requests")) ? readFileSync(join(root, "requests"), "utf8").trim().split("\n") : [],
    out: done.stdout,
  }
}

const ddg = (h: string) => `https://icons.duckduckgo.com/ip3/${h}.ico`
const logo: Route = { type: "image/png", body: png(96, 96) }
const page = (icon: string): Route => ({ body: `<link rel="icon" href="${icon}">` })

// rebuild-registry.yml fetches logos before it rebuilds registry.json, so a
// program merged a minute ago is in programs/ and in no generated file.
test("a program that only exists as a YAML file is fetched a logo", (t) => {
  const root = mkdtempSync(join(tmpdir(), "logos-"))
  t.after(() => rmSync(root, { recursive: true }))
  mkdirSync(join(root, "programs"))
  mkdirSync(join(root, "public", "logos"), { recursive: true })
  for (const slug of ["just-merged", "has-logo"]) {
    writeFileSync(join(root, "programs", `${slug}.yaml`), `name: ${slug}\nslug: ${slug}\nurl: https://${slug}.example\n`)
  }
  writeFileSync(join(root, "public", "logos", "has-logo.svg"), "<svg/>")
  const slugs = (only?: string[]) => programsWithoutLogo(root, only).map((p) => p.slug)
  assert.deepEqual(slugs(), ["just-merged"])
  assert.deepEqual(slugs(["has-logo"]), ["has-logo"])
})

test("the icon a homepage declares wins over the default path, touch icon first", () => {
  const html = `<link rel="icon" href="/favicon.ico" sizes="48x48">
    <link href="/icon.svg?v=1&amp;b=2" rel="icon" type="image/svg+xml">
    <link rel="icon" href="/dark.svg" media="(prefers-color-scheme: dark)">
    <link rel="mask-icon" href="/mask.svg"><link rel="stylesheet" href="/icon.css">`
  assert.deepEqual(declaredIcons(html, "https://a.example/x"), ["https://a.example/icon.svg?v=1&b=2", "https://a.example/favicon.ico"])
  assert.equal(declaredIcons(html + `<link rel="apple-touch-icon" href="t.png">`, "https://a.example/x/")[0], "https://a.example/x/t.png")
  assert.deepEqual(declaredIcons("<p>none</p>", "https://a.example"), [])
})

test("an SVG that can run code or load anything is refused", () => {
  const svg = (inner: string, attrs = "") => `<svg xmlns="http://www.w3.org/2000/svg"${attrs}>${inner}</svg>`
  assert.ok(safeSvg(svg(`<defs><linearGradient id="g"/></defs><path fill="url(#g)" d="M0 0"/><use href="#g"/>`)))
  for (const bad of [
    svg("<script>1</script>"),
    svg("<svg:script>1</svg:script>"),
    svg("", ` onload="x()"`),
    `<svg/onload=x()></svg>`,
    svg(`<image href="https://a.example/x.png"/>`),
    svg(`<use xlink:href="//a.example/x.svg#a"/>`),
    svg(`<style>@import "x.css"</style>`),
    svg(`<path fill="url(https://a.example/p)"/>`),
    svg(`<set to="&#106;avascript:x()"/>`),
    svg("<foreignObject/>"),
  ]) assert.equal(safeSvg(bad), false, bad)
})

test("a file is judged by its bytes: format, smallest edge, weight", () => {
  assert.equal(logoProblem(png(180, 180)), null)
  assert.match(logoProblem(png(180, 48))!, /48px, too small/)
  assert.match(logoProblem(png(300, 300))!, /too large/)
  assert.match(logoProblem(Buffer.from("<!DOCTYPE html><svg></svg>".padEnd(2000)))!, /not a PNG/)
  assert.match(logoProblem(Buffer.from("<svg onload=x()></svg>"))!, /script/)
})

test("an image that is cut short or does not decode is refused", () => {
  const whole = png(96, 96)
  for (const end of [40, 1600, whole.length - 12, whole.length - 1]) assert.match(logoProblem(whole.subarray(0, end))!, /damaged/, `${end} bytes`)
  const flipped = Buffer.from(whole)
  flipped[whole.length >> 1] ^= 0xff
  assert.match(logoProblem(flipped)!, /damaged/)
  const taller = Buffer.from(whole)
  taller.writeUInt32BE(97, 20)
  assert.match(logoProblem(taller)!, /damaged/, "a header that claims more rows than there are")

  const bitmap = Buffer.alloc(40 + 64 * 64 * 4)
  bitmap.writeUInt32LE(40)
  bitmap.writeInt32LE(64, 4)
  bitmap.writeInt32LE(128, 8)
  bitmap.writeUInt16LE(32, 14)
  for (const good of [ico(96, whole), ico(64, bitmap)]) {
    assert.equal(logoProblem(good), null)
    assert.match(logoProblem(good.subarray(0, good.length - 100))!, /damaged/)
  }
  assert.equal(logoProblem(Buffer.from("<svg><path/></svg>")), null)
  assert.match(logoProblem(Buffer.from("<svg><path"))!, /damaged/)
})

test("the script itself fetches for a program registry.json does not know", (t) => {
  const r = run(t, { "just-merged": "https://just-merged.example" }, { [ddg("just-merged.example")]: logo })
  assert.ok(r.has("just-merged"), r.out)
})

test("no host outside the list is requested: homepage, icon or redirect hop", (t) => {
  const r = run(
    t,
    { a: "https://unread.example", b: "https://b.example", c: "https://c.example", d: "https://d.example", e: "https://e.example", f: "https://f.example" },
    {
      "https://b.example": page("https://cdn.example/b.png"),
      "https://cdn.example/b.png": logo,
      "https://c.example": { status: 302, location: "https://elsewhere.example/" },
      "https://d.example": page("/d.png"),
      "https://d.example/d.png": { status: 302, location: "https://cdn.example/b.png" },
      "https://e.example": page("https://www.e.example/e.png"),
      "https://www.e.example/e.png": logo,
      [ddg("f.example")]: { status: 302, location: "https://cdn.example/b.png" },
    },
    ["b.example", "c.example", "d.example", "e.example"]
  )
  const hosts = new Set(r.requests.map((u) => new URL(u).hostname))
  assert.deepEqual([...hosts].sort(), ["api.affitor.com", "b.example", "c.example", "d.example", "e.example", "icons.duckduckgo.com", "www.e.example"])
  assert.deepEqual(["a", "b", "c", "d", "e", "f"].filter(r.has), ["e"])
})

test("a source that answers 429 is not asked again", (t) => {
  const r = run(
    t,
    { a: "https://a.example", b: "https://b.example", c: "https://c.example/1", d: "https://c.example/2" },
    { [ddg("a.example")]: { status: 429 }, [ddg("b.example")]: logo, "https://c.example/1": { status: 429 }, "https://c.example/2": page("/d.png"), "https://c.example/d.png": logo },
    ["c.example"]
  )
  assert.deepEqual(r.requests.filter((u) => u.includes("duckduckgo")), [ddg("a.example")])
  assert.deepEqual(r.requests.filter((u) => u.includes("//c.example")), ["https://c.example/robots.txt", "https://c.example/1"])
})

test("a body that breaks off costs that source only", (t) => {
  const r = run(
    t,
    { a: "https://a.example", b: "https://b.example" },
    { "https://a.example": { body: "<html>", cut: true }, [ddg("a.example")]: logo, [ddg("b.example")]: logo },
    ["a.example"]
  )
  assert.ok(r.has("a") && r.has("b"), r.out)
})

test("reading stops at the size cap", (t) => {
  const r = run(t, { a: "https://a.example" }, { [ddg("a.example")]: { type: "image/png", endless: true } })
  const chunks = r.requests.filter((l) => l === "chunk").length
  assert.ok(chunks >= 4 && chunks <= 6, `${chunks} chunks of 16KB read`)
  assert.equal(r.has("a"), false)
})
