'use client'

// Dossier d'un bien : tout l'angariação au même endroit.
//   1. Documents  – dépôt des pièces + lecture automatique
//   2. Mandat     – contrat de médiation (CMI), imprimable
//   3. Annonce    – fiche publiée sur le site
//   4. Transactions – acheteur, rôles et commissions
// L'id de l'URL est celui du mandat (« nouveau » pour un nouveau dossier).

import BrandHeader from '@/components/BrandHeader'
import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { useDuplicateDialog } from '@/components/DuplicateDialog'
import { identityError, resolveSellers } from '@/lib/personne-duplicate'
import { supabase } from '@/lib/supabase'
import { hdImage } from '@/lib/hd-image'
import type { Property } from '@/lib/types'
import { getDistricts, getConcelhos, getFreguesias } from '@/lib/portugal'
import {
  CMI_STATUS, withDefaults, summaryColumns, ownersLabel, parseAmount, applyDefaults,
  type CmiData, type CmiType, type CmiStatus, type CmiDefaults,
} from '@/lib/cmi'
import { mergeExtraction, type Extraction, type MergeReport } from '@/lib/cmi-extraction'
import CmiForm from '../CmiForm'
import TransactionsPanel from '../TransactionsPanel'
import { loadTransactionAgents, type TransactionAgentOption } from '@/lib/transactions'
import DocumentsPanel, { type DossierDoc } from '../DocumentsPanel'
import PropertyForm, { type PropertyPrefill } from '../../PropertyForm'
import { importListing, type ImportedListing } from '@/lib/import-listing'

type Tab = 'documents' | 'mandat' | 'annonce' | 'transactions'

const MAX_PDF = 15 * 1024 * 1024

async function prepareFile(file: File): Promise<File> {
  if (file.type === 'application/pdf') {
    if (file.size > MAX_PDF) throw new Error(`« ${file.name} » dépasse 15 Mo`)
    return file
  }
  if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) {
    throw new Error(`« ${file.name} » : format non pris en charge (PDF ou photo uniquement)`)
  }
  try { return await hdImage(file) }
  catch { throw new Error(`« ${file.name} » : conversion HD impossible. Essayez le format JPEG.`) }
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** Valeurs de l'annonce déduites du mandat (prix, lieu, surface, type). */
function prefillFromCmi(d: CmiData): PropertyPrefill {
  const im = d.imovel
  const out: PropertyPrefill = {}
  const price = parseAmount(d.preco)
  if (price) out.price = String(price)
  if (im.area) out.area_bruta_privativa = String(parseAmount(im.area) ?? '')
  if (im.destino === 'fracao') out.type = 'apartment'
  else if (im.destino === 'predio') out.type = 'villa'
  else if (im.destino === 'comercial') out.type = 'commercial'
  if (im.concelho) {
    for (const district of getDistricts()) {
      const concelho = getConcelhos(district).find(c => norm(c) === norm(im.concelho))
      if (!concelho) continue
      out.district = district
      out.concelho = concelho
      const freguesia = im.freguesia && getFreguesias(district, concelho).find(f => norm(f).includes(norm(im.freguesia)) || norm(im.freguesia).includes(norm(f)))
      if (freguesia) out.freguesia = freguesia
      out.location = [concelho, district === 'Faro' ? 'Algarve' : district].join(', ')
      break
    }
  }
  return out
}

function withSellerLinks(data: CmiData, links?: Record<string,string> | null): CmiData {
  if (!links) return data
  return {
    ...data,
    owners: data.owners.map((o,i)=>({...o, personne_id: links['singular:'+(i+1)]})),
    empresa: {...data.empresa, personne_id: links['coletiva:1']}
  }
}

