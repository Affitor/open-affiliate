import { createHash } from "node:crypto"
import { getProgram, isLive, type Program } from "@/lib/programs"
import { seoDescription, seoTitle } from "@/lib/program-seo"

/**
 * Search titles and descriptions written by hand for a few program pages. Every other page
 * uses the generated ones (program-seo.ts), and so do these once their terms change.
 *
 * `reads` names the fields a text states besides the commission, which every text states.
 * `seen` is termsKey() of those fields when the text was checked. When a field changes, or the
 * program is no longer verified and live, the page goes back to the generated text. A new
 * verification date alone changes nothing. To bring a text back: check it against the new
 * terms, then store the key that termsKey() gives.
 */
type Field = "cookieDays" | "payout" | "restrictions" | "network" | "approvalTime"

interface PageCopy {
  title?: string
  description: string
  reads: Field[]
  seen: string
}

export const PAGE_COPY: Record<string, PageCopy> = {
  "se-ranking": {
    description: "SE Ranking pays 30% of subscriptions, no cap, if buyers are logged in when they pay. 120-day cookie, $50 PayPal minimum. No paid ads allowed.",
    reads: ["cookieDays", "payout", "restrictions"],
    seen: "2695ce3849eb",
  },
  "1password": {
    title: "1Password Affiliate Program: $2 + 25% of First Payment",
    description: "1Password pays $2 per completed signup plus 25% of the first month or first year payment. Runs on CJ Affiliate. See the terms and how to join.",
    reads: ["network"],
    seen: "8f7a6b5f2409",
  },
  "surfshark": {
    description: "Surfshark pays 40% of each new sale; renewals pay only by separate agreement. 30-day cookie, $100 minimum, payouts on request. See how to join.",
    reads: ["cookieDays", "payout"],
    seen: "bb464886c182",
  },
  "hubspot": {
    description: "HubSpot pays 30% of each monthly payment for up to one year on a new customer's first purchase. 180-day cookie, $10 minimum. How to join on Impact.",
    reads: ["cookieDays", "payout", "network"],
    seen: "0d3baea5a19f",
  },
  "runway": {
    title: "Runway Affiliate Program: $15 per New Subscriber",
    description: "Runway pays $15 for every new paid subscriber who uses your code, with no cap. Paid monthly via Stripe. Partnerships begin with a 3-month pilot.",
    reads: ["payout", "restrictions"],
    seen: "5903d015bc40",
  },
  "expressvpn": {
    title: "ExpressVPN Affiliate Program: Payouts and Rules",
    description: "ExpressVPN pays once per new customer and does not publish its rates. $50 minimum, paid 30 days after month end. No coupon sites. Join on Impact.",
    reads: ["payout", "restrictions", "network"],
    seen: "c9a2fe820bcd",
  },
  "dreamhost": {
    description: "DreamHost pays $15 to $1,000 per referral by plan and billing term, approved after 97 days if they stay. 30-day cookie, no minimum payout. See how to join.",
    reads: ["cookieDays", "payout"],
    seen: "b0ecf3dff3bc",
  },
  "apify": {
    title: "Apify Affiliate Program: 20%, Then 30% From Month 4",
    description: "Apify pays 20% for a customer's first 3 months, then 30%, up to $2,500 per customer until you have 50 active. Payout needs 3 customers and $100.",
    reads: ["payout"],
    seen: "b871ccb3bcf9",
  },
  "tubebuddy": {
    description: "TubeBuddy pays 15% on purchases and renewals within 365 days of the first click. $10 minimum, paid by PayPal. See which licenses do not count.",
    reads: ["payout"],
    seen: "adf7801597ec",
  },
  "webflow": {
    description: "Webflow pays content creators 50% of a new customer's first subscription for up to 12 months. 90-day cookie, monthly payouts. Runs on PartnerStack.",
    reads: ["cookieDays", "payout", "restrictions", "network"],
    seen: "a5273176a97b",
  },
  "kinsta": {
    description: "Kinsta pays $50 to $500 per new Managed WordPress customer, plus 10% of the monthly fee for their lifetime. 60-day cookie, $50 PayPal minimum.",
    reads: ["cookieDays", "payout"],
    seen: "95bd08cbe5b2",
  },
  "wix": {
    title: "Wix Affiliate Program: 30-Day Cookie, $300 Payout Min",
    description: "Wix pays on a user's first Premium plan, not renewals, at an unpublished rate. 30-day cookie. Earn under $300 a month for 3 months and fees can be voided.",
    reads: ["cookieDays", "payout", "restrictions"],
    seen: "0eb699a9a939",
  },
  "oxylabs": {
    title: "Oxylabs Affiliate Program: 50%, up to $2,000 per Client",
    description: "Oxylabs pays 50% of a referred customer's purchase, capped at $2,000 per client. 30-day cookie, $25 minimum, paid monthly by PayPal or bank transfer.",
    reads: ["cookieDays", "payout"],
    seen: "d07952f80c67",
  },
  "pcloud": {
    title: "pCloud Affiliate Program: 20%, One-Time or Recurring",
    description: "pCloud pays 20% once on Lifetime plans, or 20% of each subscription payment. $10 PayPal minimum, $500 for bank transfer. See how to join.",
    reads: ["payout"],
    seen: "0f4cebd6ac0b",
  },
  "hosting-com": {
    description: "hosting.com, formerly A2 Hosting, pays 50% of a new customer's first hosting invoice, up to $400 a sale, approved after 45 days if they stay. $100 minimum.",
    reads: ["payout"],
    seen: "af25e314497b",
  },
  "grammarly": {
    title: "Grammarly Affiliate Program: $20 per Paid Upgrade",
    description: "Grammarly pays $20 per paid upgrade and $0.20 per account sign-up. 90-day cookie, applications reviewed in 2 business days. How to join on Impact.",
    reads: ["cookieDays", "approvalTime", "network"],
    seen: "4eacba67f084",
  },
  "siteground": {
    description: "SiteGround pays $50 per hosting sale at 1-5 sales a month, $75 at 6-10 and up to $100 at 11-20. 60-day cookie, weekly payouts, no payout minimum.",
    reads: ["cookieDays", "payout"],
    seen: "120c07f80b03",
  },
  "google-workspace": {
    description: "Google's referral program pays $8, $15 or $23 per new US user by edition, after the account pays for 90 days. Max 100 per account, 200 a year.",
    reads: [],
    seen: "555d5420542d",
  },
  "wp-engine": {
    description: "WP Engine pays $100 for a Lite plan and at least $200 for any other plan. 180-day cookie, paid after 62 days if they stay. No commission on upgrades.",
    reads: ["cookieDays", "payout"],
    seen: "3a95cd56b0ec",
  },
  "helium-10": {
    title: "Helium 10 Affiliate Program: up to 125% of Month One",
    description: "Helium 10 pays 100% or 125% of a first monthly payment by tier, or 25% once on annual plans. Each monthly subscriber after the 10th adds 25% for 12 months.",
    reads: [],
    seen: "2e4e8774161f",
  },
}

