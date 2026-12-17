import { createClient } from '@supabase/supabase-js'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const devUrl = 'https://zumzvmeewcdsihecwuck.supabase.co'

async function runDevMatching(request: Request) {
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (process.env.NEXT_PUBLIC_APP_ENV !== 'dev' ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== devUrl ||
      process.env.VERCEL_ENV === 'production' || !key?.startsWith('sb_publishable_')) {
    return Response.json({ error: 'Configuration DEV invalide.' }, { status: 503 })
  }

  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  const unauthorized = () => Response.json({ error: 'Reconnectez-vous pour lancer le matching.' }, { status: 401 })
  if (!token) return unauthorized()

  // Use only the caller's session. The database derives both sides of each pair
  // and returns counts, never another agent's private criteria or contact data.
  const client = createClient(devUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: 'Bearer ' + token } },
  })
  const { data: { user }, error: authError } = await client.auth.getUser(token)
  if (authError || !user) return unauthorized()

  const { data, error } = await client.rpc('run_dev_matching')
  if (error?.code === '42501') {
    return Response.json({ error: 'Un compte agent est requis.' }, { status: 403 })
  }
  if (error || !data) {
    return Response.json({ error: 'Calcul des correspondances impossible en DEV.' }, { status: 500 })
  }
  return Response.json(data, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  const dev = process.env.NEXT_PUBLIC_APP_ENV === 'dev' ||
    process.env.VERCEL_ENV === 'preview' || process.env.VERCEL_GIT_COMMIT_REF === 'develop' ||
    process.env.NEXT_PUBLIC_SUPABASE_URL === devUrl
  try {
    if (dev) return await runDevMatching(request)
    const { runMatching } = await import('../engine')
    return Response.json(await runMatching())
  } catch (error) {
    const message = !dev && error instanceof Error ? error.message : 'Le matching est momentanément indisponible.'
    return Response.json({ error: message }, { status: 500 })
  }
}
