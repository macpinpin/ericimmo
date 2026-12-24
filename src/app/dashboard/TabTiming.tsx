'use client'

import { useEffect, useRef } from 'react'

// Opt-in, local-only DEV diagnostic. No network requests or identifying data.
export default function TabTiming() {
  const output = useRef<HTMLOutputElement>(null)
  useEffect(() => {
    if (new URLSearchParams(location.search).get('timing') !== 'properties' ||
        !PerformanceObserver.supportedEntryTypes.includes('event')) return
    const node = output.current
    if (!node) return
    node.hidden = false
    const samples = new Map<number, { total: number; delay: number; processing: number; end: number; start: number }>()
    const observer = new PerformanceObserver(list => {
      for (const entry of list.getEntries() as (PerformanceEventTiming & { interactionId: number })[]) {
        if (!entry.interactionId || !(entry.target instanceof Element) ||
            !entry.target.closest('[data-properties-tab]')) continue
        const prior = samples.get(entry.interactionId)
        const longest = !prior || entry.duration > prior.total
        samples.set(entry.interactionId, {
          delay: longest ? entry.processingStart - entry.startTime : prior.delay,
          start: longest ? entry.startTime : prior.start,
          end: Math.max(prior?.end ?? 0, entry.processingEnd),
          total: Math.max(prior?.total ?? 0, entry.duration),
          processing: (prior?.processing ?? 0) + entry.processingEnd - entry.processingStart
        })
        if (samples.size > 10) samples.delete(samples.keys().next().value!)
      }
      if (samples.size) {
        const last = Array.from(samples.values()).at(-1)!
        node.value = 'Mes biens · ms · ' + Array.from(samples.values(), x => x.total).join(' / ') +
          ' · dernier clic · attente ' + Math.round(last.delay) + ' · traitement ' + Math.round(last.processing) +
          ' · après événement ' + Math.max(0, Math.round(last.total + last.start - last.end))
      }
    })
    observer.observe({type:'event', durationThreshold:16} as PerformanceObserverInit)
    return () => observer.disconnect()
  }, [])
  return <output hidden ref={output} className="pointer-events-none fixed bottom-2 left-2 z-50 rounded bg-slate-900 p-2 text-xs text-white">Mes biens · Event Timing ≥ 16 ms</output>
}