/** Programs added to the end of a page's comparison table, after the ones getRelatedPrograms picks. */
export const ALSO_COMPARE: Record<string, string[]> = {
  "apify": ["oxylabs"],
  "avira": ["expressvpn"],
  "decodo": ["oxylabs"],
  "dreamhost": ["hosting-com"],
  "everyinfra": ["apify"],
  "framer": ["wix"],
  "google-workspace": ["pcloud"],
  "greengeeks": ["hosting-com"],
  "idrive": ["pcloud"],
  "iprovpn": ["expressvpn"],
  "iproyal": ["oxylabs"],
  "keeper-security": ["1password"],
  "kinsta": ["siteground"],
  "kling-ai": ["runway"],
  "openart": ["runway"],
  "oxylabs": ["apify"],
  "paraphrase-tool": ["grammarly"],
  "pcloud": ["google-workspace"],
  "pineapple-builder": ["wix"],
  "pixverse": ["runway"],
  "prepostseo": ["grammarly"],
  "rocket-net": ["kinsta"],
  "scrapingbee": ["apify"],
  "siteground": ["kinsta"],
  "verpex": ["hosting-com"],
  "wp-engine": ["kinsta", "siteground"],
  "zik-analytics": ["helium-10"],
  "zoho": ["google-workspace"],
}

export function termsKey(p: Program, reads: Field[]): string {
  return createHash("sha256").update(JSON.stringify([p.commission, ...reads.map((f) => p[f] ?? null)])).digest("hex").slice(0, 12)
}

function pageCopy(p: Program): PageCopy | null {
  const copy = Object.hasOwn(PAGE_COPY, p.slug) ? PAGE_COPY[p.slug] : null
  return copy && p.verified && isLive(p) && termsKey(p, copy.reads) === copy.seen ? copy : null
}

export const pageTitle = (p: Program): string => pageCopy(p)?.title ?? seoTitle(p)
export const pageDescription = (p: Program): string => pageCopy(p)?.description ?? seoDescription(p)

/** The extra comparison rows of a page: live programs only, none the table already shows. */
export function alsoCompare(current: Program, shown: Program[]): Program[] {
  if (!isLive(current) || !Object.hasOwn(ALSO_COMPARE, current.slug)) return []
  return ALSO_COMPARE[current.slug]
    .map((slug) => getProgram(slug))
    .filter((p): p is Program => p !== undefined && isLive(p) && !shown.some((s) => s.slug === p.slug))
}
