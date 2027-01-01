import type { Metadata } from "next";
import Link from "next/link";
import { livePrograms } from "@/lib/programs";
import { DocsHeader } from "@/components/docs-header";
import { DocsPagination } from "@/components/docs-pagination";

const title = "Features — Docs | OpenAffiliate";
const description =
  "What the OpenAffiliate affiliate program directory does: search and filter programs, OAS rankings, community votes, side-by-side compare and integrations.";

// Nested openGraph and twitter objects replace the layout's whole, so the card
// type and the root image are named here; without them a share shows the home page.
export const metadata: Metadata = {
  title: "Features",
  description,
  openGraph: {
    title,
    description,
    url: "https://openaffiliate.dev/docs/features",
    siteName: "OpenAffiliate",
    type: "website",
    images: ["/opengraph-image"],
  },
  twitter: { card: "summary", title, description, images: ["/opengraph-image"] },
};

export default function FeaturesPage() {
  return (
    <div>
      <DocsHeader
        group="Getting Started"
        title="Features"
        description="Search, rankings, voting, compare, badges, and integration options."
      />

      <div className="space-y-10">
        <section>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                title: "Search & Filter",
                desc: `Full-text search across ${livePrograms.length.toLocaleString("en-US")} programs. Filter by category, commission type, min rate, verified status.`,
                href: "/programs",
              },
              {
                title: "Rankings",
                desc: "OAS, the OpenAffiliate Score, ranks verified programs by how clearly they publish their terms and whether those terms protect affiliates. Browse by category or network.",
                href: "/rankings",
              },
              {
                title: "Community Voting",
                desc: "Upvote programs you have success with. Votes stored in Supabase, displayed alongside scores.",
                href: "/rankings",
              },
              {
                title: "Compare",
                desc: "Side-by-side comparison of up to 4 programs. Compare commission, cookie, payout, approval, and more.",
                href: "/compare",
              },
              {
                title: "Program Detail",
                desc: "Full breakdown: commission card, program info, restrictions, AGENTS.md instructions, integration snippets.",
                href: "/programs/vercel",
              },
              {
                title: "Connect Tabs",
                desc: "Each program page has ready-to-copy code for CLI, AI SDK, and MCP Config integration.",
                href: "/programs/hubspot",
              },
              {
                title: "Badge Embed",
                desc: "SVG badges for your README. Copy the Markdown snippet from any program page.",
                href: "/programs/hubspot",
              },
              {
                title: "Submit",
                desc: "Web form to submit new programs without touching YAML files directly.",
                href: "/submit",
              },
            ].map((f) => (
              <Link
                key={f.title}
                href={f.href}
                prefetch={f.href === "/programs" ? false : undefined}
                className="rounded-2xl border border-border/50 bg-muted/20 p-6 hover:bg-muted/40 transition-colors group"
              >
                <h3 className="text-sm font-semibold group-hover:text-foreground">
                  {f.title}
                </h3>
                <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                  {f.desc}
                </p>
              </Link>
            ))}
          </div>
        </section>

        <section>
          <h2 id="integration-options" className="text-lg font-semibold mb-3">Integration options</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              {
                label: "CLI",
                desc: "npx openaffiliate",
                href: "/docs/cli",
              },
              {
                label: "REST API",
                desc: "Public, no auth",
                href: "/docs/api",
              },
              {
                label: "MCP Server",
                desc: "HTTP + stdio",
                href: "/docs/mcp",
              },
              {
                label: "SDK",
                desc: "TypeScript",
                href: "/docs/sdk",
              },
            ].map((i) => (
              <Link
                key={i.label}
                href={i.href}
                prefetch={i.href === "/programs" ? false : undefined}
                className="rounded-lg border border-border/50 bg-muted/20 p-3 text-center hover:bg-muted/40 transition-colors"
              >
                <p className="text-xs font-semibold">{i.label}</p>
                <p className="text-[10px] text-muted-foreground mt-0.5">
                  {i.desc}
                </p>
              </Link>
            ))}
          </div>
        </section>
      </div>

      <DocsPagination currentPath="/docs/features" />
    </div>
  );
}
