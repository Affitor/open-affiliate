import type { AffitorNote } from "@/lib/affitor-link"
import { countTitle, getBestList, listCommissionText, listPageTitle, type BestList } from "./best-lists"
import { commissionUnknown, getProgram, isLive, type Program } from "./programs"
import { hasNoProgram } from "./no-program"
import { frequencyLabel } from "./claims/form"
import { minimumAmount } from "./rankings-terms"
import type { Faq } from "./program-seo"
import { post as aiAffiliatePrograms } from "../content/best/ai-affiliate-programs"
import { post as recurringAffiliatePrograms } from "../content/best/recurring-affiliate-programs"
import { post as saasAffiliatePrograms } from "../content/best/saas-affiliate-programs"
import { post as beginnerAffiliatePrograms } from "../content/best/affiliate-programs-for-beginners"
import { post as freeAffiliatePrograms } from "../content/best/free-affiliate-programs"
import { post as highPayingAffiliatePrograms } from "../content/best/high-paying-affiliate-programs"
import { post as lifetimeAffiliatePrograms } from "../content/best/lifetime-affiliate-programs"
import { post as marketingAffiliatePrograms } from "../content/best/marketing-affiliate-programs"
import { post as designAffiliatePrograms } from "../content/best/design-affiliate-programs"
import { post as salesAffiliatePrograms } from "../content/best/sales-affiliate-programs"
import { post as hostingAffiliatePrograms } from "../content/best/hosting-affiliate-programs"
import { post as rewardfulAffiliatePrograms } from "../content/best/rewardful-affiliate-programs"
import { post as seoAffiliatePrograms } from "../content/best/seo-affiliate-programs"

/**
 * Editorial posts on /best/<slug>. A post is a BestList (its filter, page URL,
 * twin and sitemap entry) plus a copy file in src/content/best/. The copy holds
 * words only; every figure is read from the registry when the page builds.
 * A list with no post renders as the plain ranked list.
 */
export interface PostProgram {
  slug: string
  /** Short label under the program name, e.g. "Best for video creators". */
  bestFor: string
  why: string
  /** When the program is the wrong pick, said plainly. */
  notFor?: string
  /** One sentence on who should pick it; the standard layout opens the program's section with it. */
  verdict?: string
}

/** "What to look for in X programs" on a standard post: the criteria that matter in this niche. */
export interface LookFor {
  heading: string
  intro: string
  criteria: { name: string; text: string; link?: { href: string; label: string } }[]
}

export interface BestPost {
  /** The BestList slug; the post lives at that list's /best/<slug> URL. */
  slug: string
  /** YYYY-MM-DD the writer last checked the selection; the test selects as of this day. */
  checked: string
  /** `n` is the number of program blocks shown, so the count in the title always matches. */
  title: (n: number, year: number) => string
  description: string
  intro: string
  /** Editorial order. */
  programs: PostProgram[]
  picks: { label: string; slug: string }[]
  howWeChose: string
  leftOut?: { name: string; reason: string }[]
  faq?: Faq[]
  /** The one sentence linking the Affitor marketplace (only the posts the plan marks). */
  affitor?: { before: string; anchor: string; after: string }
  /** Standard layout: optional sentence to an Affitor page, under the marketplace line. */
  affitorNote?: AffitorNote
  /** BestList slugs. */
  related: string[]
  /** The registry category whose /categories page links to this post under "Posts about". */
  category?: string
  /**
   * "standard" renders the post with the standard "best X" structure
   * (components/best-post-standard.tsx). Without it the post keeps the
   * original layout (components/best-post-view.tsx).
   */
  layout?: "standard"
  /** Standard layout: the guidance section ("How to choose …"). */
  lookFor?: LookFor
  /** Standard layout: guide slugs (/blog/<slug>) for the "Read more" box before the FAQ. */
  guides?: string[]
  /**
   * Standard layout: the registry programs this post is about, beyond the
   * ones it shows; the verified ones are the base of the FAQ's registry-wide
   * counts.
   */
  considered?: (p: Program) => boolean
  /** Standard layout: keep the list's ranked table, under the reviews. The <title> then states the list's counts. */
  rankedList?: boolean
}

