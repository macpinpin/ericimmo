import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import dns from 'node:dns/promises'
import { isIP } from 'node:net'
import { getDistricts, getConcelhos, getFreguesias } from '@/lib/portugal'
import { renderPage } from '@/lib/server/render-page'
import { selectListingImages } from '@/lib/server/listing-images'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
const PROPERTY_TYPES = ['villa', 'apartment', 'land', 'commercial', 'other']

function isPrivateIp(ip: string): boolean {
  if (ip.includes(':')) {
    const lower = ip.toLowerCase()
    if (lower === '::1') return true
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true
    if (lower.startsWith('::ffff:')) {
      const v4 = lower.split(':').pop()!
      if (isIP(v4)) return isPrivateIp(v4)
    }
    return false
  }
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some(n => Number.isNaN(n))) return true
  const [a, b] = parts
  if (a === 10 || a === 127 || a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  return false
}

async function assertPublicHost(hostnameRaw: string) {
  const hostname = hostnameRaw.replace(/^\[|\]$/g, '')
  if (/^(localhost)$/i.test(hostname)) throw new Error('URL non autorisée')
  if (isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new Error('URL non autorisée')
    return
  }
  const records = await dns.lookup(hostname, { all: true })
  for (const r of records) {
    if (isPrivateIp(r.address)) throw new Error('URL non autorisée')
  }
}

async function safeFetch(target: string, opts: { maxBytes: number; timeoutMs: number; accept?: string }) {
  let current = target
  for (let hop = 0; hop < 5; hop++) {
    const parsed = new URL(current)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('URL non autorisée')
    await assertPublicHost(parsed.hostname)

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs)
    let res: Response
    try {
      res = await fetch(current, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: opts.accept || '*/*',
          'Accept-Language': 'pt-PT,pt;q=0.9,fr;q=0.8,en;q=0.7',
        },
        redirect: 'manual',
        signal: controller.signal,
      })
    } finally {
      clearTimeout(timer)
    }

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get('location')
      if (!location) throw new Error('Redirection invalide')
      current = new URL(location, current).href
      continue
    }
    if (res.status === 403 || res.status === 429 || res.status === 503) {
      throw new Error(`Ce site bloque les accès automatisés (erreur ${res.status}) — impossible d'importer depuis ce portail. Essayez un autre lien, ou remplissez le formulaire manuellement.`)
    }
    if (!res.ok) throw new Error(`Erreur HTTP ${res.status}`)

    const reader = res.body?.getReader()
    const contentType = res.headers.get('content-type') || ''
    if (!reader) return { buffer: Buffer.alloc(0), contentType, finalUrl: current }
    const chunks: Uint8Array[] = []
    let total = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > opts.maxBytes) { reader.cancel(); break }
      chunks.push(value)
    }
    return { buffer: Buffer.concat(chunks), contentType, finalUrl: current }
  }
  throw new Error('Trop de redirections')
}

function extractMeta(html: string, property: string): string | null {
  const patterns = [
    new RegExp(`<meta[^>]+property=["']${property}["'][^>]+content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+property=["']${property}["']`, 'i'),
    new RegExp(`<meta[^>]+name=["']${property}["'][^>]+content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+name=["']${property}["']`, 'i'),
  ]
  for (const re of patterns) {
    const m = html.match(re)
    if (m) return m[1]
  }
  return null
}

function extractImages(html: string, baseUrl: string): string[] {
  const urls = new Set<string>()
  const imgRe = /<img[^>]+(?:data-src|data-lazy|src)=["']([^"'\s]+)["']/gi
  let m
  while ((m = imgRe.exec(html)) && urls.size < 60) {
    try { urls.add(new URL(m[1], baseUrl).href) } catch { /* ignore invalid src */ }
  }
  const ogImage = extractMeta(html, 'og:image')
  if (ogImage) {
    try { urls.add(new URL(ogImage, baseUrl).href) } catch { /* ignore invalid src */ }
  }
  return [...urls].filter(u => /^https?:\/\//i.test(u) && !/\.(svg|gif)(\?|$)/i.test(u))
}

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractJsonLd(html: string): string {
  // Les blocs décrivant l'annonce (RealEstateListing, Offer, House…) passent en
  // premier : sur SAFTI, la description complète est dans le 3e bloc.
  const blocks: string[] = []
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  let m
  while ((m = re.exec(html))) blocks.push(m[1].trim())
  const useful = /RealEstateListing|Offer|Product|House|Apartment|Residence|SingleFamilyResidence|Accommodation|floorSize|numberOfRooms/i
  const sorted = [...blocks.filter(b => useful.test(b)), ...blocks.filter(b => !useful.test(b) && !/BreadcrumbList|RealEstateAgent|Organization|WebSite/i.test(b))]
  return sorted.slice(0, 4).map(b => b.slice(0, 9000)).join('\n---\n')
}

// Beaucoup de portails modernes (Next.js, Nuxt...) embarquent les données complètes
// de l'annonce en JSON dans la page — bien plus fiable que le texte visible, qui est
// souvent tronqué/mis en page par du CSS avant d'atteindre le prix ou les surfaces.
function extractEmbeddedState(html: string): string {
  const blocks: string[] = []
  const nextData = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)
  if (nextData) blocks.push(nextData[1].trim().slice(0, 6000))

  const jsonScripts = /<script[^>]+type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi
  let m
  while ((m = jsonScripts.exec(html)) && blocks.length < 3) {
    const chunk = m[1].trim()
    if (chunk.length > 200) blocks.push(chunk.slice(0, 4000))
  }
  return blocks.join('\n---\n')
}

