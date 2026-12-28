'use client'

import { useState, useRef, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { hdImage } from '@/lib/hd-image'
import type { Property } from '@/lib/types'
import { PROPERTY_TYPES, PROPERTY_TYPE_LABELS, useCriteria, propertyCriteriaForSave, type CriteriaValues } from '@/lib/property-criteria'
import CriteriaFields from '@/components/CriteriaFields'
import PropertyPartners from './PropertyPartners'
import { PriorityRow, LocationRows } from '@/components/PriorityRow'
import { importListing, listingToPrefill, missingAfterImport, type ImportedListing, type PropertyPrefill } from '@/lib/import-listing'

export type { PropertyPrefill }

/** Message affiché après un import, pour guider la vérification. */
function importSummary(l: ImportedListing) {
  const missing = missingAfterImport(l)
  return {
    source: l.source,
    photos: l.images.length,
    notes: [
      ...(missing.length ? [`Non trouvé dans l'annonce : ${missing.join(', ')} — à compléter à la main.`] : []),
      ...l.remarques,
    ],
  }
}

type Props = {
  agentId: string
  property: Property | null
  onSaved: (p: Property) => void
  onClose: () => void
  /** Affiché dans une page (dossier du bien) plutôt qu'en fenêtre. */
  inline?: boolean
  /** Valeurs proposées pour un nouveau bien (issues du CMI). */
  prefill?: PropertyPrefill
  /** Annonce déjà importée (depuis le dossier) : ses valeurs priment sur `prefill`. */
  imported?: ImportedListing | null
}

export default function PropertyForm({ agentId, property, onSaved, onClose, inline = false, prefill: basePrefill = {}, imported = null }: Props) {
  // Ne pas écraser le CMI avec les champs absents de l’import, ni rétablir les champs effacés d’un bien existant.
  const importedFields = imported ? Object.entries(listingToPrefill(imported)).filter(([, value]) => value !== undefined) : []
  const prefill: PropertyPrefill = property ? {} : { ...basePrefill, ...Object.fromEntries(importedFields) }
  const [uploadedImages, setUploadedImages] = useState<string[]>(property?.images || prefill.images || [])
  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [dragSortIdx, setDragSortIdx] = useState<number | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [translating, setTranslating] = useState(false)
  const [translations, setTranslations] = useState<{ title?: Record<string, string>; description?: Record<string, string> }>(
    property?.translations || {}
  )

  const devImport = process.env.NEXT_PUBLIC_APP_ENV === 'dev'
  const [pasted,setPasted] = useState('')
  const [importUrl, setImportUrl] = useState('')
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState('')
  const [importInfo, setImportInfo] = useState<ReturnType<typeof importSummary> | null>(imported && !property ? importSummary(imported) : null)

  const [error, setError] = useState('')
  const [hidden, setHidden] = useState<Set<string> | null>(null)
  useEffect(() => {
    let active = true
    supabase.from('criteres').select('code').eq('builtin',true).eq('on_property',false).then(({data,error}) => {
      if (!active) return
      if (error) setError('Impossible de charger les critères. Rechargez la page.')
      else setHidden(new Set(data.map(row => row.code)))
    })
    return () => { active = false }
  }, [])

  const [form, setForm] = useState({
    title: property?.title || prefill.title || '',
    description: property?.description || prefill.description || '',
    price: property?.price?.toString() || prefill.price || '',
    type: property?.type || (prefill.type as Property['type']) || 'villa',
    status: property?.status || 'active',
    location: property?.location || prefill.location || '',
    district: property?.district || prefill.district || '',
    concelho: property?.concelho || prefill.concelho || '',
    freguesia: property?.freguesia || prefill.freguesia || '',
    area_bruta_privativa: property?.area_bruta_privativa?.toString() || prefill.area_bruta_privativa || '',
    area_bruta_dependente: property?.area_bruta_dependente?.toString() || prefill.area_bruta_dependente || '',
    area_utile: property?.area_utile?.toString() || prefill.area_utile || '',
    plot: property?.plot?.toString() || prefill.plot || '',
    bedrooms: property?.bedrooms?.toString() || prefill.bedrooms || '',
    bathrooms: property?.bathrooms?.toString() || prefill.bathrooms || '',
    ano_construcao: property?.ano_construcao?.toString() ?? '',
    images: property?.images?.join('\n') || '',
    matterport_url: property?.matterport_url || prefill.matterport_url || '',
    video_url: property?.video_url || prefill.video_url || '',
    ref: property?.ref || prefill.ref || '',
  })
  const [isOffmarket, setIsOffmarket] = useState(property?.is_offmarket ?? false)
  const catalogue = useCriteria()
  const [criteria, setCriteria] = useState<CriteriaValues>(property?.criteria ?? imported?.criteria ?? {})

  async function uploadFiles(files: FileList | File[]) {
    setUploading(true)
    const urls: string[] = []
    const failed: string[] = []
    setError('')
    for (const original of Array.from(files)) {
      try {
        const file = await hdImage(original)
        const ext = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1]
        const path = `${agentId}/${crypto.randomUUID()}.${ext}`
        const bucket = supabase.storage.from('property-images')
        const { error } = await bucket.upload(path, file, { contentType: file.type })
        if (error) throw error
        urls.push(bucket.getPublicUrl(path).data.publicUrl)
      } catch {
        failed.push(original.name)
      }
    }
    if (failed.length) setError('Photos non chargées : ' + failed.join(', '))
    setUploadedImages(prev => [...prev, ...urls])
    setUploading(false)
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragOver(false)
    if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files)
  }

  function removeImage(url: string) {
    setUploadedImages(prev => prev.filter(u => u !== url))
  }

  function handleSortDragStart(idx: number) {
    setDragSortIdx(idx)
  }

  function handleSortDragOver(e: React.DragEvent, idx: number) {
    e.preventDefault()
    if (dragSortIdx === null || dragSortIdx === idx) return
    setUploadedImages(prev => {
      const next = [...prev]
      const [moved] = next.splice(dragSortIdx, 1)
      next.splice(idx, 0, moved)
      return next
    })
    setDragSortIdx(idx)
  }

  function handleSortDragEnd() {
    setDragSortIdx(null)
  }
  const [loading, setLoading] = useState(false)

  function set(field: string, value: string) {
    setForm(prev => ({ ...prev, [field]: value }))
  }

  async function handleImport() {
    if (!importUrl.trim()) return
    setImporting(true)
    setImportError('')
    setImportInfo(null)
    try {
      const listing = await importListing(importUrl.trim(), pasted)
      if (property && listing.ref && form.ref && form.ref !== listing.ref) throw new Error('Référence différente de ce bien.')
      if (listing.criteria) setCriteria(prev => ({ ...prev, ...listing.criteria }))
      const pf = listingToPrefill(listing)
      setForm(prev => {
        const next = { ...prev }
        for (const [k, v] of Object.entries(pf)) {
          if (k !== 'images' && typeof v === 'string' && v && k in next && (!property || !next[k as keyof typeof next])) (next as Record<string, string>)[k] = v
        }
        return next
      })
      if (listing.images.length) setUploadedImages(prev => [...prev, ...listing.images.filter(u => !prev.includes(u))])
      setImportInfo(importSummary(listing))
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Erreur inconnue')
    } finally {
      setImporting(false)
    }
  }

  async function translateDescription() {
    if (!form.description || !form.title) {
      setError('Remplissez le titre et la description avant de traduire.')
      return
    }
    setTranslating(true)
    setError('')
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: form.description, title: form.title }),
    })
    const text = await res.text()
    let data: { translations?: Property['translations']; error?: string }
    try { data = JSON.parse(text) } catch { setError('Erreur serveur : ' + text.slice(0, 200)); setTranslating(false); return }
    if (data.translations?.title && data.translations?.description) {
      setTranslations(data.translations)
    } else {
      setError('Erreur de traduction : ' + (data.error || 'inconnue'))
    }
    setTranslating(false)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!hidden || catalogue.loading || catalogue.error) return setError('Critères indisponibles. Rechargez la page.')
    setLoading(true)
    setError('')

    const images = uploadedImages

    const payload = {
      agent_id: agentId,
      title: form.title,
      description: form.description || null,
      price: parseFloat(form.price),
      type: form.type,
      status: form.status,
      location: form.location,
      district: form.district || null,
      concelho: form.concelho || null,
      freguesia: form.freguesia || null,
      area_bruta_privativa: form.area_bruta_privativa ? parseFloat(form.area_bruta_privativa) : null,
      area_bruta_dependente: form.area_bruta_dependente ? parseFloat(form.area_bruta_dependente) : null,
      area_utile: form.area_utile ? parseFloat(form.area_utile) : null,
      plot: form.plot ? parseFloat(form.plot) : null,
      bedrooms: form.bedrooms ? Number(form.bedrooms) : null,
      bathrooms: form.bathrooms ? Number(form.bathrooms) : null,
      ano_construcao: form.ano_construcao ? Number(form.ano_construcao) : null,
      images,
      matterport_url: form.matterport_url || null,
      video_url: form.video_url || null,
      ref: form.ref || null,
      is_offmarket: isOffmarket,
      translations: Object.keys(translations).length > 0 ? translations : null,
    }

    const result = await supabase.rpc('save_property', {
      p_id: property?.id ?? null,
      p_values: payload,
      p_criteria: propertyCriteriaForSave(criteria, catalogue.criteria, form.type),
    }).single<Property>()

    if (result.error) {
      setError(result.error.message)
    } else {
      onSaved(result.data)
    }
    setLoading(false)
  }

  const inputClass = "w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-400 transition-colors"
  const labelClass = "block text-sm font-medium text-gray-700 mb-1"

  const shell = (children: React.ReactNode) => inline
    ? <div className="bg-white rounded-2xl border border-gray-100">{children}</div>
    : (
      <div className="fixed inset-0 bg-black/50 z-50 flex items-start justify-center p-4 overflow-y-auto">
        <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl my-8">{children}</div>
      </div>
    )

  return shell(
    <>
        <div className="flex items-center justify-between p-6 border-b border-gray-100">
          <h2 className="text-lg font-bold text-gray-900">
            {property ? 'Modifier le bien' : 'Ajouter un bien'}
          </h2>
          {!inline && <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl">✕</button>}
        </div>

        {devImport && property && property.agent_id === agentId && <div className="px-6">
          <PropertyPartners key={property.id} propertyId={property.id} />
        </div>}
        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-5">
          {/* Import depuis un lien */}
          {(!property || devImport) && (
            <div className="bg-purple-50 border border-purple-100 rounded-xl p-4">
              <label className={labelClass}>Importer depuis un lien (idealista, Imovirtual, SAFTI...)</label>
              <div className="flex gap-2 mt-1">
                <input
                  className={inputClass}
                  value={importUrl}
                  onChange={e => { setImportUrl(e.target.value); setPasted('') }}
                  placeholder="https://www.idealista.pt/imovel/..."
                />
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={importing || !importUrl}
                  className="bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-semibold px-5 py-3 rounded-xl transition-colors text-sm whitespace-nowrap"
                >
                  {importing ? '⏳ Lecture… (jusqu\'à 1 min)' : '✨ Importer'}
                </button>
              </div>
              {devImport && <details className="mt-2 text-sm"><summary>Importer une copie de la page Idealista</summary>
                <textarea className="w-full border rounded p-2" placeholder="Texte de l’annonce et liens des photos" value={pasted} onChange={e=>setPasted(e.target.value)}
                  onPaste={e=>{
                    const html = e.clipboardData.getData('text/html')
                    const links = html.match(/https:\/\/img\d+\.idealista\.com\/blur\/WEB_DETAIL[^" <>]+/gi)
                    if (links?.length) {
                      e.preventDefault()
                      setPasted(e.clipboardData.getData('text/plain')+'\n'+links.join('\n'))
                    }
                  }} />
              </details>}
              <p className="text-xs text-purple-600 mt-2">{property ? 'Les champs vides seront complétés, les critères détectés et les photos ajoutés. Vérifiez avant d’enregistrer.' : 'Vérifiez les champs et les photos avant d’ajouter le bien.'}</p>
              {importError && <p className="text-red-500 text-xs mt-2">{importError}</p>}
            </div>
          )}
          {importInfo && (
            <div className="bg-green-50 border border-green-100 rounded-xl p-4 text-sm text-green-800">
              <p className="font-semibold">✅ Annonce importée : champs pré-remplis{importInfo.photos ? ` et ${importInfo.photos} photo${importInfo.photos > 1 ? 's' : ''} récupérée${importInfo.photos > 1 ? 's' : ''}` : ''}.</p>
              <p className="text-xs mt-1">Vérifiez chaque champ, retirez les photos inutiles (plans, logos…) et remettez-les dans l&apos;ordre, puis enregistrez.</p>
              {importInfo.notes.length > 0 && (
                <ul className="mt-2 text-xs text-amber-700 list-disc pl-5 space-y-0.5">
                  {importInfo.notes.map((n, i) => <li key={i}>{n}</li>)}
                </ul>
              )}
              <a href={importInfo.source} target="_blank" rel="noopener noreferrer" className="text-xs text-green-700 underline mt-2 inline-block">Ouvrir l&apos;annonce d&apos;origine</a>
            </div>
          )}

          {/* Titre */}
          <div>
            <label className={labelClass}>Titre *</label>
            <input className={inputClass} value={form.title} onChange={e => set('title', e.target.value)} required placeholder="Ex: Villa avec piscine à Carvoeiro" />
          </div>

          {/* Type + Statut */}
          <div className="@container">
            <PriorityRow code="type" title="Type de bien" fixed filled clear={()=>{}}>
              <select aria-label="Type de bien" className={inputClass} value={form.type} onChange={e => set('type', e.target.value)}>
                {PROPERTY_TYPES.map(type => <option key={type} value={type}>{PROPERTY_TYPE_LABELS[type]}</option>)}
              </select>
            </PriorityRow>
            <div>
              <label className={labelClass}>Statut</label>
              <select className={inputClass} value={form.status} onChange={e => set('status', e.target.value)}>
                <option value="active">Actif</option>
                <option value="draft">Brouillon</option>
                <option value="sold">Vendu</option>
              </select>
            </div>
          </div>

          {/* Off-market toggle */}
          <button
            type="button"
            onClick={() => setIsOffmarket(v => !v)}
            className={`flex items-center gap-3 px-4 py-3 rounded-xl border-2 transition-all text-sm font-semibold ${isOffmarket ? 'border-amber-400 bg-amber-50 text-amber-700' : 'border-gray-200 text-gray-400 hover:border-gray-300'}`}
          >
            <span className={`w-10 h-6 rounded-full flex items-center transition-all ${isOffmarket ? 'bg-amber-400' : 'bg-gray-200'}`}>
              <span className={`w-5 h-5 rounded-full bg-white shadow transition-all mx-0.5 ${isOffmarket ? 'translate-x-4' : ''}`} />
            </span>
            🔒 Bien off-market — non visible sur le site public, participe au matching
          </button>

          {/* Prix + Réf */}
          <div className="@container">
            <PriorityRow code="budget" title="Prix (€)" fixed filled={!!form.price} clear={()=>{}}>
              <input aria-label="Prix" className={inputClass} type="number" min="0" step="0.01" value={form.price} onChange={e => set('price', e.target.value)} required placeholder="350000" />
            </PriorityRow>
            <div>
              <label className={labelClass}>Référence</label>
              <input className={inputClass} value={form.ref} onChange={e => set('ref', e.target.value)} placeholder="SAFTI:007718" />
            </div>
          </div>

          {/* Localisation */}
          <div>
            <label className={labelClass}>Localisation (affichée sur l’annonce) *</label>
            <input className={inputClass} value={form.location} onChange={e => set('location', e.target.value)} required placeholder="Carvoeiro, Lagoa, Algarve" />
          </div>

          <LocationRows form={form} set={set} input={inputClass}/>
          <div className="@container">
            <p className="mb-2 text-xs text-gray-500">La surface brute privative ou, à défaut, la surface utile détermine la superficie.</p>
            {([
              ['area_bruta_privativa','Surface brute privative (m²)'],
              ['area_bruta_dependente','Surface brute dépendante (m²)'],
              ['area_utile','Surface utile (m²)'],
              ['plot','Terrain (m²)'],
              ['bedrooms','Chambres'],
              ['bathrooms','Salles de bain'],
              ['ano_construcao','Année de construction'],
            ] as const).map(([code,title])=>hidden && !hidden.has(code) && (
              <PriorityRow key={code} code={code} title={title} filled={form[code]!==''} clear={()=>set(code,'')}>
                <input aria-label={title} className={inputClass} type="number" min={code==='ano_construcao'?1:0}
                  max={code==='ano_construcao'?9999:undefined} step={code.startsWith('area_')||code==='plot'?'any':1}
                  value={form[code]} onChange={e=>set(code,e.target.value)}/>
              </PriorityRow>
            ))}
          </div>
          <CriteriaFields mode="property" catalogue={catalogue} propertyType={form.type} values={criteria} onChange={setCriteria} />

          {/* Photos */}
          <div>
            <label className={labelClass}>Photos</label>
            <div
              className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${dragOver ? 'border-orange-400 bg-orange-50' : 'border-gray-200 hover:border-orange-300'}`}
              onDragOver={e => { e.preventDefault(); setDragOver(true) }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={e => e.target.files && uploadFiles(e.target.files)}
              />
              {uploading ? (
                <p className="text-orange-500 font-medium">Upload en cours…</p>
              ) : (
                <>
                  <p className="text-3xl mb-2">📸</p>
                  <p className="text-gray-500 text-sm font-medium">Glissez vos photos ici</p>
                  <p className="text-gray-500 text-xs mt-1">ou cliquez pour les sélectionner · Réduction HD automatique</p>
                </>
              )}
            </div>
            {uploadedImages.length > 0 && (
              <div className="mt-3">
                <p className="text-xs text-gray-400 mb-2">📌 Glissez pour changer l’ordre · {uploadedImages.length} photo{uploadedImages.length > 1 ? 's' : ''} · La 1ère sera la photo principale</p>
                <div className="grid grid-cols-4 gap-2">
                  {uploadedImages.map((url, i) => (
                    <div
                      key={url}
                      draggable
                      onDragStart={() => handleSortDragStart(i)}
                      onDragOver={e => handleSortDragOver(e, i)}
                      onDragEnd={handleSortDragEnd}
                      className={`relative group cursor-grab active:cursor-grabbing rounded-lg overflow-hidden ${dragSortIdx === i ? 'opacity-50 ring-2 ring-orange-400' : ''}`}
                    >
                      <img src={url} alt={`Photo ${i + 1} du bien`} className="w-full h-20 object-cover" />
                      <span className="absolute top-1 left-1 bg-black/60 text-white text-xs w-5 h-5 rounded-full flex items-center justify-center font-bold">
                        {i + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeImage(url)}
                        className="absolute top-1 right-1 bg-red-500 text-white rounded-full w-5 h-5 text-xs opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
                      >✕</button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Matterport */}
          <div>
            <label className={labelClass}>URL Matterport (visite 360°)</label>
            <input
              className={inputClass}
              value={form.matterport_url}
              onChange={e => set('matterport_url', e.target.value)}
              placeholder="https://my.matterport.com/show/?m=XXXXX"
            />
          </div>

          {/* Vidéo YouTube */}
          <div>
            <label className={labelClass}>URL Vidéo YouTube</label>
            <input
              className={inputClass}
              value={form.video_url}
              onChange={e => set('video_url', e.target.value)}
              placeholder="https://www.youtube.com/watch?v=XXXXX"
            />
            <p className="text-xs text-gray-400 mt-1">Copiez le lien YouTube de la vidéo du bien</p>
          </div>

          {/* Description */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className={labelClass} style={{marginBottom:0}}>Description (français)</label>
              <button
                type="button"
                onClick={translateDescription}
                disabled={translating}
                className="text-xs bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-semibold px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1"
              >
                {translating ? '⏳ Traduction en cours…' : '✨ Traduire avec Claude'}
              </button>
            </div>
            <textarea
              className={`${inputClass} resize-none`}
              rows={5}
              value={form.description}
              onChange={e => set('description', e.target.value)}
              placeholder="Description du bien en français..."
            />
          </div>

          {/* Traductions générées */}
          {translations.description && Object.keys(translations.description).length > 0 && (
            <div className="bg-purple-50 border border-purple-100 rounded-xl p-4">
              <p className="text-sm font-semibold text-purple-700 mb-3">✅ Traductions générées par Claude ({Object.keys(translations.description).length} langues)</p>
              <div className="grid grid-cols-3 gap-2">
                {Object.entries(translations.description).map(([code, text]) => (
                  <div key={code} className="bg-white rounded-lg p-2 text-xs">
                    <p className="font-bold text-purple-600 uppercase mb-1">{code} — {translations.title?.[code] || ''}</p>
                    <p className="text-gray-500 line-clamp-2">{text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && (
            <p className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{error}</p>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="submit"
              disabled={loading || uploading || catalogue.loading || !!catalogue.error}
              className="flex-1 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors"
            >
              {loading ? 'Enregistrement…' : property ? 'Enregistrer les modifications' : 'Ajouter le bien'}
            </button>
            {!inline && (
              <button type="button" onClick={onClose} className="px-6 py-3 border border-gray-200 rounded-xl text-gray-600 hover:bg-gray-50 transition-colors">
                Annuler
              </button>
            )}
          </div>
        </form>
    </>
  )
}
