// Supabase Edge Function installed on DEV only. The Next.js server never
// receives a Supabase admin key. Replace the digest when rotating the random
// 32-byte DEV_MAIL_GATEWAY_TOKEN scoped to the develop Preview.
import { createClient } from 'npm:@supabase/supabase-js@2.108.1'

const target = 'https://zumzvmeewcdsihecwuck.supabase.co'
const digest = 'REPLACE_WITH_DEV_GATEWAY_DIGEST'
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
    const { cmd, args, session } = await request.json()
    const key = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default ||
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const db = createClient(target, key, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    })
    let actor = null
    if (cmd !== 'activate') {
      if (!session) return respond(401)
      const {data:{user}} = await db.auth.getUser(session)
      if (!user?.email_confirmed_at) return respond(401)
      actor = user.id
    } else if (typeof args.password !== 'string' || args.password.length<10 || args.password.length>128) {
      return respond(400,{error:'Choisissez un mot de passe de 10 à 128 caractères.'})
    }
    const {data,error} = await db.rpc('network_action',{actor,cmd,args:cmd==='activate'?{ticket:args.ticket}:args})
    if (error) {
      const msg = error.code==='P0001' ? error.message :
        error.code==='23505' ? 'Cette relation ou cette agence existe déjà.' :
        cmd==='activate' ? 'Invitation expirée ou déjà utilisée.' : 'Demande introuvable ou non autorisée.'
      return respond(400,{error:msg})
    }
    if (cmd==='activate') {
      const result = await db.auth.admin.createUser({id:data.id,email:data.email,password:args.password,email_confirm:true})
      if (result.error || result.data.user?.id!==data.id) return respond(400,{error:'Activation impossible. Vérifiez le lien et le mot de passe.'})
      return respond(200,{ok:true})
    }
    return respond(200,data)
  } catch { return respond(503) }
})
