'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import CriteriaManager from '@/components/CriteriaManager'
import SearchVisibility, { type ScreenRow } from '@/components/SearchVisibility'
import { DEFAULT_WEIGHTS, WEIGHT_CODES, readWeights } from '@/lib/criteria-core'
import { supabase } from '@/lib/supabase'

type Row = ScreenRow
type Fields = Record<string, string>
const notes: Record<string, string> = {
  type: 'Un type demandé différent exclut le bien.',
  district: 'Premier niveau de localisation.',
  concelho: 'Si le district correspond.',
  freguesia: 'Si le district et le concelho correspondent.',
  bedrooms: 'Nombre minimum demandé.',
  area: 'Surface brute privative ou, à défaut, surface utile.',
}
const fields = (rows: Row[]) => Object.fromEntries(rows.map(row => [row.code, String(row.match_weight)]))

function Scoring({ rows, reload, all }: { rows: Row[]; reload: () => void; all: Row[] }) {
  const [editing,setEditing] = useState(false)
  const [saved, setSaved] = useState(() => fields(rows))
  const [values, setValues] = useState<Fields>(() => fields(rows))
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const total = rows.reduce((sum, r) => sum + Number(values[r.code]), 0)
  const dirty = rows.some(r => saved[r.code] !== values[r.code])
  const invalid = rows.some(r => !/^\d{1,3}$/.test(values[r.code]) || Number(values[r.code]) > 100)
  const oddBudget = Number(values.budget) % 2 !== 0
  const difference = 100 - total
  const warning = invalid ? 'Utilisez des nombres entiers de 0 à 100.'
    : oddBudget ? 'Le budget doit être pair pour permettre le demi-score.'
    : difference > 0 ? `Il reste ${difference} point(s) à répartir.`
    : difference < 0 ? `Retirez ${-difference} point(s).` : ''

  function change(next: Fields) {
    setValues(next)
    setNotice('')
    setError('')
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (warning || !dirty || saving) return
    const numbers = (data: Fields) => Object.fromEntries(rows.map(r => [r.code,Number(data[r.code])]))
    setSaving(true)
    setError('')
    try {
      const result = await supabase.rpc('save_match_weights', {
        p_previous: numbers(saved), p_weights: numbers(values),
      })
      if (result.error) {
        setError(result.error.code === '40001' ? 'Le catalogue a changé. Rechargez la page avant de continuer.'
          : 'Enregistrement refusé. Vérifiez vos droits et les pondérations.')
        return
      }
      setSaved(values)
      setNotice('Pondérations enregistrées pour le prochain calcul de matching.')
    } catch {
      setError('Enregistrement impossible. Vérifiez votre connexion.')
    } finally { setSaving(false) }
  }

  const order: readonly string[] = WEIGHT_CODES
  const sorted = [...rows].sort((a,b) => Number(b.builtin)-Number(a.builtin) ||
    order.indexOf(a.code)-order.indexOf(b.code) || a.label.localeCompare(b.label,'fr'))
  return (
    <>
    <SearchVisibility rows={all} reload={reload} locked={dirty || saving || editing} />
    <form onSubmit={submit} className="rounded-2xl border border-gray-100 bg-white p-5 sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Pondérations du matching</h2>
        <output className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold tabular-nums ${warning ? 'bg-amber-100 text-amber-900' : 'bg-green-50 text-green-800'}`}>
          {invalid ? '—' : total} / 100
        </output>
      </div>
      <p className="mt-2 text-sm text-gray-600">Le seuil reste fixé à 60 points. Les changements s’appliquent à tous les agents au prochain calcul manuel.</p>
      <fieldset disabled={saving || editing} className="mt-4 divide-y divide-gray-100">
        {sorted.map(({code,label,builtin,match_paused}) => (
          <label key={code} className="flex items-center justify-between gap-3 py-3">
            <span className="min-w-0 break-words text-sm font-medium">{label}{match_paused && " (suspendu)"}
              <span className="mt-1 block text-xs font-normal text-gray-600">{!builtin || !order.includes(code)
                ? 'Obligatoire si demandé, même à zéro point.'
                : code === 'budget' ? `Tolérance de 15 % sur le maximum · ${oddBudget || invalid ? 'demi-score' : Number(values.budget)/2+' pts'}` : notes[code]}</span>
            </span>
            <span className="flex shrink-0 items-center gap-2 text-xs text-gray-500">
              <input aria-label={label} type="number" min="0" max="100" step={code==='budget'?2:1} required
                className="w-20 rounded-lg border border-gray-300 p-2 text-right text-base text-gray-900 focus:border-orange-500"
                value={values[code]} onChange={e=>change({...values,[code]:e.target.value})}/> pts
            </span>
          </label>
        ))}
      </fieldset>
      <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">
        Localisation · {invalid ? '—' : Number(values.district)+Number(values.concelho)+Number(values.freguesia)} pts.
        Les niveaux géographiques non précisés rapportent leurs points. Les critères personnalisés non demandés
        (« Pas important ») sont exclus du barème de la recherche. Le score est ramené sur 100.
      </p>
      <div aria-live="polite" className="mt-4 text-sm">
        {warning && <p className="text-amber-800">{warning}</p>}
        {notice && <p className="text-green-800">{notice}</p>}
        {error && <p role="alert" className="text-red-700">{error}</p>}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-4 text-sm font-medium">
        <button disabled={saving || !dirty || !!warning} className="rounded-lg bg-orange-600 px-4 py-2.5 text-white hover:bg-orange-700 disabled:bg-gray-200 disabled:text-gray-500">
          {saving ? 'Enregistrement…' : 'Enregistrer les pondérations'}
        </button>
        <button type="button" disabled={saving || editing} onClick={()=>change(fields(rows.map(row=>({...row,match_weight:DEFAULT_WEIGHTS[row.code as keyof typeof DEFAULT_WEIGHTS] ?? 0}))))}>
          Barème initial
        </button>
        {dirty && <button type="button" disabled={saving} onClick={()=>change(saved)}>Annuler</button>}
      </div>
    </form>
    {dirty ? <p className="text-sm text-gray-600">Enregistrez ou annulez les pondérations avant de modifier les critères personnalisés.</p>
      : <CriteriaManager onEditing={setEditing} onSaved={reload} />}
    </>
  )
}

export default function CriteriaPage() {
  const router = useRouter()
  const [version,setVersion] = useState(0)
  const [catalog,setCatalog] = useState<{rows: Row[]; key: number} | null>(null)
  const [failed,setFailed] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      const {data:{user}} = await supabase.auth.getUser()
      if (!active) return
      if (!user) return router.replace('/login')
      const agent = await supabase.from('agent_forms').select('superuser').eq('account_id',user.id).maybeSingle()
      if (!active) return
      if (!agent.data?.superuser) return router.replace('/dashboard')
      const result = await supabase.from('criteres').select('*').order('category').order('label')
      if (!active) return
      if (result.error) throw result.error
      readWeights(result.data.filter(r=>r.on_match))
      setCatalog({rows:result.data,key:version})
    }
    void load().catch(()=>{if(active) setFailed(true)})
    return ()=>{active=false}
  },[router,version])

  if (failed) return <p role="alert" className="p-8">Catalogue indisponible. Rechargez la page.</p>
  if (!catalog) return <p className="p-8">Chargement…</p>
  return (
    <main className="min-h-screen bg-gray-50 text-gray-900">
      <header className="border-b border-gray-100 bg-white px-6 py-4">
        <Link href="/dashboard/superuser" className="text-sm text-gray-600 hover:text-orange-700">← Dashboard SuperUser</Link>
      </header>
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8">
        <h1 className="text-2xl font-bold">Gestion des critères</h1>
        <Scoring key={catalog.key} all={catalog.rows} rows={catalog.rows.filter(r=>r.on_match)} reload={()=>setVersion(v=>v+1)} />
      </div>
    </main>
  )
}