// Détection directe par motifs, en complément de l'IA : plus fiable que de
// laisser le modèle "chercher" dans un bloc de texte, surtout pour des
// portails portugais qui utilisent des libellés assez constants
// (Quartos, Casa de Banho, Área Bruta, Ref...).
function extractPriceCandidates(text: string): number[] {
  const found: number[] = []
  const re = /(?:€\s?(\d[\d.,\s]{2,12})|(\d[\d.,\s]{2,12})\s?€)/g
  let m
  while ((m = re.exec(text))) {
    const digitsOnly = (m[1] || m[2] || '').replace(/\D/g, '')
    const n = parseInt(digitsOnly, 10)
    if (Number.isFinite(n) && n >= 1000 && n <= 50_000_000) found.push(n)
  }
  return [...new Set(found)].slice(0, 10)
}

function extractLabeledNumber(text: string, labels: string[]): number | null {
  for (const label of labels) {
    // le chiffre précède souvent le libellé dans ces UI (icône + nombre, puis légende en dessous)
    const before = text.match(new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*(?:m²)?\\s*${label}`, 'i'))
    if (before) {
      const n = parseFloat(before[1].replace(',', '.'))
      if (Number.isFinite(n)) return n
    }
    const after = text.match(new RegExp(`${label}[^\\d]{0,20}?(\\d+(?:[.,]\\d+)?)`, 'i'))
    if (after) {
      const n = parseFloat(after[1].replace(',', '.'))
      if (Number.isFinite(n)) return n
    }
  }
  return null
}

function extractTypologyBedrooms(text: string): number | null {
  const m = text.match(/\bT(\d{1,2})\b/)
  return m ? parseInt(m[1], 10) : null
}

function extractRefHint(text: string): string | null {
  const m = text.match(/\bRef\.?\s*:?\s*([A-Z]{2,}[:\-]?\d{3,})/i)
  return m ? m[1].trim() : null
}

function extractImagesFromText(text: string, baseUrl: string): string[] {
  const urls = new Set<string>()
  const re = /https?:\/\/[^\s"'\\]+\.(?:jpg|jpeg|png|webp)(?:\?[^\s"'\\]*)?/gi
  let m
  while ((m = re.exec(text)) && urls.size < 60) {
    try { urls.add(new URL(m[0], baseUrl).href) } catch { /* ignore invalid url */ }
  }
  return [...urls]
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** Retrouve district / concelho / freguesia valides à partir de ce que l'IA a lu. */
function matchPlace(districtIn: unknown, concelhoIn: unknown, freguesiaIn: unknown) {
  const districts = getDistricts()
  const want = (v: unknown) => (typeof v === 'string' ? norm(v) : '')
  let district = districts.find(d => norm(d) === want(districtIn)) || null
  let concelho: string | null = null
  const c = want(concelhoIn)
  if (c) {
    for (const d of district ? [district] : districts) {
      const found = getConcelhos(d).find(x => norm(x) === c)
      if (found) { district = d; concelho = found; break }
    }
  }
  let freguesia: string | null = null
  const f = want(freguesiaIn)
  if (f && district && concelho) {
    freguesia = getFreguesias(district, concelho).find(x => norm(x) === f || norm(x).includes(f) || f.includes(norm(x))) || null
  }
  return { district, concelho, freguesia }
}

function extractMediaLinks(html: string) {
  const matterport = html.match(/https?:\/\/my\.matterport\.com\/show\/?\?m=[A-Za-z0-9]+/i)?.[0] || null
  const yt = html.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i)
  return { matterport_url: matterport, video_url: yt ? `https://www.youtube.com/watch?v=${yt[1]}` : null }
}

const MAX_PHOTOS = 40
const MIN_PHOTO_BYTES = 25_000 // en dessous : logos, icônes, vignettes

async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i) }
  }))
  return out
}

