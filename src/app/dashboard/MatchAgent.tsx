'use client'

import { useId, useRef } from 'react'
import type { Match } from '@/lib/types'

export default function MatchAgent({ agent }: { agent: Match['seller_agent'] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const phone = agent?.phone?.trim()
  const whatsapp = agent?.whatsapp?.replace(/\D/g, '').replace(/^00/, '')
  const email = agent?.contact_email?.trim() || agent?.email?.trim()
  const link = 'font-medium text-blue-700 underline underline-offset-2'

  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}
      className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs font-semibold text-green-800 hover:bg-green-100">
      Contacter le confrère
    </button>
    <dialog ref={dialog} aria-labelledby={title}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}
      className="m-auto max-h-[90dvh] w-[min(26rem,94vw)] overflow-auto overscroll-contain rounded-2xl bg-white text-gray-900 shadow-xl backdrop:bg-gray-950/55">
      <div className="p-5 text-sm [overflow-wrap:anywhere]">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id={title} className="text-lg font-bold">Contacter le confrère</h2>
          <button type="button" onClick={() => dialog.current?.close()}
            className="rounded-lg bg-gray-100 px-3 py-2 hover:bg-gray-200">Fermer</button>
        </div>
        {agent ? <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-4">
          <dt className="text-gray-500">Nom</dt>
          <dd className="font-semibold">{agent.name?.trim() || 'Non renseigné'}</dd>
          <dt className="text-gray-500">Agence</dt>
          <dd>{agent.agency?.trim() || 'Non renseignée'}</dd>
          <dt className="text-gray-500">Téléphone</dt>
          <dd>{phone ? <a className={link} href={'tel:' + phone.replace(/[^+\d]/g, '')}>{phone}</a> : 'Non renseigné'}</dd>
          <dt className="text-gray-500">WhatsApp</dt>
          <dd>{whatsapp ? <a className={link} href={'https://wa.me/' + whatsapp} target="_blank" rel="noopener noreferrer">+{whatsapp}</a> : 'Non renseigné'}</dd>
          <dt className="text-gray-500">E-mail</dt>
          <dd>{email ? <a className={link} href={'mailto:' + email}>{email}</a> : 'Non renseigné'}</dd>
        </dl> : <p>Les coordonnées de ce confrère sont indisponibles.</p>}
      </div>
    </dialog>
  </>
}
