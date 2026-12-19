import { after } from 'next/server'
import { isSingleEmail, mailReady, sendPasswordReset } from '@/lib/agent-mail'

export async function POST(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return Response.json({ ok: false }, { status: 400 })
  }
  const body = await request.json().catch(() => null)
  const email = typeof body?.email === 'string' && body.email.trim()
  if (!isSingleEmail(email)) return Response.json({ ok: false }, { status: 400 })
  if (!mailReady()) return Response.json({ ok: false }, { status: 503 })

  // Keep the response and its timing independent of account existence and role.
  after(async () => {
    try {
      await sendPasswordReset(email)
    } catch {
      console.error('Échec de l’envoi du lien de réinitialisation.')
    }
  })
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
}
