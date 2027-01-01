import type { BestPost } from "@/lib/best-posts"
import { getBestList } from "@/lib/best-lists"

/**
 * Editorial copy for /best/seo-affiliate-programs, on the standard "best X"
 * layout, with the list's ranked table kept under the reviews. No figures in
 * here: every number on the page is read from the registry at build, and
 * scripts/best-posts.test.ts fails on a digit or a spelled-out number in copy.
 * In each `why`, the words in {braces} become the link to the brand's
 * affiliate page (the tracked Apply link).
 */
export const post: BestPost = {
  slug: "seo-affiliate-programs",
  checked: "2026-12-31",
  layout: "standard",
  rankedList: true,
  title: (n, year) => `${n} Best SEO Affiliate Programs in ${year}`,
  description:
    "The best SEO affiliate programs for bloggers, agencies and tool reviewers, with commission, cookie and payout terms checked on each brand's own page.",
  intro:
    "The best SEO affiliate program depends on what your readers do: research keywords, track rankings or write content. Every program reviewed here pays a recurring share; check each section for how long it lasts. A longer ranked list follows the reviews.",
  lookFor: {
    heading: "How to choose an SEO affiliate program",
    intro: "SEO tools sell to people who compare before they buy. Check these before you apply:",
    criteria: [
      {
        name: "How long it pays",
        text: "An SEO subscription can run for years, so a share that lasts as long as the customer can beat a higher share that stops after the first year.",
        link: { href: "/best/lifetime-affiliate-programs", label: "See lifetime programs" },
      },
      {
        name: "What counts as a sale",
        text: "Some tools also sell credits or one-off purchases that earn nothing. Check which plans pay.",
      },
      {
        name: "Cookie window",
        text: "Readers often try a free plan or a trial first. A longer window leaves them time to compare tools and still be credited to you.",
      },
      {
        name: "Rules on ads",
        text: "Some SEO brands bar paid ads altogether and others bar only bidding on their name. This matters if search ads are part of your plan.",
      },
      {
        name: "Getting paid",
        text: "Payout minimums differ, and some programs publish none. Check the minimum and the payout method before you write a long review.",
      },
    ],
  },
  considered: (p) => getBestList("seo-affiliate-programs")!.qualifies(p),
  guides: ["affiliate-marketing-for-bloggers", "how-to-start-affiliate-marketing"],
  programs: [
    {
      slug: "keywords-everywhere",
      bestFor: "Best for keyword research",
      verdict: "A strong lifetime share for tutorials that show keyword research on screen.",
      why: "Keywords Everywhere adds search volume, cost per click and competition data to the pages you already browse, and brings the same data into AI assistants. Its {affiliate program} pays on the first subscription payment and every renewal. Standalone credit purchases earn nothing.",
    },
    {
      slug: "seobility",
      bestFor: "Best for small business sites",
      verdict: "Easy to join: you get in on signup, and it keeps paying while the customer does.",
      why: "Seobility audits websites, tracks rankings and monitors backlinks for agencies, freelancers and small businesses. Its {affiliate program} pays a share of what referred users pay for as long as they stay, and someone who drops to the free plan and later pays again still earns you commission.",
    },
    {
      slug: "frase-io",
      bestFor: "Best for content teams",
      verdict: "A good match for content marketing sites, once you have more than one active referred customer.",
      why: "Frase researches search results, builds briefs and writes articles for content marketing teams. Its {affiliate program} pays for each customer's first year, renewals and upgrades included, and releases commission only when you have more than one active referred customer.",
    },
    {
      slug: "se-ranking",
      bestFor: "Best for agencies",
      verdict: "A long cookie and frequent payouts for agency content, as long as you do not run paid ads.",
      why: "SE Ranking covers rank tracking, keyword research, site audits, backlink checks and white-label reports, plus visibility in AI answers. Its {affiliate program} pays a share of each subscription sale, is open to free accounts, and lets you share links anywhere except in paid ads. A sale counts only when the customer is logged in to their SE Ranking account while paying.",
    },
    {
      slug: "lowfruits",
      bestFor: "Best for niche site builders",
      verdict: "A smaller share, but a clear fit for niche site and low-competition keyword content.",
      why: "LowFruits finds keywords that are easier to rank for by spotting weak sites in the search results, then groups them into topics. Its {affiliate program} pays a share of each customer's payments for up to a year. You need approval, and paid ads and coupon sites are not allowed.",
    },
    {
      slug: "writesonic",
      bestFor: "Best for AI writing content",
      verdict: "A fit for AI writing and blogging sites that do not rely on coupons or brand-name ads.",
      why: "Writesonic is an AI writing platform for search-focused blog posts, marketing copy and product descriptions. Its {affiliate program} pays a share of every payment for up to a year and credits the affiliate who referred the customer first. It asks for no minimum traffic.",
    },
  ],
  picks: [
    { label: "Best for keyword research", slug: "keywords-everywhere" },
    { label: "Best for small business sites", slug: "seobility" },
    { label: "Best for agencies", slug: "se-ranking" },
    { label: "Best for content teams", slug: "frase-io" },
  ],
  howWeChose:
    "We started from the programs whose registry tags or keywords name SEO and whose terms we verified in the last few months. Our editors picked tools for keyword research, audits, rank tracking and content, and ordered them by commission as the registry records it. Deals of different lengths sit side by side here, so check how long each one pays. A program can be in the ranked table without a review here; some of those we could not check again for this post.",
  related: ["marketing-affiliate-programs", "ai-affiliate-programs", "recurring-affiliate-programs"],
}
