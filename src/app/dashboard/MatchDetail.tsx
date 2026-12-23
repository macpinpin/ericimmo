'use client'

import { useId, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { PROPERTY_TYPE_LABELS, type CriteriaValues } from '@/lib/criteria-core'
import type { Match } from '@/lib/types'

type Value = CriteriaValues[string] | null
type Line = {
  code: string
  label: string
  unit: string | null
  wanted: Value
  actual: Value
  buyerVisible: boolean
  propertyVisible: boolean
  buyerPriority: number | null
  propertyPriority: number | null
  earned: number
  possible: number
}
type Detail = { rows: Line[]; earned: number; possible: number; tie: number | null }

const number = new Intl.NumberFormat('fr-FR',{maximumFractionDigits: 5})
const percent = new Intl.NumberFormat('fr-FR',{style:'percent',maximumFractionDigits:2})
const levels = ['','Obligatoire','Important','Intéressant']
const colors = ['','bg-green-100 text-green-900','bg-orange-100 text-orange-900','bg-red-100 text-red-900']

function format(value: Value, row: Line): string {
  if (value == null) return 'Non renseigné'
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non'
  if (Array.isArray(value)) return value.map(v => format(v,row)).join(row.code === 'type' ? ' ou ' : ', ')
  if (typeof value === 'string') return row.code === 'type' ? PROPERTY_TYPE_LABELS[value] ?? value : value
  if (typeof value === 'number') return (row.code==='ano_construcao' ? String(value) : number.format(value)) + (row.unit ? ' '+row.unit : '')
  if (value.min != null && value.max != null) return number.format(value.min)+' à '+format(value.max,row)
  if (value.min != null) return '≥ '+format(value.min,row)
  return value.max != null ? '≤ '+format(value.max,row) : 'Non renseigné'
}

function Cell({line, buyer}: {line: Line; buyer: boolean}) {
  const visible = buyer ? line.buyerVisible : line.propertyVisible
  const level = buyer ? line.buyerPriority : line.propertyPriority
  return <td className="min-w-0 break-words p-2 align-top">
    <span className="mb-1 block text-xs text-gray-500 sm:hidden">{buyer ? 'Acheteur' : 'Bien'}</span>
    {visible ? format(buyer ? line.wanted : line.actual,line) : <em className="text-gray-500">Confidentiel</em>}
    {level != null && <div className={'mt-1 w-fit rounded-md px-2 py-1 text-xs font-medium '+colors[level]}>
      {level} · {levels[level]}
    </div>}
  </td>
}

export default function MatchDetail({match}: {match: Match}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const request = useRef(0)
  const [detail,setDetail] = useState<Detail | null>(null)
  const [failed,setFailed] = useState(false)
  const listed = match.priority_ratio ?? match.score / 100
  const satisfied = detail?.rows.filter(row => row.earned > 0).length
  const ratio = detail?.possible ? detail.earned / detail.possible : 0
  async function load() {
    const current = ++request.current
    setDetail(null)
    setFailed(false)
    if (!dialog.current?.open) dialog.current?.showModal()
    try {
      const {data,error} = await supabase.rpc('dev_match_detail',{p_match:match.id})
      if (error || !data) throw error
      if (current === request.current) setDetail(data)
    } catch {
      if (current === request.current) setFailed(true)
    }
  }

  return <>
    <button type="button" aria-haspopup="dialog" onClick={load}
      className="rounded-lg border border-orange-200 bg-white px-3 py-2 text-xs font-semibold text-orange-800 hover:bg-orange-50">
      Détail du calcul
    </button>
    <dialog ref={dialog} aria-labelledby={title} onClose={()=>{ request.current++ }}
      className="m-auto max-h-[88dvh] w-[min(48rem,94vw)] overflow-auto rounded-2xl bg-white text-gray-900 shadow-xl backdrop:bg-gray-950/45">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-gray-100 bg-white px-4 py-3">
        <h2 className="text-lg font-bold" id={title}>Détail du calcul</h2>
        <button type="button" className="rounded-lg bg-gray-100 px-3 py-2 text-sm" onClick={()=>dialog.current?.close()}>Fermer</button>
      </header>
      <div className="p-4 text-sm">
        {failed ? <p role="alert">Détail indisponible. <button className="underline" type="button" onClick={load}>Réessayer</button></p>
          : !detail ? <p role="status">Chargement du calcul…</p> : <>
          <div className="mb-3 rounded-xl bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{detail.earned} points obtenus sur {detail.possible}</strong>
              <strong className="text-2xl">{detail.possible ? percent.format(ratio) : 'Aucun critère'}</strong>
            </div>
            <p className="mt-1 text-sm text-gray-700">Critères satisfaits · {satisfied}/{detail.rows.length}</p>
            {(Math.abs(listed-ratio)>1e-10 || (match.criteria_total != null && (match.criteria_total !== detail.rows.length || match.criteria_satisfied !== satisfied))) && <p className="mt-2 text-amber-900">La liste indique {percent.format(listed)}. Ce détail utilise les valeurs actuelles. Relancez le matching pour mettre la liste à jour.</p>}
            <p className="mt-2 text-xs text-gray-600">Chaque critère de l’acheteur vaut 3 points si obligatoire, 2 si important et 1 si intéressant. Un critère non satisfait rapporte 0 point.</p>
          </div>
          {detail.rows.length>0 && <table className="block w-full table-fixed text-left sm:table">
            <thead className="hidden text-xs text-gray-600 sm:table-header-group">
              <tr>
                <th className="p-2">Critère</th>
                <th className="p-2">Acheteur</th>
                <th className="p-2">Bien</th>
                <th scope="col" className="w-20 p-2 text-center">Satisfait</th>
                <th className="w-20 p-2 text-right">Points</th>
              </tr>
            </thead>
            <tbody className="block sm:table-row-group">
              {detail.rows.map(row=><tr key={row.code} className="grid grid-cols-2 border-t border-gray-100 py-2 sm:table-row">
                <th scope="row" className="break-words p-2 align-top font-medium">{row.label}</th>
                <Cell line={row} buyer/><Cell line={row} buyer={false}/>
                <td className="col-start-2 row-start-1 justify-self-start p-2 text-center align-top">
                  <span role="img" aria-label={row.earned > 0 ? 'Critère satisfait' : 'Critère non satisfait'}>
                    {row.earned > 0 ? '✅' : '❌'}
                  </span>
                </td>
                <td className="col-start-2 row-start-1 p-2 pl-9 text-right align-top sm:pl-2">
                  <span className={'font-semibold tabular-nums '+(row.earned ? 'text-green-800':'text-red-700')}>
                    {row.earned} / {row.possible}<span className="sm:hidden"> pts</span>
                  </span>
                </td>
              </tr>)}
            </tbody>
          </table>}
          <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-600">Les priorités du bien servent uniquement à départager les scores égaux.{detail.tie != null && ' Total de départage du bien · '+detail.tie+' pts.'}</p>
          {match.buyer_agent_id !== match.seller_agent_id &&
            <p className="mt-2 text-xs text-gray-500">L’identité et les coordonnées de l’acheteur ne sont pas partagées.
              {detail.rows.some(r=>!r.buyerVisible || !r.propertyVisible) && " Les champs de texte libre du confrère sont masqués."}</p>}
        </>}
      </div>
    </dialog>
  </>
}
