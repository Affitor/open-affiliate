import { AFFITOR_MARKETPLACE } from "./affitor-link"

/**
 * Screenshots of brands' public affiliate pages shown on standard /best posts.
 * Each was taken headless (capture-media skill, slate window frame) at the
 * URL the program's YAML cites as its source, after checking the host against
 * schema/blocked-hosts.json and the site's robots.txt; every request to a
 * blocked host, sub-resources included, was aborted, and a page behind a bot
 * challenge was skipped, never bypassed. A program with no entry shows its
 * logo card instead.
 */
export interface Capture {
  /** Public path of the 1200 px WebP. */
  src: string
  /** The page captured, as the reader can open it. */
  url: string
  /** YYYY-MM-DD the capture was taken. */
  captured: string
  width: number
  height: number
}

const HOSTING = "2026-10-21"
/** A capture in public/media/best/<dir>/: "hosting" for the first post, "programs" for every later one (a program can appear in several posts). */
const shot = (slug: string, url: string, captured = HOSTING, dir = "hosting"): Capture => ({
  src: `/media/best/${dir}/${slug}-affiliate-page.webp`,
  url,
  captured,
  width: 1200,
  height: 813,
})
const program = (slug: string, url: string, captured = "2026-10-21") => shot(slug, url, captured, "programs")

