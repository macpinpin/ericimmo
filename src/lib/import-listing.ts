// Import d'un bien depuis le lien d'une annonce (idealista, Imovirtual, SAFTI…).
// La lecture se fait côté serveur (/api/import-listing) ; ici on transforme
// la réponse en valeurs pour le formulaire de création du bien.

import { supabase } from './supabase'

export type ImportedListing = {
  title: string
  description: string
  price: number | null
  type: 'villa' | 'apartment' | 'land' | 'commercial' | 'other'
  location: string
  district: string | null
  concelho: string | null
  freguesia: string | null
  bedrooms: number | null
  bathrooms: number | null
  area_bruta_privativa: number | null
  area_bruta_dependente: number | null
  area_utile: number | null
  plot: number | null
  ref: string | null
  matterport_url: string | null
  video_url: string | null
  images: string[]
  remarques: string[]
  criteria?: Record<string,boolean|string>
  source: string
}

/** Champs de la fiche du bien qu'un import peut pré-remplir. */
export type PropertyPrefill = Partial<{
  title: string; description: string; price: string; type: string; location: string
  district: string; concelho: string; freguesia: string
  area_bruta_privativa: string; area_bruta_dependente: string; area_utile: string; plot: string
  bedrooms: string; bathrooms: string; ref: string; matterport_url: string; video_url: string
  images: string[]
}>

export async function importListing(url: string, pasted?: string): Promise<ImportedListing> {
  const { data: { session } } = await supabase.auth.getSession()
  const res = await fetch('/api/import-listing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
    body: JSON.stringify({ url, pasted }),
  })
  const text = await res.text()
  let data: (ImportedListing & { error?: string }) | null = null
  try { data = JSON.parse(text) } catch { /* réponse non JSON (délai dépassé…) */ }
  if (!res.ok || !data || data.error) {
    throw new Error(data?.error || (res.status === 504 ? 'La lecture de l\'annonce a pris trop de temps, réessayez.' : `Erreur ${res.status}`))
  }
  return data
}

export function listingToPrefill(l: ImportedListing): PropertyPrefill {
  const s = (v: number | string | null | undefined) => (v == null || v === '' ? undefined : String(v))
  return {
    title: l.title || undefined,
    description: l.description || undefined,
    price: s(l.price),
    type: l.type,
    location: l.location || undefined,
    district: l.district || undefined,
    concelho: l.concelho || undefined,
    freguesia: l.freguesia || undefined,
    area_bruta_privativa: s(l.area_bruta_privativa),
    area_bruta_dependente: s(l.area_bruta_dependente),
    area_utile: s(l.area_utile),
    plot: s(l.plot),
    bedrooms: s(l.bedrooms),
    bathrooms: s(l.bathrooms),
    ref: l.ref || undefined,
    matterport_url: l.matterport_url || undefined,
    video_url: l.video_url || undefined,
    images: l.images,
  }
}

/** Informations importantes que l'annonce ne donnait pas. */
export function missingAfterImport(l: ImportedListing): string[] {
  return [
    l.price == null && 'prix',
    !l.district && 'district',
    l.area_bruta_privativa == null && l.area_utile == null && 'surface',
    l.type !== 'land' && l.bedrooms == null && 'chambres',
    l.images.length === 0 && 'photos',
  ].filter((x): x is string => !!x)
}
