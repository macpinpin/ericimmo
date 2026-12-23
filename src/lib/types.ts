import type { CriteriaValues, PROPERTY_TYPES } from './criteria-core'

export type AgentPublic = {
  id: string
  name: string
  phone: string | null
  email: string
  contact_email: string | null
  whatsapp: string | null
}

export type Match = {
  id: string
  buyer_id: string
  property_id: string
  buyer_agent_id: string
  seller_agent_id: string
  priority_ratio?: number
  criteria_satisfied?: number | null
  criteria_total?: number | null
  score: number
  status: 'new' | 'seen' | 'dismissed'
  notified_at: string | null
  created_at: string
  buyer?: Buyer
  property?: Property
  buyer_agent?: AgentPublic
  seller_agent?: AgentPublic
}

export type Buyer = {
  personne_id: string
  personne_kind: 'physique' | 'morale'
  agent_identity: boolean
  shared_identity: boolean
  priorities?: Record<string,number> | null
  criteria?: CriteriaValues
  id: string
  agent_id: string
  name: string
  first_name: string | null
  last_name: string | null
  company: string | null
  email: string | null
  phone: string | null
  nationality: string | null
  birthday: string | null
  source: string | null
  property_types?: string[]
  property_type: string | null
  budget_min: number | null
  budget_max: number | null
  bedrooms_min: number | null
  district: string | null
  concelho: string | null
  freguesia: string | null
  area_min: number | null
  area_max: number | null
  status: 'hot' | 'warm' | 'cold'
  notes: string | null
  first_contact: string | null
  last_contact: string | null
  contact_synced_at: string | null
  created_at: string
}

export type Agent = {
  personne_id: string
  owner_id: null
  agency_id: string | null
  agency: string | null
  id: string
  email: string
  contact_email: string | null
  name: string
  slug: string | null
  phone: string | null
  whatsapp: string | null
  photo_url: string | null
  network: string | null
  powered_by: string | null
  bio: string | null
  bio_translations: Record<string, string> | null
  created_at: string
}

export type Property = {
  priorities?: Record<string,number> | null
  criteria?: CriteriaValues
  ano_construcao?: number | null
  id: string
  agent_id: string
  title: string
  description: string | null
  price: number
  type: (typeof PROPERTY_TYPES)[number]
  status: 'active' | 'sold' | 'draft'
  location: string
  district: string | null
  concelho: string | null
  freguesia: string | null
  area_bruta_privativa: number | null
  area_bruta_dependente: number | null
  area_utile: number | null
  plot: number | null
  bedrooms: number | null
  bathrooms: number | null
  images: string[]
  matterport_url: string | null
  video_url: string | null
  ref: string | null
  is_offmarket: boolean
  translations: {
    title?: Record<string, string>
    description?: Record<string, string>
  } | null
  created_at: string
}

export type Colleague = {
  personne_id: string
  id: string
  owner_id: string
  agency_id: string | null
  first_name: string
  last_name: string
  title: string | null
  agency: string | null
  phone: string | null
  email: string | null
  district: string | null
  concelho: string | null
  specialty: string | null
  property_id: string | null
  notes: string | null
  contact_synced_at: string | null
  created_at: string
}