export default function DossierPage() {
  const router = useRouter()
  const { id } = useParams<{ id: string }>()
  const [mandateId, setMandateId] = useState<string | null>(id === 'nouveau' ? null : id)
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Tab>(id === 'nouveau' ? 'documents' : 'mandat')

  const [agents, setAgents] = useState<TransactionAgentOption[]>([])
  const [agentWarning, setAgentWarning] = useState('')
  const [consultantId, setConsultantId] = useState<string | null>(null)
  const [angariadorId, setAngariadorId] = useState<string | null>(null)
  const [type, setType] = useState<CmiType>('exclusivo')
  const [sellersFrozen, setSellersFrozen] = useState(false)
  const [status, setStatus] = useState<CmiStatus>('draft')
  const [d, setD] = useState<CmiData>(withDefaults(null))
  const [propertyId, setPropertyId] = useState<string | null>(null)
  const [property, setProperty] = useState<Property | null>(null)

  const [docs, setDocs] = useState<DossierDoc[]>([])
  const [uploading, setUploading] = useState(false)
  const [analysing, setAnalysing] = useState(false)
  const [docError, setDocError] = useState('')

  const [importUrl, setImportUrl] = useState('')
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState('')
  const [imported, setImported] = useState<ImportedListing | null>(null)

  const [defaults, setDefaults] = useState<CmiDefaults | null>(null)
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const { ask, dialog } = useDuplicateDialog()
  const [error, setError] = useState('')

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }
      setUserId(user.id)
      try {
        setAgents(await loadTransactionAgents())
      } catch {
        setAgentWarning('Liste des agents indisponible. Rechargez la page avant de modifier les intervenants.')
      }
      const { data: agent } = await supabase.from('agent_forms').select('name, cmi_defaults').eq('id', user.id).single()
      setDefaults(agent?.cmi_defaults || null)
      if (id === 'nouveau') {
        setConsultantId(user.id)
        setD(applyDefaults(withDefaults(null, agent?.name || ''), agent?.cmi_defaults))
      } else {
        const { data: m, error } = await supabase.from('mandate_forms').select('*').eq('id', id).single()
        if (error || !m) { setError('Dossier introuvable.'); setLoading(false); return }
        setType(m.contract_type)
        setStatus(m.status)
        setSellersFrozen(m.sellers_frozen)
        // Saved text belongs to this CMI, even when an agent changes profile.
        setD(withSellerLinks(withDefaults(m.data),m.seller_links))
        setConsultantId(m.consultant_agent_id)
        setAngariadorId(m.angariador_agent_id)
        if (window.location.hash === '#transactions') setTab('transactions')
        setPropertyId(m.property_id)
        if (m.property_id) {
          const { data: p } = await supabase.from('property_forms').select('*').eq('id', m.property_id).single()
          if (p) setProperty(p as Property)
        }
        const { data: files } = await supabase.from('property_documents').select('*').eq('mandate_id', id).order('uploaded_at')
        setDocs((files || []) as DossierDoc[])
      }
      setLoading(false)
    })()
  }, [id, router])

  const up = (fn: (x: CmiData) => void) => setD(prev => { const next = structuredClone(prev); fn(next); return next })

  function row(data: CmiData) {
    const { ownerKind, owners, empresa, ...mandate } = data
    return {
      p_id: mandateId,
      p_parties: {
        ownerKind, owners: owners.map(o=>({...o, personne_id:o.personne_id ?? null})),
        empresa: {...empresa, personne_id:empresa.personne_id ?? null}
      },
      p_values: {
        contract_type: type,
        status,
        data: mandate,
        consultant_agent_id: consultantId,
        angariador_agent_id: data.angariadorNA ? null : angariadorId,
        signed_at: status === 'signed' ? (data.data || new Date().toISOString().slice(0, 10)) : null,
        updated_at: new Date().toISOString(),
        ...summaryColumns(data),
      },
    }
  }

  /** Enregistre le mandat (le crée au premier enregistrement) et renvoie son id. */
  async function save(data: CmiData = d): Promise<string | null> {
    if (!userId) return null
    setSaving(true)
    setError('')
    let resolved: CmiData
    try {
      resolved = sellersFrozen ? data : await resolveSellers(data, ask)
    } catch (error) {
      setSaving(false)
      setError(error instanceof Error ? error.message : 'Vérification des vendeurs impossible.')
      return null
    }
    const res = await supabase.rpc('save_mandate', row(resolved))
    setSaving(false)
    if (res.error) { setError('Erreur à l\'enregistrement : ' + identityError(res.error)); return null }
    if (!mandateId) {
      setMandateId(res.data)
      // Met l'adresse de la page à jour sans recharger (les envois en cours continuent)
      window.history.replaceState(null, '', `/dashboard/bien/${res.data}`)
    }
    setSavedAt(new Date())
    const {data: saved,error: linkError} = await supabase.from('mandate_forms').select('seller_links,sellers_frozen').eq('id',res.data).single()
    if (linkError) setError('Mandat enregistré. Rechargez la page pour actualiser les liens des vendeurs.')
    else {
      setSellersFrozen(saved.sellers_frozen)
      setD(current=>current===data ? withSellerLinks(resolved,saved.seller_links) : current)
    }
    return res.data
  }

  async function uploadFiles(files: File[]) {
    setDocError('')
    const mid = mandateId || await save()
    if (!mid || !userId) return
    setUploading(true)
    const errors: string[] = []
    for (const original of files) {
      try {
        const file = await prepareFile(original)
        const safe = file.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '_')
        const path = `${userId}/${mid}/${Date.now()}-${safe}`
        const { error: upError } = await supabase.storage.from('property-documents').upload(path, file, { contentType: file.type })
        if (upError) throw new Error(`« ${original.name} » : ${upError.message}`)
        const { data: doc, error: dbError } = await supabase.from('property_documents').insert({
          agent_id: userId, mandate_id: mid, property_id: propertyId, doc_type: 'a_classer',
          file_name: original.name, file_url: path, mime_type: file.type, size_bytes: file.size,
        }).select().single()
        if (dbError) throw new Error(`« ${original.name} » : ${dbError.message}`)
        setDocs(prev => [...prev, doc as DossierDoc])
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e))
      }
    }
    setUploading(false)
    if (errors.length) setDocError(errors.join(' · '))
  }

  async function deleteDoc(doc: DossierDoc) {
    if (!confirm(`Retirer « ${doc.file_name} » du dossier ?`)) return
    await supabase.storage.from('property-documents').remove([doc.file_url])
    await supabase.from('property_documents').delete().eq('id', doc.id)
    setDocs(prev => prev.filter(x => x.id !== doc.id))
  }

  async function openDoc(doc: DossierDoc) {
    const { data } = await supabase.storage.from('property-documents').createSignedUrl(doc.file_url, 300)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }

  async function analyse() {
    if (!mandateId) return
    setAnalysing(true)
    setDocError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('/api/extract-documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ mandateId }),
      })
      const text = await res.text()
      let json: { error?: string; extraction?: Extraction; documents?: { id: string; file_name: string }[] }
      try { json = JSON.parse(text) } catch { throw new Error(res.status === 504 ? 'La lecture a pris trop de temps. Réessayez avec moins de documents.' : `Erreur serveur (${res.status})`) }
      if (!res.ok || !json.extraction) throw new Error(json.error || `Erreur ${res.status}`)
      const ex = json.extraction
      const names = json.documents || []
      const docName = (i: number | null | undefined) => (i && names[i - 1]?.file_name) || ''
      const { data: merged, report } = mergeExtraction(d, ex, docName)
      if (sellersFrozen) Object.assign(merged,{owners:d.owners,empresa:d.empresa,ownerKind:d.ownerKind})
      merged.lecture = { at: new Date().toISOString(), filled: report.filled, conflicts: report.conflicts, alertas: ex.alertas }
      setD(merged)
      // Types et résumés détectés
      setDocs(prev => prev.map((doc) => {
        const idx = names.findIndex(n => n.id === doc.id)
        const found = ex.documentos.find(x => x.indice === idx + 1)
        return found ? { ...doc, doc_type: found.tipo, extracted: { resumo: found.resumo } } : doc
      }))
      await save(merged)
    } catch (e) {
      setDocError(e instanceof Error ? e.message : String(e))
    } finally {
      setAnalysing(false)
    }
  }

  /** Mémorise l'angariador (ou « sans angariador ») pour les prochains contrats. */
  async function rememberAngariador() {
    if (!userId) return
    const next: CmiDefaults = { ...(defaults || {}), angariador: d.angariador, angariadorNA: d.angariadorNA }
    const { error } = await supabase.from('agents').update({ cmi_defaults: next }).eq('id', userId)
    if (error) { setError('Erreur : ' + error.message); return }
    setDefaults(next)
  }

  /** Importe une annonce : pré-remplit l'annonce et les champs vides du mandat. */
  async function runImport() {
    if (!importUrl.trim()) return
    setImporting(true)
    setImportError('')
    try {
      const l = await importListing(importUrl.trim())
      setImported(l)
      up(x => {
        const im = x.imovel
        if (!x.preco && l.price) x.preco = String(l.price)
        if (!im.area && l.area_bruta_privativa) im.area = String(l.area_bruta_privativa)
        if (!im.concelho && l.concelho) im.concelho = l.concelho
        if (!im.freguesia && l.freguesia) im.freguesia = l.freguesia
        if (!im.destino) im.destino = l.type === 'apartment' ? 'fracao' : l.type === 'villa' ? 'predio' : l.type === 'commercial' ? 'comercial' : ''
      })
      setTab('annonce')
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Erreur inconnue')
    } finally {
      setImporting(false)
    }
  }

  async function seeContract() {
    const mid = await save()
    if (mid) router.push(`/dashboard/bien/${mid}/contrat`)
  }

  async function handlePropertySaved(p: Property) {
    setProperty(p)
    setPropertyId(p.id)
    const mid = mandateId || await save()
    if (mid) {
      await supabase.from('property_mandates').update({ property_id: p.id }).eq('id', mid)
      await supabase.from('property_documents').update({ property_id: p.id }).eq('mandate_id', mid)
    }
    setSavedAt(new Date())
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center"><p>Chargement…</p></div>

  const summary = summaryColumns(d)
  const report: MergeReport | null = d.lecture ? { filled: d.lecture.filled, conflicts: d.lecture.conflicts } : null
  const title = property?.title || ownersLabel(d) || d.imovel.morada || 'Nouveau bien'
  const TABS: [Tab, string][] = [
    ['documents', `📎 Documents${docs.length ? ` (${docs.length})` : ''}`],
    ['mandat', '📝 Mandat (CMI)'],
    ['annonce', property ? '🏡 Annonce' : '🏡 Annonce (à créer)'],
    ['transactions', 'Transactions'],
  ]

  return (
    <main className="min-h-screen bg-gray-50 pb-28">
      {dialog}
      <BrandHeader>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
          <Link href="/dashboard" className="text-sm text-gray-200 hover:text-white whitespace-nowrap">← Mes biens</Link>
          <h1 className="font-bold text-white [overflow-wrap:anywhere] sm:truncate">{title}</h1>
          <span className={`text-xs px-2 py-1 rounded-lg font-medium whitespace-nowrap ${CMI_STATUS[status].bg}`}>Mandat : {CMI_STATUS[status].label}</span>
        </div>
      </BrandHeader>

      <div className="max-w-4xl mx-auto px-6 pt-6">
        <div className="flex flex-wrap gap-1 bg-gray-100 rounded-xl p-1 w-fit">
          {TABS.map(([t, label]) => (
            <button key={t} type="button" onClick={() => setTab(t)}
              className={`px-5 py-2 rounded-lg text-sm font-semibold transition-all ${tab === t ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-700'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {!property && tab !== 'transactions' && (
        <div className="max-w-4xl mx-auto px-6 pt-5">
          {imported ? (
            <div className="bg-green-50 border border-green-100 rounded-2xl px-5 py-3 flex items-center justify-between gap-3 text-sm text-green-800">
              <span>✅ Annonce importée{imported.title ? ` : « ${imported.title} »` : ''} — à vérifier dans l&apos;onglet Annonce.</span>
              <button type="button" onClick={() => { setImported(null); setImportUrl('') }} className="text-xs underline whitespace-nowrap">Importer une autre annonce</button>
            </div>
          ) : (
            <div className="bg-purple-50 border border-purple-100 rounded-2xl p-5">
              <p className="font-semibold text-gray-900 text-sm">🔗 Importer depuis une annonce</p>
              <p className="text-xs text-gray-600 mt-0.5">Collez le lien d&apos;une annonce (idealista, Imovirtual, Casa Sapo, SAFTI…) : l&apos;IA remplit la fiche du bien et récupère les photos. Vous vérifiez avant d&apos;enregistrer.</p>
              <div className="flex gap-2 mt-3">
                <input className="flex-1 border border-gray-200 rounded-xl px-4 py-2.5 text-sm bg-white focus:outline-none focus:border-purple-400"
                  value={importUrl} onChange={e => setImportUrl(e.target.value)} placeholder="https://www.idealista.pt/imovel/…"
                  onKeyDown={e => { if (e.key === 'Enter') runImport() }} />
                <button type="button" onClick={runImport} disabled={importing || !importUrl.trim()}
                  className="bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors whitespace-nowrap">
                  {importing ? '⏳ Lecture… (jusqu\'à 1 min)' : '✨ Importer'}
                </button>
              </div>
              {importError && <p className="text-sm text-red-500 mt-2">{importError}</p>}
            </div>
          )}
        </div>
      )}

      <div className="max-w-4xl mx-auto px-6 py-6">
        {agentWarning && <p role="alert" className="mb-4 text-sm text-red-600">{agentWarning}</p>}
        {tab === 'transactions' && userId && (
          mandateId ? (
            <TransactionsPanel key={mandateId} mandateId={mandateId} propertyId={propertyId}
              agentId={userId} agents={agents} consultantId={consultantId} angariadorId={angariadorId}
              price={summary.price ?? property?.price ?? null}
              commissionType={d.remuneracaoModo === 'percent' ? 'percentage' : 'fixed'}
              commissionPercentage={summary.commission_percentage}
              commissionFixedAmount={summary.commission_fixed_amount} />
          ) : (
            <div className="rounded-2xl border border-gray-100 bg-white p-6">
              <p className="text-sm text-gray-600">Enregistrez le mandat pour y rattacher une transaction.</p>
              <button type="button" onClick={() => save()} disabled={saving}
                className="mt-4 rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white">Enregistrer le mandat</button>
              {error && <p role="alert" className="mt-3 text-red-500">{error}</p>}
            </div>
          )
        )}
        {tab === 'documents' && (
          <DocumentsPanel
            docs={docs} uploading={uploading} analysing={analysing} error={docError}
            report={report} alerts={d.lecture?.alertas || []}
            onFiles={uploadFiles} onDelete={deleteDoc} onOpen={openDoc} onAnalyse={analyse}
            onGoToMandate={() => setTab('mandat')} />
        )}
        {tab === 'mandat' && (
          <CmiForm d={d} sellersFrozen={sellersFrozen} up={up} type={type} setType={setType} status={status} setStatus={setStatus}
            agents={agents} consultantId={consultantId} angariadorId={angariadorId}
            onConsultantChange={setConsultantId} onAngariadorChange={setAngariadorId}
            angariadorRemembered={!!defaults && JSON.stringify({ a: defaults.angariador, n: !!defaults.angariadorNA }) === JSON.stringify({ a: d.angariador, n: d.angariadorNA })}
            onRememberAngariador={rememberAngariador} />
        )}
        {tab === 'annonce' && userId && (
          <>
            {!property && <p className="text-xs text-gray-600 mb-3">{imported ? 'Champs repris de l\'annonce importée' : 'Prix, lieu, surface et type sont repris du mandat'}. Vérifiez, puis cliquez sur « Ajouter le bien » avant de changer d&apos;onglet.</p>}
            <PropertyForm
              key={property?.id || (imported ? `imp-${imported.source}-${imported.images.length}` : 'new')}
              agentId={userId}
              property={property}
              prefill={prefillFromCmi(d)}
              imported={property ? null : imported}
              onSaved={handlePropertySaved}
              onClose={() => setTab('mandat')}
              inline
            />
          </>
        )}
      </div>

      {tab !== 'annonce' && tab !== 'transactions' && (
        <div className="fixed bottom-0 inset-x-0 bg-white border-t border-gray-100 px-6 py-3">
          <div className="max-w-4xl mx-auto flex items-center justify-end gap-3">
            {error && <p className="text-sm text-red-500 mr-auto">{error}</p>}
            {!error && savedAt && <p className="text-xs text-gray-600 mr-auto">Enregistré à {savedAt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</p>}
            <button type="button" onClick={() => save()} disabled={saving}
              className="text-sm font-semibold px-5 py-2.5 rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors">
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
            <button type="button" onClick={seeContract} disabled={saving}
              className="bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors">
              📄 Voir / imprimer le contrat
            </button>
          </div>
        </div>
      )}
    </main>
  )
}
