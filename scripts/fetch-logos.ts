#!/usr/bin/env tsx
/**
 * fetch-logos — get a real brand mark for every program that lacks one.
 *
 * Programs are read from programs/*.yaml, never from the committed
 * src/lib/registry.json: that file is a build artifact that lags main by
 * months (it held 760 programs while programs/ held 1,772), and reading it is
 * how every program added after it went without a logo.
 *
 * Sources, tried in order. Each is a published asset of that exact brand,
 * never a generated glyph, never an icon set matched on a name alone:
 *
 *   1. affitor       — the logo on the program's own Affitor listing
 *   2. declared-icon — the icon the brand's homepage declares in its HTML.
 *                      Only for hosts named in --ok-hosts, and only where
 *                      robots.txt allows it.
 *   3. duckduckgo    — last resort, real but often too small to use
 *
 * Usage:
 *   npx tsx scripts/fetch-logos.ts              # only programs with no logo
 *   npx tsx scripts/fetch-logos.ts --slug=a,b   # these programs
 *   npx tsx scripts/fetch-logos.ts --ok-hosts=F # F: one host per line whose
 *                                               # terms were read and allow it
 *   npx tsx scripts/fetch-logos.ts --dry-run
 */

import { createHash } from "node:crypto"
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { parse } from "yaml"

import { blockedReason, REDIRECTS } from "./blocked-hosts"
import { robotsAllows } from "./oas-tier1"
import config from "./sync-affitor.config.json"

const args = process.argv.slice(2)
const option = (name: string) => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3)

export type Program = { slug: string; name: string; url: string; signup_url?: string }

/** Programs in programs/ with no file in public/logos. `only` narrows to these slugs, logo or not. */
export function programsWithoutLogo(root: string, only?: string[]): Program[] {
  const dir = join(root, "programs")
  const have = new Set(readdirSync(join(root, "public", "logos")).map(f => f.replace(/\.[^.]+$/, "")))
  return readdirSync(dir)
    .filter(f => f.endsWith(".yaml"))
    .sort()
    .map(f => parse(readFileSync(join(dir, f), "utf8")) as Program)
    .filter(p => (only ? only.includes(p.slug) : !have.has(p.slug)))
}

/** Bare host, no www, no path — what DuckDuckGo and --ok-hosts key on. */
function host(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return null
  }
}

type Candidate = { url: string; source: string }

/** Affitor listing slug -> logo URL, from the same public list sync-affitor.ts reads. */
async function affitorLogos(): Promise<Map<string, string>> {
  try {
    const res = await fetch(config.list_url, { signal: AbortSignal.timeout(30_000) })
    const body = (await res.json()) as { data: { slug: string; brand_logo?: { url?: string } | null }[] }
    return new Map(body.data.flatMap(p => (p.brand_logo?.url ? [[p.slug, p.brand_logo.url] as const] : [])))
  } catch {
    return new Map()
  }
}

const attr = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? "").replace(/&amp;/g, "&")
}

/**
 * The icons a page declares, best first: apple-touch-icon, then SVG, then the
 * largest size. Dark-scheme variants and mask icons are left out.
 */
export function declaredIcons(html: string, base: string): string[] {
  const rank = (tag: string) => {
    if (/apple-touch-icon/i.test(attr(tag, "rel"))) return 2000
    if (/svg/i.test(attr(tag, "type") + attr(tag, "href"))) return 1000
    return parseInt(attr(tag, "sizes")) || 0
  }
  return (html.match(/<link\b[^>]{0,1000}>/gi) ?? [])
    .filter(t => /(^|[\s-])icon(\s|$)/i.test(attr(t, "rel")) && !/mask-icon/i.test(attr(t, "rel")))
    .filter(t => !/dark/i.test(attr(t, "media")) && /^(?!data:)./i.test(attr(t, "href")))
    .sort((a, b) => rank(b) - rank(a))
    .flatMap(t => {
      try {
        return [new URL(attr(t, "href"), base).href]
      } catch {
        return []
      }
    })
}

