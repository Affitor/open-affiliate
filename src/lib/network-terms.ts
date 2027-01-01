/**
 * What each affiliate network's own public pages say about joining and about
 * how partners get paid, for the /best/affiliate-networks post. Every claim
 * carries the words it rests on, the page and the day we read it; nothing is
 * written from memory. A network whose host is on schema/blocked-hosts.json
 * (PartnerStack, Dub), or that NETWORK_TERMS_SKIPPED names, has no entry here,
 * and the post says its programs' own terms apply instead.
 */
export interface NetworkClaim {
  /** What the post says, in our words. */
  text: string
  /** The network's own words, verbatim. */
  quote: string
  source: string
  /** YYYY-MM-DD the page was read. */
  checked: string
}

export interface NetworkTerms {
  /** How a partner joins the network and its programs. */
  join: NetworkClaim
  /** How the network pays partners. */
  paid: NetworkClaim
}

export const NETWORK_TERMS: Record<string, NetworkTerms> = {
  affitor: {
    join: {
      text: "Create a partner account, then apply to each program in the marketplace; some accept partners automatically, others leave the decision to the brand.",
      quote: "Some programs accept partners automatically. Others leave the decision to the brand.",
      source: "https://affitor.com/docs/partners/faq",
      checked: "2026-12-31",
    },
    paid: {
      text: "Withdraw once at least $20 is ready, by a method offered for your country and currency, less any Affitor fee shown before you confirm; on programs billed by invoice, a commission waits until the brand has paid.",
      quote: "Choose Withdraw when at least $20 USD is ready. … Choose the recipient country and currency, then a method offered for that combination. … In the dialog, check Affitor fee and Amount sent, then choose Withdraw. … For programs billed by invoice, these commissions are approved and waiting for the brand to pay.",
      source: "https://affitor.com/docs/partners/payouts",
      checked: "2026-12-31",
    },
  },
}

/** Networks off the blocklist whose pages we still do not read, and why (site terms checked 2026-12-31). */
export const NETWORK_TERMS_SKIPPED: Record<string, string> = {
  impact: "impact.com's terms of use bar automated scripts",
  "cj-affiliate": "cj.com's terms of use bar robots and other automatic devices",
  awin: "no terms of use covering automated reading were found on awin.com",
}
