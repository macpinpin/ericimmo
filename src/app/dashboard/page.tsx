'use client'

import BrandHeader from '@/components/BrandHeader'
import TabTiming from './TabTiming'
import Partners from './Partners'
import AccountSettings from './AccountSettings'

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { hdImage } from '@/lib/hd-image'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import type { Property, Buyer, Match, Colleague } from '@/lib/types'
import MatchBuyer from './MatchBuyer'
import { filterMatchBuyers, filterMatchProperties, matchResults, type BuyerScope } from '@/lib/match-buyers'
import MatchProperty from './MatchProperty'
import MatchAgent from './MatchAgent'
import MatchDetail from './MatchDetail'
import PropertyForm from './PropertyForm'
import BuyerForm from './BuyerForm'
import Network from './Network'
import ColleagueForm from './ColleagueForm'
import SalesList from './SalesList'
import { CMI_TYPES, ownersLabel, withDefaults, type Mandate } from '@/lib/cmi'
import ListToolbar, { applyListFilters, collectPlaces, DEFAULT_FILTERS, type ListFilters } from './ListToolbar'

const isDev = process.env.NEXT_PUBLIC_APP_ENV === 'dev'

function devMatchSummary({ matched, updated, removed, total }: Record<string, number>) {
  if (![matched, updated, removed, total].every(n => Number.isInteger(n) && n >= 0)) {
    throw new Error('Résultat du matching incomplet. Rechargez la page pour vérifier les matchs.')
  }
  const counts = [
    `${total} ${total === 1 ? 'match actif' : 'matchs actifs'}`,
    `${matched} ${matched === 1 ? 'nouveau' : 'nouveaux'}`,
    `${updated} ${updated === 1 ? 'actualisé' : 'actualisés'}`,
    `${removed} ${removed === 1 ? 'masqué' : 'masqués'}`,
  ]
  return `Matching terminé. ${counts.join(' · ')}.`
}

const PROPERTY_LIST = {
  nameFields: (p: Property) => [p.title, p.ref],
  placeFields: (p: Property) => [p.location, p.district, p.concelho, p.freguesia],
  sortLabel: (p: Property) => p.title,
}
const BUYER_LIST = {
  nameFields: (b: Buyer) => [b.name, b.first_name, b.last_name, b.company, b.email, b.phone],
  // Lieu = zone de recherche du contact
  placeFields: (b: Buyer) => [b.district, b.concelho, b.freguesia],
  sortLabel: (b: Buyer) => `${b.last_name || b.name} ${b.first_name || ''}`,
}
const COLLEAGUE_LIST = {
  nameFields: (c: Colleague) => [c.first_name, c.last_name, c.agency, c.email, c.phone],
  placeFields: (c: Colleague) => [c.district, c.concelho],
  sortLabel: (c: Colleague) => `${c.last_name} ${c.first_name}`,
}

function NoResults({ onReset }: { onReset: () => void }) {
  return (
    <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-10 text-center">
      <p className="text-gray-600 mb-3">Aucun résultat pour ces filtres</p>
      <button onClick={onReset} className="text-sm text-orange-500 hover:underline font-medium">Réinitialiser les filtres</button>
    </div>
  )
}

const STATUS_CONFIG = {
  hot:  { label: '🔴 Chaud', bg: 'bg-red-50 text-red-600' },
  warm: { label: '🟡 Tiède', bg: 'bg-yellow-50 text-yellow-600' },
  cold: { label: '🔵 Froid', bg: 'bg-blue-50 text-blue-600' },
}

function InviteTab() {
  const [form, setForm] = useState({ name: '', email: '' })
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState<string[]>([])
  const [error, setError] = useState('')

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return setError('Reconnectez-vous pour envoyer une invitation.')
      const res = await fetch('/api/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(form),
      })
      const data = await res.json()
      if (!res.ok || !data.success) return setError(data.error || 'Envoi impossible. Réessayez.')
      setSent(prev => [...prev, form.email])
      setForm({ name: '', email: '' })
    } catch {
      setError('Envoi impossible. Réessayez.')
    } finally {
      setLoading(false)
    }
  }

  const inp = "w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-400 transition-colors"

  return (
    <div className="max-w-lg">
      <h2 className="text-lg font-semibold text-gray-900 mb-6">Inviter un agent</h2>
      <div className="bg-white rounded-2xl border border-gray-100 p-6">
        <form onSubmit={handleInvite} className="flex flex-col gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Prénom / Nom</label>
            <input className={inp} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Marie Martin" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Email *</label>
            <input className={inp} type="email" required value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} placeholder="marie@safti.fr" />
          </div>
          {error && <p className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{error}</p>}
          <button type="submit" disabled={loading}
            className="bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors">
            {loading ? 'Envoi…' : '✉️ Envoyer l\'invitation'}
          </button>
        </form>

        <div className="mt-4 p-4 bg-gray-50 rounded-xl">
          {isDev ? (
            <p className="text-sm text-gray-600">En DEV, seuls les SuperUsers peuvent recevoir une invitation. Le lien ouvre la page de connexion.</p>
          ) : <>
            <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1">Code beta envoyé</p>
            <p className="text-lg font-bold text-orange-500 tracking-widest">ENESTWORK2025</p>
          </>}
        </div>
      </div>

      {sent.length > 0 && (
        <div className="mt-4 bg-green-50 border border-green-100 rounded-2xl p-4">
          <p className="text-sm font-semibold text-green-700 mb-2">✅ Invitations envoyées</p>
          {sent.map(email => (
            <p key={email} className="text-sm text-green-600">• {email}</p>
          ))}
        </div>
      )}
    </div>
  )
}

