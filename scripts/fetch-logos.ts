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
 *                      Only where robots.txt allows it.
 *   3. duckduckgo    — last resort, real but often too small to use
 *
 * No host is requested unless it is one of SERVICE_HOSTS or named in
 * --ok-hosts: homepage, icon and every redirect hop alike. It must also resolve
 * to public addresses only, and the connection goes to the address checked. A
 * host that answers 429 is not asked again in the same run.
 *
 * Usage:
 *   npx tsx scripts/fetch-logos.ts              # only programs with no logo
 *   npx tsx scripts/fetch-logos.ts --slug=a,b   # these programs
 *   npx tsx scripts/fetch-logos.ts --ok-hosts=F # F: one host per line whose
 *                                               # terms were read and allow it
 *   npx tsx scripts/fetch-logos.ts --dry-run
 */

import { createHash } from "node:crypto"
import dns from "node:dns"
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import https from "node:https"
import { BlockList, isIP, type LookupFunction } from "node:net"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { crc32, inflateSync } from "node:zlib"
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

/** The two logo services' own hosts: Affitor's API and logo bucket, and DuckDuckGo. */
const SERVICE_HOSTS = ["api.affitor.com", "strapi-affiliate.s3.us-east-1.amazonaws.com", "icons.duckduckgo.com"]

/** Every host this run may request: the services, plus what --ok-hosts names. */
const okHosts = new Set(SERVICE_HOSTS)

/** Hosts that answered 429: not asked again in this run. */
const limited = new Set<string>()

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
    const res = await get(config.list_url, false, 20 * 1024 * 1024)
    const body = JSON.parse(res!.body.toString("utf8")) as { data: { slug: string; brand_logo?: { url?: string } | null }[] }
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
    const res = await get(`${origin}/robots.txt`, false, MAX_TEXT)
    const text = res && res.body.length <= MAX_TEXT ? res.body.toString("utf8") : null
    robots.set(origin, !res ? null : res.ok ? text : res.status === 404 || res.status === 410 ? "" : null)
  }
  const rules = robots.get(origin)
  return rules != null && robotsAllows(rules, pathname + search)
}

/** Most we read of a homepage or a robots.txt. */
const MAX_TEXT = 1024 * 1024

const notPublic = new BlockList()
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) notPublic.addSubnet(net, bits, "ipv4")
// Teredo, documentation and 6to4. Teredo and 6to4 carry an IPv4 address inside.
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) notPublic.addSubnet(net, bits, "ipv6")
const globalV6 = new BlockList()
globalV6.addSubnet("2000::", 3, "ipv6")

/**
 * Whether an address is on the public internet. IPv6 counts only inside
 * 2000::/3, which leaves out loopback, link-local, private and every form that
 * wraps an IPv4 address (::ffff:0:0/96, 64:ff9b::/96).
 */
export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !notPublic.check(address, "ipv4")
  return isIP(address) === 6 && !address.includes("%") && globalV6.check(address, "ipv6") && !notPublic.check(address, "ipv6")
}

/** DNS for a connection: one address that is not public refuses the host, and the socket gets only what was checked here. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, found) => {
    const bad = error ?? (found.length && found.every(a => isPublicAddress(a.address)) ? null : new Error(`${hostname} is not on a public address`))
    if (bad) return callback(bad, "", 0)
    if (options.all) return callback(null, found)
    callback(null, found[0].address, found[0].family)
  })
}

type Reply = { status: number; type: string; location?: string; body: Buffer }

/** One GET over its own connection. Stops reading once the body passes `max`, and at once on a redirect or a 429. */
function request(url: string, max: number): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const options = {
      agent: false as const,
      lookup: publicLookup,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; OpenAffiliate/1.0; +https://openaffiliate.dev)", "Accept-Encoding": "identity" },
      signal: AbortSignal.timeout(15_000),
    }
    https
      .request(url, options, res => {
        const status = res.statusCode ?? 0
        const { location } = res.headers
        const chunks: Buffer[] = []
        let size = 0
        const finish = () => {
          resolve({ status, type: res.headers["content-type"] ?? "", location, body: Buffer.concat(chunks) })
          res.destroy()
        }
        res.on("error", reject)
        if (status === 429 || (REDIRECTS.has(status) && location)) return finish()
        res.on("data", (chunk: Buffer) => {
          chunks.push(chunk)
          size += chunk.length
          if (size > max) finish()
        })
        res.on("end", finish)
      })
      .on("error", reject)
      .end()
  })
}

