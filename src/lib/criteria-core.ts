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
  builtin?: boolean
  created_by: string | null
}
type Range = { min?: number; max?: number }
export type CriteriaValues = Record<string, string | string[] | number | boolean | Range>

// An untouched checkbox on a property also represents an explicit negative.
export function propertyCriteriaForSave(values: CriteriaValues, definitions: Criterion[], type: string) {
  const result = { ...values }
  for (const def of definitions) {
    if (!def.on_property || def.kind !== 'boolean') continue
    if (def.property_types.length && !def.property_types.includes(type)) continue
    result[def.code] = values[def.code] === true
  }
  return result
}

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
    const actual = def.builtin ? property[def.code as keyof Property] : property.criteria?.[def.code]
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

export const DEFAULT_WEIGHTS = {
  type: 20, budget: 30, district: 10, concelho: 10, freguesia: 5, bedrooms: 15, area: 10,
}
export type MatchWeights = typeof DEFAULT_WEIGHTS & Record<string, number>
export type WeightCode = keyof typeof DEFAULT_WEIGHTS
export const WEIGHT_CODES = Object.keys(DEFAULT_WEIGHTS) as WeightCode[]

export function readWeights(rows: {code: string; match_weight: number | null}[]): MatchWeights {
  const values = Object.create(null) as MatchWeights
  for (const {code, match_weight: value} of rows) {
    if (value == null || !Number.isInteger(value) || value < 0 || value > 100) throw new Error('Barème incomplet')
    values[code] = value
  }
  if (WEIGHT_CODES.some(code => values[code] == null) || values.budget % 2 ||
    Object.values(values).reduce((a,b) => a+b, 0) !== 100) throw new Error('Barème invalide')
  return values
}

export function computeScore(buyer: Buyer, property: Property, definitions: Criterion[] = [], w: MatchWeights = DEFAULT_WEIGHTS): number {
  if (buyer.property_type && buyer.property_type !== property.type) return 0
  if (!matchesCriteria(property, buyer.criteria ?? {}, definitions, 'match', buyer.property_type)) return 0
  let score = w.type
  let available = WEIGHT_CODES.reduce((sum,key)=>sum+w[key],0)
  for (const def of definitions) {
    if (!def.on_match || !w[def.code]) continue
    if (buyer.property_type && def.property_types.length && !def.property_types.includes(buyer.property_type)) continue
    const wanted = buyer.criteria?.[def.code]
    if (wanted == null || wanted === '' || (Array.isArray(wanted) && !wanted.length)) continue
    if (typeof wanted === 'object' && !Array.isArray(wanted) && wanted.min == null && wanted.max == null) continue
    score += w[def.code]
    available += w[def.code]
  }
  // Preserve the existing budget tolerance for historical searches.
  if ((buyer.budget_min == null || property.price >= buyer.budget_min)
    && (buyer.budget_max == null || property.price <= buyer.budget_max)) score += w.budget
  else if (buyer.budget_max && property.price <= buyer.budget_max * 1.15) score += w.budget / 2
  else return 0

  if (!buyer.district) score += w.district + w.concelho + w.freguesia
  else if (buyer.district === property.district) {
    score += w.district
    if (!buyer.concelho) score += w.concelho + w.freguesia
    else if (buyer.concelho === property.concelho) {
      score += w.concelho
      if (!buyer.freguesia || buyer.freguesia === property.freguesia) score += w.freguesia
    }
  }
  if (!buyer.bedrooms_min || (property.bedrooms ?? 0) >= buyer.bedrooms_min) score += w.bedrooms
  const area = propertyArea(property)
  if ((!buyer.area_min && !buyer.area_max) || (area != null && (buyer.area_min == null || area >= buyer.area_min)
    && (buyer.area_max == null || area <= buyer.area_max))) score += w.area
  return available ? Math.round(score * 100 / available) : 0
}