function PhotoCropper({ currentUrl, onUploaded, userId }: { currentUrl: string; onUploaded: (url: string) => void; userId: string }) {
  const [originalUrl, setOriginalUrl] = useState<string | null>(null)
  const [imgSrc, setImgSrc] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [offsetX, setOffsetX] = useState(0)
  const [offsetY, setOffsetY] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 })
  const [uploading, setUploading] = useState(false)
  const [dropOver, setDropOver] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const SIZE = 230

  async function loadFile(file: File) {
    const reader = new FileReader()
    reader.onload = ev => {
      const src = ev.target?.result as string
      setImgSrc(src)
      setOriginalUrl(null) // nouvelle photo = pas d'original en DB
      setZoom(1); setOffsetX(0); setOffsetY(0)
    }
    try { reader.readAsDataURL(await hdImage(file)) }
    catch { alert('Impossible de préparer cette photo. Essayez une image JPEG ou PNG.') }
  }

  function loadOriginalForEdit() {
    const originalPath = supabase.storage.from('agent-photos')
      .getPublicUrl(`agents/${userId}/photo_original`).data.publicUrl
    fetch(originalPath)
      .then(r => {
        if (!r.ok) throw new Error('not found')
        return r.blob()
      })
      .catch(() => fetch(currentUrl).then(r => r.blob()))
      .then(blob => {
        const saved = localStorage.getItem(`photo_crop_${userId}`)
        const crop = saved ? JSON.parse(saved) : { zoom: 1, offsetX: 0, offsetY: 0 }
        const reader = new FileReader()
        reader.onload = ev => {
          setImgSrc(ev.target?.result as string)
          setZoom(crop.zoom)
          setOffsetX(crop.offsetX)
          setOffsetY(crop.offsetY)
        }
        reader.readAsDataURL(blob)
      })
  }

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file) loadFile(file)
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault()
    setDropOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file && file.type.startsWith('image/')) loadFile(file)
  }

  function drawCanvas(src: string, z: number, ox: number, oy: number) {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const img = imgRef.current || new Image()
    imgRef.current = img
    img.onload = () => {
      ctx.clearRect(0, 0, SIZE, SIZE)
      ctx.save()
      ctx.beginPath()
      ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, Math.PI * 2)
      ctx.clip()
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, SIZE, SIZE)
      const iw = img.naturalWidth * z
      const ih = img.naturalHeight * z
      const x = (SIZE - iw) / 2 + ox
      const y = (SIZE - ih) / 2 + oy
      ctx.drawImage(img, x, y, iw, ih)
      ctx.restore()
    }
    if (img.src !== src) img.src = src
    else img.onload?.(new Event('load'))
  }

  useEffect(() => {
    if (imgSrc) drawCanvas(imgSrc, zoom, offsetX, offsetY)
  }, [imgSrc, zoom, offsetX, offsetY])

  function onMouseDown(e: React.MouseEvent) {
    setDragging(true)
    setDragStart({ x: e.clientX - offsetX, y: e.clientY - offsetY })
  }
  function onMouseMove(e: React.MouseEvent) {
    if (!dragging) return
    setOffsetX(e.clientX - dragStart.x)
    setOffsetY(e.clientY - dragStart.y)
  }
  function onMouseUp() { setDragging(false) }

  async function handleUpload() {
    const canvas = canvasRef.current
    if (!canvas || !imgSrc) return
    setUploading(true)

    // Sauvegarde l'original si c'est une nouvelle photo (pas un re-cadrage)
    if (!originalUrl) {
      const origBlob = await fetch(imgSrc).then(r => r.blob())
      await supabase.storage.from('agent-photos').upload(`agents/${userId}/photo_original`, origBlob, { upsert: true })
    }
    // Mémorise zoom/position pour la prochaine modification
    localStorage.setItem(`photo_crop_${userId}`, JSON.stringify({ zoom, offsetX, offsetY }))

    canvas.toBlob(async blob => {
      if (!blob) { setUploading(false); return }
      const path = `agents/${userId}/photo.png`
      const { error } = await supabase.storage.from('agent-photos').upload(path, blob, { upsert: true, contentType: 'image/png' })
      if (error) { alert('Erreur upload : ' + error.message); setUploading(false); return }
      const { data } = supabase.storage.from('agent-photos').getPublicUrl(path)
      onUploaded(data.publicUrl + '?t=' + Date.now())
      setImgSrc(null)
      setUploading(false)
    }, 'image/png')
  }

  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-3">Photo de profil</label>
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start sm:gap-6">
        <div className="flex-shrink-0">
          {imgSrc ? (
            <div>
              <canvas
                ref={canvasRef}
                width={SIZE} height={SIZE}
                className="rounded-full border-4 border-orange-200 cursor-grab active:cursor-grabbing"
                style={{ width: SIZE, height: SIZE }}
                onMouseDown={onMouseDown}
                onMouseMove={onMouseMove}
                onMouseUp={onMouseUp}
                onMouseLeave={onMouseUp}
              />
              <div className="mt-2">
                <input type="range" min={0.1} max={3} step={0.05} value={zoom}
                  onChange={e => setZoom(parseFloat(e.target.value))}
                  className="w-full accent-orange-500" />
                <p className="text-xs text-gray-600 text-center mt-1">🔍 Zoom · glisse pour cadrer</p>
              </div>
            </div>
          ) : (
            <div className="relative group w-[230px] h-[230px]">
              <div className="w-full h-full rounded-full border-4 border-gray-100 overflow-hidden bg-white flex items-center justify-center">
                {currentUrl
                  ? <img src={currentUrl} className="w-full h-full object-cover object-top" alt="photo" />
                  : <span className="text-4xl">👤</span>}
              </div>
              {currentUrl && (
                <div className="absolute inset-0 rounded-full bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1">
                  <button type="button" onClick={() => { setOriginalUrl(currentUrl); loadOriginalForEdit() }}
                    className="cursor-pointer text-white text-xs font-semibold bg-white/20 hover:bg-white/30 px-2 py-1 rounded-lg">
                    ✏️ Modifier
                  </button>
                  <button type="button" onClick={async () => {
                    if (!confirm('Supprimer la photo ?')) return
                    await supabase.rpc('save_agent', { p_id: userId, p_values: { photo_url: null } })
                    onUploaded('')
                  }} className="text-white text-xs font-semibold bg-white/20 hover:bg-red-500/70 px-2 py-1 rounded-lg">
                    🗑️ Supprimer
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex w-full min-w-0 flex-col gap-3 sm:flex-1">
          {/* Zone drop */}
          <div
            onDrop={onDrop}
            onDragOver={e => { e.preventDefault(); setDropOver(true) }}
            onDragLeave={() => setDropOver(false)}
            className={`border-2 border-dashed rounded-xl p-5 text-center transition-colors ${dropOver ? 'border-orange-400 bg-orange-50' : 'border-gray-200 bg-gray-50'}`}
          >
            <p className="text-2xl mb-1">🖼️</p>
            <p className="text-sm text-gray-600 font-medium">Glisse ta photo ici</p>
            <p className="text-xs text-gray-600 mt-1">ou</p>
            <label className="mt-2 inline-block cursor-pointer bg-white border border-gray-200 hover:bg-gray-100 text-gray-700 font-medium text-sm px-4 py-2 rounded-xl transition-colors">
              📁 Choisir un fichier
              <input type="file" accept="image/*" className="hidden" onChange={onFileChange} />
            </label>
          </div>

          {imgSrc && (
            <button type="button" onClick={handleUpload} disabled={uploading}
              className="bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold text-sm px-4 py-2 rounded-xl transition-colors">
              {uploading ? 'Envoi…' : '✅ Valider la photo'}
            </button>
          )}
          <p className="text-xs text-gray-600">JPG, PNG — max 5 Mo</p>
        </div>
      </div>
    </div>
  )
}

function ProfileTab({ userId }: { userId: string }) {
  const [card, setCard] = useState('')
  const [register, setRegister] = useState('')
  const [vat, setVat] = useState('')
  const [failed, setFailed] = useState(false)
  const [bioTranslating, setBioTranslating] = useState(false)
  const [bioTranslated, setBioTranslated] = useState(false)
  const [superuser, setSuperuser] = useState<boolean | null>(null)
  const [form, setForm] = useState({ name: '', agency: '', phone: '', whatsapp: '', bio: '', powered_by: '', slug: '', contact_email: '' })
  const [photoUrl, setPhotoUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    Promise.all([supabase.from('agent_forms').select('name,agency,phone,whatsapp,bio,powered_by,slug,photo_url,contact_email,email,superuser').eq('account_id', userId).single(),
      supabase.from('identites_privees').select('carte_identite,registre_national,vat_rate').maybeSingle()
    ]).then(([{ data }, details]) => {
        if (details.error || !data) setFailed(true)
        if (data) {
          setCard(details.data?.carte_identite ?? '')
          setRegister(details.data?.registre_national ?? '')
          setVat(String(details.data?.vat_rate ?? ''))
          setSuperuser(data.superuser)
          setForm({
            name: data.name || '',
            agency: data.agency || '',
            phone: data.phone || '',
            whatsapp: data.whatsapp || '',
            bio: data.bio || '',
            powered_by: data.powered_by || 'Powered by SAFTI',
            slug: data.slug || '',
            contact_email: data.contact_email || data.email || '',
          })
          setPhotoUrl(data.photo_url || '')
        }
        setLoading(false)
      })
  }, [userId])

  async function translateBio() {
    const bio = form.bio
    if (!bio || !userId) return
    setBioTranslating(true)
    setBioTranslated(false)
    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: bio, title: bio }),
      })
      const data = await res.json()
      if (data.translations?.description) {
        const { error } = await supabase.from('agents').update({ bio, bio_translations: data.translations.description }).eq('id', userId)
        if (error) throw error
        setBioTranslated(true)
        setTimeout(() => setBioTranslated(false), 4000)
      } else throw new Error()
    } catch {
      alert("Traduction indisponible.")
    } finally {
      setBioTranslating(false)
    }
  }

  async function handlePhotoUploaded(url: string) {
    setPhotoUrl(url)
    await supabase.rpc('save_agent', { p_id: userId, p_values: { photo_url: url } })
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const { error } = await supabase.rpc('save_my_profile', { p_card: card.trim(), p_register: register.trim(), p_vat: vat === '' ? null : Number(vat), p_values: {
      name: form.name,
      ...(!isDev && {agency:form.agency.trim() || null}),
      phone: form.phone,
      whatsapp: form.whatsapp,
      bio: form.bio,
      powered_by: form.powered_by,
      slug: form.slug,
      contact_email: form.contact_email || null,
    } })
    setSaving(false)
    if (error) return alert(error.message)
    setSaved(true)
    setTimeout(() => setSaved(false), 3000)
  }

  const inp = "w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-400 transition-colors"

  if (failed) return <p role="alert">Profil indisponible.</p>
  if (loading) return <p className="text-gray-600 text-sm">Chargement...</p>

  return (
    <div className="max-w-lg">
      <h2 className="text-lg font-semibold text-gray-900 mb-6">Mon profil public</h2>
      {isDev && superuser !== null && (
        <p className="mb-4 text-sm text-gray-600">
          SuperUser <strong>{superuser ? 'OUI' : 'NON'}</strong> · {superuser ? 'Vous pouvez recevoir les e-mails de DEV.' : 'Seuls les e-mails de réseau sont activés.'}
        </p>
      )}
      <div className="bg-white rounded-2xl border border-gray-100 p-4 sm:p-6">
        <div className="mb-6 pb-6 border-b border-gray-100">
          <PhotoCropper currentUrl={photoUrl} onUploaded={handlePhotoUploaded} userId={userId} />
        </div>
        {isDev && <Network profile/>}
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          {!isDev && <label className="text-sm font-medium text-gray-700">
            Agence immobilière (facultatif, public)
            <input className={inp} value={form.agency} onChange={e => setForm({ ...form, agency: e.target.value })} />
          </label>}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Nom complet</label>
            <input className={inp} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Slug (URL de votre minisite)</label>
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-600">/agents/</span>
              <input className={inp + " min-w-0"} value={form.slug} onChange={e => setForm(f => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') }))} placeholder="prenom-nom" />
            </div>
            {form.slug && <p className="text-xs text-gray-600 mt-1">→ /agents/{form.slug}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Téléphone</label>
            <input className={inp} value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="+351 961 000 000" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">WhatsApp (sans +, ex: 351961000000)</label>
            <input className={inp} value={form.whatsapp} onChange={e => setForm(f => ({ ...f, whatsapp: e.target.value }))} placeholder="351961000000" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Email de contact (reçoit les leads)</label>
            <input className={inp} type="email" value={form.contact_email} onChange={e => setForm(f => ({ ...f, contact_email: e.target.value }))} placeholder="votre@email.com" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Réseau / Enseigne</label>
            <input className={inp} value={form.powered_by} onChange={e => setForm(f => ({ ...f, powered_by: e.target.value }))} placeholder="Powered by SAFTI" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Bio (texte affiché sur votre minisite)</label>
            <textarea className={inp} rows={4} value={form.bio} onChange={e => setForm(f => ({ ...f, bio: e.target.value }))} placeholder="Spécialiste de l'immobilier en Algarve..." />
          </div>
          <button type="button" disabled={bioTranslating || !form.bio} onClick={translateBio} className="text-sm text-purple-700">
            {bioTranslated ? 'Traduction enregistrée' : bioTranslating ? 'Traduction…' : 'Traduire avec Claude'}
          </button>
          <fieldset className="space-y-3 rounded-xl bg-gray-50 p-4 text-sm text-gray-800">
            <legend className="font-semibold">Informations privées</legend>
            <label className="block">Numéro de carte d’identité
              <input required maxLength={64} autoComplete="off" className={inp} value={card} onChange={e => setCard(e.target.value)} />
            </label>
            <label className="block">Numéro de registre national
              <input required maxLength={64} autoComplete="off" className={inp} value={register} onChange={e => setRegister(e.target.value)} />
            </label>
            <label className="block">Taux de TVA par défaut sur les commissions (%)
              <input type="number" min="0" max="100" step="0.01" className={inp} value={vat} onChange={e => setVat(e.target.value)} />
            </label>
          </fieldset>
          <button type="submit" disabled={saving}
            className="bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors">
            {saving ? 'Enregistrement…' : saved ? '✅ Enregistré !' : 'Enregistrer'}
          </button>
        </form>
      </div>
      {form.slug && (
        <a href={`/agents/${form.slug}`} target="_blank" className="mt-4 text-sm text-orange-500 hover:underline font-medium flex items-center gap-1">
          Voir mon minisite → /agents/{form.slug}
        </a>
      )}
    </div>
  )
}

function ScoreBar({ match }: { match: Match }) {
  const score = match.priority_ratio != null ? match.priority_ratio * 100 : match.score
  const label = percentLabel.format(score)
  const { criteria_satisfied: satisfied, criteria_total: total } = match
  const counted = isDev && satisfied != null && total != null && total > 0
  const color = score >= 80 ? 'bg-green-400' : score >= 60 ? 'bg-orange-400' : 'bg-gray-300'
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${score}%` }} />
      </div>
      <span className={`whitespace-nowrap text-sm font-bold tabular-nums ${score >= 80 ? 'text-green-600' : score >= 60 ? 'text-orange-500' : 'text-gray-600'}`}>
        {label} %
        {counted && <span className="font-medium text-gray-700" title="Critères satisfaits sur les critères demandés">
          {' – '}{satisfied}/{total}<span className="sr-only"> critères satisfaits</span>
        </span>}
      </span>
    </div>
  )
}

const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
const percentLabel = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })

const MatchCard = memo(function MatchCard({m, buyer, isMine, ownProperty, updateMatchStatus, setSelectedMatchProperty}: {
  m: Match
  buyer?: Buyer
  isMine: boolean
  ownProperty: boolean
  updateMatchStatus: (id: string, status: 'seen' | 'dismissed') => void
  setSelectedMatchProperty: (property: Property) => void
}) {
  const prop = m.property
  return (
    <div className={`[content-visibility:auto] [contain-intrinsic-block-size:auto_208px] bg-white rounded-xl border p-5 ${m.status === 'new' ? 'border-orange-200 shadow-sm shadow-orange-50' : 'border-gray-100'}`}>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            {m.status === 'new' && <span className="w-2 h-2 rounded-full bg-orange-500 flex-shrink-0" />}
            <ScoreBar match={m} />
            {prop?.is_offmarket && <span className="text-xs bg-amber-50 text-amber-600 border border-amber-200 px-2 py-0.5 rounded-full font-medium">🔒 Off-market</span>}
            <span className="text-xs text-gray-600">{new Date(m.created_at).toLocaleDateString('fr-FR')}</span>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <MatchBuyer match={m} mine={isMine} buyer={buyer} />
            <div className="relative bg-green-50 rounded-xl p-3">
              {prop && <button type="button" aria-haspopup="dialog"
                aria-label={'Voir le bien · '+prop.title}
                onClick={() => setSelectedMatchProperty(prop)}
                className="absolute inset-0 cursor-pointer rounded-xl hover:bg-green-600/5 hover:ring-1 hover:ring-green-400 focus-visible:outline-2 focus-visible:outline-green-700" />}
              <p className="text-xs font-bold text-green-700 uppercase tracking-wide mb-1">
                {ownProperty ? '🏡 Votre bien' : '🏡 Bien confrère'}
              </p>
              {prop ? (
                <>
                  <p className="font-semibold text-sm text-gray-900">{prop.title}</p>
                  <p className="text-xs text-gray-600 mt-0.5">
                    {prop.location} · {euros.format(prop.price)}
                  </p>
                </>
              ) : <p className="text-xs text-gray-600 italic">{isDev ? 'Détails du bien confidentiels' : '—'}</p>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 sm:flex-col sm:shrink-0">
          {!ownProperty && <MatchAgent agent={m.seller_agent} />}
          {isDev && <MatchDetail match={m}/>}
          {m.status === 'new' && (
            <button onClick={() => updateMatchStatus(m.id, 'seen')}
              className="text-xs px-4 py-2 bg-green-50 text-green-600 rounded-lg font-semibold hover:bg-green-100 transition-colors">
              ✓ Marquer comme vu
            </button>
          )}
          {m.status !== 'dismissed' && (
            <button onClick={() => updateMatchStatus(m.id, 'dismissed')}
              className="text-xs px-4 py-2 bg-gray-50 text-gray-600 rounded-lg font-medium hover:bg-gray-100 transition-colors">
              ✕ Ignorer
            </button>
          )}
          {m.status === 'dismissed' && (
            <button onClick={() => updateMatchStatus(m.id, 'seen')}
              className="text-xs px-4 py-2 bg-gray-50 text-gray-600 rounded-lg font-medium hover:bg-gray-100 transition-colors">
              ↩ Restaurer
            </button>
          )}
        </div>
      </div>
    </div>
  )
})

// Keep the list, decoded thumbnails and Next links mounted when switching tabs.
function PropertyPreviewButton({ property, onOpen }: { property: Property; onOpen: (property: Property) => void }) {
  return <button type="button" aria-haspopup="dialog"
    aria-label={'Voir le bien · ' + property.title}
    onClick={() => onOpen(property)}
    className="absolute -inset-1 cursor-pointer rounded-lg hover:bg-orange-500/5 hover:ring-1 hover:ring-orange-300 focus-visible:outline-2 focus-visible:outline-orange-600" />
}

const PropertiesPanel = memo(function PropertiesPanel({
  properties, mandates, propertyFilters, setPropertyFilters, onOpen, setEditProp, setShowPropertyForm, deleteProperty, deleteMandate
}: {
  properties: Property[]
  propertyFilters: ListFilters
  setPropertyFilters: (value: ListFilters) => void
  mandates: Mandate[]
  onOpen: (property: Property) => void
  setEditProp: (p: Property) => void
  setShowPropertyForm: (show: boolean) => void
  deleteProperty: (id: string) => void
  deleteMandate: (id: string) => void
}) {
  const drafts = useMemo(() => mandates.filter(m => !m.property_id), [mandates])
  const mandateByProperty = useMemo(() => Object.fromEntries(mandates.filter(m => m.property_id).map(m => [m.property_id!, m])), [mandates])
  const filteredProperties = useMemo(() => applyListFilters(properties, propertyFilters, PROPERTY_LIST), [properties, propertyFilters])
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h2 className="text-lg font-semibold text-gray-900">Mes biens</h2>
        <Link href="/dashboard/bien/nouveau"
          className="bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold px-3 sm:px-5 py-2.5 rounded-xl transition-colors">
          + Ajouter un bien
        </Link>
      </div>
      {drafts.length > 0 && (
        <div className="mb-6">
          <p className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-2">Dossiers en cours (pas encore publiés)</p>
          <div className="grid grid-cols-1 gap-2">
            {drafts.map(m => {
              const d = withDefaults(m.data)
              const place = [d.imovel.morada, d.imovel.freguesia || d.imovel.concelho].filter(Boolean).join(' – ')
              return (
                <div key={m.id} className="bg-white rounded-xl border border-dashed border-orange-200 p-3 sm:px-5 flex flex-wrap items-center gap-x-3 gap-y-2 sm:flex-nowrap sm:gap-4">
                  <span className="text-xl">📂</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-gray-900 text-sm truncate">{ownersLabel(d) || place || 'Nouveau dossier'}</p>
                    <p className="text-xs text-gray-600 truncate">
                      Mandat {CMI_TYPES[m.contract_type]?.fr.toLowerCase()}{place && ownersLabel(d) ? ` · ${place}` : ''} · créé le {new Date(m.created_at).toLocaleDateString('fr-FR')}
                    </p>
                  </div>
                  <div className="flex w-full flex-wrap justify-between border-t border-orange-100 pt-1 sm:contents">
                    <Link href={`/dashboard/bien/${m.id}`} className="text-sm text-orange-500 hover:text-orange-700 font-semibold px-1 py-3 sm:px-3 sm:py-1.5 rounded-lg hover:bg-orange-50 transition-colors">Continuer →</Link>
                    <button onClick={() => deleteMandate(m.id)} className="text-sm text-red-400 hover:text-red-600 px-1 py-3 sm:px-3 sm:py-1.5 rounded-lg hover:bg-red-50 transition-colors">Supprimer</button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {properties.length === 0 && drafts.length > 0 ? null : properties.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-gray-200 px-3 py-8 sm:p-12 text-center">
          <p className="text-4xl mb-3">🏡</p>
          <p className="text-gray-600 mb-4">Aucun bien pour l’instant</p>
          <Link href="/dashboard/bien/nouveau" className="inline-block bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors">
            Ajouter mon premier bien
          </Link>
        </div>
      ) : (
        <>
        <ListToolbar id="properties" filters={propertyFilters} onChange={setPropertyFilters}
          searchPlaceholder="Titre ou référence" placePlaceholder="Lieu du bien"
          places={collectPlaces(properties, PROPERTY_LIST.placeFields)}
          total={properties.length} shown={filteredProperties.length} />
        {filteredProperties.length === 0 ? <NoResults onReset={() => setPropertyFilters(DEFAULT_FILTERS)} /> : (
        <div className="grid grid-cols-1 gap-4">
          {filteredProperties.map(p => (
            <div key={p.id} className="bg-white rounded-xl border border-gray-100 p-3 sm:p-5 flex flex-wrap items-start gap-3 md:flex-nowrap md:items-center md:gap-5">
              <div className="relative flex w-full min-w-0 items-start gap-3 md:flex-1 md:items-center md:gap-5">
                <PropertyPreviewButton property={p} onOpen={onOpen} />
                {p.images?.[0] && <img src={p.images[0]} alt={p.title} width={80} height={64} decoding="async" loading="lazy" className="w-16 sm:w-20 h-16 object-cover rounded-lg flex-shrink-0" />}
                <div className="flex-1 min-w-0 [overflow-wrap:anywhere]">
                  <div className="flex flex-wrap items-center gap-2 md:flex-nowrap">
                    <h3 className="font-semibold text-gray-900 leading-snug md:truncate">{p.title}</h3>
                    {p.is_offmarket && <span className="text-xs bg-amber-50 text-amber-600 border border-amber-200 px-2 py-0.5 rounded-full font-medium flex-shrink-0">🔒 Off-market</span>}
                  </div>
                  <p className="text-sm text-gray-600">{p.location}</p>
                  <p className="text-sm font-bold text-orange-500 mt-1">
                    {euros.format(p.price)}
                  </p>
                </div>
              </div>
              <div className="flex w-full flex-wrap items-center gap-2 md:w-auto md:shrink-0">
                {p.matterport_url && <span className="text-xs bg-blue-50 text-blue-600 px-2 py-1 rounded-lg font-medium">360°</span>}
                <span className={`text-xs px-2 py-1 rounded-lg font-medium ${p.status === 'active' ? 'bg-green-50 text-green-600' : p.status === 'sold' ? 'bg-gray-100 text-gray-600' : 'bg-yellow-50 text-yellow-600'}`}>
                  {p.status === 'active' ? 'Actif' : p.status === 'sold' ? 'Vendu' : 'Brouillon'}
                </span>
                <div className="flex w-full flex-wrap items-center justify-between border-t border-gray-100 pt-1 md:contents">
                  {mandateByProperty[p.id] && (
                    <Link href={`/dashboard/bien/${mandateByProperty[p.id].id}`} className="text-sm text-gray-600 hover:text-gray-700 px-1 py-3 sm:px-3 sm:py-1.5 rounded-lg hover:bg-gray-50 transition-colors">📂 Dossier</Link>
                  )}
                  <button onClick={() => { setEditProp(p); setShowPropertyForm(true) }} className="text-sm text-gray-600 hover:text-gray-700 px-1 py-3 sm:px-3 sm:py-1.5 rounded-lg hover:bg-gray-50 transition-colors">Modifier</button>
                  <button onClick={() => deleteProperty(p.id)} className="text-sm text-red-400 hover:text-red-600 px-1 py-3 sm:px-3 sm:py-1.5 rounded-lg hover:bg-red-50 transition-colors">Supprimer</button>
                </div>
              </div>
            </div>
          ))}
        </div>
        )}
        </>
      )}
    </>
  )
})

export default function DashboardPage() {
  const router = useRouter()
  const [user, setUser] = useState<{ id: string; email: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<'properties' | 'buyers' | 'partners' | 'colleagues' | 'matches' | 'sales' | 'invite' | 'profile'>('properties')
  const [mandates, setMandates] = useState<Mandate[]>([])
  const [agentSlug, setAgentSlug] = useState<string | null>(null)
  const [isSuperuser, setIsSuperuser] = useState(false)
  const [profileComplete, setProfileComplete] = useState(true)
  const isAdmin = user?.email === 'macpinpin@me.com'
  const tabStyle = 'inline-flex min-h-11 items-center justify-center gap-1 rounded-lg px-1 py-2 text-[13px] font-semibold max-sm:last:odd:col-span-2 sm:text-sm lg:grow lg:whitespace-nowrap ' +
    (isAdmin ? 'lg:text-[12px]' : 'lg:text-[13px] xl:text-sm')

  const [properties, setProperties] = useState<Property[]>([])
  const [showPropertyForm, setShowPropertyForm] = useState(false)
  const [editProp, setEditProp] = useState<Property | null>(null)

  const [buyers, setBuyers] = useState<Buyer[]>([])
  const [showBuyerForm, setShowBuyerForm] = useState(false)
  const [editBuyer, setEditBuyer] = useState<Buyer | null>(null)
  const [buyerFilter, setBuyerFilter] = useState<'all' | 'hot' | 'warm' | 'cold'>('all')
  const [notice,setNotice]=useState('')
  const [revision,setRevision]=useState(0)
  const [colleagues, setColleagues] = useState<Colleague[]>([])
  const [showColleagueForm, setShowColleagueForm] = useState(false)
  const [editColleague, setEditColleague] = useState<Colleague | null>(null)
  const [expandedBuyer, setExpandedBuyer] = useState<string | null>(null)

  const [propertyFilters, setPropertyFilters] = useState<ListFilters>(DEFAULT_FILTERS)
  const [buyerListFilters, setBuyerListFilters] = useState<ListFilters>(DEFAULT_FILTERS)
  const [colleagueFilters, setColleagueFilters] = useState<ListFilters>(DEFAULT_FILTERS)

  const [selectedMatchProperty, setSelectedMatchProperty] = useState<Property | null>(null)
  const [partnerRevision, setPartnerRevision] = useState(0)
  const [matches, setMatches] = useState<Match[]>([])
  const [matchesVisited, setMatchesVisited] = useState(false)
  const [buyerScope, setBuyerScope] = useState<BuyerScope>('all')
  const [propertyScope, setPropertyScope] = useState<BuyerScope>('all')
  const [propertySearch, setPropertySearch] = useState('')
  const [matchSearch, setMatchSearch] = useState('')
  const [matchFilter, setMatchFilter] = useState<'all' | 'new' | 'seen' | 'dismissed'>('new')
  const [running, setRunning] = useState(false)
  const [matchNotice, setMatchNotice] = useState<{ error: boolean; text: string } | null>(null)

  useEffect(() => { checkUser() }, [])
  useEffect(() => {
    // Switching between a long match list and a short property list must not
    // resize every line of the dashboard when the scrollbar disappears.
    const root = document.documentElement
    const previous = root.style.scrollbarGutter
    root.style.scrollbarGutter = 'stable'
    return () => { root.style.scrollbarGutter = previous }
  }, [])

  async function checkUser() {
    const { data: { user } } = await supabase.auth.getUser()
    const networkTab = isDev && new URLSearchParams(location.search).has('network')
    if (!user) { router.push(networkTab?'/login?network=1':'/login'); return }
    if(networkTab) setTab('colleagues')
    else if (new URLSearchParams(location.search).has('profile')) setTab('profile')
    setUser({ id: user.id, email: user.email! })
    supabase.from('agent_forms').select('name,slug,phone,bio,photo_url,contact_email,superuser').eq('account_id', user.id).single().then(async ({ data }) => {
      setIsSuperuser(data?.superuser === true)
      if (data?.slug) setAgentSlug(data.slug)
      if (!data?.phone && !data?.bio && !data?.photo_url) setProfileComplete(false)
      // Inscription avec confirmation d'e-mail : le nom saisi est resté dans le
      // compte (pas de session à l'inscription) — on le recopie dans le profil.
      const metaName = typeof user.user_metadata?.name === 'string' ? user.user_metadata.name.trim() : ''
      if (data && !data.name && metaName) {
        const base = metaName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent'
        for (const slug of data.slug ? [data.slug] : [base, `${base}-${user.id.slice(0, 4)}`]) {
          const { error } = await supabase.rpc('save_agent', { p_id: user.id, p_values: { name: metaName, slug, contact_email: data.contact_email || user.email } })
          if (!error) { setAgentSlug(slug); break }
        }
      }
    })
    await Promise.all([loadProperties(user.id), loadBuyers(user.id), loadMatches(user.id), loadColleagues(user.id), loadMandates(user.id)])
    setLoading(false)
  }

  async function loadProperties(agentId: string) {
    const { data } = await supabase.from('property_forms').select('*').eq('agent_id', agentId).order('created_at', { ascending: false })
    setProperties(data || [])
  }

  async function loadBuyers(agentId: string) {
    const { data } = await supabase.from('buyer_forms').select('*').eq('agent_id', agentId).order('created_at', { ascending: false })
    setBuyers(data || [])
  }

  async function loadColleagues(agentId: string) {
    const { data } = await supabase.from('agent_forms').select('*').eq('owner_id', agentId).order('created_at', { ascending: false })
    setColleagues(data || [])
  }

  async function loadMandates(agentId: string) {
    const { data, error } = await supabase.from('mandate_forms').select('*').eq('agent_id', agentId).order('created_at', { ascending: false })
    if (error) { alert('Chargement des mandats impossible : ' + error.message); return }
    setMandates((data || []) as Mandate[])
  }

  const deleteMandate = useCallback(async (id: string) => {
    if (!confirm('Supprimer ce dossier (mandat et documents) ?')) return
    const { data: files, error: fileError } = await supabase.from('property_documents').select('file_url').eq('mandate_id', id)
    if (fileError) return alert('Impossible de vérifier les documents de ce dossier.')
    const { error } = await supabase.from('property_mandates').delete().eq('id', id).select('id').single()
    if (error) return alert(error.code === '23503' ? 'Ce mandat est lié à une transaction.' : 'Suppression du dossier impossible.')
    if (files?.length) await supabase.storage.from('property-documents').remove(files.map(f => f.file_url))
    setMandates(prev => prev.filter(m => m.id !== id))
  }, [])

  async function loadMatches(agentId: string) {
    const query = supabase
      .from('matches')
      .select('*, property:property_forms(*), buyer_agent:agent_forms!buyer_agent_id(id,name,phone,contact_email,email,whatsapp), seller_agent:agent_forms!seller_agent_id(id,name,phone,contact_email,email,whatsapp,agency)')
      .or(`buyer_agent_id.eq.${agentId},seller_agent_id.eq.${agentId}`)
    if (isDev) query.eq('dev_active', true).gt('priority_ratio',0.5)
      .order('priority_ratio',{ascending:false})
    query.order('created_at', { ascending: false })
    const { data, error } = await query
    if (error && isDev) {
      setMatchNotice({ error: true, text: 'Impossible de charger les matchs. Rechargez la page pour actualiser la liste.' })
      return false
    }
    setMatches((data || []) as Match[])
    return true
  }

  async function triggerMatching() {
    if (running || !user) return
    setRunning(true)
    if (isDev) {
      resetMatchFilters()
      setMatchNotice(null)
      setTab('matches')
    }
    try {
      const request: RequestInit = { method: 'POST' }
      if (isDev) {
        const { data: { session }, error } = await supabase.auth.getSession()
        if (error || !session?.access_token || session.user.id !== user.id) {
          throw new Error('Session expirée. Reconnectez-vous pour lancer le matching.')
        }
        request.headers = { Authorization: `Bearer ${session.access_token}` }
        request.redirect = 'error'
      }
      const res = await fetch('/api/match/run', request)
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || 'Impossible de lancer le matching.')
      const summary = isDev ? devMatchSummary(data) : ''
      if (!await loadMatches(user.id)) return
      setMatchesVisited(true)
      setTab('matches')
      if (isDev) {
        resetMatchFilters()
        setMatchNotice({ error: false, text: summary })
      } else {
        alert(`Matching terminé — ${data.matched} nouveau(x) match(s) trouvé(s)`)
      }
    } catch (e) {
      const message = e instanceof Error && !(e instanceof SyntaxError || e instanceof TypeError)
        ? e.message : 'Le service de matching est indisponible. Réessayez dans un instant.'
      if (isDev) setMatchNotice({ error: true, text: message })
      else alert(`Erreur : ${message}`)
    } finally {
      setRunning(false)
    }
  }

  const updateMatchStatus = useCallback(async (id: string, status: 'seen' | 'dismissed') => {
    const query = supabase.from('matches').update({ status }).eq('id', id)
    if (isDev) {
      const { error } = await query.eq('dev_active', true).select('id').single()
      if (error) {
        setMatchNotice({ error: true, text: 'Impossible de modifier ce match. Rechargez la page pour actualiser la liste.' })
        return
      }
    } else await query
    setMatches(prev => prev.map(m => m.id === id ? { ...m, status } : m))
  }, [])

  const deleteProperty = useCallback(async (id: string) => {
    if (!confirm('Supprimer ce bien ?')) return
    const { error } = await supabase.from('properties').delete().eq('id', id).select('id').single()
    if (error) return alert('Suppression impossible. Vérifiez les transactions liées au bien.')
    setProperties(prev => prev.filter(p => p.id !== id))
  }, [])

  async function deleteBuyer(id: string) {
    if (!confirm('Supprimer ce contact ?')) return
    const { error } = await supabase.from('buyers').delete().eq('id', id).select('id').single()
    if (error) return alert(error.code === '23503' ? 'Ce contact est lié à une transaction.' : 'Suppression impossible.')
    setBuyers(prev => prev.filter(b => b.id !== id))
  }

  async function exportToVCard(b: Buyer) {
    const firstName = b.first_name || b.name.split(' ').slice(0, -1).join(' ') || b.name
    const lastName = b.last_name || (b.name.split(' ').length > 1 ? b.name.split(' ').slice(-1)[0] : '')
    const fullName = [firstName, lastName].filter(Boolean).join(' ')
    const now = new Date().toISOString()
    const notesParts = [
      b.source ? `Raison du contact: ${b.source}` : '',
      b.notes ? b.notes : '',
    ].filter(Boolean).join(' | ')
    const lines = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `UID:enestwork-${b.id}`,
      `FN:${fullName}`,
      `N:${lastName};${firstName};;;`,
      b.company ? `ORG:${b.company}` : '',
      b.phone ? `TEL;TYPE=CELL:${b.phone}` : '',
      b.email ? `EMAIL:${b.email}` : '',
      notesParts ? `NOTE:${notesParts}` : '',
      'CATEGORIES:eNestWork',
      `REV:${now.replace(/[-:]/g, '').split('.')[0]}Z`,
      'END:VCARD',
    ].filter(Boolean).join('\r\n')
    const blob = new Blob([lines], { type: 'text/vcard;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${b.name.replace(/\s+/g, '_')}.vcf`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    const { data } = await supabase.from('buyers').update({ contact_synced_at: now }).eq('id', b.id).select().single()
    if (data) setBuyers(prev => prev.map(x => x.id === b.id ? { ...x, contact_synced_at: now } : x))
  }

  async function deleteColleague(id: string) {
    if (!confirm('Supprimer ce collègue ?')) return
    if (!user) return
    const { error } = await supabase.from('agents').delete().eq('owner_id', user.id).eq('id', id).select('id').single()
    if (error) return alert(error.code === '23503' ? 'Ce collègue est lié à un mandat ou une transaction.' : 'Suppression impossible.')
    setColleagues(prev => prev.filter(c => c.id !== id))
    if (user) void loadBuyers(user.id)
  }

  async function exportColleagueVCard(c: Colleague) {
    const now = new Date().toISOString()
    const notesParts = [
      c.specialty ? `Spécialité: ${c.specialty}` : '',
      c.district ? `Zone: ${c.district}` : '',
      c.notes || '',
    ].filter(Boolean).join(' | ')
    const lines = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `UID:enestwork-colleague-${c.id}`,
      `FN:${c.first_name} ${c.last_name}`,
      `N:${c.last_name};${c.first_name};;;`,
      c.title ? `TITLE:${c.title}` : '',
      c.agency ? `ORG:${c.agency}` : '',
      c.phone ? `TEL;TYPE=CELL:${c.phone}` : '',
      c.email ? `EMAIL:${c.email}` : '',
      notesParts ? `NOTE:${notesParts}` : '',
      'CATEGORIES:eNestWork,Collègues',
      `REV:${now.replace(/[-:]/g, '').split('.')[0]}Z`,
      'END:VCARD',
    ].filter(Boolean).join('\r\n')
    const blob = new Blob([lines], { type: 'text/vcard;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${c.first_name}_${c.last_name}.vcf`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    const { data } = await supabase.from('agents').update({ contact_synced_at: now }).eq('owner_id', c.owner_id).eq('id', c.id).select().single()
    if (data) setColleagues(prev => prev.map(x => x.id === c.id ? { ...x, contact_synced_at: now } : x))
  }

  function handleColleagueSaved(c: Colleague) {
    if (user) void loadBuyers(user.id)
    if (editColleague) setColleagues(prev => prev.map(x => x.id === c.id ? c : x))
    else setColleagues(prev => [c, ...prev])
    setShowColleagueForm(false)
    setEditColleague(null)
  }

  async function handleLogout() {
    await supabase.auth.signOut()
    router.push('/login')
  }

  function handlePropertySaved(prop: Property) {
    if (editProp) setProperties(prev => prev.map(p => p.id === prop.id ? prop : p))
    else setProperties(prev => [prop, ...prev])
    setShowPropertyForm(false)
    setEditProp(null)
  }

  function handleBuyerSaved(buyer: Buyer) {
    if (user) void loadBuyers(user.id)
    if (editBuyer) setBuyers(prev => prev.map(b => b.id === buyer.id ? buyer : b))
    else setBuyers(prev => [buyer, ...prev])
    setShowBuyerForm(false)
    setEditBuyer(null)
  }

  const statusBuyers = useMemo(() => buyerFilter === 'all' ? buyers : buyers.filter(b => b.status === buyerFilter), [buyers,buyerFilter])
  const filteredBuyers = useMemo(() => applyListFilters(statusBuyers, buyerListFilters, BUYER_LIST), [statusBuyers,buyerListFilters])
  const filteredColleagues = useMemo(() => applyListFilters(colleagues, colleagueFilters, COLLEAGUE_LIST), [colleagues,colleagueFilters])
  const ownBuyers = useMemo(() => new Map(buyers.filter(b => b.agent_id === user?.id).map(b => [b.id,b])), [buyers,user?.id])
  const searchedMatches = useMemo(() => filterMatchProperties(filterMatchBuyers(matches, ownBuyers, user?.id, matchSearch), propertySearch),
    [matches,ownBuyers,user?.id,matchSearch,propertySearch])
  const results = useMemo(() => matchResults(searchedMatches,user?.id,matchFilter,buyerScope,propertyScope),
    [searchedMatches,user?.id,matchFilter,buyerScope,propertyScope])
  const filteredMatches = results.rows
  // Keep the existing cards when switching back to properties, without mounting
  // a hidden list on first load. Filtering and status changes still update it.
  const matchCards = useMemo(() => matchesVisited ? (
    <div className="grid gap-4">
      {filteredMatches.map(m => (
        <MatchCard key={m.id} m={m} isMine={m.buyer_agent_id === user?.id}
          buyer={m.buyer_agent_id === user?.id ? ownBuyers.get(m.buyer_id) : undefined}
          ownProperty={m.seller_agent_id === user?.id}
          updateMatchStatus={updateMatchStatus} setSelectedMatchProperty={setSelectedMatchProperty} />
      ))}
    </div>
  ) : null, [matchesVisited, filteredMatches, ownBuyers, user?.id, updateMatchStatus])

  function resetMatchFilters() {
    setMatchesVisited(true)
    setPropertyScope('all')
    setPropertySearch('')
    setBuyerScope('all')
    setMatchSearch('')
    setMatchFilter('new')
  }
  const sections = useRef<HTMLElement>(null)
  function showSection(next: typeof tab) {
    setTab(next)
    if (window.matchMedia('(max-width: 767px)').matches) {
      requestAnimationFrame(() => sections.current?.scrollIntoView({block: 'start'}))
    }
  }

  function showProspects(status: 'hot' | 'warm') {
    setBuyerListFilters(DEFAULT_FILTERS)
    setBuyerFilter(status)
    setExpandedBuyer(null)
    showSection('buyers')
  }

  const newMatchCount = useMemo(() => matches.filter(m => m.status === 'new').length, [matches])

  function getBuyerMatches(buyerId: string) {
    return matches.filter(m => m.buyer_id === buyerId && (isDev ? m.status === 'new' : m.status !== 'dismissed'))
  }

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center">
      <p>Chargement…</p>
    </div>
  )

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900">
      <BrandHeader>
        <div className="flex min-w-0 flex-col items-end self-stretch text-right">
          <h1 className="sr-only">eNestWork</h1>
          <p className="mb-2 text-sm text-gray-200 [overflow-wrap:anywhere]">{user?.email}</p>
          <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-2">
            <a href="/biens" className="text-sm text-white hover:text-orange-300">🌐 Site public</a>
            {agentSlug && <a href={`/agents/${agentSlug}`} target="_blank" className="text-sm text-orange-300 hover:underline font-medium">Voir ma page →</a>}
            {isSuperuser && <a href="/dashboard/superuser" className="text-sm font-medium text-orange-300 hover:text-orange-200">Dashboard SuperUser</a>}
            <button onClick={handleLogout} className="text-sm text-white hover:text-orange-300">Déconnexion</button>
          </div>
          <div className="mt-auto pt-3">
            <button type="button" onClick={() => showSection('profile')} aria-pressed={tab === 'profile'}
              className="rounded-lg border border-gray-400 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 aria-pressed:bg-white aria-pressed:text-gray-900">
              👤 Mon Profil
            </button>
          </div>
        </div>
      </BrandHeader>

      {/* Bandeau onboarding si profil incomplet */}
      {!profileComplete && (
        <div className="bg-orange-50 border-b border-orange-100 px-6 py-4">
          <div className="max-w-5xl mx-auto flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <span className="text-2xl">👋</span>
              <div>
                <p className="font-semibold text-orange-800 text-sm">Bienvenue sur eNestWork ! Complétez votre profil pour activer votre minisite.</p>
                <p className="text-xs text-orange-600 mt-0.5">Ajoutez votre photo, téléphone et bio pour que vos clients puissent vous contacter.</p>
              </div>
            </div>
            <button onClick={() => setTab('profile')}
              className="bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold px-4 py-2 rounded-xl transition-colors whitespace-nowrap">
              Compléter mon profil →
            </button>
          </div>
        </div>
      )}

      <div className="max-w-5xl mx-auto px-6 py-8">

        {/* Stats */}
        <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {[
            { label: 'Biens', count: properties.length, color: 'text-gray-900',
              open: () => { setPropertyFilters(DEFAULT_FILTERS); showSection('properties') } },
            { label: '🔴 Prospects chauds', count: buyers.filter(b => b.status === 'hot').length, color: 'text-red-700',
              open: () => showProspects('hot') },
            { label: '🟡 Prospects tièdes', count: buyers.filter(b => b.status === 'warm').length, color: 'text-amber-700',
              open: () => showProspects('warm') },
            { label: '🔔 Nouveaux matchs', count: newMatchCount, color: 'text-orange-700', notify: newMatchCount > 0,
              open: () => { resetMatchFilters(); showSection('matches') } },
          ].map(({ label, count, color, open, notify }) => (
            <button key={label} type="button" onClick={open}
              className="relative flex cursor-pointer flex-col items-start rounded-xl border border-gray-200 bg-white p-3 text-left hover:border-orange-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-orange-700 sm:p-5">
              <span className={`text-3xl font-bold ${color}`}>{count}</span>
              <span className="mt-1 text-sm text-gray-700">{label}</span>
              {notify && <span className="absolute right-4 top-4 size-2.5 rounded-full bg-orange-500 motion-safe:animate-pulse" />}
            </button>
          ))}
        </div>

        {/* Onglets */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <nav ref={sections} aria-label="Sections du tableau de bord" className="scroll-mt-3 grid w-full min-w-0 grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1 sm:grid-cols-3 lg:flex lg:flex-nowrap lg:gap-0.5">
          <button data-properties-tab onClick={() => setTab('properties')}
            className={`${tabStyle} ${tab === 'properties' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-700'}`}>
            🏡 Mes biens
          </button>
          <button onClick={() => setTab('buyers')}
            className={`${tabStyle} ${tab === 'buyers' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-700'}`}>
            👤 Mes contacts
          </button>
          {isDev && <button onClick={() => setTab('partners')} aria-pressed={tab === 'partners'}
            className={`${tabStyle} ${tab === 'partners' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-700'}`}>
            👥 Mes partenaires
          </button>}
          <button onClick={() => setTab('colleagues')}
            className={`${tabStyle} ${tab === 'colleagues' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-700'}`}>
            🤝 Mes collègues
          </button>
          <button onClick={() => setTab('sales')}
            className={`${tabStyle} ${tab === 'sales' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-700'}`}>
            Mes transactions
          </button>
          <button onClick={() => { resetMatchFilters(); setTab('matches') }}
            className={`${tabStyle} ${tab === 'matches' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-700'}`}>
            <span>🔔 Mes matchs</span>
            {newMatchCount > 0 && <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-orange-700 px-1 text-[11px] font-bold leading-5 text-white">{newMatchCount}</span>}
          </button>
          {isAdmin && (
            <button onClick={() => setTab('invite')}
              className={`${tabStyle} ${tab === 'invite' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-700'}`}>
              ✉️ Invitations
            </button>
          )}
        </nav>
        <button onClick={triggerMatching} disabled={running}
          className="text-sm bg-orange-50 text-orange-500 border border-orange-200 hover:bg-orange-100 disabled:opacity-50 font-semibold px-4 py-2 rounded-xl transition-colors">
          {running ? '⏳ Matching…' : '🔍 Lancer le matching'}
        </button>
        </div>

        {isDev && (tab === 'matches' || (tab === 'buyers' && matchNotice?.error)) && (
          <p role={matchNotice?.error ? 'alert' : 'status'}
            className={`mb-4 rounded-xl border px-4 py-3 text-sm ${matchNotice?.error
              ? 'border-red-100 bg-red-50 text-red-700'
              : 'border-gray-200 bg-white text-gray-700'}`}>
            {running ? 'Recherche des correspondances en cours…' : matchNotice?.text || 'En DEV, le matching est manuel. Seuls les SuperUsers reçoivent les nouvelles correspondances par e-mail.'}
          </p>
        )}

        {tab === 'sales' && <SalesList mandates={mandates} properties={properties} buyers={buyers} />}
        {isDev && tab === 'partners' && <Partners properties={properties} onOpen={setSelectedMatchProperty} revision={partnerRevision} />}

        {/* ── Onglet Biens ── */}
        <div hidden={tab !== 'properties'}>
          <PropertiesPanel propertyFilters={propertyFilters} setPropertyFilters={setPropertyFilters}
            properties={properties} mandates={mandates} onOpen={setSelectedMatchProperty}
            setEditProp={setEditProp} setShowPropertyForm={setShowPropertyForm}
            deleteProperty={deleteProperty} deleteMandate={deleteMandate} />
        </div>

        {/* ── Onglet Mes contacts ── */}
        {tab === 'buyers' && (
          <>
            <div className="mb-4 flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between">
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                {(['all', 'hot', 'warm', 'cold'] as const).map(f => (
                  <button key={f} aria-pressed={buyerFilter === f} onClick={() => setBuyerFilter(f)}
                    className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${buyerFilter === f ? 'bg-orange-500 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-orange-300'}`}>
                    {f === 'all' ? `Tous (${buyers.length})` : f === 'hot' ? `🔴 Chauds (${buyers.filter(b => b.status === 'hot').length})` : f === 'warm' ? `🟡 Tièdes (${buyers.filter(b => b.status === 'warm').length})` : `🔵 Froids (${buyers.filter(b => b.status === 'cold').length})`}
                  </button>
                ))}
              </div>
              <button onClick={() => { setEditBuyer(null); setShowBuyerForm(true) }}
                className="bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors">
                + Ajouter un contact
              </button>
            </div>
            {buyers.length > 0 && (
              <ListToolbar id="buyers" filters={buyerListFilters} onChange={setBuyerListFilters}
                searchPlaceholder="Nom, prénom, société, email…" placePlaceholder="Lieu recherché"
                places={collectPlaces(buyers, BUYER_LIST.placeFields)}
                total={statusBuyers.length} shown={filteredBuyers.length} />
            )}
            {buyers.length > 0 && filteredBuyers.length === 0 ? (
              <NoResults onReset={() => { setBuyerListFilters(DEFAULT_FILTERS); setBuyerFilter('all') }} />
            ) : filteredBuyers.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-12 text-center">
                <p className="text-4xl mb-3">👤</p>
                <p className="text-gray-600 mb-4">Aucun contact pour l’instant</p>
                <button onClick={() => setShowBuyerForm(true)} className="bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors">
                  Ajouter mon premier contact
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3">
                {filteredBuyers.map(b => {
                  const bMatches = getBuyerMatches(b.id)
                  const isExpanded = expandedBuyer === b.id
                  return (
                    <div key={b.id} className="bg-white rounded-xl border border-gray-100 overflow-hidden">
                      <div className="flex flex-wrap items-start gap-3 p-3 md:flex-nowrap md:items-center md:gap-5 md:p-5">
                        <div className="w-10 h-10 rounded-full bg-orange-100 flex items-center justify-center text-orange-600 font-bold text-sm flex-shrink-0">
                          {b.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-semibold text-gray-900">
                              {b.first_name || b.last_name ? <>{b.first_name} <span className="font-bold">{b.last_name}</span></> : b.name}
                            </h3>
                            {b.company && <span className="text-xs text-gray-600 italic">{b.company}</span>}
                            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_CONFIG[b.status].bg}`}>
                              {STATUS_CONFIG[b.status].label}
                            </span>
                            {bMatches.length > 0 && (
                              <button onClick={() => setExpandedBuyer(isExpanded ? null : b.id)}
                                className="text-xs bg-orange-50 text-orange-600 border border-orange-200 px-2 py-0.5 rounded-full font-semibold hover:bg-orange-100 transition-colors">
                                🔔 {bMatches.length} match{bMatches.length > 1 ? 's' : ''}
                              </button>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
                            {b.phone && <span>📞 {b.phone}</span>}
                            {b.email && <span>✉️ {b.email}</span>}
                            {b.nationality && <span>🌍 {b.nationality}</span>}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
                            {(b.property_types?.length || b.property_type) ? <span>🏠 {b.property_types?.join(' / ') || b.property_type}</span> : null}
                            {(b.budget_min || b.budget_max) && (
                              <span>💰 {b.budget_min ? new Intl.NumberFormat('fr-FR', { notation: 'compact' }).format(b.budget_min) : '0'}€ — {b.budget_max ? new Intl.NumberFormat('fr-FR', { notation: 'compact' }).format(b.budget_max) : '∞'}€</span>
                            )}
                            {b.district && <span>📍 {b.district}{b.concelho ? ` › ${b.concelho}` : ''}</span>}
                            {b.last_contact && <span>🕐 {new Date(b.last_contact).toLocaleDateString('fr-FR')}</span>}
                          </div>
                        </div>
                        <div className="flex w-full flex-wrap items-center justify-between gap-1 border-t border-gray-100 pt-2 max-md:[&>button]:min-h-11 max-md:[&>button]:px-2 md:w-auto md:shrink-0 md:gap-2 md:border-0 md:pt-0">
                          <button
                            onClick={() => exportToVCard(b)}
                            title={b.contact_synced_at ? 'Cliquer pour resynchroniser' : 'Exporter vers Contacts iPhone/Mac'}
                            className="text-sm px-3 py-1.5 rounded-lg hover:bg-gray-50 transition-colors flex flex-col items-center">
                            <span className="flex items-center gap-1">
                              <span>{b.contact_synced_at ? '✅' : '📇'}</span>
                              <span className="text-gray-600 hidden sm:inline">{b.contact_synced_at ? 'Synced' : 'Contacts'}</span>
                            </span>
                            {b.contact_synced_at && <span className="text-[10px] text-gray-600">{new Date(b.contact_synced_at).toLocaleDateString('fr-FR')}</span>}
                          </button>
                          <button onClick={() => { setEditBuyer(b); setShowBuyerForm(true) }} className="text-sm text-gray-600 hover:text-gray-700 px-3 py-1.5 rounded-lg hover:bg-gray-50 transition-colors">Modifier</button>
                          <button onClick={() => deleteBuyer(b.id)} className="text-sm text-red-400 hover:text-red-600 px-3 py-1.5 rounded-lg hover:bg-red-50 transition-colors">Supprimer</button>
                        </div>
                      </div>
                      {/* Matchs de ce contact */}
                      {isExpanded && bMatches.length > 0 && (
                        <div className="border-t border-gray-50 bg-orange-50/30 px-5 py-4 flex flex-col gap-3">
                          <p className="text-xs font-bold text-gray-600 uppercase tracking-wider">Biens correspondants</p>
                          {bMatches.map(m => {
                            const prop = m.property as Property | undefined
                            if (!prop && !isDev) return null
                            return (
                              <div key={m.id} className="bg-white rounded-xl p-4 flex flex-wrap items-center gap-4 border border-gray-100">
                                <div className="relative flex min-w-0 flex-[1_1_18rem] items-center gap-3">
                                  {prop && <PropertyPreviewButton property={prop} onOpen={setSelectedMatchProperty} />}
                                  {prop?.images?.[0] && <img src={prop.images[0]} alt="" className="w-14 h-12 object-cover rounded-lg flex-shrink-0" />}
                                  <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <p className="font-semibold text-sm text-gray-900">{prop?.title ?? 'Détails du bien confidentiels'}</p>
                                      {prop?.is_offmarket && <span className="text-xs bg-amber-50 text-amber-600 px-1.5 py-0.5 rounded font-medium">🔒 Off-market</span>}
                                    </div>
                                    {prop && <p className="text-xs text-gray-600">{prop.location} · {euros.format(prop.price)}</p>}
                                    <div className="mt-2 max-w-xs"><ScoreBar match={m} /></div>
                                  </div>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  {user && m.seller_agent_id !== user.id && <MatchAgent agent={m.seller_agent} />}
                                  {isDev && <MatchDetail match={m}/>}
                                  {m.status === 'new' && <button onClick={() => updateMatchStatus(m.id, 'seen')} className="text-xs px-3 py-1.5 bg-green-50 text-green-600 rounded-lg font-medium hover:bg-green-100 transition-colors">✓ Vu</button>}
                                  <button onClick={() => updateMatchStatus(m.id, 'dismissed')} className="text-xs px-3 py-1.5 bg-gray-50 text-gray-600 rounded-lg font-medium hover:bg-gray-100 transition-colors">✕ Ignorer</button>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}

        {/* ── Onglet Collègues ── */}
        {tab === 'colleagues' && (
          <>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-900">Mes collègues</h2>
              <button onClick={() => { setEditColleague(null); setShowColleagueForm(true) }}
                className="bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition-colors">
                + Ajouter un collègue
              </button>
            </div>
            {isDev && <Network key={revision} notice={notice}/>}
            {colleagues.length === 0 ? isDev ? null : (
              <div className="text-center py-20">
                <p className="text-4xl mb-3">🤝</p>
                <p className="text-gray-600 text-sm">Aucun collègue pour l’instant</p>
              </div>
            ) : (
              <>
              {isDev && <h3 className="font-semibold mb-3 text-black">Fiches privées avant activation</h3>}
              <ListToolbar id="colleagues" filters={colleagueFilters} onChange={setColleagueFilters}
                searchPlaceholder="Nom, prénom, agence…" placePlaceholder="Zone du collègue"
                places={collectPlaces(colleagues, COLLEAGUE_LIST.placeFields)}
                total={colleagues.length} shown={filteredColleagues.length} />
              {filteredColleagues.length === 0 ? <NoResults onReset={() => setColleagueFilters(DEFAULT_FILTERS)} /> : (
              <div className="grid gap-3">
                {filteredColleagues.map(c => {
                  const linkedProp = properties.find(p => p.id === c.property_id)
                  return (
                    <div key={c.id} className="bg-white rounded-xl border border-gray-100 p-5 flex items-center gap-5">
                      <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-bold text-sm flex-shrink-0">
                        {c.first_name.charAt(0).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-semibold text-black">{c.first_name} <span className="font-bold">{c.last_name}</span></h3>
                          {c.title && <span className="text-xs bg-blue-50 text-blue-600 px-2 py-0.5 rounded-full font-medium">{c.title}</span>}
                          {c.agency && <span className="text-xs text-black italic">{c.agency}</span>}
                        </div>
                        <div className="flex gap-4 mt-1 text-xs text-black flex-wrap">
                          {c.phone && <span>📞 {c.phone}</span>}
                          {c.email && <span>✉️ {c.email}</span>}
                          {c.district && <span>📍 {c.district}</span>}
                          {c.specialty && <span>🏠 {c.specialty}</span>}
                        </div>
                        {linkedProp && (
                          <div className="mt-1 text-xs text-orange-500 font-medium">
                            🔗 {linkedProp.ref ? `[${linkedProp.ref}] ` : ''}{linkedProp.title}
                          </div>
                        )}
                        {c.notes && <p className="mt-1 text-xs text-black truncate">{c.notes}</p>}
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                          onClick={() => exportColleagueVCard(c)}
                          title={c.contact_synced_at ? 'Cliquer pour resynchroniser' : 'Exporter vers Contacts iPhone/Mac'}
                          className="text-sm px-3 py-1.5 rounded-lg hover:bg-gray-50 transition-colors flex flex-col items-center">
                          <span className="flex items-center gap-1">
                            <span>{c.contact_synced_at ? '✅' : '📇'}</span>
                            <span className="text-black hidden sm:inline">{c.contact_synced_at ? 'Synced' : 'Contacts'}</span>
                          </span>
                          {c.contact_synced_at && <span className="text-[10px] text-black">{new Date(c.contact_synced_at).toLocaleDateString('fr-FR')}</span>}
                        </button>
                        <button onClick={() => { setEditColleague(c); setShowColleagueForm(true) }} className="text-sm text-black hover:text-gray-700 px-3 py-1.5 rounded-lg hover:bg-gray-50 transition-colors">Modifier</button>
                        <button onClick={() => deleteColleague(c.id)} className="text-sm text-red-400 hover:text-red-600 px-3 py-1.5 rounded-lg hover:bg-red-50 transition-colors">Supprimer</button>
                      </div>
                    </div>
                  )
                })}
              </div>
              )}
              </>
            )}
          </>
        )}

        {/* ── Onglet Matchs ── */}
        {matchesVisited && (
          <div hidden={tab !== 'matches'}>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <input type="search" value={matchSearch} onChange={event => setMatchSearch(event.target.value)}
                aria-label="Rechercher un contact ou un confrère" placeholder="Rechercher un contact ou un confrère…"
                className="min-w-0 w-full flex-auto rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm text-gray-900 focus:border-orange-500 sm:w-72" />
              {(['mine','partners'] as const).map(scope => (
                <button key={scope} type="button" aria-pressed={buyerScope === scope}
                  onClick={() => { setMatchFilter('new'); setBuyerScope(buyerScope === scope ? 'all' : scope) }}
                  className="rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-medium text-blue-800 hover:bg-blue-50 aria-pressed:border-blue-700 aria-pressed:bg-blue-700 aria-pressed:text-white">
                  {scope === 'mine' ? 'Mes contacts' : 'Contacts des confrères'} ({scope === 'mine' ? results.buyerMine : results.buyerPartners})
                </button>
              ))}
            </div>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <input type="search" value={propertySearch} onChange={event => setPropertySearch(event.target.value)}
                aria-label="Bien · titre, référence ou lieu" placeholder="Bien · titre, référence ou lieu…"
                className="min-w-0 w-full flex-auto rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm text-gray-900 focus:border-orange-500 sm:w-72" />
              {(['mine','partners'] as const).map(scope => (
                <button key={scope} type="button" aria-pressed={propertyScope === scope}
                  onClick={() => { setMatchFilter('new'); setPropertyScope(propertyScope === scope ? 'all' : scope) }}
                  className="rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-medium text-blue-800 hover:bg-blue-50 aria-pressed:border-blue-700 aria-pressed:bg-blue-700 aria-pressed:text-white">
                  {scope === 'mine' ? 'Mes biens' : 'Biens confrères'} ({scope === 'mine' ? results.propertyMine : results.propertyPartners})
                </button>
              ))}
              {(matchSearch || propertySearch || buyerScope !== 'all' || propertyScope !== 'all') && <button type="button" className="px-2 py-2 text-sm text-gray-600 underline" onClick={resetMatchFilters}>Réinitialiser</button>}
            </div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex flex-wrap gap-2">
                {(['new', 'seen', 'all', 'dismissed'] as const).map(f => (
                  <button key={f} aria-pressed={matchFilter === f} onClick={() => { setBuyerScope('all'); setPropertyScope('all'); setMatchFilter(f) }}
                    className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${matchFilter === f ? 'bg-orange-500 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-orange-300'}`}>
                    {f === 'new' ? `🆕 Nouveaux (${searchedMatches.filter(m => m.status === 'new').length})` : f === 'seen' ? `✓ Vus (${searchedMatches.filter(m => m.status === 'seen').length})` : f === 'all' ? `Tous (${searchedMatches.length})` : `✕ Ignorés (${searchedMatches.filter(m => m.status === 'dismissed').length})`}
                  </button>
                ))}
              </div>
            </div>
            {filteredMatches.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-12 text-center">
                <p className="text-4xl mb-3">🔔</p>
                <p className="text-gray-600">{matchSearch.trim() || propertySearch.trim() ? 'Aucun match pour cette recherche' : matchFilter === 'new' ? 'Aucun nouveau match' : isDev && matches.length ? 'Aucun match pour ce filtre' : 'Aucun match pour l’instant'}</p>
                {!isDev && <p className="text-xs text-gray-600 mt-2">Le matching s’exécute automatiquement chaque matin à 8h</p>}
              </div>
            ) : matchCards}
          </div>
        )}
      </div>

      {selectedMatchProperty && <MatchProperty property={selectedMatchProperty} onClose={() => setSelectedMatchProperty(null)}
        onPartnersChanged={isDev && user && selectedMatchProperty.agent_id === user.id
          ? () => setPartnerRevision(n => n+1) : undefined} />}

      {isDev && <TabTiming />}
      {/* ── Onglet Invitations (admin only) ── */}
      {tab === 'invite' && isAdmin && (
        <div className="max-w-5xl mx-auto px-6 py-8">
          <InviteTab />
        </div>
      )}

      {/* ── Onglet Profil ── */}
      {tab === 'profile' && user && (
        <div className="max-w-5xl mx-auto px-3 py-8 sm:px-6 [overflow-wrap:anywhere]">
          <ProfileTab userId={user.id} />
          <AccountSettings />
        </div>
      )}

      {showPropertyForm && (
        <PropertyForm agentId={user!.id} property={editProp} onSaved={handlePropertySaved} onClose={() => { setShowPropertyForm(false); setEditProp(null) }} />
      )}
      {showColleagueForm && (
        <ColleagueForm
          agentId={user!.id}
          colleague={editColleague}
          properties={properties}
          onSaved={handleColleagueSaved}
          onInvited={msg=>{setNotice(msg);setRevision(n=>n+1);setShowColleagueForm(false);void loadColleagues(user!.id)}}
          onClose={() => { setShowColleagueForm(false); setEditColleague(null) }}
        />
      )}
      {showBuyerForm && (
        <BuyerForm agentId={user!.id} buyer={editBuyer} onSaved={handleBuyerSaved} onClose={() => { setShowBuyerForm(false); setEditBuyer(null) }} />
      )}
    </main>
  )
}
