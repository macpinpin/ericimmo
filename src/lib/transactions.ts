import { agentSearchKey } from './transaction-search'
import { supabase } from './supabase'

export type TransactionAgentOption = {
  searchKey: string
  id: string
  name: string
  owner_id: string | null
  phone: string | null
  email: string | null
  contact_email: string | null
  agency: string | null
  agency_id: string | null
}

export const ROLE_LABELS = {
  seller_agent: 'Agent vendeur',
  buyer_agent: 'Agent acheteur',
  consultant: 'Consultant',
  angariador: 'Angariador',
  other: 'Autre intervenant',
}
export type TransactionRole = keyof typeof ROLE_LABELS
export type SaleStatus = 'draft' | 'completed' | 'cancelled'
export type TransactionParticipant = {
  agent_id: string
  role: TransactionRole
  agent_name: string
  agency_id: string | null
  agency_name: string | null
  commission_percentage: number
  commission_amount: number
  position: number
}
export type Sale = {
  id: string
  mandate_id: string
  buyer_id: string | null
  sale_price: number | null
  sale_date: string | null
  commission_total: number
  status: SaleStatus
  updated_at: string
  transactions_agents: TransactionParticipant[]
}
export type SaleBuyer = { id: string; label: string; agent_id: string }

export async function loadTransactionAgents(): Promise<TransactionAgentOption[]> {
  const { data, error } = await supabase.from('agent_forms')
    .select('id, name, first_name, last_name, owner_id, phone, email, contact_email, agency, agency_id')
  if (error) throw new Error('Impossible de charger les agents du dossier.')
  return (data ?? []).map(a => ({
    ...a, searchKey: agentSearchKey(a), name: a.name?.trim() || [a.first_name, a.last_name].filter(Boolean).join(' ') || a.contact_email || a.email || 'Sans nom',
  })).sort((a, b) => a.name.localeCompare(b.name, 'fr'))
}

export async function loadSales(mandateId?: string): Promise<Sale[]> {
  const query = supabase.from('transactions').select('*,transactions_agents(*)')
    .order('updated_at', { ascending: false })
  if (mandateId) query.eq('mandate_id', mandateId)
  const { data, error } = await query
  if (error) throw new Error('Impossible de charger les transactions.')
  const sales = (data || []) as Sale[]
  for (const sale of sales) sale.transactions_agents.sort((a, b) => a.position - b.position)
  return sales
}

export async function loadSaleBuyers(propertyId: string | null, agentId: string, agents: TransactionAgentOption[]): Promise<SaleBuyer[]> {
  const { data, error } = await supabase.from('buyer_forms').select('id,name,agent_id')
    .eq('agent_id', agentId).order('name')
  if (error) throw new Error('Impossible de charger les acheteurs.')
  const choices: SaleBuyer[] = (data ?? []).map(b => ({ id: b.id, label: b.name, agent_id: b.agent_id }))
  if (!propertyId) return choices
  const { data: matches, error: matchError } = await supabase.from('matches').select('buyer_id,buyer_agent_id,score')
    .eq('property_id', propertyId).eq('seller_agent_id', agentId).eq('dev_active', true)
    .neq('buyer_agent_id', agentId).order('score', { ascending: false })
  if (matchError) throw new Error('Impossible de charger les rapprochements du bien.')
  for (const match of matches ?? []) {
    const agent = agents.find(a => a.id === match.buyer_agent_id)
    choices.push({
      id: match.buyer_id, agent_id: match.buyer_agent_id,
      label: `Acheteur suivi par ${agent?.name || 'un confrère'} · ${match.score} % · réf. ${match.buyer_id.slice(0, 8)}`,
    })
  }
  return choices
}

// Round cumulative shares to cents. A full allocation always adds up to the total.
export function commissionAmounts(total: number, percentages: number[]): number[] {
  const cents = BigInt(Math.round(total * 100))
  let units = BigInt(0)
  let previous = BigInt(0)
  return percentages.map(p => {
    units += BigInt(Math.round(p * 100))
    const cumulative = (cents * units + BigInt(5000)) / BigInt(10000)
    const amount = Number(cumulative - previous) / 100
    previous = cumulative
    return amount
  })
}

type SalePayload = Omit<Sale, 'id' | 'updated_at' | 'transactions_agents'> & { id: string | null; updated_at: string | null }

export async function saveSale(
  { id, ...values }: SalePayload,
  participants: Pick<TransactionParticipant, 'agent_id' | 'role' | 'commission_percentage'>[],
): Promise<string> {
  const { data, error } = await supabase.rpc('save_transaction', {
    p_id: id, p_values: values, p_participants: participants,
  })
  if (error) {
    if (error.code === '23505') throw new Error('Une vente a déjà été finalisée pour ce mandat ou un rôle est en double.')
    if (error.code === 'P0001') throw new Error(error.message)
    throw new Error('Enregistrement impossible. Vérifiez le dossier et les intervenants.')
  }
  return data
}
