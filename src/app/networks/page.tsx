import { FaqAccordion } from "@/components/faq-accordion";
import type { Metadata } from "next";
import Link from "next/link";
import { TrackPageView } from "@/components/track-page-view";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ProgramLogo } from "@/components/program-logo";
import { serializeJsonLd } from "@/lib/json-ld";
import { AffitorLink } from "@/components/affitor-link";
import { affitorUrl, AFFITOR_SAAS_SOFTWARE_POST } from "@/lib/affitor-link";
import { NETWORKS_POST_PATH } from "@/lib/networks-post";
import { NetworkCompareTable } from "@/components/network-compare-table";
import {
  networksByProgramCount,
  networkToSlug,
  networkName,
  byNetworkName,
  networkHeading,
  networkKind,
  IN_HOUSE,
  livePrograms,
  NETWORK_META,
  NETWORK_KIND_LABEL,
  NOT_COMPARED,
} from "@/lib/programs";

const SITE = "https://openaffiliate.dev";

/** "A, B and C" */
function listNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * Every number on this page comes from the registry, so the copy cannot drift
 * from the cards. In-house is a bucket with a page of its own, not a network,
 * so it is counted apart.
 *
 * Counts only. The cards once showed a "Best" commission and a "Top" program
 * picked by a capped heuristic (rankScore, since removed): PartnerStack read "Best $1k" from an
 * unverified program while the registry held an unverified $10k one. Which
 * program pays most is answered on each network page, next to its full list.
 *
 * Two orders. `networks` is most programs first, ties by stored value: the
 * intro and FAQ answer "which has the most" from it. `cards` is A to Z by
 * display name, ignoring case, for the grid and its ItemList, so a reader can
 * find a network by name. verify-machine-surfaces uses the same two rules.
 */
function networksData() {
  const stats = networksByProgramCount().map(({ network, programs }) => ({
    network,
    programCount: programs.length,
    verified: programs.filter((p) => p.verified).length,
  }));
  const networks = stats.filter((n) => n.network !== IN_HOUSE);
  const cards = [...networks].sort((a, b) => byNetworkName(a.network, b.network));
  // A program with no network in the registry is unknown, not in-house: counted apart.
  const inHouse = livePrograms.filter((p) => p.network === IN_HOUSE).length;
  const unknown = livePrograms.filter((p) => !p.network).length;
  const total = stats.reduce((sum, n) => sum + n.programCount, 0);
  const networked = total - inHouse - unknown;
  const byKind = (kind: string) => networks.filter((n) => networkKind(n.network) === kind && !NOT_COMPARED.includes(n.network)).map((n) => networkName(n.network));
  const [first, ...rest] = networks;

  const intro = first
    ? `An affiliate network connects brands with the partners who promote them and pays commission on referred sales. ` +
      `Of the ${total} live programs in this registry, ${networked} run on ${networks.length} affiliate networks, led by ${networkName(first.network)} with ${first.programCount}; ${inHouse} are listed as in-house and ${unknown} have no network on record.`
    : `No program in this registry runs on an affiliate network yet.`;

  const faq: { q: string; a: string }[] = [];
  const marketplaces = byKind("marketplace");
  const software = byKind("software");
  faq.push({
    q: "What is an affiliate network?",
    a:
      "A platform between brands and the partners who promote them: it tracks referrals and pays commission." +
      (marketplaces.length ? ` ${listNames(marketplaces)} run marketplaces you browse and apply through.` : "") +
      (software.length
        ? ` ${listNames(software)} ${software.length === 1 ? "is" : "are"} affiliate software a brand runs its own program on, so you join through the brand.`
        : ""),
  });
  if (first) {
    const next = rest.slice(0, 2).map((n) => `${networkName(n.network)} (${n.programCount})`);
    faq.push({
      q: "Which affiliate network has the most programs?",
      a: `${networkName(first.network)}, with ${first.programCount} of the ${total} live programs listed here.${next.length ? ` Next come ${listNames(next)}.` : ""}`,
    });
  }
  if (total > 0) {
    faq.push({
      q: "Do you need an affiliate network to join a program?",
      a: `No. Many brands run their own program. We list ${inHouse} of the ${total} programs here (${Math.round((inHouse / total) * 100)}%) as in-house. Another ${unknown} have no network on record.`,
    });
  }

  return { networks, cards, inHouse, unknown, total, intro, faq, first };
}