type Fetched = { ok: boolean; status: number; type: string; url: string; body: Buffer }

/**
 * GET with redirects by hand: every hop must be https to a host in okHosts that
 * resolves to public addresses only, is not blocked, has not answered 429 and, when asked, whose robots.txt allows the
 * path. Reading stops once the body passes `max` bytes, so a longer body
 * comes back longer than `max` but cut. Null when refused or when any part of
 * the exchange, body included, fails.
 */
async function get(url: string, obeyRobots: boolean, max: number): Promise<Fetched | null> {
  const asked: string[] = []
  try {
    for (let hop = 0, current = url; hop <= 5; hop++) {
      const h = host(current)
      if (!h || !current.startsWith("https:") || !okHosts.has(h) || limited.has(h) || blockedReason(current)) return null
      // A literal address needs no DNS, so the lookup check would never see it.
      if (isIP(h.replace(/^\[|\]$/g, ""))) return null
      if (obeyRobots && !(await allowedByRobots(current))) return null
      asked.push(h)
      const res = await request(current, max)
      if (res.status === 429) {
        // The hosts that redirected here would only send the next listing to the same limit.
        for (const a of asked) limited.add(a)
        return null
      }
      if (!REDIRECTS.has(res.status) || !res.location) {
        return { ok: res.status >= 200 && res.status < 300, status: res.status, type: res.type, url: current, body: res.body }
      }
      current = new URL(res.location, current).href
    }
  } catch {
    // network error, timeout or a body cut short: no logo from this source
  }
  return null
}

