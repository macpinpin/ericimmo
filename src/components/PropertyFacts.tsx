import type { Property } from '@/lib/types'
import { t, type Lang } from '@/lib/translations'
import { formatCriterionValue, type Criterion } from '@/lib/criteria-core'

export const TYPE_LABELS: Record<string, Record<string, string>> = {
  villa:      { fr:'Villa', pt:'Moradia', en:'Villa', es:'Villa', de:'Villa', zh:'别墅', it:'Villa', nl:'Villa', ru:'Вилла', ar:'فيلا' },
  apartment:  { fr:'Appartement', pt:'Apartamento', en:'Apartment', es:'Apartamento', de:'Wohnung', zh:'公寓', it:'Appartamento', nl:'Appartement', ru:'Квартира', ar:'شقة' },
  land:       { fr:'Terrain', pt:'Terreno', en:'Land', es:'Terreno', de:'Grundstück', zh:'土地', it:'Terreno', nl:'Grond', ru:'Участок', ar:'أرض' },
  commercial: { fr:'Commercial', pt:'Comercial', en:'Commercial', es:'Comercial', de:'Gewerbe', zh:'商业', it:'Commerciale', nl:'Commercieel', ru:'Коммерция', ar:'تجاري' },
  other:      { fr:'Autre', pt:'Outro', en:'Other', es:'Otro', de:'Sonstiges', zh:'其他', it:'Altro', nl:'Anders', ru:'Другое', ar:'أخرى' },
}

type Props = { p: Property, lang: Lang, criteria: Criterion[] }

export function PropertyFacts({ p, lang, criteria }: Props) {
  const builtIn = [
    [t('areaBrutaPrivativa', lang), p.area_bruta_privativa, 'm²'],
    [t('areaBrutaDependente', lang), p.area_bruta_dependente, 'm²'],
    [t('areaUtile', lang), p.area_utile, 'm²'],
    [t('land', lang), p.plot],
    [t('rooms', lang), p.bedrooms],
    [t('baths', lang), p.bathrooms],
    ['Année de construction', p.ano_construcao?.toString()],
  ] as const
  const facts = builtIn.flatMap(([label, value, unit]) => {
    if (value == null) return []
    const formatted = typeof value === 'number' ? value.toLocaleString(lang, { maximumFractionDigits: 20 }) : value
    return [{ label, value: unit ? `${formatted} ${unit}` : formatted }]
  })
  for (const def of criteria) {
    if (!def.on_search || (def.property_types.length && !def.property_types.includes(p.type))) continue
    const raw = p.criteria?.[def.code]
    if (raw == null) continue
    const value = formatCriterionValue(raw)
    facts.push({ label: def.label, value: def.unit ? `${value} ${def.unit}` : value })
  }

  if (!facts.length) return null
  return (
    <dl className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 border-t border-l border-gray-100 mb-6">
      {facts.map(({ label, value }, i) => (
        <div key={i} className="flex flex-col-reverse justify-center text-center px-2 py-4 border-r border-b border-gray-100 break-words min-w-0">
          <dt className="text-[11px] tracking-wide text-gray-500 mt-0.5">{label}</dt>
          <dd className="font-semibold text-gray-900">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
