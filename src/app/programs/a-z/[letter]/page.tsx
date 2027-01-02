import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { livePrograms, programs, type Program } from "@/lib/programs";
import { commissionFigure, figureText } from "@/lib/program-page";
import { earningPhrase } from "@/lib/program-seo";
import { directoryGroups, letterLabel, letterPath, letterSlug } from "@/lib/programs-directory";
import { serializeJsonLd } from "@/lib/json-ld";

const SITE = "https://openaffiliate.dev";
const groups = directoryGroups(programs);
const bySlug = new Map(livePrograms.map((p) => [p.slug, p]));

// One page for each letter that has a live program; any other answers 404.
export const dynamicParams = false;
export function generateStaticParams() {
  return groups.map((g) => ({ letter: letterSlug(g.letter) }));
}

function letterPage(slug: string) {
  const group = groups.find((g) => letterSlug(g.letter) === slug);
  if (!group) return null;
  const rows = group.programs.map((p) => bySlug.get(p.slug)!);
  const verified = rows.filter((p) => p.verified).length;
  const starting = group.letter === "#" ? "a number or symbol" : letterLabel(group.letter);
  return {
    letter: group.letter,
    rows,
    h1: `Affiliate programs starting with ${starting}`,
    sentence:
      `${rows.length} live affiliate ${rows.length === 1 ? "program has a name" : "programs have names"} starting with ${starting}. ` +
      `${verified} ${verified === 1 ? "has its" : "have their"} terms verified on the brand's own page.`,
  };
}

export async function generateMetadata({ params }: { params: Promise<{ letter: string }> }): Promise<Metadata> {
  const page = letterPage((await params).letter);
  if (!page) return {};
  const title = page.letter === "#" ? "Affiliate Programs Starting With a Number" : `Affiliate Programs Starting With ${letterLabel(page.letter)}`;
  const path = letterPath(page.letter);
  return {
    title,
    description: page.sentence,
    alternates: { canonical: path },
    openGraph: {
      title: `${title} | OpenAffiliate`,
      description: page.sentence,
      url: `${SITE}${path}`,
      siteName: "OpenAffiliate",
      images: ["/opengraph-image"],
    },
    twitter: { card: "summary", title: `${title} | OpenAffiliate`, description: page.sentence, images: ["/opengraph-image"] },
  };
}

/** What a row says after the name: the category, and the commission where it is verified. */
function facts(p: Program): string {
  if (!p.verified) return p.category;
  // earningPhrase has no words for a rate kept as text ("$500 gift card per referral", "varies"); the page's figure does.
  const figure = commissionFigure(p);
  const commission = earningPhrase(p) ?? (figure && figureText(figure));
  return commission ? `${p.category} · ${commission}` : p.category;
}

export default async function LetterPage({ params }: { params: Promise<{ letter: string }> }) {
  const page = letterPage((await params).letter);
  if (!page) notFound();
  return (
    <div className="oa-frame">
      <script
        type="application/ld+json"
        suppressHydrationWarning
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { name: "OpenAffiliate", item: SITE },
              { name: "All affiliate programs A to Z", item: `${SITE}/programs/a-z` },
              { name: page.h1 },
            ].map((crumb, i) => ({ "@type": "ListItem", position: i + 1, ...crumb })),
          }),
        }}
      />
      <header className="oa-band !py-8 md:!py-10">
        <p className="oa-label">
          <Link href="/programs/a-z" prefetch={false} className="hover:underline">All programs A–Z</Link>
        </p>
        <h1 id="letter-h" className="mt-2 text-title md:text-display font-semibold tracking-[-0.03em]">{page.h1}</h1>
        <p className="mt-2 max-w-3xl text-sm text-foreground/80">{page.sentence}</p>
        <nav aria-label="Other letters" className="mt-5 flex flex-wrap gap-1">
          {groups.map((g) => (
            <Link
              key={g.letter}
              href={letterPath(g.letter)}
              prefetch={false}
              aria-current={g.letter === page.letter ? "page" : undefined}
              className="grid h-8 min-w-8 place-items-center rounded-md border border-line-strong bg-card px-1.5 font-mono text-xs hover:bg-sunk aria-[current=page]:bg-foreground aria-[current=page]:text-background"
            >
              {letterLabel(g.letter)}
            </Link>
          ))}
        </nav>
      </header>
      <section id="letter-programs" aria-labelledby="letter-h" className="oa-band">
        <ul className="gap-x-10 text-sm sm:columns-2">
          {page.rows.map((p) => (
            <li key={p.slug} className="break-inside-avoid py-1.5">
              <Link href={`/programs/${p.slug}`} prefetch={false} className="font-medium hover:underline">{p.name}</Link>
              <span className="block text-xs text-muted-foreground">{facts(p)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
