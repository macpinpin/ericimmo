function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/œ/g, 'oe').replace(/’/g, "'")
}

export function buyerSearchKey(buyer: {
  id: string; first_name?: string | null; last_name?: string | null; name?: string | null; email?: string | null
}) {
  return normalize([buyer.last_name, buyer.first_name, buyer.name, buyer.email, 'réf.', buyer.id].join(' '))
}

export function filterBuyers<T extends { searchKey: string }>(buyers: T[], query: string) {
  const terms = normalize(query).trim().split(/\s+/)
  return buyers.filter(buyer => terms.every(term => buyer.searchKey.includes(term)))
}