export async function POST(req: Request) {
  if (process.env.NEXT_PUBLIC_APP_ENV === 'dev') {
    return Response.json({ error: 'Service désactivé en DEV' }, { status: 503 })
  }
  try {
    // L'agent est identifié par son jeton de connexion (et non par un identifiant envoyé par la page)
    const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
    if (!token) return NextResponse.json({ error: 'Non connecté' }, { status: 401 })
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const { data: { user } } = await supabase.auth.getUser(token)
    if (!user) return NextResponse.json({ error: 'Non connecté' }, { status: 401 })
    const agentId = user.id

    const { url } = await req.json()
    if (!url) return NextResponse.json({ error: 'Lien manquant' }, { status: 400 })

    let parsed: URL
    try { parsed = new URL(String(url).trim()) } catch { return NextResponse.json({ error: 'Lien invalide' }, { status: 400 }) }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return NextResponse.json({ error: 'Lien invalide' }, { status: 400 })
    }

    // 1. Page ouverte dans un vrai navigateur (scripts exécutés) ;
    // 2. à défaut, simple téléchargement de la page.
    await assertPublicHost(parsed.hostname)
    let html: string
    let finalUrl = parsed.href
    let renderedImages: string[] = []
    try {
      const rendered = await renderPage(parsed.href, { userAgent: USER_AGENT })
      html = rendered.html
      finalUrl = rendered.finalUrl
      renderedImages = rendered.images
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('Ce site bloque')) return NextResponse.json({ error: e.message }, { status: 422 })
      console.error('Import listing: rendu navigateur impossible, repli sur le téléchargement simple', e)
      const page = await safeFetch(parsed.href, { maxBytes: 4_000_000, timeoutMs: 15000, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' })
      html = page.buffer.toString('utf-8')
      finalUrl = page.finalUrl
    }
    const page = { finalUrl }

    const title = extractMeta(html, 'og:title') || (html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '')
    const description = extractMeta(html, 'og:description') || extractMeta(html, 'description') || ''
    const jsonLd = extractJsonLd(html)
    const embeddedState = extractEmbeddedState(html)
    const fullText = stripTags(html)
    const bodyText = fullText.slice(0, 20000)
    const media = extractMediaLinks(html)

    // Signaux détectés par motifs sur le texte complet, donnés à l'IA comme indices
    const priceHints = extractPriceCandidates(fullText)
    const bedroomsHint = extractTypologyBedrooms(fullText) ?? extractLabeledNumber(fullText, ['Quartos', 'Chambres', 'Bedrooms'])
    const bathroomsHint = extractLabeledNumber(fullText, ['Casas? de [Bb]anho', 'Salles? de bain', 'Bathrooms'])
    const areaHint = extractLabeledNumber(fullText, ['Área (?:[Bb]ruta)(?: privativa)?', 'Área útil', 'Surface habitable', 'Living area'])
    const plotHint = extractLabeledNumber(fullText, ['Área do terreno', 'Área de terreno', 'Surface terrain', 'Plot area'])
    const refHint = extractRefHint(fullText)

    const prompt = `Tu aides un agent immobilier au Portugal à créer la fiche d'un bien à partir d'une annonce publiée sur un portail. Voici le contenu brut de la page.

Indices détectés automatiquement (à vérifier avec le contexte, ce sont des candidats) :
- Prix possibles (€) : ${priceHints.length ? priceHints.join(', ') : '(aucun)'}
- Chambres : ${bedroomsHint ?? '(aucune)'} · Salles de bain : ${bathroomsHint ?? '(aucune)'}
- Surface (m²) : ${areaHint ?? '(aucune)'} · Terrain (m²) : ${plotHint ?? '(aucun)'}
- Référence : ${refHint ?? '(aucune)'}

TITRE META : ${title}
DESCRIPTION META : ${description}
DONNÉES STRUCTURÉES (JSON-LD) :
${jsonLd || '(aucune)'}
DONNÉES JSON DE LA PAGE :
${embeddedState || '(aucune)'}
TEXTE DE LA PAGE :
${bodyText}

Réponds uniquement avec un objet JSON (sans texte autour) de cette forme :
{"title":"","description":"","price":null,"type":"other","location":"","district":null,"concelho":null,"freguesia":null,"bedrooms":null,"bathrooms":null,"area_bruta_privativa":null,"area_bruta_dependente":null,"area_utile":null,"plot":null,"ref":null,"remarques":[]}

- title : titre court et vendeur en français (ex. « Villa T4 avec piscine à Carvoeiro »).
- description : la description de l'annonce, complète et fidèle, traduite en français si besoin, en paragraphes ; n'invente rien.
- price : nombre en euros, sans symbole (ex. 450000) ; null si le prix n'est pas affiché (« sob consulta »).
- type : villa (maison, moradia), apartment (apartamento), land (terreno), commercial (loja, escritório, armazém) ou other.
- location : la localité telle qu'affichée (ex. « Carvoeiro, Lagoa »).
- district / concelho / freguesia : noms portugais officiels si déterminables (ex. district « Faro », concelho « Lagoa »), sinon null.
- area_bruta_privativa, area_bruta_dependente, area_utile, plot : surfaces en m², nombres uniquement (plot = terrain).
- bedrooms, bathrooms : nombres entiers.
- ref : référence de l'annonce sur le portail.
- remarques : courtes remarques en français pour l'agent (information ambiguë, prix non affiché, données contradictoires…).
Utilise null pour toute information absente ou incertaine.`

    const message = await anthropic.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 8000,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: prompt }],
    })
    if (message.stop_reason === 'refusal') return NextResponse.json({ error: 'Lecture de l\'annonce refusée.' }, { status: 422 })
    const text = message.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join('')
    const match = text.match(/\{[\s\S]*\}/)
    if (!match) throw new Error('Réponse illisible, réessayez')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ex: any = JSON.parse(match[0])

    const num = (v: unknown) => { const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : v; return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null }
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
    const place = matchPlace(ex.district, ex.concelho, ex.freguesia)

    // Photos : téléchargées côté serveur puis stockées chez nous (l'annonce d'origine peut disparaître)
    const candidates = selectListingImages([...renderedImages, ...extractImages(html, page.finalUrl), ...extractImagesFromText(embeddedState + '\n' + jsonLd, page.finalUrl)])
    const stamp = Date.now()
    const downloaded = await mapLimit(candidates, 6, async (imgUrl, i) => {
      try {
        const img = await safeFetch(imgUrl, { maxBytes: 8_000_000, timeoutMs: 8000, accept: 'image/avif,image/webp,image/jpeg,image/*;q=0.8' })
        if (!img.contentType.startsWith('image/') || /svg|gif/i.test(img.contentType)) return null
        if (img.buffer.length < MIN_PHOTO_BYTES) return null
        const ext = (img.contentType.split('/')[1]?.split(';')[0] || 'jpg').replace(/[^a-z0-9]/gi, '').slice(0, 4) || 'jpg'
        const path = `${agentId}/import-${stamp}-${String(i).padStart(2, '0')}.${ext}`
        const { error } = await supabase.storage.from('property-images').upload(path, img.buffer, { contentType: img.contentType })
        if (error) return null
        return supabase.storage.from('property-images').getPublicUrl(path).data.publicUrl
      } catch { return null }
    })
    const images = downloaded.filter((u): u is string => !!u).slice(0, MAX_PHOTOS)

    const aiPrice = num(ex.price)
    return NextResponse.json({
      title: str(ex.title) || '',
      description: str(ex.description) || '',
      price: aiPrice ?? (priceHints.length === 1 ? priceHints[0] : null),
      type: PROPERTY_TYPES.includes(ex.type) ? ex.type : 'other',
      location: str(ex.location) || [place.concelho, place.district].filter(Boolean).join(', '),
      ...place,
      bedrooms: num(ex.bedrooms) ?? bedroomsHint,
      bathrooms: num(ex.bathrooms) ?? bathroomsHint,
      area_bruta_privativa: num(ex.area_bruta_privativa) ?? areaHint,
      area_bruta_dependente: num(ex.area_bruta_dependente),
      area_utile: num(ex.area_utile),
      plot: num(ex.plot) ?? plotHint,
      ref: str(ex.ref) || refHint,
      ...media,
      images,
      remarques: Array.isArray(ex.remarques) ? ex.remarques.filter((r: unknown) => typeof r === 'string' && r.trim()).slice(0, 6) : [],
      source: page.finalUrl,
    })
  } catch (err) {
    if (err instanceof Anthropic.APIError) {
      console.error('Import listing API error:', err.status, err.message)
      return NextResponse.json({ error: `Service de lecture indisponible (${err.status}), réessayez.` }, { status: 502 })
    }
    console.error('Import listing error:', err)
    const message = err instanceof Error ? err.message : 'Erreur inconnue'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
