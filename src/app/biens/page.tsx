'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { Property, Agent } from '@/lib/types'
import { PropertyCard, PropertyModal, type AgentContact } from '@/components/PropertyCard'
import { LANGS } from '@/lib/translations'
import { usePublicLanguage } from '@/lib/usePublicLanguage'
import { filterLabel, PropertyFilters, usePropertySearch } from '@/components/PropertySearch'

export default function BiensPage() {
  const [properties, setProperties] = useState<Property[]>([])
  const [agents, setAgents] = useState<Map<string, Agent>>(new Map())
  const [selected, setSelected] = useState<Property | null>(null)
  const [loading, setLoading] = useState(true)
  const [lang, setLang] = usePublicLanguage()
  const [langOpen, setLangOpen] = useState(false)

  const search = usePropertySearch(properties)
  const { filtered, hasFilters, resetFilters } = search

  useEffect(() => {
    Promise.all([
      supabase.from('property_forms').select('*').eq('status', 'active').eq('is_offmarket', false).order('created_at', { ascending: false }),
      supabase.from('agent_forms').select('*').is('owner_id', null),
    ]).then(([{ data: props }, { data: agts }]) => {
      setProperties((props || []) as Property[])
      const map = new Map<string, Agent>()
      for (const a of (agts || []) as Agent[]) map.set(a.id, a)
      setAgents(map)
      setLoading(false)
    })
  }, [])

  function switchLang(code: string) {
    setLang(code)
    setLangOpen(false)
  }

  const currentLang = LANGS.find(l => l.code === lang) || LANGS[0]

  function getAgentContact(agentId: string): AgentContact {
    const a = agents.get(agentId)
    return {
      email: a?.contact_email || a?.email || '',
      phone: a?.phone || '',
      whatsapp: a?.whatsapp || '',
      slug: a?.slug || '',
      name: a?.name || '',
      photo: a?.photo_url || '',
    }
  }

  return (
    <main className="min-h-screen bg-white">

      {/* Header */}
      <header className="bg-gray-900 px-2 py-2 md:px-8 md:py-10 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex flex-col items-start">
            <svg aria-label="eNestWork" className="w-[28vw] h-auto md:w-[400px]" width="400" height="213" viewBox="0 88 300 152" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M 93.4 108.4 A 80 80 0 0 1 206.6 108.4" stroke="#777777" strokeWidth="2.5" strokeLinecap="round"/>
              <path d="M 111.8 126.8 A 54 54 0 0 1 188.2 126.8" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round"/>
              <path d="M 130.2 145.2 A 28 28 0 0 1 169.8 145.2" stroke="#F97316" strokeWidth="4" strokeLinecap="round"/>
              <circle cx="150" cy="165" r="13" stroke="#FFFFFF" strokeWidth="2.5"/>
              <circle cx="150" cy="165" r="5" fill="#F97316"/>
              <text x="150" y="210" textAnchor="middle" fontFamily="system-ui, sans-serif" fontSize="26" letterSpacing="0.5">
                <tspan fontWeight="700" fill="#F97316">e</tspan>
                <tspan fontWeight="200" fill="#FFFFFF">NestWork</tspan>
              </text>
            </svg>

          </div>
          <div className="flex shrink-0 items-center gap-1 md:gap-4">
            <a href="/dashboard"
              className="text-[11px] tracking-normal sm:tracking-widest text-gray-200 hover:text-white transition-colors uppercase border border-gray-700 hover:border-gray-400 px-2 md:px-4 py-2">
              Espace agent
            </a>
            <div className="relative">
              <button aria-label="Langue" aria-expanded={langOpen} onClick={() => setLangOpen(o => !o)}
                className="flex items-center gap-2 text-sm text-gray-300 hover:text-white transition-colors border border-gray-700 hover:border-gray-400 px-1 sm:px-3 py-2">
                <span className="hidden sm:inline">{currentLang.flag}</span><span className="text-xs sm:hidden">Langue</span>
                <span className="text-[11px] tracking-widest uppercase hidden sm:inline">{currentLang.label}</span>
                <span className="text-[10px] text-gray-500">▾</span>
              </button>
              {langOpen && (
                <div className="absolute right-0 top-full mt-1 bg-white border border-gray-100 shadow-xl z-50 grid grid-cols-2 w-44">
                  {LANGS.map(l => (
                    <button key={l.code} onClick={() => switchLang(l.code)}
                      className={`flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-gray-50 transition-colors ${lang === l.code ? 'text-orange-500 font-medium' : 'text-gray-600'}`}>
                      <span>{l.flag}</span><span className="text-xs">{l.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <PropertyFilters search={search} lang={lang} />

      {/* Grille */}
      <div className="bg-white px-6 py-12">
        <div className="max-w-7xl mx-auto">
          {loading ? (
            <div className="text-center py-24 text-gray-300">
              <div className="w-8 h-8 border border-orange-300 border-t-orange-500 rounded-full animate-spin mx-auto mb-4" />
              <p className="text-xs tracking-widest uppercase text-gray-300">Chargement</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-20">
              <p className="text-xs tracking-widest uppercase text-gray-300 mb-3">Aucun résultat</p>
              <p className="text-sm text-gray-400">{filterLabel('noResult', lang)}</p>
              {hasFilters && (
                <button onClick={resetFilters} className="mt-6 text-[11px] tracking-widest uppercase text-orange-500 hover:underline">
                  {filterLabel('reset', lang)}
                </button>
              )}
            </div>
          ) : (
            <><p className="text-[11px] tracking-widest uppercase text-gray-400 mb-6">
              <span className="text-orange-400 font-medium">{filtered.length}</span> {filterLabel(filtered.length === 1 ? 'property' : 'properties', lang)}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {filtered.map(p => (
                <PropertyCard key={p.id} p={p} lang={lang} onOpen={() => setSelected(p)} />
              ))}
            </div></>
          )}
        </div>
      </div>

      {/* Footer */}
      <footer className="border-t border-gray-100 py-8 px-6 text-center">
        <div className="text-[10px] tracking-[0.2em] text-gray-300 uppercase">
          eNestWork · Algarve Portugal · e-mo-tec.com
        </div>
      </footer>

      {selected && (
        <PropertyModal
          criteria={search.catalogue.criteria}
          p={selected}
          lang={lang}
          fromDirectLink={false}
          agent={getAgentContact(selected.agent_id)}
          onClose={() => setSelected(null)}
        />
      )}
    </main>
  )
}
