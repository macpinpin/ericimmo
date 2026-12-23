import { createClient } from '@supabase/supabase-js'
import { computeScore, readWeights, type Criterion } from '@/lib/criteria-core'
import { sendAgentMail, isDevMail } from '@/lib/agent-mail'
import type { Buyer, Property } from '@/lib/types'

function getClients() {
  return {
    supabase: createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!),
  }
}

export async function runMatching(debug = false) {
  if (isDevMail()) throw new Error('Utilisez le matching manuel en DEV.')
  const { supabase } = getClients()
  // 1. Fetch all data in parallel
  const [buyerRows, propertyRows, definitions, weights] = await Promise.all([
    supabase.from('buyer_forms').select('*'),
    supabase.from('property_forms').select('*').eq('status', 'active'),
    supabase.from('criteria_catalog').select('*').eq('on_match', true),
    supabase.from('criteres').select('code,match_weight').eq('on_match', true),
  ])
  for (const result of [buyerRows, propertyRows, definitions, weights]) {
    if (result.error) throw result.error
  }
  const scoring = readWeights(weights.data ?? [])
  const buyers = buyerRows.data ?? []
  const properties = propertyRows.data ?? []
  const criteria = (definitions.data ?? []) as Criterion[]
  if (!buyers.length || !properties.length) return { matched: 0, buyers: buyers.length, properties: properties.length }

  // A diagnostic must be read-only. Keep existing statuses and notifications.
  if (debug) {
    const scores = (buyers as Buyer[]).flatMap(buyer =>
      (properties as Property[]).map(property => ({
        buyer: buyer.name,
        property: property.title,
        status: property.status,
        score: computeScore(buyer, property, criteria, scoring),
      }))
    )
    return { debug: scores }
  }

  // 2. Compute all matches
  const newMatchRows: Array<{ buyer: Buyer; property: Property; score: number }> = []

  for (const buyer of buyers as Buyer[]) {
    for (const property of properties as Property[]) {
      const score = computeScore(buyer, property, criteria, scoring)
      if (score < 60) continue
      newMatchRows.push({ buyer, property, score })
    }
  }

  if (!newMatchRows.length) return { matched: 0 }

  // 3. Check which are already notified (batch query)
  const { data: existingMatches, error: matchesError } = await supabase
    .from('matches')
    .select('id, buyer_id, property_id, notified_at, score')
  if (matchesError) throw matchesError
  const existingMap = new Map(
    (existingMatches || []).map(m => [`${m.buyer_id}:${m.property_id}`, m])
  )

  const toProcess: typeof newMatchRows = []
  const now = new Date().toISOString()
  for (const row of newMatchRows) {
    const { buyer, property, score } = row
    const previous = existingMap.get(`${buyer.id}:${property.id}`)
    if (previous?.notified_at && previous.score === score) continue
    const { error } = previous
      ? await supabase.from('matches').update({ score, notified_at: previous.notified_at || now }).eq('id', previous.id)
      : await supabase.from('matches').insert({
          buyer_id: buyer.id, property_id: property.id, buyer_agent_id: buyer.agent_id,
          seller_agent_id: property.agent_id, score, status: 'new', notified_at: now,
        })
    if (error) throw error
    if (!previous?.notified_at) toProcess.push(row)
  }
  if (!toProcess.length) return { matched: 0 }

  await sendEmails(toProcess, supabase)

  return { matched: toProcess.length }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function sendEmails(matches: Array<{ buyer: Buyer; property: Property; score: number }>, supabase: any) {
  // Fetch agent profiles (name + contact_email + phone + whatsapp)
  const agentIds = [...new Set(matches.flatMap(m => [m.buyer.agent_id, m.property.agent_id]))]
  type AgentProfile = { id: string; name: string; contact_email: string | null; email: string; phone: string | null; whatsapp: string | null }
  const { data: agentProfiles } = await supabase.from('agent_forms').select('id,name,contact_email,email,phone,whatsapp').is('owner_id', null).in('id', agentIds)
  const agentMap = new Map<string, AgentProfile>()
  for (const a of (agentProfiles || []) as AgentProfile[]) agentMap.set(a.id, a)

  for (const { buyer, property, score } of matches) {
    const buyerAgent = agentMap.get(buyer.agent_id)
    const sellerAgent = agentMap.get(property.agent_id)
    const isInterAgent = buyer.agent_id !== property.agent_id

    const buyerAgentEmail = buyerAgent?.contact_email || buyerAgent?.email
    const sellerAgentEmail = sellerAgent?.contact_email || sellerAgent?.email

    const priceFormatted = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(property.price)
    const scoreBar = '█'.repeat(Math.round(score / 10)) + '░'.repeat(10 - Math.round(score / 10))

    // Email à l'agent acheteur
    if (buyerAgentEmail) {
      const sellerContact = isInterAgent && sellerAgent ? `
        <div style="margin-top:24px;background:#f9fafb;border:1px solid #eee;border-radius:10px;padding:16px">
          <p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#999;text-transform:uppercase;letter-spacing:0.05em">Agent propriétaire du bien</p>
          <p style="margin:0;font-weight:600;color:#111">${sellerAgent.name}</p>
          ${sellerAgent.phone ? `<p style="margin:4px 0 0;font-size:13px;color:#555">📞 ${sellerAgent.phone}</p>` : ''}
          ${sellerAgent.whatsapp ? `<p style="margin:4px 0 0;font-size:13px;color:#555">💬 <a href="https://wa.me/${sellerAgent.whatsapp}" style="color:#25D366">WhatsApp</a></p>` : ''}
          <p style="margin:4px 0 0;font-size:13px;color:#555">✉️ <a href="mailto:${sellerAgentEmail}" style="color:#f97316">${sellerAgentEmail}</a></p>
        </div>` : ''

      await sendAgentMail('match', {
        from: 'eNestWork Matching <invitation@e-mo-tec.com>',
        to: buyerAgentEmail,
        subject: `🔔 Match ${score}% — ${buyer.name} ↔ ${property.title}`,
        html: `
          <div style="font-family:sans-serif;max-width:600px;margin:0 auto">
            <div style="background:#f97316;padding:24px;border-radius:12px 12px 0 0">
              <h1 style="color:white;margin:0;font-size:22px">🔔 Nouveau match eNestWork</h1>
              ${isInterAgent ? '<p style="color:rgba(255,255,255,0.85);margin:6px 0 0;font-size:13px">Match inter-agents</p>' : ''}
            </div>
            <div style="background:white;padding:24px;border:1px solid #eee;border-top:none;border-radius:0 0 12px 12px">
              <p style="font-size:32px;font-weight:bold;color:#f97316;margin:0 0 4px">${score}%</p>
              <p style="font-family:monospace;color:#999;font-size:13px;margin:0 0 24px">${scoreBar}</p>
              <h2 style="margin:0 0 8px;font-size:18px">Votre acheteur : ${buyer.name}</h2>
              <table style="width:100%;border-collapse:collapse;margin-bottom:24px;font-size:14px">
                <tr><td style="padding:6px 0;color:#666">Budget</td><td>${buyer.budget_max ? new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:0}).format(buyer.budget_max)+' max' : '—'}</td></tr>
                <tr><td style="padding:6px 0;color:#666">Type</td><td>${buyer.property_type || '—'}</td></tr>
                <tr><td style="padding:6px 0;color:#666">Localisation</td><td>${[buyer.district, buyer.concelho].filter(Boolean).join(' › ') || '—'}</td></tr>
              </table>
              <h2 style="margin:0 0 8px;font-size:18px">Bien : ${property.title}</h2>
              <table style="width:100%;border-collapse:collapse;font-size:14px">
                <tr><td style="padding:6px 0;color:#666">Prix</td><td style="font-weight:bold">${priceFormatted}</td></tr>
                <tr><td style="padding:6px 0;color:#666">Localisation</td><td>${[property.district, property.concelho].filter(Boolean).join(' › ') || property.location}</td></tr>
                ${property.is_offmarket ? '<tr><td style="padding:6px 0;color:#666">Statut</td><td>🔒 Off-market</td></tr>' : ''}
              </table>
              ${sellerContact}
            </div>
          </div>`,
      }).catch(console.error)
    }

    // Email à l'agent vendeur (uniquement si inter-agents)
    if (isInterAgent && sellerAgentEmail && sellerAgentEmail !== buyerAgentEmail) {
      const buyerContact = buyerAgent ? `
        <div style="margin-top:24px;background:#f9fafb;border:1px solid #eee;border-radius:10px;padding:16px">
          <p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#999;text-transform:uppercase;letter-spacing:0.05em">Agent à contacter</p>
          <p style="margin:0;font-weight:600;color:#111">${buyerAgent.name}</p>
          ${buyerAgent.phone ? `<p style="margin:4px 0 0;font-size:13px;color:#555">📞 ${buyerAgent.phone}</p>` : ''}
          ${buyerAgent.whatsapp ? `<p style="margin:4px 0 0;font-size:13px;color:#555">💬 <a href="https://wa.me/${buyerAgent.whatsapp}" style="color:#25D366">WhatsApp</a></p>` : ''}
          <p style="margin:4px 0 0;font-size:13px;color:#555">✉️ <a href="mailto:${buyerAgentEmail}" style="color:#f97316">${buyerAgentEmail}</a></p>
        </div>` : ''

      await sendAgentMail('match', {
        from: 'eNestWork Matching <invitation@e-mo-tec.com>',
        to: sellerAgentEmail,
        subject: `🔔 Match ${score}% — Acheteur potentiel pour "${property.title}"`,
        html: `
          <div style="font-family:sans-serif;max-width:600px;margin:0 auto">
            <div style="background:#f97316;padding:24px;border-radius:12px 12px 0 0">
              <h1 style="color:white;margin:0;font-size:22px">🔔 Un confrère a un acheteur pour votre bien</h1>
            </div>
            <div style="background:white;padding:24px;border:1px solid #eee;border-top:none;border-radius:0 0 12px 12px">
              <p style="font-size:32px;font-weight:bold;color:#f97316;margin:0 0 4px">${score}%</p>
              <p style="font-family:monospace;color:#999;font-size:13px;margin:0 0 24px">${scoreBar}</p>
              <h2 style="margin:0 0 8px;font-size:18px">Votre bien : ${property.title}</h2>
              <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:14px">
                <tr><td style="padding:6px 0;color:#666">Prix</td><td style="font-weight:bold">${priceFormatted}</td></tr>
                <tr><td style="padding:6px 0;color:#666">Localisation</td><td>${[property.district, property.concelho].filter(Boolean).join(' › ') || property.location}</td></tr>
              </table>
              <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:16px;margin-bottom:16px">
                <p style="margin:0;font-size:14px;color:#92400e">Un confrère a un acheteur dont les critères correspondent à <strong>${score}%</strong> à votre bien. Les coordonnées de l'acheteur restent confidentielles — contactez l'agent directement pour organiser une collaboration.</p>
              </div>
              <h3 style="margin:0 0 4px;font-size:15px">Critères généraux de l'acheteur</h3>
              <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:16px">
                <tr><td style="padding:6px 0;color:#666">Budget max</td><td>${buyer.budget_max ? new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:0}).format(buyer.budget_max) : '—'}</td></tr>
                <tr><td style="padding:6px 0;color:#666">Type souhaité</td><td>${buyer.property_type || '—'}</td></tr>
                <tr><td style="padding:6px 0;color:#666">Zone</td><td>${[buyer.district, buyer.concelho].filter(Boolean).join(' › ') || '—'}</td></tr>
                <tr><td style="padding:6px 0;color:#666">Chambres min.</td><td>${buyer.bedrooms_min || '—'}</td></tr>
              </table>
              ${buyerContact}
            </div>
          </div>`,
      }).catch(console.error)
    }
  }
}