/**
 * Title and description for "affiliate networks" (6,600/mo). The title skips
 * the layout's " | OpenAffiliate" when the whole would pass 60 characters.
 */
function networksMeta() {
  const { networks, first } = networksData();
  const title = `Affiliate Networks: Compare ${networks.length} Networks and Their Programs`;
  const second = networks[1];
  const description =
    `Compare ${networks.length} affiliate networks by program count, verified programs and how you join` +
    (first
      ? `, led by ${networkName(first.network)} (${first.programCount} programs)${second ? ` and ${networkName(second.network)} (${second.programCount})` : ""}.`
      : ".");
  const withSuffix = `${title} | OpenAffiliate`;
  return { title, description, fits: withSuffix.length <= 60, withSuffix };
}

export function generateMetadata(): Metadata {
  const { title, description, fits, withSuffix } = networksMeta();
  return {
    title: fits ? title : { absolute: title },
    description,
    openGraph: {
      title: fits ? withSuffix : title,
      description,
      url: `${SITE}/networks`,
      siteName: "OpenAffiliate",
      images: ["/opengraph-image"],
    },
  };
}

export default function NetworksPage() {
  const { networks, cards, inHouse, unknown, total, intro, faq } = networksData();
  const notCompared = networks.filter((n) => NOT_COMPARED.includes(n.network)).map((n) => networkName(n.network));

  return (
    <div className="oa-frame">
      <TrackPageView />
      <script
        type="application/ld+json"
        suppressHydrationWarning
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "CollectionPage",
                name: "Affiliate Networks",
                description: intro,
                url: `${SITE}/networks`,
                isPartOf: { "@id": `${SITE}/#website` },
                publisher: { "@id": `${SITE}/#organization` },
                mainEntity: {
                  "@type": "ItemList",
                  numberOfItems: cards.length,
                  itemListElement: cards.map((n, i) => ({
                    "@type": "ListItem",
                    position: i + 1,
                    url: `${SITE}/networks/${networkToSlug(n.network)}`,
                    name: networkHeading(n.network),
                  })),
                },
              },
              {
                "@type": "FAQPage",
                mainEntity: faq.map((f) => ({
                  "@type": "Question",
                  name: f.q,
                  acceptedAnswer: { "@type": "Answer", text: f.a },
                })),
              },
              {
                "@type": "BreadcrumbList",
                itemListElement: [
                  { "@type": "ListItem", position: 1, name: "OpenAffiliate", item: SITE },
                  { "@type": "ListItem", position: 2, name: "Affiliate Networks" },
                ],
              },
            ],
          }),
        }}
      />

      <header className="oa-band !py-8 md:!py-10">
        <p className="oa-label">Directory</p>
        <h1 className="mt-2 text-title md:text-display font-semibold tracking-[-0.03em]">Affiliate Networks</h1>
        <p className="mt-1 font-mono text-meta text-muted-foreground tabular-nums">{cards.length} networks · {inHouse} {inHouse === 1 ? "program" : "programs"} in-house · {unknown} with no network on record</p>
        <p className="mt-4 max-w-3xl text-base leading-relaxed text-foreground/80">
          An affiliate network gives you one partner account for many brands. Affiliate software is the tool a brand runs its own program on, so you join that brand&apos;s program rather than a network.
        </p>
        <p className="mt-3 text-sm text-muted-foreground">
          For example programs on each network, see{" "}
          <Link href={NETWORKS_POST_PATH} className="text-foreground underline underline-offset-4 decoration-line-strong hover:decoration-current">the best affiliate networks</Link>
          . If you run a program yourself, see the{" "}
          <AffitorLink href={affitorUrl("list", "networks", AFFITOR_SAAS_SOFTWARE_POST)} source="list" cta="best_software_saas" className="text-foreground underline underline-offset-4 decoration-line-strong hover:decoration-current">best affiliate software for SaaS</AffitorLink>.
        </p>
      </header>

      <section className="oa-band" aria-labelledby="networks-compare-h">
        <h2 id="networks-compare-h" className="text-lg font-semibold">Compare affiliate networks</h2>
        <p className="mb-4 mt-1 max-w-3xl text-sm text-muted-foreground">
          Counts are programs listed on OpenAffiliate, not everything a network carries. The last column shows how many of each one&apos;s verified programs pay a recurring commission.
        </p>
        <NetworkCompareTable />
        {notCompared.length > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">{`${listNames(notCompared)} ${notCompared.length === 1 ? "is" : "are"} not included in this comparison.`}</p>
        )}
      </section>

      <section className="oa-band" aria-labelledby="networks-choose-h">
        <div className="max-w-3xl">
          <h2 id="networks-choose-h" className="text-lg font-semibold">How to choose an affiliate network</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-base leading-relaxed text-foreground/80">
            <li><strong className="font-semibold text-foreground">Start with your audience.</strong> Open a network and look for programs your readers would buy from. A long list does not help if none of it fits them.</li>
            <li><strong className="font-semibold text-foreground">Check whether commission repeats.</strong> Some networks list mostly recurring programs and others list few. Check how long the commission lasts on the program&apos;s page; not every program states it.</li>
            <li><strong className="font-semibold text-foreground">Read the program&apos;s own terms.</strong> Two programs on the same network can differ in commission, cookie window and payout rules.</li>
            <li><strong className="font-semibold text-foreground">Look beyond networks.</strong> {`We list ${inHouse} of the ${total} programs here as in-house. Another ${unknown} have no network on record.`}</li>
          </ul>
        </div>
      </section>

      <section className="oa-band" aria-labelledby="networks-all-h" data-networks-list>
        <h2 id="networks-all-h" className="mb-3 text-lg font-semibold">All networks and software</h2>
        <ul className="border-t border-border">
          {cards.map((net) => {
            const name = networkName(net.network);
            const meta = NETWORK_META[net.network];
            return (
              <li key={net.network} className="border-b border-border">
                <Link
                  href={`/networks/${networkToSlug(net.network)}`}
                  className="group grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-1 py-3 hover:bg-sunk transition-colors md:grid-cols-[32px_minmax(0,1fr)_110px_190px]"
                >
                  <ProgramLogo slug={net.network} name={name} src={meta?.logo ?? null} size={32} className="shrink-0" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold group-hover:underline">{name}</h3>
                    {meta && <p className="line-clamp-2 text-meta text-muted-foreground md:line-clamp-none md:truncate">{meta.description}</p>}
                  </div>
                  <span className="hidden md:block">
                    <Badge variant="outline" className="rounded-[5px] text-xs font-normal text-muted-foreground">{NETWORK_KIND_LABEL[networkKind(net.network)]}</Badge>
                  </span>
                  <span className="col-start-2 font-mono text-xs text-muted-foreground tabular-nums md:col-start-auto md:text-right">
                    {`${net.programCount} ${net.programCount === 1 ? "program" : "programs"} · ${net.verified} verified`}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>

        {inHouse + unknown > 0 && (
          <Link
            href={`/networks/${networkToSlug(IN_HOUSE)}`}
            className="mt-4 inline-flex items-center gap-1.5 text-sm underline decoration-line-strong underline-offset-4 hover:decoration-current"
          >
            {/* That page still holds both groups. */}
            {`${inHouse} in-house programs, and ${unknown} with no network on record`}{" "}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        )}
      </section>

      <section className="oa-band" aria-labelledby="networks-faq-h">
        <div className="max-w-3xl">
          <h2 id="networks-faq-h" className="text-lg font-semibold mb-3">Affiliate networks FAQ</h2>
          <FaqAccordion items={faq} />
        </div>
      </section>
    </div>
  );
}
