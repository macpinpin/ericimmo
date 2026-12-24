import type { Buyer, Match } from './types'

export type BuyerScope = 'all' | 'mine' | 'partners'

function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()
}

export function filterMatchBuyers(matches: Match[], ownBuyers: Map<string, Buyer>, agentId: string | undefined, query: string) {
  const search = normalize(query)
  if (!search) return matches
  const words = search.split(/\s+/)
  return matches.filter(match => {
    // Never use an embedded buyer record for another agent's match.
    if (match.buyer_agent_id !== agentId) {
      const agent = normalize(match.buyer_agent?.name ?? '')
      return words.every(word => agent.includes(word))
    }
    const buyer = ownBuyers.get(match.buyer_id)
    if (!buyer || buyer.agent_id !== agentId) return false
    const text = normalize([buyer.name, buyer.first_name, buyer.last_name, buyer.company,
      buyer.email, buyer.phone, buyer.phone?.replace(/\D/g,'')].join(' '))
    return words.every(word => text.includes(word))
  })
}
