/**
 * What each affiliate network's own public pages say about joining and about
 * how partners get paid, for the /best/affiliate-networks post. Every claim
 * carries the words it rests on, the page and the day we read it; nothing is
 * written from memory. A network whose host is on schema/blocked-hosts.json
 * (PartnerStack, Dub) is never read, so it has no entry here, and the post
 * says its programs' own terms apply instead.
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
  impact: {
    join: {
      text: "Apply to partner with brands directly from their pages in the marketplace, then use their tracking links.",
      quote: "Apply to partner with brands directly from their product pages, then grab tracking links to start earning.",
      source: "https://impact.com/partners/",
      checked: "2026-12-31",
    },
    paid: {
      text: "Impact pays publishers in more than 70 currencies.",
      quote: "pays you in 70+ currencies",
      source: "https://impact.com/partners/affiliate-partners/",
      checked: "2026-12-31",
    },
  },
  "cj-affiliate": {
    join: {
      text: "Create a publisher account, then join brands' programs from CJ's network.",
      quote: "Gain instant access to our global network of brands and join programs with a single click.",
      source: "https://www.cj.com/publisher",
      checked: "2026-12-31",
    },
    paid: {
      text: "Two payouts a month, in more than 150 currencies, by direct deposit or Payoneer.",
      quote: "We offer dozens of payout currencies and two monthly payouts. … Get paid in over 150 currencies via direct deposit or our global payments partner, Payoneer",
      source: "https://www.cj.com/publisher",
      checked: "2026-12-31",
    },
  },
  awin: {
    join: {
      text: "Every publisher is verified before joining; a $1 deposit, refunded at the first payment threshold, is asked to join. Then you apply to each advertiser's program. A website is not required.",
      quote: "Awin asks for a $1 deposit to join the platform to verify your bank account details … Join our network via our simple sign up process. Once approved, you can then apply to join individual advertiser programs. … Can I do affiliate marketing without a website? Yes",
      source: "https://www.awin.com/us/faqs",
      checked: "2026-12-31",
    },
    paid: {
      text: "Payments run on the 1st and 15th of each month; how long a commission takes to pay depends on the advertiser.",
      quote: "Awin runs payments on the 1st and 15th of every month. … Payment times can vary per advertiser and per sector.",
      source: "https://www.awin.com/us/faqs",
      checked: "2026-12-31",
    },
  },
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