export const POSTS: BestPost[] = [
  aiAffiliatePrograms,
  recurringAffiliatePrograms,
  saasAffiliatePrograms,
  beginnerAffiliatePrograms,
  freeAffiliatePrograms,
  highPayingAffiliatePrograms,
  lifetimeAffiliatePrograms,
  marketingAffiliatePrograms,
  designAffiliatePrograms,
  salesAffiliatePrograms,
  hostingAffiliatePrograms,
  rewardfulAffiliatePrograms,
  seoAffiliatePrograms,
]

/** Terms older than this at build time keep a program out of a post until it is re-checked. */
export const TERMS_MAX_AGE_DAYS = 90
/** Fewer shown programs than this and the page falls back to the plain list. */
export const MIN_POST_PROGRAMS = 5

export const DISCLOSURE =
  "How we make money: some links on this page are tracked so we can see which programs readers choose. Rankings are never paid for."

export function getPost(slug: string): BestPost | undefined {
  return POSTS.find((p) => p.slug === slug)
}

export function postList(post: BestPost): BestList | undefined {
  return getBestList(post.slug)
}

export interface PostSelection {
  shown: { program: Program; copy: PostProgram }[]
  /** Programs in the copy file the page leaves out, with why; printed as a build warning. */
  dropped: { slug: string; reason: string }[]
}

/** Which of a post's programs the page shows on `asOf`. Page, twin and tests all call this. */
export function postSelection(post: BestPost, asOf: Date = new Date()): PostSelection {
  const list = postList(post)
  return selectPrograms(post.programs, asOf, (p) => (!list || !list.qualifies(p) ? "does not qualify for the list" : null))
}

/**
 * The programs a post or guide shows on `asOf`: live, verified, with a
 * commission figure and terms checked within TERMS_MAX_AGE_DAYS. `extra`
 * adds a post's own rule (its list) and returns why a program fails it.
 */
export function selectPrograms(programs: PostProgram[], asOf: Date, extra: (p: Program) => string | null = () => null): PostSelection {
  const shown: PostSelection["shown"] = []
  const dropped: PostSelection["dropped"] = []
  for (const copy of programs) {
    const p = getProgram(copy.slug)
    const reason = !p
      ? "not in the registry"
      : !isLive(p) || hasNoProgram(p)
        ? `status ${p.status}`
        : !p.verified
          ? "not verified"
          : extra(p) ??
            (commissionUnknown(p.commission)
              ? "publishes no commission figure"
              : termsAgeDays(p, asOf) > TERMS_MAX_AGE_DAYS
                ? `terms last checked ${p.lastVerifiedAt ?? "never"}, over ${TERMS_MAX_AGE_DAYS} days`
                : null)
    if (reason || !p) dropped.push({ slug: copy.slug, reason: reason ?? "not in the registry" })
    else shown.push({ program: p, copy })
  }
  return { shown, dropped }
}

/** Days since the terms check; a missing or future date counts as never checked. */
function termsAgeDays(p: Program, asOf: Date): number {
  const t = Date.parse(p.lastVerifiedAt ?? "")
  if (!Number.isFinite(t) || t > asOf.getTime()) return Infinity
  return Math.floor((asOf.getTime() - t) / 86_400_000)
}

const ready = new Map<string, { post: BestPost; selection: PostSelection } | null>()

/**
 * The post for a list slug when it has enough fresh verified programs as of
 * this build, else null (the list renders). Computed once per build, so the
 * dropped-program warnings print once.
 */
