'use client'

import BrandHeader from '@/components/BrandHeader'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import CriteriaManager from '@/components/CriteriaManager'
import SearchVisibility, { type ScreenRow } from '@/components/SearchVisibility'
import { supabase } from '@/lib/supabase'

export default function CriteriaPage() {
  const [editing,setEditing] = useState(false)
  const reload = () => setVersion(v=>v+1)
  const router = useRouter()
  const [version,setVersion] = useState(0)
  const [catalog,setCatalog] = useState<{rows: ScreenRow[]; key: number} | null>(null)
  const [failed,setFailed] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      const {data:{user}} = await supabase.auth.getUser()
      if (!active) return
      if (!user) return router.replace('/login')
      const agent = await supabase.from('agent_forms').select('superuser').eq('account_id',user.id).maybeSingle()
      if (!active) return
      if (!agent.data?.superuser) return router.replace('/dashboard')
      const result = await supabase.from('criteres').select('*').order('category').order('label')
      if (!active) return
      if (result.error) throw result.error
      setCatalog({rows:result.data,key:version})
    }
    void load().catch(()=>{if(active) setFailed(true)})
    return ()=>{active=false}
  },[router,version])

  if (failed) return <p role="alert" className="p-8">Catalogue indisponible. Rechargez la page.</p>
  if (!catalog) return <p className="p-8">Chargement…</p>
  return (
    <main className="min-h-screen bg-gray-50 text-gray-900">
      <BrandHeader>
        <Link href="/dashboard/superuser" className="rounded-lg border border-gray-500 px-3 py-2 text-center text-sm text-white hover:bg-gray-800">← Dashboard SuperUser</Link>
      </BrandHeader>
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8">
        <h1 className="text-2xl font-bold">Gestion des critères</h1>
        <section className="rounded-2xl bg-white p-5 text-sm">
          <h2 className="font-bold">Priorités du contact</h2>
          <div className="my-3 flex flex-wrap gap-2 font-semibold">
            <span className="rounded-lg bg-green-50 p-2 text-green-900">1 · Obligatoire · 3 pts</span>
            <span className="rounded-lg bg-orange-50 p-2 text-orange-900">2 · Important · 2 pts</span>
            <span className="rounded-lg bg-red-50 p-2 text-red-900">3 · Intéressant · 1 pt</span>
          </div>
          <p>Le score correspond aux points obtenus sur les points demandés par le contact. Trois critères obligatoires sur cinq donnent 60 %. Seuls les résultats supérieurs à 50 % apparaissent. À score égal, les matchs les plus récents apparaissent en premier.</p>
        </section>
        <SearchVisibility rows={catalog.rows} reload={reload} locked={editing || catalog.key!==version}/>
        <CriteriaManager key={catalog.key} onSaved={reload} onEditing={setEditing}/>
      </div>
    </main>
  )
}
