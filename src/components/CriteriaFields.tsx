'use client'

import { PriorityRow, type usePriorities } from './PriorityRow'
import { useCriteria, type CriteriaValues, type Criterion } from '@/lib/property-criteria'

type Catalogue = ReturnType<typeof useCriteria>
type Value = CriteriaValues[string]
type Props = {
  mode: 'property' | 'buyer' | 'search'
  propertyType?: string | null
  values: CriteriaValues
  onChange: (values: CriteriaValues) => void
  inputStyle?: string
  labelStyle?: string
  priorities?: ReturnType<typeof usePriorities>
  catalogue?: Catalogue
}

const defaultInput = 'w-full min-w-0 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-orange-400'
const defaultLabel = 'mb-1 block text-sm font-medium text-gray-700 break-words'

function Field({ criterion, value, range, update, inputStyle: input = defaultInput, labelStyle: label = defaultLabel }: Pick<Props, 'inputStyle' | 'labelStyle'> & {
  criterion: Criterion
  value?: Value
  range: boolean
  update: (next?: Value) => void
}) {
  const { kind, options, unit } = criterion
  const title = unit ? `${criterion.label} (${unit})` : criterion.label

  if (kind === 'multiple') {
    const selected = Array.isArray(value) ? value : []
    if (range) {
      return (
        <div className="min-w-0">
          <label>
            <span className={label}>{title}</span>
            <select className={input} value="" onChange={event => {
              const option = event.target.value
              if (option) update([...selected, option])
            }}>
              <option value="">{selected.length ? 'Ajouter un choix…' : 'Pas important'}</option>
              {options.map(option => (
                <option key={option} value={option} disabled={selected.includes(option)}>{option}</option>
              ))}
            </select>
          </label>
          {selected.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {selected.map(option => (
                <button key={option} type="button" aria-label={'Retirer ' + option}
                  className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-sm text-gray-900 break-all"
                  onClick={() => update(selected.length === 1 ? undefined : selected.filter(item => item !== option))}>
                  {option} ×
                </button>
              ))}
            </div>
          )}
        </div>
      )
    }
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

  if (kind === 'single' || kind === 'boolean') {
    return (
      <label className="min-w-0">
        <span className={label}>{title}</span>
        <select className={input} value={String(value ?? '')} onChange={event => {
          const selected = event.target.value
          update(selected === '' ? undefined : kind === 'boolean' ? selected === 'true' : selected)
        }}>
          <option value="">{!range ? 'Non renseigné' : kind === 'boolean' ? 'Pas important' : 'Peu importe'}</option>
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
    inputMode: kind === 'decimal' ? 'decimal' as const : 'numeric' as const,
    step: kind === 'decimal' ? 'any' : 1,
    min: kind === 'year' ? 1 : unit === '%' || criterion.builtin ? 0 : undefined,
    max: kind === 'year' ? 9999 : unit === '%' ? 100 : undefined,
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

function Fields({ catalogue, priorities, mode, propertyType, values, onChange, inputStyle, labelStyle }: Props & { catalogue: Catalogue }) {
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
    if (propertyType && criterion.property_types.length && !propertyType.split(',').some(t=>criterion.property_types.includes(t))) continue
    const category = criterion.category
    groups.set(category, [...(groups.get(category) ?? []), criterion])
  }
  if (!groups.size) return null

  return (
    <div className="col-span-full w-full space-y-4">
      {Array.from(groups, ([category, items]) => (
        <fieldset key={category} className="min-w-0">
          <legend className="mb-2 break-words text-xs font-bold uppercase tracking-widest text-gray-500">{category}</legend>
          <div className={mode !== 'search' ? '@container' : 'grid grid-cols-1 gap-4 sm:grid-cols-2'}>
            {items.map(criterion => {
              const {code,kind,label,unit} = criterion
              const value = values[code]
              function update(nextValue?: Value) {
                const next = { ...values }
                if (nextValue === undefined) delete next[code]
                else next[code] = nextValue
                onChange(next)
              }
              if (mode === 'property' && kind === 'boolean') {
                return <label key={code} className="flex min-h-12 cursor-pointer items-center gap-2 border-b border-gray-100 py-2 text-sm font-medium text-gray-800">
                  <input type="checkbox" className="size-4 shrink-0 accent-orange-600"
                    checked={value === true} onChange={event => update(event.target.checked)} />
                  <span>{label}{!criterion.on_match && <small className="block font-normal text-gray-500">Hors matching</small>}</span>
                </label>
              }
              if (mode === 'buyer' && kind === 'boolean') {
                return <PriorityRow key={code} code={code} title={label} priorities={priorities}
                  paused={!criterion.on_match} filled={value === true}
                  choose={() => update(true)} clear={() => update()} />
              }
              const control = <Field inputStyle={inputStyle} labelStyle={mode !== 'search' ? 'sr-only' : labelStyle}
                key={code} criterion={criterion} value={value} range={mode !== 'property'} update={update} />
              if (mode === 'search') return control
              return <PriorityRow key={code} code={code} title={unit ? label+' ('+unit+')' : label}
                priorities={mode === 'buyer' ? priorities : undefined} paused={!criterion.on_match}
                filled={value != null && value !== '' && (!Array.isArray(value) || value.length > 0)}
                clear={() => update()}>
                {control}
              </PriorityRow>
            })}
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
