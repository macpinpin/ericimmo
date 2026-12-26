'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { PROPERTY_TYPE_LABELS } from '@/lib/criteria-core'
import type { Buyer, Match } from '@/lib/types'
import { Cell, type Line } from './MatchDetail'

function Contact({ phone, email, whatsapp }: { phone?: string | null; email?: string | null; whatsapp?: string | null }) {
  return <div className="relative z-10 flex flex-wrap gap-x-3 gap-y-1 text-xs text-blue-800">
    {phone && <a className="hover:underline" href={'tel:'+phone}>{phone}</a>}
    {whatsapp && <a className="text-green-700 hover:underline" href={'https://wa.me/'+whatsapp} target="_blank" rel="noopener">WhatsApp</a>}
    {email && <a className="break-all hover:underline" href={'mailto:'+email}>{email}</a>}
  </div>
}

export default function MatchBuyer({ match, mine, buyer }: { match: Match; mine: boolean; buyer?: Buyer }) {
  const own = mine && buyer?.agent_id === match.buyer_agent_id ? buyer : undefined
  const agent = mine ? null : match.buyer_agent
  const dialog = useRef<HTMLDialogElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (visible && !dialog.current?.open) dialog.current?.showModal()
  }, [visible])
  const title = useId()
  const request = useRef(0)
  const [lines,setLines] = useState<Line[] | null>(null)
  const [failed,setFailed] = useState(false)
  const heading = mine ? own?.name || 'Votre contact' : 'Contact d’un confrère'
  const types = own?.property_types ?? (own?.property_type ? [own.property_type] : [])
  const partner = agent && <div className="mt-2 border-t border-blue-100 pt-2">
    <p className="text-xs text-blue-700">Agent à contacter</p>
    <p className="mb-1 text-sm font-semibold text-gray-900">{agent.name}</p>
    <Contact phone={agent.phone} email={agent.contact_email || agent.email} whatsapp={agent.whatsapp}/>
  </div>

  async function open() {
    const current = ++request.current
    setLines(null)
    setFailed(false)
    setVisible(true)
    try {
      const {data,error} = await supabase.rpc('dev_match_detail',{p_match:match.id})
      if (error || !Array.isArray(data?.rows)) throw error
      if (request.current === current) setLines(data.rows)
    } catch {
      if (request.current === current) setFailed(true)
    }
  }

  return <div className="relative min-w-0 break-words rounded-xl bg-blue-50 p-3">
    <button type="button" aria-haspopup="dialog" aria-label={'Voir la fiche · '+heading} onClick={open}
      className="absolute inset-0 cursor-pointer rounded-xl hover:bg-blue-600/5 hover:ring-1 hover:ring-blue-400 focus-visible:outline-2 focus-visible:outline-blue-700" />
    <p className="mb-1 text-xs font-bold uppercase tracking-wide text-blue-700">{mine ? '👤 Votre contact' : '👤 Contact d’un confrère'}</p>
    {own ? <>
      <p className="text-sm font-semibold text-gray-900">{own.name}</p>
      <p className="mt-0.5 text-xs text-gray-600">{[types.map(t => PROPERTY_TYPE_LABELS[t] ?? t).join(' / '),
        own.budget_max && own.budget_max.toLocaleString('fr-FR')+' € max'].filter(Boolean).join(' · ')}</p>
    </> : <><p className="text-xs italic text-gray-600">{mine ? 'Fiche indisponible' : 'Identité et coordonnées confidentielles'}</p>{partner}</>}

    {visible && <dialog ref={dialog} aria-labelledby={title} onClose={() => { setVisible(false); request.current++; setLines(null) }}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}
      className="m-auto max-h-[88dvh] w-[min(40rem,94vw)] overflow-auto overscroll-contain rounded-2xl bg-white text-gray-900 shadow-xl backdrop:bg-gray-950/45">
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-gray-100 bg-white px-5 py-3">
        <h2 className="text-lg font-bold" id={title}>{heading}</h2>
        <button type="button" className="rounded-lg bg-gray-100 px-3 py-2 text-sm" onClick={()=>dialog.current?.close()}>Fermer</button>
      </header>
      <div className="p-5 text-sm">
        {own ? <div className="space-y-2 rounded-xl bg-blue-50 p-4">
          {own.company && <p className="font-semibold">{own.company}</p>}
          <Contact phone={own.phone} email={own.email}/>
          <p>Prospect {({hot:'chaud',warm:'tiède',cold:'froid'})[own.status]}</p>
          {own.notes && <p className="whitespace-pre-line">{own.notes}</p>}
        </div> : !mine && <div className="rounded-xl bg-blue-50 p-4">
          <p>Identité et coordonnées du contact confidentielles.</p>{partner}
        </div>}
        <h3 className="mb-2 mt-5 font-semibold">Critères de matching et priorités</h3>
        {failed ? <button type="button" onClick={open} className="underline">Critères indisponibles. Réessayer</button>
          : !lines ? <p role="status">Chargement des critères…</p>
          : !lines.length ? <p>Aucun critère actif</p>
          : <table className="w-full table-fixed text-left"><tbody>
              {lines.map(line => <tr key={line.code} className="border-t border-gray-100">
                <th scope="row" className="p-2 align-top font-medium">{line.label}</th>
                <Cell line={line} buyer/>
              </tr>)}
            </tbody></table>}
      </div>
    </dialog>}
  </div>
}
