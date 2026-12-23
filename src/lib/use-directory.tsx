'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

export function useDirectory<T>(rpc: 'non_partner_directory' | 'grouped_relations' | 'partner_directory' | 'parent_directory' | 'agency_choices', revision = 0) {
  const router = useRouter()
  const [rows, setRows] = useState<T[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    let account: string | undefined
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || (account && session?.user.id !== account)) {
        active = false
        setRows(null)
        router.replace('/login')
      }
    })
    async function load() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!active) return
      if (!user) return router.replace('/login')
      account = user.id
      const orderKey = {
        agency_choices: 'agency_id', parent_directory: 'parent_id', grouped_relations: 'agent_id',
        partner_directory: 'personne_id', non_partner_directory: 'personne_id',
      }[rpc]
      const people: T[] = []
      const size = 500
      while (active) {
        const { data, error } = await supabase.rpc(rpc)
          .order(orderKey).range(people.length, people.length + size - 1)
        if (!active) return
        if (error?.code === '42501') return router.replace('/dashboard')
        if (error) throw error
        people.push(...data)
        if (data.length < size) break
      }
      if (active) setRows(people)
    }
    void load().catch(() => { if (active) setFailed(true) })
    return () => { active = false; subscription.unsubscribe() }
  }, [router, rpc, revision])

  return { rows, failed }
}

export function DirectorySearch({ value, onChange, hint = "Rechercher par nom, prénom ou e-mail" }: { hint?: string; value: string; onChange: (value: string) => void }) {
  return (
    <input type="search" aria-label={hint}
      placeholder={hint} value={value}
      onChange={event => onChange(event.target.value)}
      className="mb-4 w-full rounded-xl border border-gray-300 bg-white px-4 py-3 text-sm text-black focus:outline-orange-500" />
  )
}
