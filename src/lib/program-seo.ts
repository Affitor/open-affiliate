import { commissionDisplay, commissionUnknown, isCreditReward, isLive, IN_HOUSE, networkName as displayName, type Program } from "@/lib/programs"
import { hasNoProgram, noProgramAlternatives, noProgramAnswer } from "@/lib/no-program"
import { commissionWords, isFlatRange, saysLength } from "@/lib/commission-mode"
import { frequencyLabel } from "@/lib/claims/form"
import { minimumAmount } from "@/lib/rankings-terms"

const SITE = "https://openaffiliate.dev"

export function isDiscontinued(p: Program): boolean {
  return p.status === "discontinued"
}

/** Signup page broken or sources disagree: last known terms stay up, labelled as such. */
export function isPaused(p: Program): boolean {
  return p.status === "paused"
}

/** Active but no quote from the brand's own page backs the terms. */
export function isUnverified(p: Program): boolean {
  return !p.verified && isLive(p)
}

/**
 * The network as it reads in a sentence about this program: "runs on
 * PartnerStack". Names come from NETWORK_META; in-house reads as a phrase.
 */
export function networkName(p: Program): string | null {
  const n = p.network ?? null
  if (!n) return null
  if (n === IN_HOUSE) return "the brand's own platform"
  return displayName(n)
}

/** "$100 first listing + $50 per additional listing": what the first amount is paid for, where the second pays for more of the same. */
function firstUnit(c: Program["commission"]): string | null {
  return c.mode === "flat" ? (/^\S+ (first \w+) \+/.exec(String(c.rate))?.[1] ?? null) : null
}

/** A flat hybrid (the registry allows the type, Program does not name it) pays each amount for a different action. */
const paysByAction = (c: Program["commission"]) => c.mode === "flat" && (c.type as string) === "hybrid"

const isGiftCard = (c: Program["commission"]) => /gift card/i.test(String(c.rate))

/**
 * What a flat payout is paid for when the stored rate names something other
 * than a sale: "$75 per qualified lead", "up to USD 23 per user (US)". Null
 * otherwise, and the payout reads as per sale.
 */
function payoutUnit(c: Program["commission"]): string | null {
  if (c.mode !== "flat") return null
  return /\bper ((?:(?:new|qualified|referred) )*(?:lead|user|host|business|customer|enrollment|demo call)(?: \([A-Z]{2}\))?)/.exec(String(c.rate))?.[1] ?? null
}

/** "20% recurring for 12 months" / "$15 per sale" / "$75 per qualified lead" / null when nothing was published. */
export function earningPhrase(p: Program): string | null {
  const c = p.commission
  if (commissionUnknown(c)) return null
  const amount = commissionDisplay(c)
  // A two-part deal already says what it pays per what; "per sale" after it misreads.
  if (c.mode === "hybrid") return c.duration && !saysLength(amount, c.duration) ? `${amount}, for ${c.duration}` : amount
  // In a sentence "20% for 12 months" already reads as paid for that long.
  if (c.type === "recurring") return saysLength(amount, c.duration) ? amount : commissionWords(amount, c.type, c.duration)
  if (isCreditReward(c)) return `${amount} per referral`
  if (isGiftCard(c)) return `${amount} gift card per referral`
  // Trial, line, call: no single unit is true.
  if (paysByAction(c)) return amount
  if (firstUnit(c)) return `${amount} for the ${firstUnit(c)}`
  // "$10 to $500 per signup" or "20% then 10%" is already a full sentence part.
  if (c.mode !== "flat" && /\bper\b|\bthen\b|, /.test(amount)) return amount
  return `${amount} per ${payoutUnit(c) ?? "sale"}`
}

