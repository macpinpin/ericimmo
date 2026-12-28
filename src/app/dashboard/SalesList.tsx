'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { fmtDate, type Mandate } from '@/lib/cmi'
import { loadSales, ROLE_LABELS, type Sale } from '@/lib/transactions'
import type { Property, Buyer } from '@/lib/types'

const currency = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
const states = { draft: 'Brouillon', completed: 'Vente finalisée', cancelled: 'Annulée' }

export default function SalesList({ mandates, properties, buyers }: {
  mandates: Mandate[]; properties: Property[]; buyers: Buyer[]
}) {
  const [sales, setSales] = useState<Sale[] | null>(null)
  const [error, setError] = useState(false)
  const [selection, setSelection] = useState('')

  useEffect(() => {
    let current = true
    loadSales().then(rows => { if (current) setSales(rows) })
      .catch(() => { if (current) setError(true) })
    return () => { current = false }
  }, [])

  const dossier = (m: Mandate) => properties.find(p => p.id === m.property_id)?.title ||
    m.data?.imovel?.morada || 'Mandat du ' + fmtDate(m.created_at.slice(0, 10))
  return (
    <section className="space-y-4">
      <h2 className="text-base font-semibold text-gray-900 sm:text-lg">Mes transactions</h2>
      <div className="rounded-2xl bg-white border border-gray-100 p-5 flex flex-wrap items-end gap-3">
        {mandates.length ? <>
          <label className="flex-1 min-w-0 text-sm font-medium text-gray-700">Dossier de vente
            <select className="mt-2 block w-full min-w-0 bg-white rounded-xl border border-gray-200 px-3 py-2.5"
              value={selection} onChange={e => setSelection(e.target.value)}>
              <option value="">Choisir un mandat</option>
              {mandates.map(m => <option key={m.id} value={m.id}>{dossier(m)} · {m.id.slice(0,8)}</option>)}
            </select>
          </label>
          {selection && <Link href={`/dashboard/bien/${selection}#transactions`}
            className="text-sm font-semibold bg-orange-500 text-white px-4 py-2.5 rounded-xl">Ouvrir les transactions</Link>}
        </> : <Link href="/dashboard/bien/nouveau" className="text-sm font-semibold text-orange-600">Créer un dossier de vente</Link>}
      </div>
      {error ? <p role="alert" className="text-sm text-red-600">Impossible de charger les transactions. Rechargez la page.</p>
        : !sales ? <p role="status">Chargement…</p>
        : !sales.length && <p className="text-gray-600 text-sm">Vous n’avez aucune transaction pour le moment.</p>}
      {sales?.map(s => {
        const mandate = mandates.find(m => m.id === s.mandate_id)
        const buyer = buyers.find(b => b.id === s.buyer_id)
        return (
          <article key={s.id} className="bg-white border border-gray-100 rounded-2xl p-5 text-sm text-gray-700">
            <div className="flex flex-wrap justify-between gap-2">
              <h3 className="font-semibold text-gray-900">{mandate ? dossier(mandate) : 'Vente en collaboration'} · {s.id.slice(0,8)}</h3>
              <span className="text-xs font-medium rounded-lg bg-gray-100 px-2 py-1">{states[s.status]}</span>
            </div>
            <p className="my-3">{[buyer?.name, s.sale_date && fmtDate(s.sale_date), s.sale_price && currency.format(s.sale_price)].filter(Boolean).join(' · ')}</p>
            <ul>
              {s.transactions_agents.map(part => (
                <li className="flex flex-wrap justify-between gap-2 border-t border-gray-100 py-2" key={part.position}>
                  <span>{[part.agent_name, ROLE_LABELS[part.role], part.agency_name].filter(Boolean).join(' · ')}</span>
                  <span>{part.commission_percentage.toLocaleString('fr-FR')} % · {currency.format(part.commission_amount)}</span>
                </li>
              ))}
            </ul>
            {mandate && <Link className="inline-block mt-2 text-orange-600 font-semibold" href={`/dashboard/bien/${s.mandate_id}#transactions`}>Ouvrir le dossier →</Link>}
          </article>
        )
      })}
    </section>
  )
}