export const CAPTURES: Record<string, Capture> = {
  nestify: shot("nestify", "https://nestify.io/affiliates/"),
  "hosting-com": shot("hosting-com", "https://hosting.com/about/affiliate-program/"),
  contabo: shot("contabo", "https://contabo.com/en-us/affiliate-program/"),
  greengeeks: shot("greengeeks", "https://www.greengeeks.com/affiliates"),
  hostpapa: shot("hostpapa", "https://www.hostpapa.com/about-hostpapa/affiliates/"),
  infomaniak: shot("infomaniak", "https://www.infomaniak.com/en/membership"),
  kinsta: shot("kinsta", "https://kinsta.com/affiliates/"),
  verpex: shot("verpex", "https://affiliates.verpex.com/affiliates/"),
  // Phase 1a (recurring, lifetime, saas posts), captured 2026-10-21.
  webflow: program("webflow", "https://webflow.com/solutions/affiliates"),
  waalaxy: program("waalaxy", "https://www.waalaxy.com/affiliate-program"),
  "better-stack": program("better-stack", "https://betterstack.com/affiliates"),
  "fathom-analytics": program("fathom-analytics", "https://usefathom.com/affiliates"),
  landbot: program("landbot", "https://landbot.io/affiliates"),
  blogify: program("blogify", "https://blogify.ai/partner-program/"),
  "snov-io": program("snov-io", "https://snov.io/affiliate-program"),
  "123formbuilder": program("123formbuilder", "https://www.123formbuilder.com/affiliate-program/"),
  clickmagick: program("clickmagick", "https://www.clickmagick.com/referral-program/"),
  fliki: program("fliki", "https://fliki.ai/affiliate-program"),
  ghost: program("ghost", "https://ghost.org/referrals/"),
  helpcrunch: program("helpcrunch", "https://helpcrunch.com/affiliate-program.html"),
  mailerlite: program("mailerlite", "https://www.mailerlite.com/affiliate"),
  "pabbly-connect": program("pabbly-connect", "https://www.pabbly.com/affiliates/"),
  idrive: program("idrive", "https://www.idrive.com/reseller/"),
  vwo: program("vwo", "https://wingify.com/partners/affiliate/"),
  cloudtalk: program("cloudtalk", "https://www.cloudtalk.io/affiliate-program/"),
  "housecall-pro": program("housecall-pro", "https://www.housecallpro.com/paid-affiliates/"),
  seerist: program("seerist", `${AFFITOR_MARKETPLACE}/seerist`),
  // Phase 1b (high-paying, beginners, free posts), captured 2026-10-21.
  dreamhost: program("dreamhost", "https://www.dreamhost.com/affiliates/"),
  interserver: program("interserver", "https://www.interserver.net/affiliate.html"),
  "wp-engine": program("wp-engine", "https://wpengine.com/affiliate-program/"),
  "creative-fuel": program("creative-fuel", "https://creativefuel.ai/affiliates"),
  storychief: program("storychief", "https://www.storychief.io/partnership-program"),
  "se-ranking": program("se-ranking", "https://seranking.com/affiliate.html"),
  uptimerobot: program("uptimerobot", "https://uptimerobot.com/affiliate/"),
  xtiles: program("xtiles", "https://xtiles.app/en/affiliate/"),
  vsub: program("vsub", "https://vsub.io/affiliate"),
  // Phase 1c (AI, marketing, design posts), captured 2026-10-21.
  runway: program("runway", "https://runway.com/affiliate-program"),
  heygen: program("heygen", "https://www.heygen.com/geniverse/social-creator-program"),
  adcreative: program("adcreative", "https://www.adcreative.ai/affiliate"),
  synthesia: program("synthesia", "https://www.synthesia.io/partners/affiliates"),
  "opus-clip": program("opus-clip", "https://www.opus.pro/affiliate"),
  seobility: program("seobility", "https://www.seobility.net/en/affiliates/"),
  "frase-io": program("frase-io", "https://www.frase.io/partners/affiliates"),
  databox: program("databox", "https://databox.com/affiliate-program"),
  themify: program("themify", "https://themify.me/affiliates"),
  brandbird: program("brandbird", "https://www.brandbird.app/affiliates"),
  "pineapple-builder": program("pineapple-builder", "https://www.pineapplebuilder.com/affiliates"),
  strikingly: program("strikingly", "https://www.strikingly.com/affiliate-program"),
  templatemonster: program("templatemonster", "https://affiliates.templatemonster.com/affiliates/"),
  "beaver-builder": program("beaver-builder", "https://www.wpbeaverbuilder.com/affiliates/"),
  visme: program("visme", "https://www.visme.co/partners/"),
  pikzels: program("pikzels", "https://pikzels.com/affiliate"),
  fotor: program("fotor", "https://www.fotor.com/affiliates.html"),
  "kyma-api": program("kyma-api", `${AFFITOR_MARKETPLACE}/kyma-api`),
  // Phase 1d (sales, rewardful posts), captured 2026-10-21.
  notroa: program("notroa", `${AFFITOR_MARKETPLACE}/notroa`),
  close: program("close", "https://close.com/partners"),
  pumpgtm: program("pumpgtm", "https://pumpgtm.com/ambassadors"),
  "capsule-and-transpond": program("capsule-and-transpond", "https://capsulecrm.com/partner-program/affiliate/"),
  dalilou: program("dalilou", `${AFFITOR_MARKETPLACE}/dalilou`),
  fullenrich: program("fullenrich", "https://fullenrich.com/affiliates"),
  "talkio-ai": program("talkio-ai", "https://www.talkio.ai/partners/affiliates"),
  bannerbear: program("bannerbear", "https://www.bannerbear.com/affiliate/"),
  nuelink: program("nuelink", "https://nuelink.com/affiliate"),
  ocoya: program("ocoya", "https://www.ocoya.com/affiliates"),
  // Added 2026-12-29 with the programs that replaced those whose terms could not be read again.
  apify: program("apify", "https://apify.com/partners/affiliate", "2026-12-29"),
  asin: program("asin", "https://www.asin.dev/affiliates", "2026-12-29"),
  ballast: program("ballast", "https://ballast.to/affiliates", "2026-12-29"),
  "browse-ai": program("browse-ai", "https://www.browse.ai/affiliate-program", "2026-12-29"),
  calilio: program("calilio", "https://www.calilio.com/partners", "2026-12-29"),
  cookieyes: program("cookieyes", "https://www.cookieyes.com/partners/affiliates/", "2026-12-29"),
  donorbox: program("donorbox", "https://donorbox.org/explore/affiliate-partner-program", "2026-12-29"),
  guesty: program("guesty", "https://www.guesty.com/affiliate-program/", "2026-12-29"),
  hyperwrite: program("hyperwrite", "https://www.hyperwriteai.com/affiliate", "2026-12-29"),
  jrney: program("jrney", "https://jrney.ai/partners", "2026-12-29"),
  "keywords-everywhere": program("keywords-everywhere", "https://keywordseverywhere.com/affiliate-program.html", "2026-12-29"),
  "lexicon-seo": program("lexicon-seo", `${AFFITOR_MARKETPLACE}/lexicon-seo`, "2026-12-29"),
  linktwin: program("linktwin", "https://linktw.in/affiliate", "2026-12-29"),
  lowfruits: program("lowfruits", "https://lowfruits.io/affiliate/", "2026-12-29"),
  notfair: program("notfair", "https://notfair.co/affiliate", "2026-12-29"),
  novlr: program("novlr", "https://www.novlr.org/partners", "2026-12-29"),
  nutshell: program("nutshell", "https://www.nutshell.com/partner-program", "2026-12-29"),
  ohdear: program("ohdear", "https://ohdear.app/affiliate-program", "2026-12-29"),
  omniseo: program("omniseo", "https://omniseo.com/affiliates/", "2026-12-29"),
  "onestream-live": program("onestream-live", "https://onestream.live/affiliate-program/", "2026-12-29"),
  oxylabs: program("oxylabs", "https://oxylabs.io/affiliates", "2026-12-29"),
  "provide-support": program("provide-support", "https://www.providesupport.com/live-chat-affiliate-partnership", "2026-12-29"),
  pulsepost: program("pulsepost", "https://nindzia.com/affiliates", "2026-12-29"),
  renamerx: program("renamerx", "https://renamerx.com/affiliates", "2026-12-29"),
  resumescorelab: program("resumescorelab", "https://resumescorelab.com/affiliates", "2026-12-29"),
  "retell-ai": program("retell-ai", "https://www.retellai.com/affiliate", "2026-12-29"),
  sender: program("sender", "https://www.sender.net/affiliate-program/", "2026-12-29"),
  shopify: program("shopify", "https://www.shopify.com/affiliates", "2026-12-29"),
  smtp2go: program("smtp2go", "https://affiliates.smtp2go.com/", "2026-12-29"),
  "spiky-ai": program("spiky-ai", "https://spiky.ai/en/partnerships#programs", "2026-12-29"),
  stockmusicgpt: program("stockmusicgpt", "https://stockmusicgpt.com/affiliate", "2026-12-29"),
  supademo: program("supademo", "https://supademo.com/affiliates", "2026-12-29"),
  surfshark: program("surfshark", "https://surfshark.com/affiliate", "2026-12-29"),
  trainual: program("trainual", "https://trainual.com/affiliate", "2026-12-29"),
  typeless: program("typeless", "https://www.typeless.com/affiliate", "2026-12-29"),
  usercentrics: program("usercentrics", "https://usercentrics.com/us/affiliates/", "2026-12-29"),
  wetracked: program("wetracked", "https://www.wetracked.io/affiliates", "2026-12-29"),
  xdataapi: program("xdataapi", "https://xdataapi.io/partners", "2026-12-29"),
}

