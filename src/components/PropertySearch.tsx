'use client'

import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { PROPERTY_TYPES, useCriteria, type CriteriaValues } from '@/lib/property-criteria'
import { EMPTY_FILTERS, filterProperties, filterCode, visibleFilters } from '@/lib/property-search'
import { getDistricts, getConcelhos, getFreguesias } from '@/lib/portugal'
import type { Lang } from '@/lib/translations'
import type { Property } from '@/lib/types'
import CriteriaFields from './CriteriaFields'

const FILTER_LABELS: Record<string, Record<string, string>> = {
  more: { fr: 'Filtres supplémentaires', pt: 'Mais filtros', en: 'More filters', de: 'Weitere Filter', nl: 'Meer filters', zh: '更多筛选条件' },
  district:  { fr: 'Province',       pt: 'Distrito',      en: 'District',       de: 'Bezirk',        nl: 'District',   zh: '地区' },
  concelho:  { fr: 'Commune',        pt: 'Concelho',      en: 'Municipality',   de: 'Gemeinde',      nl: 'Gemeente',   zh: '市镇' },
  freguesia: { fr: 'Village',        pt: 'Freguesia',     en: 'Parish',         de: 'Gemeindebezirk',nl: 'Parochie',   zh: '教区' },
  type:      { fr: 'Type de bien',   pt: 'Tipo de imóvel',en: 'Property type',  de: 'Immobilientyp', nl: 'Type woning',zh: '房产类型' },
  bedrooms:  { fr: 'Chambres', pt: 'Quartos', en: 'Bedrooms', de: 'Schlafzimmer', nl: 'Slaapkamers', zh: '卧室' },
  bathrooms: { fr: 'Salles de bains', pt: 'Casas de banho', en: 'Bathrooms', de: 'Badezimmer', nl: 'Badkamers', zh: '浴室' },
  minArea:   { fr: 'Surface min. (m²)', pt: 'Área mín. (m²)', en: 'Min. area (m²)', de: 'Mind. Fläche (m²)', nl: 'Min. opp. (m²)', zh: '最小面积 (m²)' },
  maxArea:   { fr: 'Surface max. (m²)', pt: 'Área máx. (m²)', en: 'Max. area (m²)', de: 'Max. Fläche (m²)', nl: 'Max. opp. (m²)', zh: '最大面积 (m²)' },
  minPrice:  { fr: 'Prix min. (€)',  pt: 'Preço mín. (€)',en: 'Min. price (€)', de: 'Min. Preis (€)', nl: 'Min. prijs (€)', zh: '最低价格 (€)' },
  maxPrice:  { fr: 'Prix max. (€)',  pt: 'Preço máx. (€)',en: 'Max. price (€)', de: 'Max. Preis (€)', nl: 'Max. prijs (€)', zh: '最高价格 (€)' },
  reset:     { fr: 'Réinitialiser', pt: 'Reiniciar',     en: 'Reset',          de: 'Zurücksetzen',  nl: 'Resetten',   zh: '重置' },
  allTypes:  { fr: 'Tous les types', pt: 'Todos os tipos',en: 'All types',      de: 'Alle Typen',    nl: 'Alle types', zh: '所有类型' },
  allBeds:   { fr: 'Peu importe',    pt: 'Qualquer',      en: 'Any',            de: 'Egal',          nl: 'Maakt niet uit', zh: '不限' },
  noResult:  { fr: 'Aucun bien ne correspond à vos critères.', pt: 'Nenhum imóvel corresponde.', en: 'No properties match.', de: 'Keine Treffer.', nl: 'Geen resultaten.', zh: '无匹配房产。' },
  property:  { fr: 'bien disponible', pt: 'imóvel disponível', en: 'property available', de: 'Immobilie verfügbar', nl: 'woning beschikbaar', zh: '套房产' },
  properties:{ fr: 'biens disponibles', pt: 'imóveis disponíveis', en: 'properties available', de: 'Immobilien verfügbar', nl: 'woningen beschikbaar', zh: '套房产' },
  villa:     { fr: 'Villa / Maison', pt: 'Moradia / Casa', en: 'Villa / House', de: 'Villa / Haus', nl: 'Villa / Huis', zh: '别墅 / 房子' },
  apartment: { fr: 'Appartement',   pt: 'Apartamento',   en: 'Apartment',      de: 'Wohnung',       nl: 'Appartement',zh: '公寓' },
  land:      { fr: 'Terrain',       pt: 'Terreno',       en: 'Land',           de: 'Grundstück',    nl: 'Grond',      zh: '土地' },
  commercial:{ fr: 'Commercial',    pt: 'Comercial',     en: 'Commercial',     de: 'Gewerbe',       nl: 'Commercieel',zh: '商业' },
  other:     { fr: 'Autre',         pt: 'Outro',         en: 'Other',          de: 'Andere',        nl: 'Andere',     zh: '其他' },
}

