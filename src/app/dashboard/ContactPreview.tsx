'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { PROPERTY_TYPE_LABELS } from '@/lib/criteria-core'
import type { Buyer } from '@/lib/types'

export function Contact({ phone, email, whatsapp }: { phone?: string | null; email?: string | null; whatsapp?: string | null }) {
  return <div className="relative z-10 flex flex-wrap gap-x-3 gap-y-1 text-xs text-blue-800">
    {phone && <a className="hover:underline" href={'tel:'+phone}>{phone}</a>}
    {whatsapp && <a className="text-green-700 hover:underline" href={'https://wa.me/'+whatsapp} target="_blank" rel="noopener">WhatsApp</a>}
    {email && <a className="break-all hover:underline" href={'mailto:'+email}>{email}</a>}
  </div>
}

export function ContactSummary({ own }: { own: Buyer }) {
  return <div className="space-y-2 rounded-xl bg-blue-50 p-4">
    {own.company && <p className="font-semibold">{own.company}</p>}
    <Contact phone={own.phone} email={own.email}/>
    <p>Prospect {({hot:'chaud',warm:'tiède',cold:'froid'})[own.status]}</p>
    {own.notes && <p className="whitespace-pre-line">{own.notes}</p>}
  </div>
}

function range(min: number | null, max: number | null, unit: string) {
  const format = (n: number) => n.toLocaleString('fr-FR') + ' ' + unit
  if (min != null && max != null) return format(min) + ' – ' + format(max)
  if (min != null) return 'À partir de ' + format(min)
  if (max != null) return 'Jusqu’à ' + format(max)
}

export default function ContactPreview({ buyer, onClose }: { buyer: Buyer; onClose: () => void }) {
  const types = buyer.property_types?.length ? buyer.property_types : buyer.property_type ? [buyer.property_type] : []
  const details = [
    ['Nationalité', buyer.nationality],
    ['Dernier contact', buyer.last_contact && new Date(buyer.last_contact).toLocaleDateString('fr-FR')],
    ['Biens recherchés', types.map(t => PROPERTY_TYPE_LABELS[t] ?? t).join(' / ')],
    ['Localisation', [buyer.district, buyer.concelho, buyer.freguesia].filter(Boolean).join(' › ')],
    ['Budget', range(buyer.budget_min, buyer.budget_max, '€')],
    ['Surface', range(buyer.area_min, buyer.area_max, 'm²')],
    ['Chambres minimum', buyer.bedrooms_min?.toString()],
  ]
  return <PersonDialog name={buyer.name} onClose={onClose} details={details}>
    <ContactSummary own={buyer}/>
  </PersonDialog>
}

type Details = (string | null | undefined)[][]
type Person = {
  name: string
  phone?: string | null
  email?: string | null
  agency?: string | null
  notes?: string | null
  details?: Details
  properties?: string[]
}

export function PersonPreview({ name, phone, email, agency, notes, details, properties }: Person) {
  const [visible, setVisible] = useState(false)
  return <>
    <button type="button" aria-haspopup="dialog" aria-label={'Voir la fiche · ' + name}
      onClick={() => setVisible(true)}
      className="absolute inset-0 cursor-pointer rounded-lg hover:bg-orange-500/5 focus-visible:outline-2 focus-visible:outline-orange-700" />
    {visible && <PersonDialog name={name} onClose={() => setVisible(false)} details={details}>
      {(agency || phone || email || notes) && <div className="space-y-2 rounded-xl bg-blue-50 p-4">
        {agency && <p className="font-semibold">{agency}</p>}
        <Contact phone={phone} email={email}/>
        {notes && <p className="whitespace-pre-line">{notes}</p>}
      </div>}
      {properties && <section className="mt-4">
        <h3 className="font-semibold">{properties.length ? 'Mes biens liés' : 'Aucun bien lié'}</h3>
        <ul className="divide-y divide-gray-100">
          {properties.map((label, index) => <li key={index} className="py-2">{label}</li>)}
        </ul>
      </section>}
    </PersonDialog>}
  </>
}

function PersonDialog({ name, onClose, details = [], children }: {
  name: string; onClose: () => void; details?: Details; children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} aria-labelledby={title} onClose={onClose}
    onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}
    className="m-auto max-h-[88dvh] w-[min(32rem,94vw)] overflow-auto overscroll-contain rounded-2xl bg-white text-gray-900 shadow-xl backdrop:bg-gray-950/45 [overflow-wrap:anywhere]">
    <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-gray-100 bg-white px-5 py-3">
      <h2 className="text-lg font-bold" id={title}>{name}</h2>
      <button type="button" className="shrink-0 rounded-lg bg-gray-100 px-3 py-2 text-sm hover:bg-gray-200"
        onClick={() => dialog.current?.close()}>Fermer</button>
    </header>
    <div className="p-4 text-sm sm:p-5">
      {children}
      <dl className="divide-y divide-gray-100">
        {details.map(([label, value]) => value && <div key={label} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3">
          <dt className="text-gray-700">{label}</dt>
          <dd className="font-semibold">{value}</dd>
        </div>)}
      </dl>
    </div>
  </dialog>
}
