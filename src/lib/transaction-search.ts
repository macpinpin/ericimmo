function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/œ/g, 'oe').replace(/’/g, "'")
}

export function buyerSearchKey(buyer: {
  id: string; first_name?: string | null; last_name?: string | null; name?: string | null; email?: string | null
}) {
  return normalize([buyer.last_name, buyer.first_name, buyer.name, buyer.email, 'réf.', buyer.id].join(' '))
}

export function agentSearchKey(agent: {
  first_name?: string | null; last_name?: string | null; name?: string | null
  email?: string | null; contact_email?: string | null; agency?: string | null
}) {
  return normalize([agent.name, agent.first_name, agent.last_name, agent.email, agent.contact_email, agent.agency].join(' '))
}

export function filterOptions<T extends { searchKey: string }>(options: T[], query: string) {
  const terms = normalize(query).trim().split(/\s+/)
  return options.filter(option => terms.every(term => option.searchKey.includes(term)))
}
