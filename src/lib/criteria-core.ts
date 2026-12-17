import type { Buyer, Property } from './types'

export const PROPERTY_TYPES = ['villa', 'apartment', 'land', 'commercial', 'other'] as const
export const PROPERTY_TYPE_LABELS: Record<string, string> = {
  villa: 'Villa / Maison', apartment: 'Appartement', land: 'Terrain', commercial: 'Commercial', other: 'Autre',
}

export type Criterion = {
  code: string
  label: string
  category: string
  kind: 'boolean' | 'integer' | 'decimal' | 'year' | 'single' | 'multiple' | 'text'
  unit: string | null
  property_types: string[]
  on_property: boolean
  on_search: boolean
  on_buyer: boolean
  on_match: boolean
  options: string[]
  created_by: string | null
}
type Range = { min?: number; max?: number }
export type CriteriaValues = Record<string, string | string[] | number | boolean | Range>

export function propertyArea(property: Pick<Property, 'area_bruta_privativa' | 'area_utile'>) {
  return property.area_bruta_privativa || property.area_utile || null
}

export function formatCriterionValue(value: CriteriaValues[string]): string {
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non'
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'object') return [value.min != null ? '≥ ' + value.min : '', value.max != null ? '≤ ' + value.max : ''].filter(Boolean).join(' · ')
  return String(value)
}

// Same comparisons for public filters and explicitly supplied buyer preferences.
// Missing property data never satisfies a request, including an explicit "no".
export function matchesCriteria(property: Property, values: CriteriaValues, definitions: Criterion[], mode: 'search' | 'match', requestedType?: string | null) {
  return definitions.every(def => {
    if (mode === 'search' ? !def.on_search : !def.on_match) return true
    if (requestedType && def.property_types.length && !def.property_types.includes(requestedType)) return true
    const requested = values[def.code]
    if (requested == null || requested === '' || (Array.isArray(requested) && !requested.length)) return true
    if (def.property_types.length && !def.property_types.includes(property.type)) return false
    const actual = property.criteria?.[def.code]
    if (Array.isArray(requested)) return Array.isArray(actual) && requested.every(item => actual.includes(item))
    if (typeof requested === 'object') {
      if (requested.min == null && requested.max == null) return true
      return typeof actual === 'number' && (requested.min == null || actual >= requested.min)
        && (requested.max == null || actual <= requested.max)
    }
    if (def.kind === 'text') return typeof actual === 'string' && actual.toLowerCase().includes(String(requested).trim().toLowerCase())
    return actual === requested
  })
}

export function computeScore(buyer: Buyer, property: Property, definitions: Criterion[] = []): number {
  if (buyer.property_type && buyer.property_type !== property.type) return 0
  if (!matchesCriteria(property, buyer.criteria ?? {}, definitions, 'match', buyer.property_type)) return 0
  let score = 20
  // Preserve the existing budget tolerance and weights for historical searches.
  if ((buyer.budget_min == null || property.price >= buyer.budget_min)
    && (buyer.budget_max == null || property.price <= buyer.budget_max)) score += 30
  else if (buyer.budget_max && property.price <= buyer.budget_max * 1.15) score += 15
  else return 0

  if (!buyer.district) score += 25
  else if (buyer.district === property.district) {
    score += 10
    if (!buyer.concelho) score += 15
    else if (buyer.concelho === property.concelho) {
      score += 10
      if (!buyer.freguesia || buyer.freguesia === property.freguesia) score += 5
    }
  }
  if (!buyer.bedrooms_min || (property.bedrooms ?? 0) >= buyer.bedrooms_min) score += 15
  const area = propertyArea(property)
  if ((!buyer.area_min && !buyer.area_max) || (area != null && (buyer.area_min == null || area >= buyer.area_min)
    && (buyer.area_max == null || area <= buyer.area_max))) score += 10
  return score
}