/** Why a program on a standard post has no capture (a record; the page shows the logo card). */
export const CAPTURE_SKIPPED: Record<string, string> = {
  // Read again 2026-12-29: the old capture shows a flat reward that no longer applies.
  "bunny-net": "the page changed since our capture, so we show the logo until a new one is taken",
  // 2026-10-21: robots.txt and the affiliate page both answered 403 to an automated client.
  siteground: "the page did not load for our automated browser, so we show the logo instead",
  // 2026-10-21: the page answered 403 with a bot challenge ("Just a moment..."); not bypassed.
  "ticket-tailor": "the page answered with a bot challenge, which we do not bypass",
  // 2026-12-29: the page showed another company's ad when we captured it.
  cartoonize: "the page showed a third-party ad when we captured it, so we show the logo instead",
  // 2026-12-29: the only affiliate page the brand publishes is its terms document.
  tubebuddy: "its only affiliate page is a terms document, so we show the logo instead",
  envato: "envato.com is on our blocked-hosts list (website terms restrict automated access)",
}

/** "kinsta.com/affiliates": the URL as a caption shows it. */
export function captureHost(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")
}

/**
 * Networks' public pages for partners on /best/affiliate-networks, captured
 * 2026-10-21 with every blocked host aborted and a request log per page. A
 * network whose host is blocked (PartnerStack, Dub) has a reason instead.
 */
const network = (key: string, url: string): Capture => ({
  src: `/media/best/networks/${key}-partner-page.webp`,
  url,
  captured: "2026-10-21",
  width: 1200,
  height: 813,
})

export const NETWORK_CAPTURES: Record<string, Capture> = {
  impact: network("impact", "https://impact.com/partners/affiliate-partners/"),
  "cj-affiliate": network("cj-affiliate", "https://www.cj.com/publisher"),
  awin: network("awin", "https://www.awin.com/us/publishers/content-creator-influencer"),
  lemonsqueezy: network("lemonsqueezy", "https://docs.lemonsqueezy.com/help/affiliates/becoming-an-affiliate"),
  affitor: network("affitor", `${AFFITOR_MARKETPLACE}`),
}

export const NETWORK_CAPTURE_SKIPPED: Record<string, string> = {
  partnerstack: "partnerstack.com is on our blocked-hosts list (its platform terms bar automated access)",
  dub: "dub.co is on our blocked-hosts list (Dub network listings are never fetched by our lanes)",
}
