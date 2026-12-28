'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

type Choice = {
  id: string
  name: string
  company: string | null
  email: string | null
  linked: boolean
}

export default function PropertyPartners({propertyId, onChange}: {
  propertyId: string
  onChange?: () => void
}) {
  const [rows,setRows] = useState<Choice[] | null>(null)
  const [selected,setSelected] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [retry,setRetry] = useState(0)

  useEffect(() => {
    let active = true
    supabase.rpc('property_partners',{p_property:propertyId}).then(({data,error}) => {
      if (!active) return
      setError(error ? 'Chargement des partenaires impossible.' : '')
      setRows(error ? null : data)
    })
    return () => {active = false}
  },[propertyId,retry])

  async function change(id: string, link: boolean) {
    if (busy || !id) return
    setBusy(true)
    const {data,error} = await supabase.rpc('property_partners',{
      p_property:propertyId, p_partner:id, p_link:link,
    })
    setBusy(false)
    setSelected('')
    if (error) {
      setRows(null)
      setError('Modification impossible. Actualisez la liste de vos partenaires.')
      return
    }
    setRows(data)
    onChange?.()
  }

  const linked = rows?.filter(row => row.linked) ?? []
  const available = rows?.filter(row => !row.linked) ?? []
  return <section className="my-4 min-w-0 rounded-xl border border-gray-200 bg-white text-gray-900 p-4 text-sm">
    <h3 className="font-semibold text-gray-900">Mes partenaires liés à ce bien{rows && ' ('+linked.length+')'}</h3>
    {error ? <p role="alert" className="mt-2 text-red-700">{error}{' '}
      <button type="button" className="underline" onClick={() => setRetry(n => n+1)}>Réessayer</button>
    </p> : !rows ? <p>Chargement…</p> : !rows.length ?
      <p className="mt-2 text-gray-600">Ajoutez d’abord un partenaire dans l’onglet « Mes partenaires ».</p> :
      <fieldset disabled={busy} className="min-w-0">
        <ul className="divide-y divide-gray-100">
          {linked.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <strong>{row.name}</strong>
              <p className="text-gray-700">{[row.company,row.email].filter(Boolean).join(' · ')}</p>
            </div>
            <button type="button" aria-label={'Retirer '+row.name+' de ce bien'}
              className="rounded-lg px-2 py-2 text-red-700 hover:bg-red-50 disabled:bg-gray-200 disabled:text-gray-700"
              onClick={() => change(row.id,false)}>Retirer du bien</button>
          </li>)}
        </ul>
        {!!available.length && <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <select aria-label="Choisir un de mes partenaires" value={selected} onChange={e => setSelected(e.target.value)}
            className="min-w-0 flex-1 truncate rounded-lg border border-gray-200 bg-white p-2.5">
            <option value="">Choisir un de mes partenaires</option>
            {available.map(row => <option key={row.id} value={row.id}>{[row.name,row.company,row.email].filter(Boolean).join(' · ')}</option>)}
          </select>
          <button type="button" className="rounded-lg bg-orange-700 px-4 py-2 font-semibold text-white hover:bg-orange-800 disabled:bg-gray-200 disabled:text-gray-700"
            disabled={!selected} onClick={() => change(selected,true)}>Lier au bien</button>
        </div>}
        <p role="status" className="mt-2 text-xs text-gray-700">{busy ? 'Enregistrement…' : 'Les liens sont enregistrés immédiatement pour ce bien uniquement.'}</p>
      </fieldset>}
  </section>
}
