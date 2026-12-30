/**
 * client-registry.json holds one array per field instead of one object per
 * program: the field names ship once and like values sit together, which
 * takes about a fifth off the compressed download. A nested field is named
 * with a dot ("commission.rate"), one level deep.
 *
 * null in a column means the program has no such field, except in NULLABLE,
 * where null is the value.
 */
export type Columns = Record<string, unknown[]>

const NULLABLE = new Set(["network", "commission.value", "commission.currency"])
const NESTED = "commission"

export function toColumns(rows: object[]): Columns {
  const flat = rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).flatMap(([key, value]) =>
        key === NESTED ? Object.entries(value as object).map(([k, v]) => [`${NESTED}.${k}`, v]) : [[key, value]]
      )
    )
  )
  const names = [...new Set(flat.flatMap(Object.keys))]
  return Object.fromEntries(names.map((name) => [name, flat.map((row) => row[name] ?? null)]))
}

export function fromColumns(columns: Columns | undefined): Record<string, unknown>[] {
  if (!columns) throw new Error("client-registry.json has the old layout: run `npm run registry:build`")
  const rows: Record<string, unknown>[] = columns.slug.map(() => ({}))
  for (const [name, values] of Object.entries(columns)) {
    const [key, inner] = name.split(".")
    rows.forEach((row, i) => {
      const value = values[i]
      if (value === null && !NULLABLE.has(name)) return
      if (inner) ((row[key] ??= {}) as Record<string, unknown>)[inner] = value
      else row[key] = value
    })
  }
  return rows
}
