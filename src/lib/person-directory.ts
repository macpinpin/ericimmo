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

type Contact = Pick<PersonRow, 'identity_name' | 'email'>
export type Relations = {
  parent_name?: string | null
  agency_name?: string | null
  agent_id: string
  agent: Contact
  collegues: Contact[] | null
  acheteurs: Contact[] | null
  vendeurs: Contact[] | null
}
export const fields = ['parent', 'agency', 'agent', 'collegues', 'acheteurs', 'vendeurs'] as const
export type Field = typeof fields[number]

function normalize(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

function contactText(contact: Contact) {
  return contact.identity_name + ' ' + (contact.email ?? '')
}

export function matchesContacts(contacts: Contact[], query: string) {
  if (!query.trim()) return true
  const text = normalize(contacts.map(contactText).join(' '))
  return normalize(query.trim()).split(/\s+/).every(word => text.includes(word))
}

function compareContacts(a: Contact, b: Contact) {
  return french.compare(a.identity_name, b.identity_name) || french.compare(a.email ?? '', b.email ?? '')
}

function compareFirst(left: Contact[], right: Contact[], descending = false) {
  if (!left.length || !right.length) return Number(!left.length) - Number(!right.length)
  return compareContacts(left[0], right[0]) * (descending ? -1 : 1)
}

export function relationRows(data: Relations[], query: string, column: Field, descending: boolean) {
  return data.map(entry => ({
    key: entry.agent_id,
    parent: entry.parent_name ? [{identity_name: entry.parent_name, email: null}] : [],
    agency: entry.agency_name ? [{identity_name: entry.agency_name, email: null}] : [],
    agent: [entry.agent],
    collegues: [...(entry.collegues ?? [])].sort(compareContacts),
    acheteurs: [...(entry.acheteurs ?? [])].sort(compareContacts),
    vendeurs: [...(entry.vendeurs ?? [])].sort(compareContacts)
  })).filter(row => matchesContacts(fields.flatMap(field => row[field]), query))
    .sort((a,b) => {
      return compareFirst(a[column], b[column], descending)
        || (column === 'parent' ? compareFirst(a.agency, b.agency) : 0)
        || compareContacts(a.agent[0], b.agent[0])
        || a.key.localeCompare(b.key)
    })
}
