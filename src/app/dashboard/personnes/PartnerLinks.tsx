'use client'

import { useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { Relations } from '@/lib/person-directory'

export default function PartnerLinks({ person, agents }: { person: string; agents: Relations[] }) {
  const [linked, setLinked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [loaded, setLoaded] = useState(false)

  async function load() {
    setBusy(true)
    const result = await supabase.from('agents_partenaires').select('agent_id').eq('partenaire_id', person)
    setError(!!result.error)
    setLoaded(!result.error)
    setLinked((result.data ?? []).map(row => row.agent_id))
    setBusy(false)
  }

  async function toggle(id: string, checked: boolean) {
    setBusy(true)
    setError(false)
    try {
      if (checked) {
        await supabase.from('partenaires').upsert({ personne_id: person }, { ignoreDuplicates: true }).throwOnError()
        await supabase.from('agents_partenaires').upsert({ partenaire_id: person, agent_id: id }, { ignoreDuplicates: true }).throwOnError()
      } else {
        await supabase.from('agents_partenaires').delete().eq('partenaire_id', person).eq('agent_id', id).throwOnError()
      }
      await load()
    } catch {
      setError(true)
      setBusy(false)
    }
  }

  return (
    <details className="mt-2 text-xs font-normal" onToggle={event => {
      if (event.currentTarget.open) void load()
    }}>
      <summary className="cursor-pointer font-medium text-orange-700">Partenaire de…</summary>
      {error && <p role="alert">Opération impossible. Rouvrez la liste.</p>}
      {busy && <p role="status">Mise à jour…</p>}
      {loaded && <fieldset disabled={busy} className="mt-2 max-h-52 overflow-auto">
        <legend className="mb-1">Cochez les agents associés à ce partenaire.</legend>
        {agents.map(row => (
          <label key={row.agent_id} className="flex items-start gap-2 py-1">
            <input type="checkbox" checked={linked.includes(row.agent_id)}
              onChange={event => void toggle(row.agent_id, event.target.checked)} />
            {[row.agent.identity_name, row.agency_name, row.agent.email].filter(Boolean).join(' · ')}
          </label>
        ))}
      </fieldset>}
    </details>
  )
}
