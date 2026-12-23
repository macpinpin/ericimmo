import type { Property } from './types'
import { matchesCriteria, propertyArea, type CriteriaValues, type Criterion } from './criteria-core'

export const EMPTY_FILTERS = {
  district: '', concelho: '', freguesia: '', type: '', bedrooms: '',
  bathrooms: '', minArea: '', maxArea: '', minPrice: '', maxPrice: '',
}

export function visibleFilters(filters: typeof EMPTY_FILTERS, visible: Set<string>) {
  const result = { ...filters }
  for (const key of Object.keys(result) as (keyof typeof result)[]) {
    const code = filterCode(key)
    if (!visible.has(code)) result[key] = ''
  }
  return result
}

export function filterCode(key: keyof typeof EMPTY_FILTERS) {
  if (key === 'minPrice' || key === 'maxPrice') return 'budget'
  if (key === 'minArea' || key === 'maxArea') return 'area'
  return key
}

export function filterProperties(
  properties: Property[],
  filters: typeof EMPTY_FILTERS,
  values: CriteriaValues,
  definitions: Criterion[],
) {
  return properties.filter(property => {
    if (property.is_offmarket) return false
    if (filters.district && property.district !== filters.district) return false
    if (filters.concelho && property.concelho !== filters.concelho) return false
    if (filters.freguesia && property.freguesia !== filters.freguesia) return false
    if (filters.type && !filters.type.split(',').includes(property.type)) return false
    if (filters.bedrooms.startsWith('T')) {
      if (property.bedrooms !== Number(filters.bedrooms.slice(1))) return false
    } else if (filters.bedrooms && (property.bedrooms ?? 0) < Number(filters.bedrooms)) return false
    if (filters.bathrooms === '3+' ? (property.bathrooms ?? 0) < 3
      : filters.bathrooms && property.bathrooms !== Number(filters.bathrooms)) return false
    // En recherche publique, une surface inconnue est historiquement comparée à zéro.
    const area = propertyArea(property) ?? 0
    if (filters.minArea && area < Number(filters.minArea)) return false
    if (filters.maxArea && area > Number(filters.maxArea)) return false
    if (filters.minPrice && property.price < Number(filters.minPrice)) return false
    if (filters.maxPrice && property.price > Number(filters.maxPrice)) return false
    return matchesCriteria(property, values, definitions, 'search')
  })
}
