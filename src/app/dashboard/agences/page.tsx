'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'

type Row = { agency_id: string | null; agency_name: string | null; agent_name: string | null; private_contact: boolean }
type Group = { name: string; members: Row[] }

export default function AgencyDirectory() {
  const router = useRouter()
  const [groups, setGroups] = useState<Map<string, Group> | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!active) return
      if (!user) return router.replace('/login')
      const { data, error } = await supabase.rpc('agency_directory')
      if (!active) return
      if (error?.code === '42501') return router.replace('/dashboard')
      if (error) return setFailed(true)
      const agencies = new Map<string, Group>()
      for (const row of data as Row[]) {
        const key = row.agency_id ?? 'none'
        const group: Group = agencies.get(key) ?? { name: row.agency_name ?? 'Sans agence', members: [] }
        if (row.agent_name) group.members.push(row)
        agencies.set(key, group)
      }
      setGroups(agencies)
    }
    void load()
    return () => { active = false }
  }, [router])

  if (!groups) return <p className="p-8 text-gray-600">{failed ? 'Annuaire indisponible.' : 'Chargement…'}</p>
  return (
    <main className="min-h-screen bg-gray-50">
      <header className="border-b border-gray-100 bg-white px-6 py-4">
        <Link href="/dashboard/superuser" className="text-sm text-gray-600 hover:text-orange-700">← Dashboard SuperUser</Link>
      </header>
      <div className="mx-auto max-w-4xl px-6 py-10">
        <h1 className="mb-6 text-2xl font-bold text-gray-900">Agences et agents</h1>
        <div className="grid gap-5 sm:grid-cols-2">
          {Array.from(groups, ([id, group]) => (
            <section key={id} className="rounded-2xl border border-gray-100 bg-white p-6">
              <h2 className="flex items-start justify-between gap-3 font-semibold text-gray-900">
                <span className="break-words min-w-0">{group.name}</span>
                <span className="rounded-full bg-orange-50 px-3 py-1 text-sm text-orange-800">{group.members.length}</span>
              </h2>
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
