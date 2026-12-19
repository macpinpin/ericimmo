export type PersonRow = {
  personne_id: string
  identity_name: string
  email: string | null
  agent: boolean
  vendeur: boolean
  acheteur: boolean
}

export const roles = ['agent', 'vendeur', 'acheteur'] as const
export type SortColumn = 'identity_name' | typeof roles[number]
export type SortOrder = { column: SortColumn; descending: boolean }

export function nextOrder(order: SortOrder, column: SortColumn): SortOrder {
  return { column, descending: order.column === column ? !order.descending : column !== 'identity_name' }
}

const french = new Intl.Collator('fr', { sensitivity: 'base', numeric: true })

export function sortedPeople(rows: PersonRow[], {column, descending}: SortOrder) {
  return [...rows].sort((a,b) => {
    const identity = french.compare(a.identity_name, b.identity_name)
      || french.compare(a.email ?? '', b.email ?? '')
      || a.personne_id.localeCompare(b.personne_id)
    const primary = column === 'identity_name' ? identity : Number(a[column]) - Number(b[column])
    return primary ? (descending ? -primary : primary) : identity
  })
}