async function candidates(p: Program, affitor: Map<string, string>): Promise<Candidate[]> {
  const h = host(p.url)
  if (!h || blockedReason(p.url)) return []
  const out: Candidate[] = []
  const listing = p.signup_url?.match(/^https:\/\/affitor\.com\/marketplace\/([^/?#]+)/)?.[1]
  const logo = listing && affitor.get(listing)
  if (logo) out.push({ source: "affitor", url: logo })
  const page = await get(p.url, true, MAX_TEXT)
  const icon = page?.ok && declaredIcons(page.body.toString("utf8"), page.url)[0]
  if (icon) out.push({ source: "declared-icon", url: icon })
  out.push({ source: "duckduckgo", url: `https://icons.duckduckgo.com/ip3/${h}.ico` })
  return out
}

/**
 * A 1x1 tracking pixel and a 404 page rendered as an image both come back 200.
 * Anything under 1KB is not a usable brand mark, and an HTML error page is not
 * an image at all — check both rather than trusting the status code.
 */
async function tryFetch(c: Candidate): Promise<Buffer | null> {
  const res = await get(c.url, c.source === "declared-icon", MAX_BYTES)
  if (!res?.ok || !/image|octet-stream/i.test(res.type)) return null
  // A real SVG mark can be a few hundred bytes; a raster that small is a pixel.
  return res.body.length < 1024 && extFor(res.body) !== "svg" ? null : res.body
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
  if (buf.length < 24 || buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return null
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

/** Samples per pixel of each PNG colour type. */
const PNG_CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

/** Every chunk up to IEND is there with the right checksum, and the pixel data inflates to a full image. */
function pngComplete(buf: Buffer): boolean {
  const { w, h } = pngSize(buf)!
  const data: Buffer[] = []
  for (let off = 8; off + 12 <= buf.length; ) {
    const end = off + 8 + buf.readUInt32BE(off)
    const type = buf.toString("latin1", off + 4, off + 8)
    if (end + 4 > buf.length || crc32(buf.subarray(off + 4, end)) !== buf.readUInt32BE(end)) return false
    if (type === "IDAT") data.push(buf.subarray(off + 8, end))
    if (type === "IEND") {
      const bits = buf[24] * PNG_CHANNELS[buf[25]]
      // One filter byte a row at least; an interlaced image has more rows, never fewer.
      return inflateSync(Buffer.concat(data), { maxOutputLength: 2 ** 27 }).length >= h + (w * h * bits) / 8
    }
    off = end + 4
  }
  return false
}

/** The chunks that decide how a still PNG looks: its pixels, palette, transparency and colour space. */
const PNG_KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "cHRM", "gAMA", "iCCP", "sBIT", "sRGB", "cICP"])

/** The same image without what its editor wrote in it: text, XMP, EXIF, dates. Other formats come back as they are. */
export function withoutMetadata(buf: Buffer): Buffer {
  if (!pngSize(buf)) return buf
  const kept = [buf.subarray(0, 8)]
  for (let off = 8; off + 12 <= buf.length; ) {
    const end = off + 12 + buf.readUInt32BE(off)
    const type = buf.toString("latin1", off + 4, off + 8)
    if (PNG_KEEP.has(type)) kept.push(buf.subarray(off, end))
    if (type === "IEND") break
    off = end
  }
  return Buffer.concat(kept)
}

/** Every image the directory lists is inside the file and holds all its pixels. */
function icoComplete(buf: Buffer): boolean {
  for (let i = 0; i < buf.readUInt16LE(4); i++) {
    const size = buf.readUInt32LE(6 + i * 16 + 8)
    const start = buf.readUInt32LE(6 + i * 16 + 12)
    const image = buf.subarray(start, start + size)
    if (image.length < size) return false
    if (pngSize(image)) {
      if (!pngComplete(image)) return false
      continue
    }
    // A bitmap: 40-byte header, then the pixels. Its height counts the mask too, hence the half.
    const pixels = (image.readInt32LE(4) * (image.readInt32LE(8) / 2) * image.readUInt16LE(14)) / 8
    if (!(pixels > 0) || size < 40 + pixels) return false
  }
  return true
}

/** True when the file ends before its image does, or cannot be decoded. */
function damaged(buf: Buffer, ext: "png" | "ico" | "svg"): boolean {
  try {
    if (ext === "svg") return !/<\/svg\s*>/i.test(buf.toString("utf8"))
    return !(ext === "png" ? pngComplete(buf) : icoComplete(buf))
  } catch {
    return true
  }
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
  if (buf.length > MAX_BYTES) return `over ${MAX_BYTES / 1024}KB, too large: resize by hand`
  if (ext === "svg" && !safeSvg(buf.toString("utf8"))) return "SVG with script or external references"
  const size = pngSize(buf) ?? icoSize(buf)
  const edge = size && Math.min(size.w, size.h)
  if (ext !== "svg" && edge! < MIN_EDGE) return `${edge}px, too small`
  return damaged(buf, ext) ? "damaged or cut short" : null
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
  if (okFile) for (const h of readFileSync(okFile, "utf8").split(/\s+/).filter(Boolean)) okHosts.add(h)
  const affitor = await affitorLogos()

  let found = 0
  for (const p of targets) {
    let done = false
    for (const c of await candidates(p, affitor)) {
      const buf = await tryFetch(c)
      if (!buf) continue
      const problem = logoProblem(buf)
      if (problem) {
        console.log(`  skip  ${p.slug.padEnd(34)} ${c.source.padEnd(14)} ${problem}`)
        continue
      }
      const ext = extFor(buf)
      if (!dryRun) writeFileSync(join(root, "public", "logos", `${p.slug}.${ext}`), withoutMetadata(buf))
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
