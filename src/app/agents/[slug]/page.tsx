'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import type { Property, Agent } from '@/lib/types'
import { PropertyCard, PropertyModal } from '@/components/PropertyCard'
import { LANGS, t } from '@/lib/translations'
import { usePublicLanguage } from '@/lib/usePublicLanguage'
import { filterLabel, PropertyFilters, usePropertySearch } from '@/components/PropertySearch'

export default function AgentSlugPage() {
  const params = useParams()
  const slug = params?.slug as string

  const [agent, setAgent] = useState<Agent | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [properties, setProperties] = useState<Property[]>([])
  const [selected, setSelected] = useState<Property | null>(null)
  const [fromDirectLink, setFromDirectLink] = useState(false)
  const [lang, setLang] = usePublicLanguage()
  const [langOpen, setLangOpen] = useState(false)

  const search = usePropertySearch(properties)
  const { filtered, hasFilters, resetFilters } = search

  useEffect(() => {
    let active = true
    if (!slug) return
    supabase
      .from('agent_forms')
      .select('*')
      .is('owner_id', null)
      .eq('slug', slug)
      .single()
      .then(({ data, error }) => {
        if (!active) return
        if (error || !data) { setNotFound(true); return }
        setAgent(data as Agent)
        supabase
          .from('property_forms')
          .select('*')
          .eq('agent_id', data.id)
          .eq('status', 'active').eq('is_offmarket', false)
          .order('created_at', { ascending: false })
          .then(({ data: props }) => {
            if (!active) return
            const list = (props || []) as Property[]
            setProperties(list)
            const bienId = new URLSearchParams(window.location.search).get('bien')
            const linked = list.find(p => p.id === bienId)
            setSelected(linked ?? null)
            setFromDirectLink(!!linked)
          })
      })
    return () => { active = false }
  }, [slug])

  function switchLang(code: string) {
    setLang(code)
    setLangOpen(false)
  }

  const currentLang = LANGS.find(l => l.code === lang) || LANGS[0]

  if (notFound) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-white">
        <div className="text-center">
          <p className="text-6xl mb-4">🔍</p>
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Agent introuvable</h1>
          <p className="text-gray-500">Aucun agent ne correspond à cette adresse.</p>
        </div>
      </main>
    )
  }

  if (!agent) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-white">
        <div className="text-center text-gray-400">
          <div className="w-8 h-8 border-2 border-orange-400 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm">Chargement...</p>
        </div>
      </main>
    )
  }

  const agentContact = {
    email: agent.contact_email || agent.email,
    phone: agent.phone || '',
    whatsapp: agent.whatsapp || '',
    slug: agent.slug || slug,
  }

  const bio = agent.bio_translations?.[lang] || agent.bio || ''
  const poweredBy = agent.powered_by || 'Powered by SAFTI'

  return (
    <main className="min-h-screen bg-white" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {/* Header orange */}
      <div className="bg-orange-500 text-white relative overflow-hidden" style={{minHeight: '200px'}}>

        {/* Sélecteur de langue */}
        <div className="fixed top-2 right-2 z-40 flex items-center gap-2 rounded-lg bg-orange-600 p-1 md:absolute md:top-4 md:right-4 md:bg-transparent">
          <a href="/dashboard" className="px-2 text-sm font-semibold md:hidden">Espace agent</a>
          <button aria-label="Langue" aria-expanded={langOpen}
            onClick={() => setLangOpen(o => !o)}
            className="bg-white/20 hover:bg-white/30 text-white text-sm font-semibold px-3 py-1.5 rounded-lg flex items-center gap-2 transition-colors"
          >
            <span>{currentLang.flag}</span>
            <span>{currentLang.label}</span>
            <span className="text-xs">▾</span>
          </button>
          {langOpen && (
            <div className="absolute right-0 top-10 bg-white rounded-xl shadow-xl border border-gray-100 py-1 z-50 grid grid-cols-2 w-44">
              {LANGS.map(l => (
                <button
                  key={l.code}
                  onClick={() => switchLang(l.code)}
                  className={`flex items-center gap-2 px-4 py-2 text-sm hover:bg-orange-50 transition-colors ${lang === l.code ? 'text-orange-500 font-semibold' : 'text-gray-700'}`}
                >
                  <span>{l.flag}</span><span>{l.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Layout desktop */}
        <div className="hidden md:block relative" style={{minHeight: '224px'}}>
          {agent.photo_url && (
            <div className="absolute top-1/2 -translate-y-1/2" style={{left: '80px'}}>
              <img
                src={agent.photo_url}
                alt={agent.name}
                style={{height: '230px', width: '230px'}}
                className="rounded-full border-4 border-white object-cover object-top shadow-xl"
              />
            </div>
          )}
          <div className="w-full flex flex-col items-center justify-center py-6" style={{minHeight: '224px'}}>
            <div className="inline-flex flex-col items-end mb-2">
              <h1 className="text-6xl font-bold tracking-tight">{agent.name}</h1>
              <p className="text-white/60 text-xs font-medium mt-0.5">{poweredBy}</p>
            </div>
            {bio && (
              <p className="text-white text-base leading-relaxed mb-10 mt-6 text-center max-w-lg whitespace-pre-line">{bio}</p>
            )}
            <div className="flex flex-wrap justify-center gap-2">
              {agent.phone && (
                <a href={`tel:${agent.phone}`} className="bg-white text-orange-500 font-semibold px-4 py-2 rounded-xl text-sm hover:bg-orange-50 transition-colors flex items-center gap-1.5">
                  📞 {agent.phone}
                </a>
              )}
              {agent.whatsapp && (
                <a href={`https://wa.me/${agent.whatsapp}`} target="_blank" rel="noopener" className="bg-green-500 text-white font-semibold px-4 py-2 rounded-xl text-sm hover:bg-green-600 transition-colors flex items-center gap-1.5">
                  💬 WhatsApp
                </a>
              )}
              <a href={`mailto:${agent.contact_email || agent.email}`} className="bg-white/15 hover:bg-white/25 border border-white/40 text-white font-semibold px-4 py-2 rounded-xl text-sm transition-colors flex items-center gap-1.5">
                ✉️ Email
              </a>
            </div>
          </div>
        </div>

        {/* Layout mobile */}
        <div className="flex md:hidden flex-col items-center text-center px-6 py-8 gap-4">
          {agent.photo_url && (
            <img src={agent.photo_url} alt={agent.name} className="w-32 h-32 rounded-full border-4 border-white object-cover object-top shadow-xl" />
          )}
          <div>
            <h1 className="text-3xl font-bold mb-0.5">{agent.name}</h1>
            <p className="text-white/60 text-xs mb-3">{poweredBy}</p>
            {bio && <p className="text-white text-sm leading-relaxed mb-4 opacity-90 whitespace-pre-line">{bio}</p>}
            <div className="flex flex-wrap justify-center gap-2">
              {agent.phone && <a href={`tel:${agent.phone}`} className="bg-white text-orange-500 font-semibold px-4 py-2 rounded-xl text-sm">📞 {agent.phone}</a>}
              {agent.whatsapp && <a href={`https://wa.me/${agent.whatsapp}`} target="_blank" rel="noopener" className="bg-green-500 text-white font-semibold px-4 py-2 rounded-xl text-sm">💬 WhatsApp</a>}
              <a href={`mailto:${agent.contact_email || agent.email}`} className="bg-white/15 border border-white/40 text-white font-semibold px-4 py-2 rounded-xl text-sm">✉️ Email</a>
            </div>
          </div>
        </div>

      </div>

      <PropertyFilters search={search} lang={lang} agentSite />

      {/* Biens */}
      <div className="max-w-5xl mx-auto px-6 py-10">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-bold text-gray-900">
            {t('myProperties', lang)} <span className="text-orange-500">({filtered.length}{hasFilters ? `/${properties.length}` : ''})</span>
          </h2>
        </div>

        {filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🔍</p>
            <p>{hasFilters ? filterLabel('noResult', lang) : t('noBiens', lang)}</p>
            {hasFilters && (
              <button onClick={resetFilters} className="mt-4 text-orange-500 hover:underline text-sm font-medium">
                {filterLabel('reset', lang)}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtered.map(p => (
              <PropertyCard key={p.id} p={p} lang={lang} onOpen={() => setSelected(p)} />
            ))}
          </div>
        )}
      </div>

      {selected && (
        <PropertyModal
          criteria={search.catalogue.criteria}
          p={selected}
          lang={lang}
          fromDirectLink={fromDirectLink}
          agent={agentContact}
          onClose={() => {
            setSelected(null)
            setFromDirectLink(false)
            if (fromDirectLink) window.history.replaceState({}, '', window.location.pathname)
          }}
        />
      )}
    </main>
  )
}
