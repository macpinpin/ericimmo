'use client'

import { useState } from 'react'
import { supabase } from '@/lib/supabase'

export type ScreenRow = {
  code: string; label: string; category: string; builtin: boolean; search_visible: boolean
  on_property: boolean; on_search: boolean; on_buyer: boolean; on_match: boolean
  match_paused: boolean; match_weight: number
}
const columns = { search: 'Recherche', property: 'Bien', match: 'Matching' }
type Screen = keyof typeof columns

function enabled(row: ScreenRow, screen: Screen) {
  if (screen === 'property') {
    if (row.builtin && ['area','type','budget','district','concelho','freguesia'].includes(row.code)) return null
    return row.on_property
  }
  if (screen === 'match') return row.on_buyer ? row.on_match && !row.match_paused : null
  return row.builtin || row.on_search ? row.search_visible : null
}

export default function SearchVisibility({rows, reload, locked}: {
  rows: ScreenRow[]; reload: () => void; locked: boolean
}) {
  const [saving,setSaving] = useState(false)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  async function toggle(row: ScreenRow, screen: Screen, checked: boolean) {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const result = await supabase.rpc('set_criterion_screen', {
        p_code: row.code, p_screen: screen, p_enabled: checked,
      })
      if (result.error) throw result.error
      setSaving(false)
      setNotice(row.label + ' · ' + columns[screen] + (checked ? ' activé' : ' désactivé'))
      reload()
    } catch {
      setError('Modification impossible. Vérifiez vos droits et rechargez la page.')
      setSaving(false)
    }
  }
  const screens = Object.keys(columns) as Screen[]
  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-3 sm:p-6">
      <h2 className="text-lg font-bold">Utilisation des critères</h2>
      <p className="my-2 text-sm text-gray-600">Chaque case est enregistrée immédiatement. « Bien » commande la création et la modification sans effacer les valeurs. La recherche concerne le catalogue et les sites des agents.</p>
      <p className="text-sm text-gray-600">Le prochain matching ignore les critères désactivés et recalcule le score sur les points actifs. Un critère supplémentaire activé est obligatoire si demandé, même à zéro point.</p>
      <p className="mt-2 text-xs text-gray-500">Un tiret indique un champ fixe ou indisponible. Pour proposer un filtre privé, vérifiez sa publication dans « Critères personnalisés ». Le matching nécessite la fiche acheteur.</p>
      <div role="status" className="my-2 min-h-5 text-sm text-green-800">{locked ? 'Terminez la modification en cours avant de changer les écrans.' : saving ? 'Enregistrement…' : notice}</div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="max-h-[60vh] overflow-auto">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="sticky top-0 bg-white"><tr><th>Critère</th>
            {screens.map(s => <th key={s} className="px-1 py-3 text-center">{columns[s]}</th>)}
          </tr></thead>
          {Array.from(new Set(rows.map(r => r.category)), category => (
            <tbody key={category}>
              <tr><th colSpan={4} className="bg-gray-100 p-2">{category}</th></tr>
              {rows.filter(r => r.category === category).map(row => (
                <tr key={row.code} className="border-b border-gray-100 hover:bg-orange-50">
                  <th scope="row" className="break-words py-2 font-medium">{row.label}</th>
                  {screens.map(s => {
                    const value = enabled(row,s)
                    return <td key={s} className="text-center">
                      {value === null ? '—' : <label className="flex min-h-10 items-center justify-center">
                        <input type="checkbox" className="size-4 accent-orange-600" disabled={saving || locked}
                          aria-label={row.label+' · '+columns[s]} checked={value}
                          onChange={event => toggle(row,s,event.target.checked)} />
                      </label>}
                    </td>
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  )
}
