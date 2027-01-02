import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { livePrograms, programs } from "@/lib/programs";
import { directoryGroups, letterLabel, letterPath, programsHub } from "@/lib/programs-directory";
import { serializeJsonLd } from "@/lib/json-ld";
import { FaqAccordion } from "@/components/faq-accordion";
import { searchPrograms } from "@/lib/client-programs";
import { ProgramsView, type InitialRow } from "./programs-view";

// Hourly: the count sentence and the "Updated" date read the registry as of today.
export const revalidate = 3600;

/** The list's first page size (PAGE_SIZE_OPTIONS[0] in programs-view.tsx). */
const FIRST_PAGE = 25;

const SITE = "https://openaffiliate.dev";

/**
 * The directory hub. The H1, the count sentence, the list's first page (plain
 * links in the list's fallback, in the list's default order) and the FAQ are
 * server-rendered, so they are in the raw HTML a crawler reads. The
 * interactive list renders in the browser (it reads the URL inside its own
 * Suspense) and keeps its URL state. The OAS ranking lives on /rankings, not
 * here. Every live program as a plain link lives on /programs/a-z, linked
 * from here and every footer.
 */
export default function ProgramsPage() {
  const hub = programsHub(programs);
  const url = `${SITE}/programs`;
  const initial: InitialRow[] = searchPrograms({ sort: "relevance" })
    .slice(0, FIRST_PAGE)
    .map((p) => ({ slug: p.slug, name: p.name, shortDescription: p.shortDescription }));
  return (
    <div className="oa-frame">
      <script
        type="application/ld+json"
        suppressHydrationWarning
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "CollectionPage",
                "@id": `${url}#page`,
                name: "Affiliate program directory",
                description: hub.sentence,
                url,
                ...(hub.checked ? { dateModified: hub.checked } : {}),
                isPartOf: { "@id": `${SITE}/#website` },
                about: { "@id": `${SITE}/#dataset` },
                publisher: { "@id": `${SITE}/#organization` },
                mainEntity: {
                  "@type": "ItemList",
                  name: "Affiliate program directory",
                  numberOfItems: hub.total,
                  itemListElement: initial.map((r, i) => ({
                    "@type": "ListItem",
                    position: i + 1,
                    url: `${SITE}/programs/${r.slug}`,
                    name: r.name,
                  })),
                },
              },
              {
                "@type": "FAQPage",
                mainEntity: hub.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
              },
            ],
          }),
        }}
      />
      <header className="oa-band !py-8 md:!py-10">
        <p className="oa-label">Directory</p>
        <h1 className="mt-2 text-title md:text-display font-semibold tracking-[-0.03em]">Affiliate program directory</h1>
        <p className="mt-2 max-w-3xl text-sm text-foreground/80">{hub.sentence}</p>
        {hub.updated && (
          <p className="mt-1 font-mono text-meta text-muted-foreground tabular-nums">
            Updated <time dateTime={hub.checked!}>{hub.updated}</time> · {hub.verified.toLocaleString("en-US")} verified
          </p>
        )}
      </header>
      <ProgramsView initial={initial} />
      <section aria-labelledby="programs-faq-h" className="oa-band">
        <h2 id="programs-faq-h" className="text-title font-semibold tracking-[-0.02em] mb-4">Questions about affiliate programs</h2>
        <div className="max-w-3xl">
          <FaqAccordion items={hub.faq} />
        </div>
      </section>
      <div className="oa-band !py-6 flex flex-wrap items-center justify-between gap-3 text-sm">
        <Link href="/programs/a-z" prefetch={false} className="inline-flex items-center gap-1.5 underline decoration-line-strong underline-offset-4 hover:decoration-current">
          All programs A–Z <ArrowRight className="size-3.5" aria-hidden />
        </Link>
        <span className="font-mono text-xs text-muted-foreground tabular-nums">{livePrograms.length.toLocaleString("en-US")} names on one page</span>
        <nav aria-label="Programs by first letter" className="flex w-full flex-wrap gap-x-1 font-mono text-xs text-muted-foreground">
          {directoryGroups(programs).map((g) => (
            <Link key={g.letter} href={letterPath(g.letter)} prefetch={false} className="grid h-7 min-w-7 place-items-center rounded-md px-1 hover:bg-sunk hover:text-foreground">
              {letterLabel(g.letter)}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
