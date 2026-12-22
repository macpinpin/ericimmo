'use client'

import { matchesContacts } from '@/lib/person-directory'
import { DirectorySearch } from '@/lib/use-directory'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'

type Row = { parent_name: string | null; agency_id: string | null; agency_name: string | null; agent_name: string | null; private_contact: boolean }
type Group = { parent: string; name: string; members: Row[] }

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
    const { error } = await supabase.rpc('set_agency_parent', { p_agency: id, p_name: name.trim() || null })
    setBusy(false)
    setMessage(error ? 'Rattachement impossible.' : 'Rattachement enregistré.')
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
        supabase.rpc('grouped_agencies'),
        supabase.from('agences_meres').select('name').order('name'),
      ])
      if (!active) return
      if (error?.code === '42501') return router.replace('/dashboard')
      if (error || networks.error) return setFailed(true)
      setParents(networks.data.map(row => row.name))
      const agencies = new Map<string, Group>()
      for (const row of data as Row[]) {
        const key = row.agency_id ?? 'none'
        const group: Group = agencies.get(key) ?? { parent: row.parent_name ?? "", name: row.agency_name ?? 'Sans agence', members: [] }
        if (row.agent_name) group.members.push(row)
        agencies.set(key, group)
      }
      setGroups(agencies)
    }
    void load()
    return () => { active = false }
  }, [router, revision])

  const filtered = [...(groups ?? [])].filter(([, group]) =>
    matchesContacts([group.parent, group.name, ...group.members.map(m => m.agent_name ?? '')]
      .map(identity_name => ({identity_name, email:null})), query))
  if (!groups || failed) return <p className="p-8 text-gray-600">{failed ? 'Annuaire indisponible.' : 'Chargement…'}</p>
  return (
    <main className="min-h-screen bg-gray-50">
      <header className="border-b border-gray-100 bg-white px-6 py-4">
        <Link href="/dashboard/superuser" className="text-sm text-gray-600 hover:text-orange-700">← Dashboard SuperUser</Link>
      </header>
      <div className="mx-auto max-w-4xl px-6 py-10">
        <h1 className="mb-6 text-2xl font-bold text-gray-900">Agences et agents</h1>
        <DirectorySearch hint="Agence Mère, agence ou agent" value={query} onChange={setQuery} />
        <datalist id="parents">{parents.map(name => <option key={name} value={name} />)}</datalist>
        <p role="status" className="mb-3 text-sm text-gray-700">{message}</p>
        {!filtered.length && <p className="text-gray-600">Aucun résultat.</p>}
        <div className="grid gap-5 sm:grid-cols-2">
          {filtered.map(([id, group]) => (
            <section key={id} className="rounded-2xl border border-gray-100 bg-white p-6">
              <h2 className="flex items-start justify-between gap-3 font-semibold text-gray-900">
                <span className="break-words min-w-0">{group.name}</span>
                <span className="rounded-full bg-orange-50 px-3 py-1 text-sm text-orange-800">{group.members.length}</span>
              </h2>
              {id !== 'none' && <form key={group.parent} className="my-3 text-sm text-gray-700" onSubmit={event => {
                event.preventDefault()
                void assign(id, String(new FormData(event.currentTarget).get('parent') ?? ''))
              }}>
                <label>Agence Mère
                  <input list="parents" name="parent" maxLength={150} defaultValue={group.parent}
                    placeholder="Indépendante" className="my-1 w-full rounded-lg border border-gray-300 p-2" />
                </label>
                <p className="text-xs">Choisissez ou créez un réseau. Effacez le nom pour détacher l’agence.</p>
                <button disabled={busy} className="mt-2 font-semibold text-orange-700">Enregistrer</button>
              </form>}
              {!group.members.length && <p className="mt-4 text-sm text-gray-500">Aucun agent visible</p>}
              <ul className="mt-3 divide-y divide-gray-100">
                {group.members.map((row, i) => <li key={i} className="py-2 text-sm text-gray-700">
                  {row.agent_name}{row.private_contact && <span className="ml-2 text-xs text-gray-500">Contact privé</span>}
                </li>)}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </main>
  )
}