export function readyPost(slug: string): { post: BestPost; selection: PostSelection } | null {
  if (ready.has(slug)) return ready.get(slug)!
  const post = getPost(slug)
  const selection = post ? postSelection(post) : null
  for (const d of selection?.dropped ?? []) console.warn(`[best-post] ${slug}: ${d.slug} left out (${d.reason})`)
  const value = post && selection && postReady(selection) ? { post, selection } : null
  ready.set(slug, value)
  return value
}

/** The post is published as a post only with enough programs; otherwise the list renders. */
export function postReady(selection: PostSelection): boolean {
  return selection.shown.length >= MIN_POST_PROGRAMS
}

/** The post's H1 and headline: "11 Best Recurring Affiliate Programs in 2026". */
export function postTitle(post: BestPost, selection: PostSelection, asOf: Date = new Date()): string {
  return post.title(selection.shown.length, asOf.getUTCFullYear())
}

/**
 * The post's <title>: its list's query, the programs shown (every one is
 * verified, selectPrograms requires it) and the month of the newest check
 * among them. "Recurring Affiliate Programs: 11 Verified (Oct 2026)". A post
 * that keeps its ranked list states the list's counts.
 */
export function postPageTitle(post: BestPost, selection: PostSelection): string {
  const list = postList(post)
  if (post.rankedList && list) return listPageTitle(list)
  const n = selection.shown.length
  return countTitle(list?.query ?? postTitle(post, selection), n, n, checkedRange(selection)?.[1] ?? null)
}

/**
 * "25% recurring for 12 months", "$15 per new subscriber", "30%-40% tiered, for life":
 * the published figure plus its type and length, from structured fields.
 * - A rate that says more than its figure ("up to 30%", "25% then 15%") is shown
 *   as published and the type follows a comma.
 * - A rate that already says how it pays ("per", "recurring", "+", renewals, or a
 *   hybrid deal) gains no type word; one that already says "for …" gains no length.
 * - A recurring commission with no length on record points to the full terms
 *   ("length: see full terms"): a null duration means our record has none, not
 *   that the brand publishes none.
 */
export function earnText(p: Program): string {
  const c = p.commission
  const stored = String(c.rate ?? "").trim()
  const shown = listCommissionText(p)
  const norm = (x: string) => x.replace(/[\s,]/g, "").toLowerCase()
  const figure = stored && /[a-z]/i.test(stored) && norm(stored) !== norm(shown) ? stored : shown
  const wordy = /[a-z]/i.test(figure)
  // A "+" between two parts ("$30 + 30%") says how it pays; a trailing "$100+" does not.
  const saysHow = /\bper\b|one-time|recurring|renewal|\s\+\s/i.test(figure) || c.mode === "hybrid" || String(c.type) === "hybrid"
  const saysLength = /\bfor\b|lifetime|forever/i.test(figure)
  const length = saysLength
    ? null
    : c.duration
      ? c.duration === "lifetime" ? "for life" : `for ${c.duration}`
      : c.type === "recurring" && !saysHow
        ? "length: see full terms"
        : null
  const typed = saysHow ? figure : wordy ? `${figure}, ${c.type}` : `${figure} ${c.type}`
  if (!length) return typed
  // "20% recurring for life", but "25% recurring, length: see full terms" and "30%-40% tiered, for life".
  return c.type === "recurring" && !saysHow && length.startsWith("for ") ? `${typed} ${length}` : `${typed}, ${length}`
}

/** An empty term on a standard post: the brand does not publish it, and we never fill a guess. */
export const NOT_STATED = "Not stated by the brand"

export function cookieText(p: Program, empty = "Not published"): string {
  return p.cookieDays != null ? `${p.cookieDays} days` : empty
}

export function payoutText(p: Program, empty = "Not published"): string {
  const f = p.payout.frequency
  const parts = [
    f ? frequencyLabel(f) : null,
    p.payout.minimum === 0 ? "no minimum" : p.payout.minimum != null ? `${minimumAmount(p.payout.minimum, p.payout.currency)} minimum` : null,
  ].filter(Boolean)
  if (!parts.length) return empty
  const text = parts.join(", ")
  return text[0].toUpperCase() + text.slice(1)
}

