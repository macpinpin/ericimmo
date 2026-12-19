'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

type Filter = { code: string; label: string; search_visible: boolean }

export default function SearchVisibility() {
  const [rows,setRows] = useState<Filter[]>([])
  const [saving,setSaving] = useState('')
  const [notice,setNotice] = useState('')
  const [error,setError] = useState('')

  useEffect(() => {
    let active = true
    supabase.from('search_filters').select('code,label,search_visible').order('label')
      .then(({data,error}) => {
        if (!active) return
        if (error) setError('Chargement impossible. Rechargez la page.')
        else setRows(data)
      })
    return () => { active = false }
  }, [])

  async function toggle(row: Filter) {
    const visible = !row.search_visible
    setSaving(row.code)
    setNotice('')
    setError('')
    try {
      const result = await supabase.rpc('set_search_visible', {p_code:row.code,p_visible:visible})
      if (result.error) throw result.error
      setRows(prev => prev.map(item => item.code === row.code ? {...item,search_visible:visible} : item))
      setNotice(`« ${row.label} » ${visible ? 'affiché' : 'masqué'} dans la recherche.`)
    } catch {
      setError('Modification impossible. Rechargez la page et vérifiez vos droits.')
    } finally { setSaving('') }
  }

  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-5 sm:p-7">
      <h2 className="text-lg font-bold">Afficher dans la recherche</h2>
      <p className="mt-1 text-sm text-gray-600">Décochez un filtre pour le masquer dans le catalogue et les minisites. Chaque changement est enregistré immédiatement. Les fiches et le matching restent inchangés.</p>
      <fieldset disabled={!!saving} className="mt-4 grid gap-2 sm:grid-cols-2">
        {rows.map(row => (
          <label key={row.code} className="flex items-center gap-3 rounded-xl border border-gray-200 px-3 py-3 text-sm hover:bg-gray-50">
            <input type="checkbox" className="h-4 w-4 shrink-0 accent-orange-600" checked={row.search_visible}
              onChange={() => toggle(row)} />
            <span className="min-w-0 break-words">{row.label}</span>
          </label>
        ))}
      </fieldset>
      <p role="status" className="mt-2 text-sm text-green-800">{saving ? 'Enregistrement…' : notice}</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </section>
  )
}
