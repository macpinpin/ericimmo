'use client'

import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Criterion } from './criteria-core'

export * from './criteria-core'

// Share concurrent requests from the page, its filters and its cards, never a
// persistent cache across changes of Supabase session.
async function readDefinitions() {
  const { data, error } = await supabase.from('criteria_catalog').select('*')
    .order('category').order('label')
  if (error) throw error
  return (data ?? []) as Criterion[]
}
let pending: Promise<Criterion[]> | undefined
const changed = 'ericimmo:criteria'

export function useCriteria() {
  const [criteria, setCriteria] = useState<Criterion[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => window.dispatchEvent(new Event(changed)), [])
  useEffect(() => {
    let current = true
    const invalidate = () => {
      pending = undefined
      setLoading(true)
      setVersion(v => v + 1)
    }
    window.addEventListener(changed, invalidate)
    if (!pending) {
      const request = readDefinitions().finally(() => { if (pending === request) pending = undefined })
      pending = request
    }
    pending.then(rows => {
      if (current) { setCriteria(rows); setError(null) }
    }).catch(() => {
      if (current) setError('Impossible de charger les critères.')
    }).finally(() => { if (current) setLoading(false) })
    return () => { current = false; window.removeEventListener(changed, invalidate) }
  }, [version])
  return { criteria, loading, error, reload }
}