/** Title label after the figure; empty when the raw rate already says it. */
function rateLabel(c: Program["commission"]): string {
  if (c.mode === "hybrid") return ""
  if (c.type === "recurring") {
    // As in earningPhrase: "20% for 12 months" already says for how long.
    const amount = commissionDisplay(c)
    return /\brecurring\b/i.test(amount) || saysLength(amount, c.duration) ? "" : " Recurring"
  }
  if (isCreditReward(c)) return " per Referral"
  if (isGiftCard(c)) return " Gift Card per Referral"
  if (paysByAction(c)) return ""
  const first = firstUnit(c)
  if (c.mode === "flat") return ` ${first ?? `per ${payoutUnit(c) ?? "sale"}`}`.replace(/\b(?!per )[a-z]/g, (x) => x.toUpperCase())
  return c.type === "one-time" ? " One-Time" : ""
}

/** Title under 60 characters: the query, the number, the site. No dashes. */
export function seoTitle(p: Program): string {
  if (isDiscontinued(p)) return `${p.name} Affiliate Program: Discontinued | OpenAffiliate`
  if (p.status === "no_program") return `${p.name} Affiliate Program: Not Offered | OpenAffiliate`
  const base = `${p.name} Affiliate Program`
  // Unconfirmed figures stay out of the search snippet; the page shows them labelled.
  const rate = isPaused(p)
    ? ": Status Unclear"
    : isUnverified(p)
      ? ": Terms and How to Join"
      : commissionUnknown(p.commission)
        ? ""
        : `: ${commissionDisplay(p.commission)}${rateLabel(p.commission)}`
  const full = `${base}${rate} | OpenAffiliate`
  if (full.length <= 60) return full
  if (`${base}${rate}`.length <= 60) return `${base}${rate}`
  // Too long with its unit: a range, a ceiling or a floor keeps its figure and drops the unit.
  const c = p.commission
  const amount = commissionDisplay(c)
  const bounded = !isPaused(p) && !isUnverified(p) && c.mode === "flat" && (isFlatRange(c) || /^(up to|from|at least) /.test(amount))
  return bounded && `${base}: ${amount}`.length <= 60 ? `${base}: ${amount}` : `${base} | OpenAffiliate`
}

/** 120 to 155 characters: what you earn, the terms that decide it, where it runs. */
export function seoDescription(p: Program): string {
  if (isDiscontinued(p)) {
    return `${p.name} no longer runs an affiliate program. Compare similar programs that still pay commission, with their terms and how to join.`
  }
  if (p.status === "no_program") {
    const checked = p.lastVerifiedAt ? ` (checked ${p.lastVerifiedAt})` : ""
    return `${p.name} has no public affiliate program${checked}. Compare similar programs that pay commission, with their terms and how to join.`
  }
  if (isPaused(p)) {
    return `${p.name} affiliate program status is unclear. See the last known terms, not confirmed, and similar programs that still pay commission.`
  }
  if (isUnverified(p)) {
    return `${p.name} affiliate program: community-submitted terms we have not confirmed, where to check them, and similar programs to compare.`
  }
  const parts: string[] = []
  const earn = earningPhrase(p)
  parts.push(earn ? `Earn ${earn} promoting ${p.name}.` : `${p.name} affiliate program terms.`)
  const terms: string[] = []
  if (p.cookieDays) terms.push(`${p.cookieDays}-day cookie`)
  if (p.payout?.minimum) terms.push(`${minimumAmount(p.payout.minimum, p.payout.currency)} minimum payout`)
  const net = networkName(p)
  if (terms.length) parts.push(`${terms.join(", ")}${net && p.network !== IN_HOUSE ? ` via ${net}` : ""}.`)
  parts.push("How to join and similar programs.")
  let out = parts.join(" ")
  // Under ~120 characters Google tends to rewrite the snippet; add what the product is.
  if (out.length < 120 && p.shortDescription) out = `${out} ${p.shortDescription}.`
  return out.length <= 160 ? out : parts.join(" ")
}

export interface Faq {
  q: string
  a: string
}

