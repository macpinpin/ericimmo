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

export function filterMatchProperties(matches: Match[], query: string) {
  const search = normalize(query)
  if (!search) return matches
  const words = search.split(/\s+/)
  return matches.filter(({property:p}) => {
    if (!p) return false
    const text = normalize([p.title,p.ref,p.location,p.district,p.concelho,p.freguesia].join(' '))
    return words.every(word => text.includes(word))
  })
}

export function matchResults(matches: Match[], agentId: string | undefined, status: Match['status'] | 'all', buyers: BuyerScope, properties: BuyerScope) {
  const scoped = buyers !== 'all' || properties !== 'all'
  const fresh = matches.filter(m => m.status === 'new')
  const byBuyer = buyers === 'all' ? fresh : fresh.filter(m => (buyers === 'mine') === (m.buyer_agent_id === agentId))
  const byProperty = properties === 'all' ? fresh : fresh.filter(m => (properties === 'mine') === (m.seller_agent_id === agentId))
  const buyerMine = byProperty.filter(m => m.buyer_agent_id === agentId).length
  const propertyMine = byBuyer.filter(m => m.seller_agent_id === agentId).length
  const rows = scoped ? properties === 'all' ? byBuyer : byBuyer.filter(m => (properties === 'mine') === (m.seller_agent_id === agentId))
    : status === 'all' ? matches : matches.filter(m => m.status === status)
  return {rows, buyerMine, buyerPartners:byProperty.length-buyerMine, propertyMine, propertyPartners:byBuyer.length-propertyMine}
}
