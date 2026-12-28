'use client'

import BrandHeader from '@/components/BrandHeader'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

const sections = [
  { href: '/dashboard/agences-meres', title: 'Agences Mères', description: 'Créer et renommer les réseaux, consulter leurs agences et supprimer les réseaux vides.' },
  { href: '/dashboard/agences', title: 'Agences et agents', description: 'Consulter les agences par réseau, leurs propriétaires et leurs agents.' },
  { href: '/dashboard/personnes', title: 'Personnes et rôles', description: 'Consulter les agents, les vendeurs et les contacts.' },
  { href: '/dashboard/partenaires', title: 'Partenaires', description: 'Gérer les coordonnées des partenaires et leurs agents associés.' },
  { href: '/dashboard/relations', title: 'Agents et contacts', description: 'Voir les collègues, contacts et vendeurs de chaque agent.' },
  { href: '/dashboard/criteres', title: 'Gestion des critères', description: 'Choisir les critères de recherche, de saisie et de matching.' },
]

export default function SuperUserDashboard() {
  const router = useRouter()
  const [authorized, setAuthorized] = useState(false)

  useEffect(() => {
    let active = true
    async function checkAccess() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!active) return
      if (!user) return router.replace('/login')
      const { data } = await supabase.from('agent_forms').select('superuser').eq('account_id', user.id).maybeSingle()
      if (!active) return
      if (data?.superuser !== true) return router.replace('/dashboard')
      setAuthorized(true)
    }
    checkAccess()
    return () => { active = false }
  }, [router])

  if (!authorized) return <p role="status" className="p-8 text-gray-600">Chargement…</p>

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900">
      <BrandHeader>
        <Link href="/dashboard" className="rounded-lg border border-gray-500 px-3 py-2 text-center text-sm text-white hover:bg-gray-800">← Tableau de bord</Link>
      </BrandHeader>
      <div className="mx-auto max-w-4xl px-6 py-8">
        <h1 className="mb-6 text-2xl font-bold">Dashboard SuperUser</h1>
        <nav aria-label="Administration" className="grid gap-4 sm:grid-cols-2">
          {sections.map(({ href, title, description }) => (
            <Link key={href} href={href} className="rounded-2xl border border-orange-100 bg-white p-6 shadow-sm hover:border-orange-400">
              <span className="flex justify-between font-semibold">{title} <span aria-hidden="true">→</span></span>
              <span className="mt-1 block text-sm text-gray-600">{description}</span>
            </Link>
          ))}
        </nav>
      </div>
    </main>
  )
}
