import Link from "next/link";
import { Check } from "lucide-react";
import { AffitorLink } from "@/components/affitor-link";
import { ProgramLogo } from "@/components/program-logo";
import { applyButton } from "@/lib/apply-cta";
import { listCommissionText, type BestList } from "@/lib/best-lists";
import { IN_HOUSE, NOT_ON_RECORD, networkName, termsConfirmed, type Program } from "@/lib/programs";

const th = "py-2.5 px-3 text-left oa-label font-medium";

/** A ranked list's table: on a list page, and under the reviews of a post that keeps its ranked list. */
export function RankedTable({ list, rows }: { list: BestList; rows: Program[] }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-sunk">
              <th className={`w-10 text-center ${th}`}>#</th>
              <th className={`min-w-[160px] ${th}`}>Program</th>
              <th className={`min-w-[110px] ${th}`}>Commission</th>
              <th className={`hidden sm:table-cell ${th}`}>Type</th>
              <th className={`min-w-[90px] ${th}`}>Duration</th>
              <th className={`hidden sm:table-cell ${th}`}>Cookie</th>
              <th className={`hidden md:table-cell ${th}`}>Network</th>
              <th className={th}>Sign up</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((program, i) => (
              <tr key={program.slug} className="border-t border-border hover:bg-sunk transition-colors">
                <td className="py-2.5 px-3 text-center font-mono text-xs text-muted-foreground">{i + 1}</td>
                <td className="py-2.5 px-3">
                  <Link href={`/programs/${program.slug}`} className="flex items-center gap-3 hover:underline">
                    <ProgramLogo slug={program.slug} name={program.name} size={28} className="shrink-0" />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 font-medium">
                        {program.name}
                        {program.verified && <Check className="size-3.5 shrink-0 text-good" role="img" aria-label="Verified" />}
                      </span>
                      {!program.verified && <span className="block text-xs text-muted-foreground">Not verified</span>}
                    </span>
                  </Link>
                </td>
                <td className="py-2.5 px-3">
                  {/* Only a verified figure reads as confirmed; an unverified one is the submitter's claim. */}
                  <span className={program.verified ? "font-mono text-meta font-medium" : "font-mono text-meta text-muted-foreground"}>
                    {listCommissionText(program, list)}
                  </span>
                </td>
                <td className="py-2.5 px-3 hidden sm:table-cell whitespace-nowrap text-meta text-muted-foreground">{program.commission.type}</td>
                <td className="py-2.5 px-3 text-meta text-muted-foreground">{program.commission.duration ?? "—"}</td>
                <td className="py-2.5 px-3 hidden sm:table-cell font-mono text-xs text-muted-foreground">
                  {termsConfirmed(program) && program.cookieDays != null ? `${program.cookieDays}d` : "—"}
                </td>
                <td className="py-2.5 px-3 hidden md:table-cell text-meta text-muted-foreground">
                  {networkName(program.network ?? NOT_ON_RECORD)}
                </td>
                <td className="py-2.5 px-3 text-meta">
                  {/* The program page's apply link with the list UTM, so both send readers to the same place. */}
                  <AffitorLink
                    href={applyButton(program, "list").href}
                    source="list"
                    slug={program.slug}
                    cta="sign_up"
                    applyNetwork={program.network ?? IN_HOUSE}
                    newTab
                    className="whitespace-nowrap underline decoration-line-strong underline-offset-4 hover:decoration-current"
                  >
                    Sign up
                  </AffitorLink>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
