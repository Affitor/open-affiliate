import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { crc32, deflateSync } from "node:zlib"
import { declaredIcons, isPublicAddress, logoProblem, programsWithoutLogo, safeSvg, withoutMetadata } from "./fetch-logos"

function chunk(type: string, data: Buffer | string): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), Buffer.from(data)])
  const b = Buffer.alloc(body.length + 8)
  b.writeUInt32BE(body.length - 4)
  body.copy(b, 4)
  b.writeUInt32BE(crc32(body), body.length + 4)
  return b
}

/** The same bytes with every chunk's checksum made right again, so that only the change itself can be refused. */
function resealed(buf: Buffer): Buffer {
  const b = Buffer.from(buf)
  for (let off = 8; off + 12 <= b.length; ) {
    const end = off + 8 + b.readUInt32BE(off)
    b.writeUInt32BE(crc32(b.subarray(off + 4, end)), end)
    off = end + 4
  }
  return b
}

/** A complete PNG of noise, so that it does not compress under the 1KB floor. `extra` sits before the pixels. */
function png(w: number, h: number, extra: Buffer[] = []): Buffer {
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w)
  head.writeUInt32BE(h, 4)
  head[8] = 8 // one grey byte a pixel
  const rows = Uint8Array.from({ length: h * (w + 1) }, (_, i) => (i % (w + 1) ? Math.sin(i) * 1e6 : 0))
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), ...extra, chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))])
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
 * url) and a registry.json that knows none of them. DNS answers from `dns`, or
 * one public address; https answers from `routes` and 404s the rest, so nothing
 * reaches the network. A request is logged once its lookup has let it connect.
 */