/** Questions partners search, answered only from fields we hold. A question with no data is left out. */
export function buildFaq(p: Program): Faq[] {
  const name = p.name
  if (hasNoProgram(p)) {
    return [
      {
        q: `Does ${name} have an affiliate program?`,
        a: `${noProgramAnswer(p)}${noProgramAlternatives(p).length ? " The programs on this page pay commission for promoting similar products." : ""}`,
      },
    ]
  }
  // No FAQ for terms nobody has confirmed: an FAQ answer reads as a statement of fact.
  if (isPaused(p) || isUnverified(p)) return []
  const faq: Faq[] = []
  const earn = earningPhrase(p)
  if (earn) {
    const summary = `${earn.charAt(0).toUpperCase()}${earn.slice(1)}.`
    const conditions = p.commissionConditions?.trim() ?? ""
    const extra = conditions.toLowerCase().startsWith(summary.toLowerCase())
      ? conditions.slice(summary.length).trim()
      : conditions
    faq.push({
      q: `How much does the ${name} affiliate program pay?`,
      a: `${summary}${extra ? ` ${extra}` : ""}`,
    })
  }
  if (p.cookieDays) {
    faq.push({
      q: `How long is the ${name} affiliate cookie?`,
      a: `${p.cookieDays} days${p.attribution ? `, ${p.attribution} attribution` : ""}.`,
    })
  }
  if (p.payout?.minimum || p.payout?.frequency) {
    const methods = p.payoutMethods?.length ? ` by ${p.payoutMethods.join(" or ")}` : ""
    const freq = p.payout?.frequency ? frequencyLabel(p.payout.frequency) : "Paid"
    const minimum = p.payout?.minimum ? minimumAmount(p.payout.minimum, p.payout.currency) : null
    // On Affitor reaching the minimum pays nothing by itself: the partner requests each withdrawal.
    const when = !minimum ? "" : p.network === "affitor" ? `, when you request a withdrawal with at least ${minimum} ready` : `, once you reach the ${minimum} minimum`
    faq.push({
      q: `When do ${name} affiliates get paid?`,
      a: `${freq}${methods}${when}.`,
    })
  }
  const net = networkName(p)
  const approval =
    p.approval === "auto" ? "Approval is automatic" : p.approval === "invite-only" ? "Entry is by invitation" : p.approval === "manual" ? "Applications are reviewed by hand" : ""
  faq.push({
    q: `How do I join the ${name} affiliate program?`,
    a: [
      `Apply${p.signupUrl ? ` at ${p.signupUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")}` : ` on ${name}'s website`}${net && p.network !== IN_HOUSE ? ` (runs on ${net})` : ""}.`,
      p.approvalTime === "instant" ? "Approval is instant." : approval ? `${approval}${p.approvalTime ? `, usually within ${p.approvalTime}` : ""}.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  })
  if (p.restrictions?.length) {
    faq.push({ q: `What are the rules for ${name} affiliates?`, a: p.restrictions.map((r) => r.replace(/\.+$/, "")).join(". ") + "." })
  }
  return faq
}

/** WebPage + BreadcrumbList + FAQPage. Not Product: a Product without a price gets flagged by Google. */
export function programJsonLd(p: Program, faq: Faq[], description = seoDescription(p)) {
  const url = `${SITE}/programs/${p.slug}`
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": url,
        url,
        name: `${p.name} Affiliate Program`,
        description,
        about: { "@type": "Organization", name: p.name, url: p.url },
        ...(p.createdAt ? { datePublished: p.createdAt } : {}),
        ...(p.lastVerifiedAt ? { dateModified: p.lastVerifiedAt } : {}),
        publisher: { "@id": `${SITE}/#organization` },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Programs", item: `${SITE}/programs` },
          { "@type": "ListItem", position: 2, name: p.category, item: `${SITE}/categories/${p.category.toLowerCase().replace(/\s+/g, "-")}` },
          { "@type": "ListItem", position: 3, name: `${p.name} Affiliate Program` },
        ],
      },
      ...(faq.length
        ? [
            {
              "@type": "FAQPage",
              mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
            },
          ]
        : []),
    ],
  }
}

