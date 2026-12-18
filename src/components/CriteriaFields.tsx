'use client'

import { useId } from 'react'
import { useCriteria, type CriteriaValues, type Criterion } from '@/lib/property-criteria'

type Catalogue = ReturnType<typeof useCriteria>
type Value = CriteriaValues[string]
type Props = {
  mode: 'property' | 'buyer' | 'search'
  propertyType?: string | null
  values: CriteriaValues
  onChange: (values: CriteriaValues) => void
  catalogue?: Catalogue
}

const input = 'w-full min-w-0 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-orange-400'
const label = 'mb-1 block text-sm font-medium text-gray-700 break-words'

function Field({ criterion, value, range, update }: {
  criterion: Criterion
  value?: Value
  range: boolean
  update: (next?: Value) => void
}) {
  const { kind, options, unit } = criterion
  const radioGroup = useId()
  const title = unit ? `${criterion.label} (${unit})` : criterion.label

  if (kind === 'multiple') {
    const selected = Array.isArray(value) ? value : []
    return (
      <fieldset className="min-w-0">
        <legend className={label}>{title}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2 py-1">
          {options.map(option => (
            <label key={option} className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" className="accent-orange-500" checked={selected.includes(option)}
                onChange={event => {
                  const next = event.target.checked ? [...selected, option] : selected.filter(item => item !== option)
                  update(next.length ? next : undefined)
                }} />
              <span className="break-all">{option}</span>
            </label>
          ))}
        </div>
      </fieldset>
    )
  }

  if (range && kind === 'boolean') {
    return (
      <fieldset className="min-w-0">
        <legend className={label}>{title}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2 py-1">
          {([['Oui',true],['Non',false],['Pas important',undefined]] as const).map(([text, choice]) => (
            <label key={text} className="flex items-center gap-1.5 text-sm text-gray-700">
              <input type="radio" name={radioGroup} className="accent-orange-500" value={String(choice ?? '')}
                checked={(value ?? undefined) === choice} onChange={() => update(choice)} />
              {text}
            </label>
          ))}
        </div>
      </fieldset>
    )
  }

  if (kind === 'single' || kind === 'boolean') {
    return (
      <label className="min-w-0">
        <span className={label}>{title}</span>
        <select className={input} value={String(value ?? '')} onChange={event => {
          const selected = event.target.value
          update(selected === '' ? undefined : kind === 'boolean' ? selected === 'true' : selected)
        }}>
          <option value="">{range ? 'Peu importe' : 'Non renseigné'}</option>
          {kind === 'boolean'
            ? <><option value="true">Oui</option><option value="false">Non</option></>
            : options.map(option => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>
    )
  }

  if (kind === 'text') {
    return (
      <label className="min-w-0">
        <span className={label}>{title}</span>
        <input className={input} maxLength={500} value={typeof value === 'string' ? value : ''}
          onChange={event => update(event.target.value || undefined)} />
      </label>
    )
  }

  const numeric = {
    type: 'number',
    step: kind === 'decimal' ? 'any' : 1,
    min: kind === 'year' ? 1 : undefined,
    max: kind === 'year' ? 9999 : undefined,
  }
  if (!range) {
    return (
      <label className="min-w-0">
        <span className={label}>{title}</span>
        <input {...numeric} className={input} value={typeof value === 'number' ? value : ''}
          onChange={event => update(event.target.value === '' ? undefined : event.target.valueAsNumber)} />
      </label>
    )
  }

  const bounds = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const inverted = bounds.min !== undefined && bounds.max !== undefined && bounds.min > bounds.max
  return (
    <fieldset className="min-w-0">
      <legend className={label}>{title}</legend>
      <div className="grid grid-cols-2 gap-2">
        {(['min', 'max'] as const).map(bound => (
          <input key={bound} {...numeric} className={input} placeholder={bound === 'min' ? 'Min.' : 'Max.'}
            aria-label={`${title} ${bound}`} aria-invalid={inverted}
            min={bound === 'max' ? bounds.min ?? numeric.min : numeric.min}
            value={bounds[bound] ?? ''} onChange={event => {
              const next = { ...bounds }
              if (event.target.value === '') delete next[bound]
              else next[bound] = event.target.valueAsNumber
              update(next.min === undefined && next.max === undefined ? undefined : next)
            }} />
        ))}
      </div>
      {inverted && <p className="mt-1 text-xs text-red-600">Le minimum dépasse le maximum.</p>}
    </fieldset>
  )
}

function Fields({ catalogue, mode, propertyType, values, onChange }: Props & { catalogue: Catalogue }) {
  const { criteria, loading, error, reload } = catalogue
  if (error) return (
    <p role="alert" className="col-span-full text-sm text-red-600">
      Impossible de charger les critères. <button type="button" className="underline" onClick={reload}>Réessayer</button>
    </p>
  )
  if (loading) return <p role="status" className="col-span-full text-sm text-gray-500">Chargement des critères…</p>

  const groups = new Map<string, Criterion[]>()
  for (const criterion of criteria) {
    if (!criterion[`on_${mode}`]) continue
    if (propertyType && criterion.property_types.length && !criterion.property_types.includes(propertyType)) continue
    const category = criterion.category
    groups.set(category, [...(groups.get(category) ?? []), criterion])
  }
  if (!groups.size) return null

  return (
    <div className="col-span-full w-full space-y-4">
      {Array.from(groups, ([category, items]) => (
        <fieldset key={category} className="min-w-0">
          <legend className="mb-2 break-words text-xs font-bold uppercase tracking-widest text-gray-500">{category}</legend>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {items.map(criterion => (
              <Field key={criterion.code} criterion={criterion} value={values[criterion.code]} range={mode !== 'property'}
                update={value => {
                  const next = { ...values }
                  if (value === undefined) delete next[criterion.code]
                  else next[criterion.code] = value
                  onChange(next)
                }} />
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  )
}

function ConnectedFields(props: Props) {
  const catalogue = useCriteria()
  return <Fields {...props} catalogue={catalogue} />
}

export default function CriteriaFields(props: Props) {
  return props.catalogue ? <Fields {...props} catalogue={props.catalogue} /> : <ConnectedFields {...props} />
}
