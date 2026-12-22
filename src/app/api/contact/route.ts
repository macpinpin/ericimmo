import { createClient } from '@supabase/supabase-js'
import { escapeHtml, isDevMail, isSingleEmail, mailSite, sendAgentMail } from '@/lib/agent-mail'

export const dynamic = 'force-dynamic'

const eric = 'macpinpin@me.com'
const valuationFields = {
  propertyType: 'Type de bien', address: 'Adresse', area: 'Surface (m²)', plot: 'Terrain (m²)',
  bedrooms: 'Chambres', condition: 'État', timeline: 'Délai', lang: 'Langue',
}

async function propertyContact(propertyId: unknown, agentSlug: unknown) {
  if (typeof propertyId !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(propertyId)) return null
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data: property, error } = await client.from('property_forms').select('title,agent_id')
    .eq('id', propertyId).eq('status', 'active').eq('is_offmarket', false).maybeSingle()
  if (error) throw error
  if (!property) return null

  // Le minisite d’Eric regroupe les annonces publiques de plusieurs agents.
  let to = eric
  if (agentSlug !== 'eric-perniaux') {
    const { data: agent, error } = await client.from('agent_forms').select('email,contact_email,slug')
      .eq('id', property.agent_id).is('owner_id', null).maybeSingle()
    if (error) throw error
    if (!agent || (agent.slug || '') !== agentSlug) return null
    to = isDevMail() ? agent.email : agent.contact_email || agent.email
  }
  if (!isSingleEmail(to)) return null
  const url = agentSlug ? `${mailSite()}/agents/${encodeURIComponent(String(agentSlug))}?bien=${propertyId}` : ''
  return { to, title: property.title, url }
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const valuation = body?.kind === 'valuation'
  const fields = {
    name: 'Nom', email: 'E-mail', phone: 'Téléphone',
    ...(valuation ? valuationFields : {}), message: 'Message',
  }
  if (!isSingleEmail(body?.email) || typeof body.name !== 'string' || !body.name.trim() ||
      Object.keys(fields).some(key => body[key] != null &&
        (typeof body[key] !== 'string' || body[key].length > (key === 'message' ? 10000 : 500)))) {
    return Response.json({ error: 'Vérifiez les coordonnées et le message.' }, { status: 400 })
  }

  try {
    // Le navigateur ne décide ni de l’adresse de livraison ni du lien à insérer.
    const target = valuation
      ? { to: eric, title: 'Demande d’évaluation', url: '' }
      : await propertyContact(body.propertyId, body.agentSlug)
    if (!target) return Response.json({ error: 'Annonce ou agent indisponible.' }, { status: 400 })

    const rows = Object.entries(fields).filter(([key]) => body[key]).map(([key, label]) => `
      <tr>
        <td style="padding:8px 0;color:#666;font-size:13px;width:120px">${label}</td>
        <td style="padding:8px 0;color:#111;white-space:pre-wrap">${escapeHtml(body[key])}</td>
      </tr>`).join('')
    const sent = await sendAgentMail('contact', {
      from: 'eNestWork Leads <invitation@e-mo-tec.com>',
      to: target.to,
      replyTo: body.email,
      subject: `🏠 Nouveau lead — ${target.title.replace(/[\r\n]+/g, ' ').slice(0, 180)}`,
      html: `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto">
          <div style="background:#f97316;padding:24px 32px;border-radius:12px 12px 0 0">
            <h1 style="color:white;margin:0;font-size:22px">🏠 Nouveau lead eNestWork</h1>
            <p style="color:white;margin:6px 0 0;font-size:14px">${escapeHtml(target.title)}</p>
          </div>
          <div style="background:white;padding:32px;border:1px solid #eee;border-top:none;border-radius:0 0 12px 12px">
            <table style="width:100%;border-collapse:collapse">${rows}</table>
            ${target.url ? `
              <div style="margin-top:24px">
                <a href="${escapeHtml(target.url)}" style="display:inline-block;background:#f97316;color:white;text-decoration:none;padding:12px 24px;border-radius:10px;font-weight:bold;font-size:14px">
                  Voir l’annonce →
                </a>
              </div>` : ''}
            <hr style="border:none;border-top:1px solid #eee;margin:24px 0" />
            <p style="color:#666;font-size:12px">Répondez directement à ${escapeHtml(body.email)}</p>
          </div>
        </div>`,
    })

    if (!sent) return Response.json({ error: 'Cet envoi est réservé aux SuperUsers en DEV.' }, { status: 403 })
    return Response.json({ success: true })
  } catch {
    return Response.json({ error: 'Envoi de la demande impossible. Réessayez.' }, { status: 503 })
  }
}