function run(t: TestContext, programs: Record<string, string>, routes: Record<string, Route>, okHosts: string[] = [], dns: Record<string, string[]> = {}) {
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
    join(root, "fake-network.mjs"),
    `import dns from "node:dns"
    import { appendFileSync } from "node:fs"
    import https from "node:https"
    import { isIPv6 } from "node:net"
    import { PassThrough, Readable } from "node:stream"
    const routes = ${JSON.stringify(table)}
    const addresses = ${JSON.stringify(dns)}
    const log = (file, line) => appendFileSync(${JSON.stringify(root)} + "/" + file, line + "\\n")
    const asked = {}
    dns.lookup = (name, options, done) => {
      // Each entry answers one lookup of the name in turn, its addresses split by spaces; the last one repeats.
      const all = addresses[name] ?? ["93.184.215.14"]
      const n = (asked[name] = (asked[name] ?? 0) + 1) - 1
      const found = (all[n]?.split(" ") ?? all.at(-1).split(" ")).map((address) => ({ address, family: isIPv6(address) ? 6 : 4 }))
      done(null, options.all ? found : found[0].address, found[0].family)
    }
    globalThis.fetch = () => { throw new Error("fetch does its own DNS") }
    https.request = (url, options, respond) => {
      const req = new PassThrough()
      req.end = () => options.lookup(new URL(url).hostname, { all: true }, (error, found) => {
        if (error) return req.emit("error", error)
        log("requests", url)
        for (const a of found) log("connections", a.address)
        const r = routes[url] ?? { status: 404, body: "" }
        let sent = 0
        const res = new Readable({
          read() {
            if (r.endless) { log("requests", "chunk"); return void this.push(Buffer.alloc(16384)) }
            if (sent++ === 0 && r.body) return void this.push(Buffer.from(r.body, "base64"))
            if (r.cut) return void this.destroy(new Error("socket closed"))
            this.push(null)
          },
        })
        res.statusCode = r.status ?? 200
        res.headers = { "content-type": r.type ?? "text/html", ...(r.location && { location: r.location }) }
        respond(res)
      })
      return req
    }`
  )
  const done = spawnSync(
    fileURLToPath(new URL("../node_modules/.bin/tsx", import.meta.url)),
    ["--import", pathToFileURL(join(root, "fake-network.mjs")).href, fileURLToPath(new URL("./fetch-logos.ts", import.meta.url)), "--ok-hosts=ok-hosts"],
    { cwd: root, encoding: "utf8", timeout: 60_000 }
  )
  assert.equal(done.status, 0, done.stderr)
  const lines = (file: string) => (existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8").trim().split("\n") : [])
  return {
    root,
    has: (slug: string) => existsSync(join(root, "public", "logos", `${slug}.png`)),
    requests: lines("requests"),
    connections: lines("connections"),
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
  assert.match(logoProblem(resealed(flipped))!, /damaged/)
  const taller = Buffer.from(whole)
  taller.writeUInt32BE(97, 20)
  assert.match(logoProblem(resealed(taller))!, /damaged/, "a header that claims more rows than there are")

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

test("only addresses on the public internet count as public", () => {
  for (const a of ["93.184.215.14", "8.8.8.8", "172.32.0.1", "2606:4700::6810:84e5"]) assert.ok(isPublicAddress(a), a)
  for (const a of [
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fe80::1", "fe80::1%en0", "fc00::1", "fd12::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:a00:1", "::127.0.0.1", "64:ff9b::a00:1", "2002:a00:1::", "2001:0:a00:1::1", "2001:db8::1",
    "", "a.example",
  ]) assert.equal(isPublicAddress(a), false, a)
})

test("a host with any address that is not public is not connected to, first hop or redirect", (t) => {
  const urls = { a: "https://a.example", b: "https://b.example", c: "https://c.example", d: "https://d.example" }
  const routes = {
    ...Object.fromEntries(Object.values(urls).map((u) => [u, page("/i.png")])),
    ...Object.fromEntries(Object.values(urls).map((u) => [`${u}/i.png`, logo])),
    "https://c.example/i.png": { status: 302, location: "https://inside.example/i.png" },
    "https://inside.example/i.png": logo,
  }
  const r = run(t, urls, routes, ["a.example", "b.example", "c.example", "d.example", "inside.example"], {
    "a.example": ["93.184.215.14 10.0.0.1"],
    "b.example": ["::ffff:127.0.0.1"],
    "inside.example": ["169.254.169.254"],
    // Public for robots.txt and the homepage, then private for the icon.
    "d.example": ["93.184.215.14", "93.184.215.14", "127.0.0.1"],
  })
  assert.deepEqual(["a", "b", "c", "d"].filter(r.has), [])
  assert.deepEqual(r.requests.filter((u) => /\/\/(a|b|inside)\.example/.test(u)), [])
  assert.deepEqual(r.requests.filter((u) => u.includes("//d.example")), ["https://d.example/robots.txt", "https://d.example"])
  assert.deepEqual([...new Set(r.connections)], ["93.184.215.14"])
})

// DuckDuckGo is asked without a robots.txt check, so the redirect target's own lookup is the only thing in the way.
test("a redirect is followed to a public address and refused to a private one", (t) => {
  const r = run(
    t,
    { a: "https://a.example", b: "https://b.example" },
    {
      [ddg("a.example")]: { status: 302, location: "https://outside.example/a.png" },
      [ddg("b.example")]: { status: 302, location: "https://inside.example/b.png" },
      "https://outside.example/a.png": logo,
      "https://inside.example/b.png": logo,
    },
    ["outside.example", "inside.example"],
    { "outside.example": ["151.101.1.69"], "inside.example": ["10.0.0.1"] }
  )
  assert.deepEqual(r.requests.filter((u) => !u.includes("affitor")), [ddg("a.example"), "https://outside.example/a.png", ddg("b.example")])
  assert.deepEqual([...new Set(r.connections)].sort(), ["151.101.1.69", "93.184.215.14"])
  assert.deepEqual(["a", "b"].filter(r.has), ["a"])
})

test("a literal address or plain http is refused even when listed", (t) => {
  const r = run(
    t,
    { a: "https://127.0.0.1/", b: "https://[::1]/", c: "http://c.example/" },
    { "https://127.0.0.1/": page("/i.png"), "https://[::1]/": page("/i.png"), "http://c.example/": page("/i.png") },
    ["127.0.0.1", "[::1]", "c.example"]
  )
  assert.deepEqual(r.requests.filter((u) => /127\.0|::1|http:/.test(new URL(u).origin)), [])
})

test("what an editor wrote in a PNG is not saved; the pixels and colour chunks are", (t) => {
  const colour = [chunk("gAMA", Buffer.from([0, 0, 0xb1, 0x8f])), chunk("sRGB", Buffer.from([0]))]
  const notes = [chunk("tEXt", "Author\0Someone"), chunk("iTXt", "XML:com.adobe.xmp\0\0\0\0\0<x/>"), chunk("zTXt", Buffer.concat([Buffer.from("Comment\0\0"), deflateSync("made by someone")])), chunk("eXIf", Buffer.from("4d4d002a00000008" + "0001" + "011200030000000100010000" + "00000000", "hex")), chunk("tIME", Buffer.from([0x07, 0xea, 12, 31, 23, 59, 59])), chunk("pHYs", Buffer.alloc(9))]
  const noted = png(96, 96, [colour[0], ...notes, colour[1]])
  assert.equal(logoProblem(noted), null)
  assert.deepEqual(withoutMetadata(noted), png(96, 96, colour))
  assert.deepEqual(withoutMetadata(Buffer.from("<svg/>")), Buffer.from("<svg/>"))
  const r = run(t, { a: "https://a.example" }, { [ddg("a.example")]: { type: "image/png", body: noted } })
  assert.deepEqual(readFileSync(join(r.root, "public", "logos", "a.png")), png(96, 96, colour))
})

test("a PNG chunk with the wrong checksum is refused", () => {
  const bad = png(96, 96)
  bad[29] ^= 1 // the first byte of IHDR's checksum
  assert.match(logoProblem(bad)!, /damaged/)
})
