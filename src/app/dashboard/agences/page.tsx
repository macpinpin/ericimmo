'use client'

import BrandHeader from '@/components/BrandHeader'
import { matchesContacts } from '@/lib/person-directory'
import { DirectorySearch } from '@/lib/use-directory'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'

type Row = { owner_name: string | null; parent_name: string | null; agency_id: string | null; agency_name: string | null; agent_name: string | null; private_contact: boolean }
type Group = { owner: string; parent: string; name: string; members: Row[] }

export default function AgencyDirectory() {
  const router = useRouter()
  const [groups, setGroups] = useState<Map<string, Group> | null>(null)
  const [query, setQuery] = useState('')
  const [parents, setParents] = useState<string[]>([])
  const [revision, refresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function assign(id: string, name: string) {
    setBusy(true)
    const { error } = await supabase.rpc('set_agency_parent', { p_agency: id, p_name: name || null })
    setBusy(false)
    setMessage(error?.code === '22023' ? 'Agence mère indisponible. Rechargez la liste.'
      : error ? 'Rattachement impossible.' : 'Rattachement enregistré.')
    if (!error) refresh(n => n + 1)
  }

  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!active) return
      if (!user) return router.replace('/login')
      const [{ data, error }, networks] = await Promise.all([
        supabase.rpc('agency_directory_with_owners'),
        supabase.from('agences_meres').select('name').order('name'),
      ])
      if (!active) return
      if (error?.code === '42501') return router.replace('/dashboard')
      if (error || networks.error) return setFailed(true)
      setParents(networks.data.map(row => row.name))
      const agencies = new Map<string, Group>()
      for (const row of data as Row[]) {
        const key = row.agency_id ?? 'none'
        const group: Group = agencies.get(key) ?? { owner: row.owner_name ?? "", parent: row.parent_name ?? "", name: row.agency_name ?? 'Sans agence', members: [] }
        if (row.agent_name) group.members.push(row)
        agencies.set(key, group)
      }
      setGroups(agencies)
    }
    void load()
    return () => { active = false }
  }, [router, revision])

  const sections = new Map<string | null, [string, Group][]>()
  for (const [id, group] of groups ?? []) {
    const parent = id === 'none' ? null : group.parent
    const terms = [group.parent, group.name, group.owner, ...group.members.map(m => m.agent_name ?? '')]
    if (!matchesContacts(terms.map(identity_name => ({ identity_name, email: null })), query)) continue
    const entries = sections.get(parent) ?? []
    entries.push([id, group])
    sections.set(parent, entries)
  }
  if (!groups || failed) return <p className="p-8 text-gray-600">{failed ? 'Annuaire indisponible.' : 'Chargement…'}</p>
  return (
    <main className="min-h-screen bg-gray-50">
      <BrandHeader>
        <Link href="/dashboard/superuser" className="rounded-lg border border-gray-500 px-3 py-2 text-center text-sm text-white hover:bg-gray-800">← Dashboard SuperUser</Link>
      </BrandHeader>
      <div className="mx-auto max-w-4xl px-6 py-10">
        <h1 className="mb-6 text-2xl font-bold text-gray-900">Agences et agents</h1>
        <DirectorySearch hint="Agence Mère, agence, propriétaire ou agent" value={query} onChange={setQuery} />
        <p role="status" className="mb-3 text-sm text-gray-700">{message}</p>
        {!sections.size && <p className="text-gray-600">Aucun résultat.</p>}
        {Array.from(sections, ([parent, agencies]) => (
          <section key={parent === null ? 'unassigned' : 'network-' + parent} className="mb-9 [overflow-wrap:anywhere]">
            <h2 className="mb-4 border-b border-gray-200 pb-2 text-lg font-bold text-gray-900">
              {parent && <span className="block text-xs font-medium text-orange-700">Agence Mère</span>}
              {parent === null ? 'Agents sans agence' : parent || 'Agences indépendantes'}
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {agencies.map(([id, group]) => (
                <article key={id} className="min-w-0 rounded-2xl border border-gray-200 bg-white p-5">
                  <h3 className="flex items-start justify-between gap-3 font-semibold text-gray-900">
                    <span>{id === 'none' ? 'Sans rattachement' : group.name}</span>
                    <span className="shrink-0 rounded-full bg-orange-50 px-3 py-1 text-xs text-orange-800">
                      {group.members.length} {group.members.length === 1 ? 'agent' : 'agents'}
                    </span>
                  </h3>
                  {id !== 'none' && <p className="mt-2 text-sm text-gray-700">
                    Propriétaire · <strong>{group.owner || 'Non renseigné'}</strong>
                  </p>}
                  {!group.members.length && <p className="mt-4 text-sm text-gray-600">Aucun agent visible</p>}
                  <ul className="mt-3 divide-y divide-gray-100">
                    {group.members.map((row, i) => <li key={i} className="py-2 text-sm text-gray-700">
                      {row.agent_name}{row.private_contact && <span className="ml-2 text-xs text-gray-600">Contact privé</span>}
                    </li>)}
                  </ul>
                  {id !== 'none' && (
                    <details className="mt-3 border-t border-gray-100 pt-3 text-sm text-gray-700">
                      <summary className="cursor-pointer font-medium text-orange-700">
                        {parent ? 'Modifier le rattachement' : 'Rattacher à une agence mère'}
                      </summary>
                      <form className="mt-3" onSubmit={event => {
                        event.preventDefault()
                        const parentName = new FormData(event.currentTarget).get('parent')
                        if (typeof parentName === 'string') void assign(id, parentName)
                      }}>
                        <label>Agence Mère
                          <select name="parent" defaultValue={group.parent} disabled={busy}
                            className="my-1 w-full min-w-0 rounded-lg border border-gray-300 bg-white p-2">
                            <option value="">Aucune agence mère</option>
                            {parents.map(name => <option key={name} value={name}>{name}</option>)}
                          </select>
                        </label>
                        {!parents.length && <p className="text-xs">Aucune agence mère disponible.</p>}
                        <button disabled={busy} className="mt-2 font-semibold text-orange-700">Enregistrer</button>
                      </form>
                    </details>
                  )}
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  )
}
