import { IN_HOUSE, NETWORK_KIND_LABEL, NOT_COMPARED, networkKind, networkName, networksByProgramCount, type NetworkKind, type Program } from "./programs"

/** The comparison on /networks. Every figure is counted from the programs listed here, not from what a network says it carries. */
export interface NetworkRow {
  network: string
  name: string
  kind: NetworkKind
  programs: number
  verified: number
  /** The categories that hold the most of its programs, at most MAX_CATEGORIES. */
  categories: string[]
  /** "95 of 127 verified", or null when too few are verified to say. */
  recurring: string | null
}

const MAX_CATEGORIES = 3
/** Below this many verified programs, a share says nothing about the network. */
const MIN_VERIFIED = 5

/** The leading categories with two programs or more. Categories that tie come in together or not at all, so none is left out by its name. */
function leadingCategories(programs: Program[]): string[] {
  const counts = new Map<string, number>()
  for (const p of programs) counts.set(p.category, (counts.get(p.category) ?? 0) + 1)
  const leading: string[] = []
  for (const n of [...new Set(counts.values())].filter((n) => n > 1).sort((a, b) => b - a)) {
    const tied = [...counts].filter(([, count]) => count === n).map(([category]) => category).sort()
    if (leading.length + tied.length > MAX_CATEGORIES) break
    leading.push(...tied)
  }
  return leading
}

export function networkRows(): NetworkRow[] {
  return networksByProgramCount()
    .filter(({ network }) => network !== IN_HOUSE && !NOT_COMPARED.includes(network))
    .map(({ network, programs }) => {
      const verified = programs.filter((p) => p.verified)
      const recurring = verified.filter((p) => p.commission.type === "recurring").length
      return {
        network,
        name: networkName(network),
        kind: networkKind(network),
        programs: programs.length,
        verified: verified.length,
        categories: leadingCategories(programs),
        recurring: verified.length < MIN_VERIFIED ? null : `${recurring} of ${verified.length} verified`,
      }
    })
}

/** Networks first, then software, each with the most programs first. */
export const NETWORK_GROUPS: { kind: NetworkKind; heading: string }[] = [
  { kind: "marketplace", heading: "Affiliate networks" },
  { kind: "software", heading: `Affiliate ${NETWORK_KIND_LABEL.software.toLowerCase()}` },
]
