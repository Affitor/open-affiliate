import Link from "next/link";
import { ProgramLogo } from "@/components/program-logo";
import { NETWORK_GROUPS, networkRows } from "@/lib/network-compare";
import { NETWORK_META, networkToSlug } from "@/lib/programs";

const th = "py-2.5 px-3 text-left oa-label font-medium";

/** /networks: the networks side by side, in two groups. */
export function NetworkCompareTable() {
  const rows = networkRows();
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <table data-network-compare aria-labelledby="networks-compare-h" className="w-full text-sm">
        <thead>
          <tr className="border-b border-border bg-sunk">
            <th scope="col" className={th}>Network</th>
            <th scope="col" className={th}>Programs listed</th>
            <th scope="col" className={`hidden md:table-cell ${th}`}>Most listed in</th>
            <th scope="col" className={th}>Pay recurring commission</th>
          </tr>
        </thead>
        {NETWORK_GROUPS.map(({ kind, heading }) => (
          <tbody key={kind}>
            <tr className="border-t border-border bg-sunk">
              <th scope="rowgroup" colSpan={4} className="px-3 py-2 text-left text-meta font-semibold">{heading}</th>
            </tr>
            {rows.filter((row) => row.kind === kind).map((row) => (
              <tr key={row.network} className="border-t border-border align-top">
                <th scope="row" className="px-3 py-2.5 text-left font-medium">
                  <Link href={`/networks/${networkToSlug(row.network)}`} className="flex items-center gap-2 underline-offset-4 hover:underline">
                    <ProgramLogo slug={row.network} name={row.name} src={NETWORK_META[row.network]?.logo ?? null} size={24} className="shrink-0" />
                    {row.name}
                  </Link>
                  {row.categories.length > 0 && (
                    <span className="mt-1 block text-xs font-normal text-muted-foreground md:hidden">Most listed in {row.categories.join(", ")}</span>
                  )}
                </th>
                <td className="px-3 py-2.5 tabular-nums">{row.programs}</td>
                <td className="hidden px-3 py-2.5 text-foreground/80 md:table-cell">{row.categories.join(", ") || "—"}</td>
                <td className="px-3 py-2.5 tabular-nums text-foreground/80">{row.recurring ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
