'use client'

import Link from 'next/link'
import { useState } from 'react'
import { matchesContacts } from '@/lib/person-directory'
import { supabase } from '@/lib/supabase'
import { DirectorySearch, useDirectory } from '@/lib/use-directory'

type Parent = { parent_id: string; name: string; agencies: string[] }
type Action = { type: 'create'; parent: null } | { type: 'rename' | 'delete'; parent: Parent }

const primary = 'rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50'
const secondary = 'rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium hover:border-orange-500 disabled:opacity-50'
const danger = 'rounded-xl border border-red-200 px-4 py-2.5 text-sm font-medium text-red-700 enabled:hover:bg-red-50 disabled:cursor-not-allowed disabled:border-gray-200 disabled:text-gray-400'
const french = new Intl.Collator('fr', { sensitivity: 'base', numeric: true })

export default function AgencyParentsPage() {
  const [revision, refresh] = useState(0)
  const { rows, failed } = useDirectory<Parent>('parent_directory', revision)
  const [query, setQuery] = useState('')
  const [action, setAction] = useState<Action | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  function start(next: Action | null) {
    setAction(next)
    setName(next?.parent?.name ?? '')
    setError('')
    setMessage('')
  }

  async function submit() {
    if (!action || busy) return
    const { type, parent } = action
    if (type === 'delete' && parent.agencies.length) return
    setBusy(true)
    setError('')
    const result = await supabase.rpc('manage_agency_parent', {
      p_action: type, p_id: parent?.parent_id ?? null,
      p_name: type === 'delete' ? null : name.trim(), p_previous: parent?.name ?? null,
    })
    setBusy(false)
    if (result.error) {
      if (result.error.code === '23503') {
        setAction(null)
        refresh(n => n + 1)
      }
      setError(['23503', 'P0001'].includes(result.error.code) ? result.error.message : 'Opération impossible. Réessayez.')
      return
    }
    start(null)
    setQuery('')
    setMessage(type === 'delete' ? 'Agence mère supprimée.' : type === 'create' ? 'Agence mère créée.' : 'Agence mère renommée.')
    refresh(n => n + 1)
  }

  if (failed || !rows) return <p role="status" className="p-8 text-gray-600">{failed ? 'Annuaire indisponible.' : 'Chargement…'}</p>

  const results = rows.filter(row => matchesContacts([row.name, ...row.agencies]
    .map(identity_name => ({ identity_name, email: null })), query))
    .sort((a,b) => french.compare(a.name, b.name))

  const editor = action && (
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit() }}>
      {action.type === 'delete' ? (
        <p>Supprimer définitivement l’agence mère <strong>« {action.parent.name} »</strong> ?</p>
      ) : (
        <label className="block text-sm font-medium">Nom de l’agence mère
          <input autoFocus required maxLength={150} disabled={busy} value={name} onChange={event => setName(event.target.value)}
            className="mt-1 block w-full min-w-0 rounded-xl border border-gray-300 px-3 py-2.5 focus:outline-orange-500" />
        </label>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={action.type === 'delete' ? danger : primary}
          disabled={busy || (action.type !== 'delete' && (!name.trim() || name.trim() === action.parent?.name))}>
          {busy ? 'En cours…' : action.type === 'delete' ? 'Confirmer la suppression' : action.type === 'create' ? 'Créer' : 'Enregistrer'}
        </button>
        <button type="button" className={secondary} disabled={busy} onClick={() => start(null)}>Annuler</button>
      </div>
    </form>
  )

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900 [overflow-wrap:anywhere]">
      <header className="border-b border-gray-100 bg-white px-6 py-4">
        <Link href="/dashboard/superuser" className="text-sm text-gray-600 hover:text-orange-700">← Dashboard SuperUser</Link>
      </header>
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">Agences Mères</h1>
          {!action && <button className={primary} onClick={() => start({ type: 'create', parent: null })}>Ajouter une agence mère</button>}
        </div>
        <p className="mb-5 text-sm text-gray-600">
          Seules les agences mères sans agence rattachée peuvent être supprimées. Gérez les rattachements dans{' '}
          <Link className="font-medium text-orange-800 underline" href="/dashboard/agences">Agences et agents</Link>.
        </p>
        {!action && <DirectorySearch hint="Rechercher une agence mère ou une agence" value={query} onChange={setQuery} />}
        {message && <p role="status" className="mb-4 text-sm text-green-800">{message}</p>}
        {!action && error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}
        {action?.type === 'create' && <div className="mb-4 rounded-2xl border border-orange-200 bg-white p-5">{editor}</div>}
        <div className="space-y-4">
          {results.map(parent => (
            <article key={parent.parent_id} className="rounded-2xl border border-gray-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold">{parent.name}</h2>
                  <p className="text-sm text-gray-600">{parent.agencies.length === 0 ? 'Aucune agence rattachée'
                    : parent.agencies.length === 1 ? '1 agence rattachée' : parent.agencies.length + ' agences rattachées'}</p>
                </div>
                {!action && <div className="flex flex-wrap gap-2">
                  <button className={secondary} onClick={() => start({ type: 'rename', parent })}>Modifier</button>
                  <button className={danger} disabled={parent.agencies.length > 0}
                    onClick={() => start({ type: 'delete', parent })}>Supprimer</button>
                </div>}
              </div>
              {parent.agencies.length > 0 && <ul className="mt-3 flex flex-wrap gap-2 text-sm">
                {parent.agencies.map((agency, index) => <li key={index} className="rounded-lg bg-orange-50 px-3 py-1 text-orange-900">{agency}</li>)}
              </ul>}
              {action?.parent?.parent_id === parent.parent_id && <div className="mt-4 border-t border-gray-100 pt-4">{editor}</div>}
            </article>
          ))}
          {!results.length && !action && <p className="p-6 text-center text-gray-600">{query ? 'Aucun résultat.' : 'Aucune agence mère.'}</p>}
        </div>
      </div>
    </main>
  )
}
