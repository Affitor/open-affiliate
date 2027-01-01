import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { declaredIcons, logoProblem, programsWithoutLogo, safeSvg } from "./fetch-logos"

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
  const png = (w: number, h: number, bytes = 2000) => {
    const b = Buffer.alloc(bytes)
    Buffer.from("89504e470d0a1a0a", "hex").copy(b)
    b.writeUInt32BE(w, 16)
    b.writeUInt32BE(h, 20)
    return b
  }
  assert.equal(logoProblem(png(180, 180)), null)
  assert.match(logoProblem(png(180, 48))!, /48px, too small/)
  assert.match(logoProblem(png(512, 512, 70_000))!, /too large/)
  assert.match(logoProblem(Buffer.from("<!DOCTYPE html><svg></svg>".padEnd(2000)))!, /not a PNG/)
  assert.match(logoProblem(Buffer.from("<svg onload=x()></svg>"))!, /script/)
})