/** "2026-10-12" from the verified date. */
export function checkedText(p: Program): string {
  return (p.lastVerifiedAt ?? "").slice(0, 10)
}

/** Oldest and newest terms check among the shown programs. */
export function checkedRange(selection: PostSelection): [string, string] | null {
  const dates = selection.shown.map(({ program }) => checkedText(program)).filter(Boolean).sort()
  return dates.length ? [dates[0], dates.at(-1)!] : null
}

/** The sentence under "How we chose" that states the freshness rule, from the constant. */
export const FRESHNESS_RULE = `Programs whose terms we have not re-checked in the last ${TERMS_MAX_AGE_DAYS} days are left out until we do.`

/** The rule for one post: a ranked table kept under the reviews is a list, and keeps older checks. */
export function freshnessRule(post: BestPost): string {
  return post.rankedList ? FRESHNESS_RULE.replace("left out until we do", "left out of the reviews until we do") : FRESHNESS_RULE
}

function andList(items: string[]): string {
  return items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`
}

/**
 * The data-driven FAQ: facts about the programs on this page only, from
 * structured fields, no ranking (a "pays the most" answer cannot compare a
 * single rate with a tiered or hybrid one). Then the post's own questions.
 * `esc` wraps contributor text (names, rates) for the markdown twin.
 */
export function postFaq(post: BestPost, selection: PostSelection, esc: (text: string) => string = (t) => t): Faq[] {
  const shown = selection.shown.map(({ program }) => program)
  const faq: Faq[] = []
  const recurring = shown.filter((p) => p.commission.type === "recurring")
  const others = shown.filter((p) => p.commission.type !== "recurring")
  if (recurring.length) {
    faq.push({
      q: "Which of these programs list a recurring commission?",
      a:
        `${andList(recurring.map((p) => `${esc(p.name)} (${esc(earnText(p))})`))} list their commission as recurring.` +
        (others.length ? ` The others list theirs as ${andList([...new Set(others.map((p) => String(p.commission.type)))])}; each block gives the details.` : ""),
    })
  }
  const withCookie = shown.filter((p) => p.cookieDays != null)
  if (withCookie.length) {
    faq.push({
      q: "How long do cookies last on these programs?",
      a: `${withCookie.length} of the ${shown.length} programs on this page publish a cookie window: ${andList(withCookie.map((p) => `${esc(p.name)} (${p.cookieDays} days)`))}. The others do not publish one.`,
    })
  }
  const range = checkedRange(selection)
  if (range) {
    faq.push({
      q: "When were these terms checked?",
      a: `Each program's terms were checked on its own affiliate page between ${range[0]} and ${range[1]}; every block shows its own date. ${FRESHNESS_RULE}`,
    })
  }
  return [...faq, ...(post.faq ?? [])]
}

/** Every copy string of a post, for the no-digit test. */
export function copyStrings(post: BestPost): string[] {
  return [
    post.description,
    post.intro,
    post.howWeChose,
    ...post.programs.flatMap((p) => [p.bestFor, p.why, p.notFor ?? "", p.verdict ?? ""]),
    ...post.picks.map((p) => p.label),
    ...(post.leftOut ?? []).flatMap((l) => [l.name, l.reason]),
    ...(post.faq ?? []).flatMap((f) => [f.q, f.a]),
    ...(post.affitor ? [post.affitor.before, post.affitor.anchor, post.affitor.after] : []),
    ...(post.affitorNote ? [post.affitorNote.before, post.affitorNote.anchor, post.affitorNote.after] : []),
    ...(post.lookFor ? [post.lookFor.heading, post.lookFor.intro, ...post.lookFor.criteria.flatMap((c) => [c.name, c.text, c.link?.label ?? ""])] : []),
  ].filter(Boolean)
}
