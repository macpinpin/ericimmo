'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

export type Personne = {
  id: string; kind: 'physique' | 'morale'; name: string
  first_name: string | null; last_name: string | null; company: string | null
  phone: string | null; email: string | null; nationality: string | null; birthday: string | null
}

// RLS scopes the list to a single portfolio. Keep tax IDs and documents out of the picker.
export function usePersonnes(contacts = false) {
  const [rows, setRows] = useState<Personne[]>([])
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    async function read() {
      const people: Personne[] = []
      for (let start=0; ; start+=500) {
        const {data, error} = await supabase.from('personnes')
          .select('id,kind,name,first_name,last_name,company,phone,email,nationality,birthday')
          .order('name').order('id').range(start,start+499)
        if (!active) return
        if (error) throw error
        people.push(...data)
        if (data.length < 500) break
      }
      if (!contacts) return setRows(people)
      const {data,error} = await supabase.from('agent_forms').select('personne_id').not('owner_id','is',null)
      if (error) throw error
      const used = new Set(data.map(c=>c.personne_id))
      if (active) setRows(people.filter(p=>p.kind==='physique' && p.first_name && p.last_name && !used.has(p.id)))
    }
    void read().catch(()=>{if(active) setError(true)})
    return ()=>{active=false}
  }, [contacts])
  return {rows,error}
}

export function PersonneSelect({list, value, kind, onSelect}: {
  list: ReturnType<typeof usePersonnes>; value?: string; kind?: Personne['kind']
  onSelect: (p?: Personne) => void
}) {
  if (list.error) return <p role="alert" className="text-sm text-red-700">Liste des personnes indisponible. Rechargez la page avant de réutiliser une fiche.</p>
  const options = list.rows.filter(p=>(!kind || p.kind===kind) && (p.name || p.phone || p.email))
  if (!options.length) return null
  return (
    <label className="block text-sm font-medium text-gray-700">
      Personne de mon portefeuille
      <select className="mt-1 w-full min-w-0 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm"
        value={value ?? ''} onChange={e=>onSelect(options.find(p=>p.id===e.target.value))}>
        <option value="">Nouvelle personne</option>
        {options.map(p=><option key={p.id} value={p.id}>
          {[p.name,p.kind==='morale' ? 'Société' : null,p.email,p.phone].filter(Boolean).join(' · ')}
        </option>)}
      </select>
    </label>
  )
}
