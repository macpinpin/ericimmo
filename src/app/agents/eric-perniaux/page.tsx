'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { Property } from '@/lib/types'
import { PropertyCard, PropertyModal } from '@/components/PropertyCard'
import { LANGS, t, type Lang } from '@/lib/translations'
import ValuationModal from './ValuationModal'
import { filterLabel, PropertyFilters, usePropertySearch } from '@/components/PropertySearch'

const AGENT = {
  name: 'Eric Perniaux',
  phone: '+351 961 571 482',
  whatsapp: '351961571482',
  email: 'macpinpin@me.com',
  photo: '/agent.jpg',
  safti_url: 'https://www.safti.pt/consultor/eric-perniaux/33880427',
}

export default function AgentPage() {
  const [properties, setProperties] = useState<Property[]>([])
  const [selected, setSelected] = useState<Property | null>(null)
  const [fromDirectLink, setFromDirectLink] = useState(false)
  const [lang, setLang] = useState<Lang>('fr')
  const [langOpen, setLangOpen] = useState(false)
  const [valuationOpen, setValuationOpen] = useState(false)
  const [poweredBy, setPoweredBy] = useState('Powered by SAFTI')
  const [bioFr, setBioFr] = useState('')
  const [bioTranslations, setBioTranslations] = useState<Record<string, string>>({})
  const [photoUrl, setPhotoUrl] = useState<string>(AGENT.photo)
  const [agentName, setAgentName] = useState<string>(AGENT.name)
  const [agentPhone, setAgentPhone] = useState<string>(AGENT.phone)
  const [agentWhatsapp, setAgentWhatsapp] = useState<string>(AGENT.whatsapp)
  const [pendingBienId, setPendingBienId] = useState<string | null>(null)

  const search = usePropertySearch(properties)
  const { filtered, hasFilters, resetFilters } = search

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const bienId = params.get('bien')
    if (bienId) setPendingBienId(bienId)
  }, [])

  useEffect(() => {
    if (pendingBienId && properties.length > 0) {
      const prop = properties.find(p => p.id === pendingBienId)
      if (prop) { setSelected(prop); setFromDirectLink(true) }
      setPendingBienId(null)
    }
  }, [pendingBienId, properties])

  useEffect(() => {
    const saved = localStorage.getItem('ep_lang') as Lang
    if (saved) setLang(saved)
    supabase
      .from('property_forms')
      .select('*')
      .eq('status', 'active').eq('is_offmarket', false)
      .order('created_at', { ascending: false })
      .then(({ data }) => setProperties((data || []) as Property[]))
    supabase
      .from('agent_forms')
      .select('name, phone, whatsapp, photo_url, powered_by, bio, bio_translations')
      .is('owner_id', null)
      .eq('email', 'macpinpin@me.com')
      .single()
      .then(({ data }) => {
        if (!data) return
        if (data.powered_by) setPoweredBy(data.powered_by)
        if (data.bio) setBioFr(data.bio)
        if (data.bio_translations) setBioTranslations(data.bio_translations)
        if (data.photo_url) setPhotoUrl(data.photo_url)
        if (data.name) setAgentName(data.name)
        if (data.phone) setAgentPhone(data.phone)
        if (data.whatsapp) setAgentWhatsapp(data.whatsapp)
      })
  }, [])

  function switchLang(code: string) {
    setLang(code as Lang)
    localStorage.setItem('ep_lang', code)
    setLangOpen(false)
  }

  const currentLang = LANGS.find(l => l.code === lang) || LANGS[0]

  return (
    <main className="min-h-screen bg-white" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {/* Header orange */}
      <div className="bg-orange-500 text-white relative overflow-hidden" style={{minHeight: '200px'}}>

        {/* Sélecteur de langue */}
        <div className="absolute top-4 right-4 z-10">
          <button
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
          {/* Photo — absolute à gauche */}
          <div className="absolute top-1/2 -translate-y-1/2" style={{left: '80px'}}>
            <img
              src={photoUrl}
              alt={agentName}
              style={{height: '230px', width: '230px'}}
              className="rounded-full object-cover object-top shadow-xl"
            />
          </div>

          {/* Contenu centré sur toute la largeur du bandeau */}
          <div className="w-full flex flex-col items-center justify-center py-6" style={{minHeight: '224px'}}>
            {/* Nom + réseau */}
            <div className="inline-flex flex-col items-end mb-2">
              <h1 className="text-6xl font-bold tracking-tight">{agentName}</h1>
              <p className="text-white/60 text-xs font-medium mt-0.5">{poweredBy}</p>
            </div>

            {/* Bio */}
            <p className="text-white text-base leading-relaxed mb-10 mt-6 text-center max-w-lg whitespace-pre-line">
              {bioTranslations[lang] || (lang === 'fr' ? bioFr : null) || bioFr || t('bio', lang)}
            </p>

            {/* Boutons */}
            <div className="flex flex-wrap justify-center gap-2">
              <a href={`tel:${agentPhone}`} className="bg-white text-orange-500 font-semibold px-4 py-2 rounded-xl text-sm hover:bg-orange-50 transition-colors flex items-center gap-1.5">
                📞 {agentPhone}
              </a>
              <a href={`https://wa.me/${agentWhatsapp}`} target="_blank" rel="noopener" className="bg-green-500 text-white font-semibold px-4 py-2 rounded-xl text-sm hover:bg-green-600 transition-colors flex items-center gap-1.5">
                💬 WhatsApp
              </a>
              <a href={`mailto:${AGENT.email}`} className="bg-white/15 hover:bg-white/25 border border-white/40 text-white font-semibold px-4 py-2 rounded-xl text-sm transition-colors flex items-center gap-1.5">
                ✉️ Email
              </a>
              <button
                onClick={() => setValuationOpen(true)}
                className="bg-white/15 hover:bg-white/25 border border-white/40 text-white font-semibold px-4 py-2 rounded-xl text-sm transition-colors flex items-center gap-1.5"
              >
                🏠 {t('valuation', lang)}
              </button>
            </div>
          </div>
        </div>

        {/* Layout mobile */}
        <div className="flex md:hidden flex-col items-center text-center px-6 py-8 gap-4">
          <img
            src={photoUrl}
            alt={agentName}
            className="w-32 h-32 rounded-full border-4 border-white object-cover object-top shadow-xl"
          />
          <div>
            <h1 className="text-3xl font-bold mb-0.5">{agentName}</h1>
            <p className="text-white/60 text-xs mb-3">{poweredBy}</p>
            <p className="text-white text-sm leading-relaxed mb-4 opacity-90 whitespace-pre-line">
              {bioTranslations[lang] || (lang === 'fr' ? bioFr : null) || bioFr || t('bio', lang)}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <a href={`tel:${agentPhone}`} className="bg-white text-orange-500 font-semibold px-4 py-2 rounded-xl text-sm">📞 {agentPhone}</a>
              <a href={`https://wa.me/${agentWhatsapp}`} target="_blank" rel="noopener" className="bg-green-500 text-white font-semibold px-4 py-2 rounded-xl text-sm">💬 WhatsApp</a>
              <a href={`mailto:${AGENT.email}`} className="bg-white/15 border border-white/40 text-white font-semibold px-4 py-2 rounded-xl text-sm">✉️ Email</a>
              <button onClick={() => setValuationOpen(true)} className="bg-white/15 border border-white/40 text-white font-semibold px-4 py-2 rounded-xl text-sm">🏠 {t('valuation', lang)}</button>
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
          <a href={AGENT.safti_url} target="_blank" rel="noopener" className="text-sm text-orange-500 hover:underline font-medium">
            {t('seeOnSafti', lang)}
          </a>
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

      {/* Modal property */}
      {selected && (
        <PropertyModal
          criteria={search.catalogue.criteria}
          p={selected}
          lang={lang}
          fromDirectLink={fromDirectLink}
          agent={{ email: AGENT.email, phone: agentPhone, whatsapp: agentWhatsapp, slug: 'eric-perniaux' }}
          onClose={() => { setSelected(null); setFromDirectLink(false); if (fromDirectLink) window.history.replaceState({}, '', window.location.pathname) }}
        />
      )}

      {/* Modal évaluation */}
      {valuationOpen && <ValuationModal lang={lang} onClose={() => setValuationOpen(false)} />}
    </main>
  )
}
