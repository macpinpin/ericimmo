import { createClient } from '@supabase/supabase-js'
import { isDevMail } from '@/lib/agent-mail'

function reply(status: number) {
  return Response.json({ ok: status === 200 }, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply(400)
  const body = await request.json().catch(() => null)
  const hash = body?.token_hash
  const password = body?.password
  if (typeof hash !== 'string' || !/^[a-zA-Z0-9_-]{32,256}$/.test(hash)) return reply(400)
  if (typeof password !== 'string' || password.length < 8 || password.length > 256) return reply(422)

  try {
    isDevMail() // Reject inconsistent deployment / database combinations.
    // A fresh in-memory client for each confirmation. Never reuse a logged-in
    // browser's session and never return a recovery session to it.
    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    })
    const { data, error } = await client.auth.verifyOtp({ type: 'recovery', token_hash: hash })
    if (error || !data.session || !data.user) return reply(error && error.status && error.status >= 500 ? 503 : 410)
    try {
      const updated = await client.auth.updateUser({ password })
      if (updated.error) return reply((updated.error.status || 500) >= 500 ? 503 : 422)
      return reply(200)
    } finally {
      await client.auth.signOut({ scope: 'local' }).catch(() => {})
    }
  } catch {
    return reply(503)
  }
}
