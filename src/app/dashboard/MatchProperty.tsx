'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { PropertyFacts, TYPE_LABELS } from '@/components/PropertyFacts'
import { useCriteria } from '@/lib/property-criteria'
import type { Property } from '@/lib/types'
import PropertyPartners from './PropertyPartners'

export default function MatchProperty({ property: p, onClose, onPartnersChanged }: {
  property: Property
  onClose: () => void
  onPartnersChanged?: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [index, setIndex] = useState(0)
  const { criteria, error, reload } = useCriteria()
  const images = p.images ?? []
  const price = p.price.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })

  useEffect(() => {
    dialog.current?.showModal()
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [])

  function move(step: number) {
    setIndex(i => (i + step + images.length) % images.length)
  }

  return (
    <dialog ref={dialog} aria-labelledby={title} onClose={onClose}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}
      onKeyDown={event => {
        if (images.length < 2 || event.target instanceof HTMLSelectElement) return
        if (event.key === 'ArrowLeft') move(-1)
        if (event.key === 'ArrowRight') move(1)
      }}
      className="m-auto max-h-[90dvh] w-[min(48rem,94vw)] overflow-auto overscroll-contain rounded-2xl bg-white text-gray-900 shadow-xl backdrop:bg-gray-950/55">
      <div>
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-gray-100 bg-white px-5 py-3">
          <h2 id={title} className="break-words text-lg font-bold">{p.title}</h2>
          <button type="button" className="rounded-lg bg-gray-100 px-3 py-2 text-sm hover:bg-gray-200"
            onClick={() => dialog.current?.close()}>Fermer</button>
        </header>
        {images.length > 0 && <div className="relative bg-gray-950">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="h-[min(42dvh,26rem)] w-full object-contain" src={images[index]} alt={p.title+' · photo '+(index+1)} />
          {images.length > 1 && <>
            <button type="button" aria-label="Photo précédente" onClick={() => move(-1)}
              className="absolute left-3 top-1/2 size-10 -translate-y-1/2 rounded-full bg-black/60 text-2xl text-white">‹</button>
            <button type="button" aria-label="Photo suivante" onClick={() => move(1)}
              className="absolute right-3 top-1/2 size-10 -translate-y-1/2 rounded-full bg-black/60 text-2xl text-white">›</button>
            <span aria-live="polite" className="absolute bottom-3 right-3 rounded-full bg-black/60 px-3 py-1 text-xs text-white">{index+1} / {images.length}</span>
          </>}
        </div>}
        <div className="p-5">
          <p className="text-2xl font-bold">{price}</p>
          <p className="mb-5 text-sm text-gray-600">{[TYPE_LABELS[p.type]?.fr, p.location, p.ref && 'Réf. '+p.ref, p.is_offmarket && 'Off-market'].filter(Boolean).join(' · ')}</p>
          {onPartnersChanged && <PropertyPartners key={p.id} propertyId={p.id} onChange={onPartnersChanged} />}
          <PropertyFacts p={p} lang="fr" criteria={criteria.filter(c => !c.builtin)} />
          {error && <button type="button" onClick={reload} className="underline">Recharger les caractéristiques</button>}
          {p.description && <p className="whitespace-pre-line break-words text-sm leading-relaxed text-gray-700">{p.description}</p>}
        </div>
      </div>
    </dialog>
  )
}
