'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { nextOrder, roles, sortedPeople, type PersonRow, type SortColumn, type SortOrder } from '@/lib/person-directory'

const labels = { identity_name: 'Personne', agent: 'Agent', vendeur: 'Vendeur', acheteur: 'Acheteur' }
const columns: SortColumn[] = ['identity_name', ...roles]

export default function PersonDirectory() {
  const router = useRouter()
  const [rows, setRows] = useState<PersonRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [order, setOrder] = useState<SortOrder>({ column:'identity_name', descending:false })
  const sorted = useMemo(() => sortedPeople(rows ?? [], order), [rows, order])

  useEffect(() => {
    let active = true
    let account: string | undefined
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || (account && session?.user.id !== account)) {
        active = false
        setRows(null)
        router.replace('/login')
      }
    })
    async function load() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!active) return
      if (!user) return router.replace('/login')
      account = user.id
      const people: PersonRow[] = []
      const size = 500
      while (active) {
        const { data, error } = await supabase.rpc('person_directory')
          .order('personne_id').range(people.length, people.length + size - 1)
        if (!active) return
        if (error?.code === '42501') return router.replace('/dashboard')
        if (error) throw error
        people.push(...data)
        if (data.length < size) break
      }
      if (active) setRows(people)
    }
    void load().catch(() => { if (active) setFailed(true) })
    return () => { active = false; subscription.unsubscribe() }
  }, [router])

  if (!rows) return <p role="status" className="p-8 text-gray-600">{failed ? 'Annuaire indisponible.' : 'Chargement…'}</p>

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900">
      <header className="border-b border-gray-100 bg-white px-6 py-4">
        <Link href="/dashboard" className="text-sm text-gray-600 hover:text-orange-700">← Tableau de bord</Link>
      </header>
      <div className="mx-auto max-w-4xl px-2 py-8 sm:px-6">
        <div className="mb-5 flex items-center justify-between gap-2 px-2">
          <h1 className="text-xl font-bold sm:text-2xl">Personnes et rôles</h1>
          <span className="rounded-full bg-orange-50 px-3 py-1 text-sm font-medium text-orange-800">
            {rows.length} {rows.length === 1 ? 'personne' : 'personnes'}
          </span>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-sm">
          <table className="w-full table-fixed text-sm">
            <caption className="sr-only">Rôles par personne. Cliquez sur un en-tête pour trier les lignes.</caption>
            <thead className="border-b border-gray-200 bg-gray-50">
              <tr>
                {columns.map(column => {
                  const current = order.column === column
                  return (
                    <th key={column} scope="col" aria-sort={current ? (order.descending ? 'descending' : 'ascending') : undefined}
                      className={column === 'identity_name' ? 'w-[40%] sm:w-1/2' : ''}>
                      <button type="button" onClick={() => setOrder(previous => nextOrder(previous, column))}
                        className={`flex w-full items-center py-3 text-xs hover:text-orange-700 sm:flex-row sm:gap-1 sm:text-sm ${column === 'identity_name' ? 'justify-start gap-1 pl-3 sm:pl-5' : 'flex-col justify-center'} ${current ? 'text-orange-700' : 'text-gray-700'}`}>
                        {labels[column]} <span aria-hidden="true">{current ? (order.descending ? '↓' : '↑') : '↕'}</span>
                      </button>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {sorted.map(person => (
                <tr key={person.personne_id} className="hover:bg-orange-50/50">
                  <th scope="row" className="px-3 py-3 text-left font-medium [overflow-wrap:anywhere] sm:px-5">
                    {person.identity_name}
                    <span className="block text-xs font-normal text-gray-600 sm:text-sm">{person.email || 'E-mail non renseigné'}</span>
                  </th>
                  {roles.map(role => (
                    <td key={role} className="text-center">
                      {person[role] && <span className="inline-block rounded-md bg-orange-50 px-2 py-1 font-bold text-orange-800">X</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="p-6 text-center text-gray-600">Aucune personne enregistrée.</p>}
        </div>
      </div>
    </main>
  )
}
