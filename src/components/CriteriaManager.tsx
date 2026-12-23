'use client'

import { useId, useState, type FormEvent } from 'react'
import { PROPERTY_TYPES, PROPERTY_TYPE_LABELS, useCriteria, type Criterion } from '@/lib/property-criteria'
import { supabase } from '@/lib/supabase'

const kinds: Record<Criterion['kind'], string> = {
  boolean: 'Oui / Non',
  integer: 'Nombre entier',
  decimal: 'Nombre décimal',
  year: 'Année',
  single: 'Choix unique',
  multiple: 'Choix multiple',
  text: 'Texte',
}

const input = 'mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-orange-400 disabled:bg-gray-50'
const label = 'block text-sm font-medium text-gray-700'
const primary = 'rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50'

function CriterionForm({ current, criteria, cancel, saved }: {
  current: Criterion | null
  criteria: Criterion[]
  cancel: () => void
  saved: (name: string) => void
}) {
  const categoryId = useId()
  const [format, setKind] = useState<Criterion['kind'] | 'percent'>(current?.kind === 'decimal' && current.unit === '%' ? 'percent' : current?.kind ?? 'boolean')
  const kind = format === 'percent' ? 'decimal' : format
  const [buyer, setBuyer] = useState(current?.on_buyer ?? true)
  const [match, setMatch] = useState(current?.on_match ?? true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const choice = kind === 'single' || kind === 'multiple'
  const categories = new Set(['Caractéristiques', 'Surfaces', 'Équipements', 'Extérieur', ...criteria.map(c => c.category)])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '').trim()
    const name = field('label')
    const category = field('category')
    if (!name || !category) return setError('Indiquez le nom et la catégorie du critère.')

    const options = choice ? [
      ...(current?.options ?? []),
      ...field('options').split(/\r?\n/).map(line => line.trim()).filter(Boolean),
    ] : []
    if (choice && (!options.length || options.length > 50 || options.some(option => option.length > 80))) {
      return setError('Prévoyez de 1 à 50 choix de 80 caractères maximum chacun.')
    }
    if (new Set(options).size !== options.length) return setError('Chaque choix doit être unique.')

    setError('')
    setSaving(true)
    try {
      const result = await supabase.rpc('save_criterion', {
        p_code: current?.code ?? null,
        p_definition: {
          label: name, category, kind, options, unit: format === 'percent' ? '%' : field('unit') || null,
          property_types: form.getAll('property_types'),
          on_property: current?.on_property ?? true, on_search: form.has('on_search'), on_buyer: buyer, on_match: buyer && match,
        },
      })
      if (result.error) {
        setError(result.error.message.includes('match_weight_valid') ? 'Ramenez le poids de ce critère à zéro avant de désactiver son matching.'
          : result.error.code === '23505' ? 'Ce nom ou ce choix existe déjà.' : result.error.message)
      } else {
        saved(name)
      }
    } catch {
      setError('Enregistrement impossible. Vérifiez votre connexion et réessayez.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        <legend className="mb-2 font-semibold text-gray-900">{current ? 'Modifier le critère' : 'Nouveau critère'}</legend>
        <label className={label}>Nom du critère
          <input className={input} name="label" required maxLength={80} defaultValue={current?.label} placeholder="Piscine" />
        </label>
        <label className={label}>Catégorie
          <input className={input} name="category" list={categoryId} required maxLength={60}
            defaultValue={current?.category} placeholder="Équipements" />
          <datalist id={categoryId}>{Array.from(categories, category => <option key={category} value={category} />)}</datalist>
        </label>
        <label className={label}>Format
          <select className={input} value={format} disabled={!!current}
            onChange={event => setKind(event.target.value as typeof format)}>
            <option value="percent">Pourcentage (0 à 100 %)</option>
            {Object.entries(kinds).map(([code, title]) => <option key={code} value={code}>{title}</option>)}
          </select>
        </label>
        {(kind === 'integer' || format === 'decimal') && (
          <label className={label}>Unité (facultative)
            <input className={input} name="unit" maxLength={20} defaultValue={current?.unit ?? ''} placeholder="m²" />
          </label>
        )}
        {choice && (
          <div>
            {current && <p className="mb-2 break-words text-sm text-gray-600">Choix existants · {current.options.join(' · ')}</p>}
            <label className={label}>{current ? 'Ajouter des choix' : 'Choix'} (un par ligne)
              <textarea name="options" className={input} rows={3} required={!current} placeholder={'Bois\nCarrelage'} />
            </label>
          </div>
        )}
        <fieldset>
          <legend className={label}>Types de biens concernés</legend>
          <p className="mb-2 text-xs text-gray-500">Sans sélection, le critère concerne tous les biens.</p>
          <div className="grid gap-1.5 text-sm text-gray-700 sm:grid-cols-2">
            {PROPERTY_TYPES.map(type => (
              <label key={type} className="flex items-center gap-2">
                <input type="checkbox" className="accent-orange-500" name="property_types" value={type}
                  defaultChecked={current?.property_types.includes(type)} />
                {PROPERTY_TYPE_LABELS[type]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2 text-sm text-gray-700">
          <legend className={label}>Utilisation</legend>
          <p className="text-xs text-gray-500">La saisie sur le bien se règle dans le tableau des écrans.</p>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="accent-orange-500" name="on_search" defaultChecked={current?.on_search} />
            Publier sur les fiches publiques et proposer comme filtre
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="accent-orange-500" checked={buyer} onChange={event => {
              setBuyer(event.target.checked)
              if (!event.target.checked) setMatch(false)
            }} />
            Fiche acheteur
          </label>
          <label className={`flex items-center gap-2 ${buyer ? '' : 'text-gray-400'}`}>
            <input type="checkbox" className="accent-orange-500" disabled={!buyer} checked={match}
              onChange={event => setMatch(event.target.checked)} />
            Matching des acheteurs
          </label>
        </fieldset>
        {error && <p role="alert" className="break-words text-sm text-red-600">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="submit" className={primary}>{saving ? 'Enregistrement…' : 'Enregistrer le critère'}</button>
          <button type="button" className="text-sm text-gray-600 hover:text-gray-900" onClick={cancel}>Annuler</button>
        </div>
      </fieldset>
    </form>
  )
}

export default function CriteriaManager({ onSaved, onEditing }: { onSaved?: () => void; onEditing?: (editing: boolean) => void }) {
  const { criteria, loading, error, reload } = useCriteria()
  const [edit, setEdit] = useState<Criterion | null | undefined>(undefined)
  const [notice, setNotice] = useState('')

  function open(criterion: Criterion | null) {
    setNotice('')
    onEditing?.(true)
    setEdit(criterion)
  }

  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-6 text-gray-900">
      <h2 className="mb-1 text-lg font-bold">Critères personnalisés</h2>
      <p className="mb-5 text-sm text-gray-500">Tous les SuperUsers peuvent modifier les critères personnalisés du catalogue.</p>
      {edit !== undefined ? (
        <CriterionForm current={edit} criteria={criteria} cancel={() => {setEdit(undefined); onEditing?.(false)}} saved={name => {
          setNotice(`Critère « ${name} » enregistré.`)
          onEditing?.(false)
          setEdit(undefined)
          reload()
          onSaved?.()
        }} />
      ) : (
        <>
          {notice && <p role="status" className="mb-3 break-words text-sm text-green-700">{notice}</p>}
          {loading && <p role="status" className="text-sm text-gray-500">Chargement…</p>}
          {error && <p role="alert" className="text-sm text-red-600">
            Chargement impossible. <button type="button" className="underline" onClick={reload}>Réessayer</button>
          </p>}
          {!loading && !error && (
            <>
              <button type="button" className={primary} onClick={() => open(null)}>Ajouter un critère</button>
              <ul className="mt-3 divide-y divide-gray-100">
                {criteria.filter(c => !c.builtin).map(criterion => (
                  <li key={criterion.code} className="flex items-center justify-between gap-2 py-3">
                    <div className="min-w-0 break-words">
                      <p className="text-sm font-semibold">{criterion.label}{criterion.unit && ` (${criterion.unit})`}</p>
                      <p className="text-xs text-gray-500">{criterion.category} · {kinds[criterion.kind]}</p>
                      <p className="text-xs text-gray-600">{criterion.on_match ? 'Priorité définie sur chaque fiche' : 'Hors matching'}</p>
                    </div>
                    <button type="button" aria-label={`Modifier ${criterion.label}`} onClick={() => open(criterion)}
                      className="text-sm font-semibold text-orange-600 hover:underline">Modifier</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  )
}
