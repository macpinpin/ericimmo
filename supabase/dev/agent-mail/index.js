// Supabase Edge Function installed on DEV only. The Next.js server never
// receives a Supabase admin key. Replace the digest when rotating the random
// 32-byte DEV_MAIL_GATEWAY_TOKEN scoped to the develop Preview.
import { createClient } from 'npm:@supabase/supabase-js@2.108.1'

const target = 'https://zumzvmeewcdsihecwuck.supabase.co'
const digest = 'cbcea86dd5e874fdf8e2440bf07e2c750595fb3bde7cbbedb24ec7f19ddc727d'
const respond = (status, data = {}) => Response.json(data, {
  status, headers: { 'cache-control': 'no-store' },
})

Deno.serve(async request => {
  const match = request.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/)
  if (request.method !== 'POST' || !match) return respond(401)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(match[1])))
  if (Array.from(hash, b => b.toString(16).padStart(2, '0')).join('') !== digest) return respond(401)
  if (Deno.env.get('SUPABASE_URL')?.replace(/\/$/, '') !== target) return respond(503)
  try {
    const { email, kind } = await request.json()
    if (typeof email !== 'string' || email.length > 254 || !['recovery','match','invite','contact'].includes(kind)) {
      return respond(400)
    }
    const key = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default ||
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const db = createClient(target, key, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    })
    const { data: id, error } = await db.rpc('reserve_agent_mail', { p_email: email, p_kind: kind, p_dev: true })
    if (error) return respond(503)
    if (!id) return respond(200, { allowed: false })
    if (kind !== 'recovery') return respond(200, { allowed: true })

    const { data, error: failed } = await db.auth.admin.generateLink({ type: 'recovery', email })
    if (failed || data.user.id !== id || data.user.email?.toLowerCase() !== email ||
        data.properties.verification_type !== 'recovery' || !data.properties.hashed_token) return respond(503)
    return respond(200, { allowed: true, hash: data.properties.hashed_token })
  } catch {
    return respond(503)
  }
})