/** An SVG is a document: refuse one that could run code or load anything. */
export function safeSvg(svg: string): boolean {
  return (
    /<svg[\s>]/i.test(svg) &&
    !/<([\w-]+:)?(script|foreignObject|iframe|object|embed)|<!ENTITY|<\?xml-stylesheet|[\s/"']on\w+\s*=|javascript:|@import|&#/i.test(svg) &&
    ![...svg.matchAll(/(?:href|src)\s*=\s*["']?\s*([^"'\s>]+)|url\(\s*["']?([^"')]+)/gi)].some(
      m => !/^(#|data:image\/(png|jpe?g|webp);)/i.test(m[1] ?? m[2])
    )
  )
}

/** robots.txt of each origin asked; null when it could not be read, which refuses. */
const robots = new Map<string, string | null>()

async function allowedByRobots(url: string): Promise<boolean> {
  const { origin, pathname, search } = new URL(url)
  if (!robots.has(origin)) {
    const res = await get(`${origin}/robots.txt`, false)
    robots.set(origin, !res ? null : res.ok ? await res.text() : res.status === 404 || res.status === 410 ? "" : null)
  }
  const rules = robots.get(origin)
  return rules != null && robotsAllows(rules, pathname + search)
}

/** GET with redirects by hand: no hop may reach a blocked host or, when asked, a path robots.txt refuses. */
async function get(url: string, obeyRobots: boolean): Promise<Response | null> {
  try {
    for (let hop = 0, current = url; hop <= 5; hop++) {
      if (blockedReason(current)) return null
      if (obeyRobots && !(await allowedByRobots(current))) return null
      const res = await fetch(current, {
        redirect: "manual",
        headers: { "User-Agent": "Mozilla/5.0 (compatible; OpenAffiliate/1.0; +https://openaffiliate.dev)" },
        signal: AbortSignal.timeout(15_000),
      })
      const location = res.headers.get("location")
      if (!REDIRECTS.has(res.status) || !location) return res
      await res.body?.cancel()
      current = new URL(location, current).href
    }
  } catch {
    // network error or timeout: no logo from this source
  }
  return null
}

async function candidates(p: Program, affitor: Map<string, string>, okHosts: Set<string>): Promise<Candidate[]> {
  const h = host(p.url)
  if (!h || blockedReason(p.url)) return []
  const out: Candidate[] = []
  const listing = p.signup_url?.match(/^https:\/\/affitor\.com\/marketplace\/([^/?#]+)/)?.[1]
  const logo = listing && affitor.get(listing)
  if (logo) out.push({ source: "affitor", url: logo })
  if (okHosts.has(h)) {
    const page = await get(p.url, true)
    const icon = page?.ok && declaredIcons(await page.text(), page.url || p.url)[0]
    if (icon) out.push({ source: "declared-icon", url: icon })
  }
  out.push({ source: "duckduckgo", url: `https://icons.duckduckgo.com/ip3/${h}.ico` })
  return out
}

/**
 * A 1x1 tracking pixel and a 404 page rendered as an image both come back 200.
 * Anything under 1KB is not a usable brand mark, and an HTML error page is not
 * an image at all — check both rather than trusting the status code.
 */
async function tryFetch(c: Candidate): Promise<Buffer | null> {
  const res = await get(c.url, c.source === "declared-icon")
  if (!res?.ok || !/image|octet-stream/i.test(res.headers.get("content-type") ?? "")) return null
  try {
    const buf = Buffer.from(await res.arrayBuffer())
    // A real SVG mark can be a few hundred bytes; a raster that small is a pixel.
    return buf.length < 1024 && extFor(buf) !== "svg" ? null : buf
  } catch {
    return null
  }
}

/**
 * Smallest edge we will accept, in pixels.
 *
 * The UI renders logos at 32-56px, so a 16x16 favicon stretched to fit is a
 * blurred smudge. The component's fallback — the program's initial on a clean
 * tile — looks better than that. A missing logo is not a defect; a bad one is.
 *
 * DuckDuckGo's ip3 endpoint mostly returns 16x16 and 32x32, which is why this
 * check exists: without it the first run pulled six unusable icons and called
 * them a success.
 */
const MIN_EDGE = 64

/** PNG dimensions live in the IHDR chunk at a fixed offset. */
function pngSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return null
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
}

/**
 * An ICO holds several images; the directory lists each one's size, and 0
 * encodes 256. Take the largest, since that is what a browser would pick.
 */
function icoSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null
  const count = buf.readUInt16LE(4)
  let best = 0
  for (let i = 0; i < count; i++) {
    const off = 6 + i * 16
    if (off + 2 > buf.length) break
    const w = buf[off] === 0 ? 256 : buf[off]
    const h = buf[off + 1] === 0 ? 256 : buf[off + 1]
    best = Math.max(best, Math.min(w, h))
  }
  return best ? { w: best, h: best } : null
}

/** Served as is on list pages that show dozens of logos, so each stays small. */
const MAX_BYTES = 60 * 1024

/** sha256 of icons a template ships with. They say who built the tool, not whose site it is. */
const TEMPLATE_ICONS: Record<string, string> = {
  "2b8ad2d33455a8f736fc3a8ebf8f0bdea8848ad4c0db48a2833bd0f9cd775932": "Next.js",
  "61bc9a161de58248288e6905425d7180f0624c2865007b97d763fdac12043a66": "Vite",
  "dd821076a9b03adc2173c93956226aea3d92482d7578fc4339c5d3a2e9c24586": "Lovable",
}

/** By content, never by name: Affitor and brands both serve JPEGs called .png. */
function extFor(buf: Buffer): "png" | "ico" | "svg" | null {
  if (pngSize(buf)) return "png"
  if (buf.length > 22 && icoSize(buf)) return "ico"
  return /^\uFEFF?\s*(<\?xml|<!--|<!DOCTYPE svg|<svg)/i.test(buf.subarray(0, 200).toString("utf8")) ? "svg" : null
}

/** Why this file may not be used as a logo, or null. */
export function logoProblem(buf: Buffer): string | null {
  const template = TEMPLATE_ICONS[createHash("sha256").update(buf).digest("hex")]
  if (template) return `the default ${template} icon, not the brand's`
  const ext = extFor(buf)
  if (!ext) return "not a PNG, ICO or SVG"
  if (ext === "svg" && !safeSvg(buf.toString("utf8"))) return "SVG with script or external references"
  const size = pngSize(buf) ?? icoSize(buf)
  const edge = size && Math.min(size.w, size.h)
  if (ext !== "svg" && edge! < MIN_EDGE) return `${edge}px, too small`
  return buf.length > MAX_BYTES ? `${Math.round(buf.length / 1024)}KB, too large: resize by hand` : null
}

async function main(): Promise<void> {
  const root = process.cwd()
  const dryRun = args.includes("--dry-run")
  const targets = programsWithoutLogo(root, option("slug")?.split(","))

  if (targets.length === 0) {
    console.log("Every program already has a logo.")
    return
  }
  console.log(`${targets.length} program(s) to fetch a logo for\n`)

  const okFile = option("ok-hosts")
  const okHosts = new Set(okFile ? readFileSync(okFile, "utf8").split(/\s+/).filter(Boolean) : [])
  const affitor = await affitorLogos()

  let found = 0
  for (const p of targets) {
    let done = false
    for (const c of await candidates(p, affitor, okHosts)) {
      const buf = await tryFetch(c)
      if (!buf) continue
      const problem = logoProblem(buf)
      if (problem) {
        console.log(`  skip  ${p.slug.padEnd(34)} ${c.source.padEnd(14)} ${problem}`)
        continue
      }
      const ext = extFor(buf)
      if (!dryRun) writeFileSync(join(root, "public", "logos", `${p.slug}.${ext}`), buf)
      console.log(`  ok    ${p.slug.padEnd(34)} ${c.source.padEnd(14)} ${(buf.length / 1024).toFixed(0)}KB .${ext}`)
      found++
      done = true
      break
    }
    // Not a failure worth blocking on. The component falls back to the
    // program's initial, which is honest — better than shipping a wrong mark.
    if (!done) console.log(`  none  ${p.slug.padEnd(34)} no source had a usable one`)
  }

  console.log(`\n${found}/${targets.length} resolved${dryRun ? " (dry run, nothing written)" : ""}`)
  if (found > 0 && !dryRun) console.log("Run build-registry to refresh logo-files.json.")
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main()
