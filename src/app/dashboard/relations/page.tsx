'use client'

import BrandHeader from '@/components/BrandHeader'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { DirectorySearch, useDirectory } from '@/lib/use-directory'
import { fields, relationRows, type Field, type Relations } from '@/lib/person-directory'

const labels = { parent: 'Agence Mère', agency: 'Agence', agent: 'Agent', collegues: 'Collègues', acheteurs: 'Contacts', vendeurs: 'Vendeurs' }

export default function AgentRelations() {
  const { rows, failed } = useDirectory<Relations>('grouped_relations')
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState<{ column: Field; descending: boolean }>({ column: 'parent', descending: false })
  const sorted = useMemo(() => relationRows(rows ?? [], query, order.column, order.descending), [rows, query, order])

  if (!rows) return <p role="status" className="p-8 text-gray-600">{failed ? 'Annuaire indisponible.' : 'Chargement…'}</p>

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900">
      <BrandHeader>
        <Link href="/dashboard/superuser" className="rounded-lg border border-gray-500 px-3 py-2 text-center text-sm text-white hover:bg-gray-800">← Dashboard SuperUser</Link>
      </BrandHeader>
      <div className="mx-auto max-w-7xl px-2 py-8 sm:px-6">
        <div className="mb-5 flex items-center justify-between gap-2 px-2">
          <h1 className="text-xl font-bold sm:text-2xl">Agents et contacts</h1>
          <span className="rounded-full bg-orange-50 px-3 py-1 text-sm font-medium text-orange-800">
            {sorted.length} {sorted.length === 1 ? 'agent' : 'agents'}
          </span>
        </div>
        <DirectorySearch hint="Agence Mère, agence, nom, prénom ou e-mail" value={query} onChange={setQuery} />
        <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-sm">
          <table className="w-full min-w-[1040px] table-fixed text-sm">
            <caption className="sr-only">Contacts par agent. Cliquez sur un en-tête pour trier les lignes.</caption>
            <thead className="border-b border-gray-200 bg-gray-50">
              <tr>
                {fields.map(column => {
                  const current = order.column === column
                  return (
                    <th key={column} scope="col" aria-sort={current ? (order.descending ? 'descending' : 'ascending') : undefined}>
                      <button type="button" onClick={() => setOrder(previous => ({ column, descending: previous.column === column && !previous.descending }))}
                        className={`flex w-full items-center py-3 text-xs hover:text-orange-700 sm:flex-row sm:gap-1 sm:text-sm justify-start gap-1 px-4 ${current ? 'text-orange-700' : 'text-gray-700'}`}>
                        {labels[column]} <span aria-hidden="true">{current ? (order.descending ? '↓' : '↑') : '↕'}</span>
                      </button>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {sorted.map(person => (
                <tr key={person.key} className="align-top hover:bg-orange-50/50">
                  {fields.map(field => {
                    const contacts = person[field]
                    const visible = query.trim() ? contacts : contacts.slice(0, 3)
                    const items = contacts.map((contact, index) => (
                      <div key={index} className="mb-2 [overflow-wrap:anywhere]">
                        <div className="font-medium">{contact.identity_name}</div>
                        {field !== 'agency' && field !== 'parent' && <div className="text-xs text-gray-600">{contact.email || 'E-mail non renseigné'}</div>}
                      </div>
                    ))
                    return (
                      <td key={field} className="px-4 py-3">
                        {contacts.length ? items.slice(0, visible.length) : '—'}
                        {visible.length < items.length && (
                          <details>
                            <summary className="mb-2 cursor-pointer text-orange-700">{items.length - visible.length} {items.length - visible.length === 1 ? 'autre' : 'autres'}</summary>
                            {items.slice(visible.length)}
                          </details>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {!sorted.length && <p className="p-6 text-center text-gray-600">Aucun résultat.</p>}
        </div>
      </div>
    </main>
  )
}