export function filterLabel(key: string, lang: Lang) {
  return FILTER_LABELS[key]?.[lang] || FILTER_LABELS[key]?.fr || key
}

export function usePropertySearch(properties: Property[]) {
  const definitions = useCriteria()
  const [visible, setVisible] = useState<Set<string> | null>(null)
  const [failed, setFailed] = useState(false)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [values, setValues] = useState<CriteriaValues>({})
  useEffect(() => {
    let request = 0
    async function refresh() {
      const current = ++request
      const { data, error } = await supabase.from('search_filters').select('code').eq('search_visible', true)
      if (current !== request) return
      if (error) { setFailed(true); return }
      const codes = new Set<string>(data.map(row => row.code))
      setFailed(false)
      setVisible(codes)
      setFilters(prev => visibleFilters(prev, codes))
      setValues(prev => Object.fromEntries(Object.entries(prev).filter(([code]) => codes.has(code))))
    }
    void refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      request++
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [])
  const criteria = useMemo(() => definitions.criteria.filter(c => visible?.has(c.code)), [definitions.criteria, visible])
  const catalogue = { ...definitions, criteria }
  const filtered = useMemo(() => filterProperties(properties, filters, values, catalogue.criteria),
    [properties, filters, values, catalogue.criteria])
  const hasFilters = Object.values(filters).some(Boolean) || Object.keys(values).length > 0

  function setFilter(key: keyof typeof filters, value: string) {
    setFilters(prev => {
      if (key === 'district') return { ...prev, district: value, concelho: '', freguesia: '' }
      if (key === 'concelho') return { ...prev, concelho: value, freguesia: '' }
      return { ...prev, [key]: value }
    })
    // Un critère masqué par un changement de type ne doit plus filtrer les résultats.
    if (key === 'type' && value) {
      setValues(prev => {
        const next = { ...prev }
        for (const { code, property_types } of catalogue.criteria) {
          if (property_types.length && !property_types.includes(value)) delete next[code]
        }
        return next
      })
    }
  }

  function resetFilters() {
    setFilters(EMPTY_FILTERS)
    setValues({})
  }

  return { filtered, filters, setFilter, values, setValues, hasFilters, resetFilters, catalogue, visible, failed }
}

type SearchProps = { search: ReturnType<typeof usePropertySearch>, lang: Lang, agentSite?: boolean }

export function PropertyFilters({ search, lang, agentSite = false }: SearchProps) {
  const { filters, setFilter, values, setValues, hasFilters, resetFilters, catalogue } = search
  const districts = useMemo(() => getDistricts(), [])
  const { visible, failed } = search
  const allDistricts = !visible?.has('district')
  const concelhos = useMemo(() => allDistricts
    ? [...new Set(districts.flatMap(getConcelhos))].sort()
    : getConcelhos(filters.district), [allDistricts, districts, filters.district])
  const freguesias = useMemo(() => allDistricts
    ? [...new Set(districts.flatMap(d => getFreguesias(d, filters.concelho)))].sort()
    : getFreguesias(filters.district, filters.concelho), [allDistricts, districts, filters.district, filters.concelho])
  if (!visible) return <p role="status" className="p-4 text-sm text-gray-500">
    {failed ? 'Filtres indisponibles. Rechargez la page.' : 'Chargement des filtres…'}
  </p>
  const inputStyle = agentSite
    ? 'w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-orange-400 transition-colors bg-white'
    : 'w-full bg-white border border-gray-200 px-3 py-2.5 text-sm text-gray-800 focus:outline-none focus:border-orange-400 transition-colors'
  const labelStyle = agentSite
    ? 'block text-xs font-medium text-gray-500 mb-1'
    : 'block text-[10px] tracking-widest text-gray-400 uppercase mb-1.5'
  const locationOptions = { district: districts, concelho: concelhos, freguesia: freguesias }
  const placeholders = { minArea: '100', maxArea: '500', minPrice: '100 000', maxPrice: '500 000' }

  return (
    <div className="bg-gray-50 border-b border-gray-100 px-6 py-6">
      <div className={agentSite ? 'max-w-5xl mx-auto' : 'max-w-7xl mx-auto'}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
          {visible.has('type') && <label className={agentSite ? 'order-last' : undefined}>
            <span className={labelStyle}>{filterLabel('type', lang)}</span>
            <select className={inputStyle} value={filters.type} onChange={e => setFilter('type', e.target.value)}>
              <option value="">{filterLabel('allTypes', lang)}</option>
              {PROPERTY_TYPES.map(type => <option key={type} value={type}>{filterLabel(type, lang)}</option>)}
            </select>
          </label>}
          {(['district', 'concelho', 'freguesia'] as const).filter(key => visible.has(key)).map(key => (
            <label key={key}>
              <span className={labelStyle}>{filterLabel(key, lang)}</span>
              <select className={inputStyle} value={filters[key]} onChange={e => setFilter(key, e.target.value)}>
                <option value="">—</option>
                {locationOptions[key].map(item => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-4 items-end">
          {visible.has('bedrooms') && <label className="flex-1 min-w-[100px]">
            <span className={labelStyle}>{filterLabel('bedrooms', lang)}</span>
            <select className={inputStyle} value={filters.bedrooms} onChange={e => setFilter('bedrooms', e.target.value)}>
              <option value="">{filterLabel('allBeds', lang)}</option>
              {[0,1,2,3].map(n => <option key={n} value={'T'+n}>T{n}</option>)}
              {[1,2,3,4,5].map(n => <option key={n} value={n}>{n}+</option>)}
            </select>
          </label>}
          {visible.has('bathrooms') && <label className="flex-1 min-w-[120px]">
            <span className={labelStyle}>{filterLabel('bathrooms', lang)}</span>
            <select className={inputStyle} value={filters.bathrooms} onChange={e => setFilter('bathrooms', e.target.value)}>
              <option value="">{filterLabel('allBeds', lang)}</option>
              {['1','2','3+'].map(n => <option key={n}>{n}</option>)}
            </select>
          </label>}
          {(['minArea', 'maxArea', 'minPrice', 'maxPrice'] as const).filter(key => visible.has(filterCode(key))).map(key => (
            <label className="flex-1 min-w-[120px]" key={key}>
              <span className={labelStyle}>{filterLabel(key, lang)}</span>
              <input className={inputStyle} type="number" min="0" step="any" value={filters[key]}
                onChange={e => setFilter(key, e.target.value)} placeholder={`Ex: ${placeholders[key]}`} />
            </label>
          ))}
          {hasFilters && (
            <button type="button" onClick={resetFilters} className={agentSite
              ? 'bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold px-4 py-2 rounded-xl transition-colors whitespace-nowrap'
              : 'border border-orange-400 text-orange-500 hover:bg-orange-500 hover:text-white text-[11px] tracking-widest uppercase px-5 py-2.5 transition-colors whitespace-nowrap'}>
              ✕ {filterLabel('reset', lang)}
            </button>
          )}
          {catalogue.error || catalogue.loading ? (
            <CriteriaFields mode="search" propertyType={filters.type} values={values} onChange={setValues} catalogue={catalogue} />
          ) : catalogue.criteria.some(c => c.on_search && (!filters.type || !c.property_types.length || c.property_types.includes(filters.type))) && (
            <details className="w-full border-t border-gray-200 pt-3">
              <summary className="cursor-pointer text-sm font-medium text-gray-800 open:mb-4">
                {filterLabel('more', lang)} ({Object.keys(values).length})
              </summary>
              <div className="pt-4">
                <CriteriaFields mode="search" inputStyle={inputStyle} labelStyle={labelStyle} propertyType={filters.type} values={values} onChange={setValues} catalogue={catalogue} />
              </div>
            </details>
          )}
        </div>
      </div>
    </div>
  )
}
