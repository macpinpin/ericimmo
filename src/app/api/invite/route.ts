import { createClient } from '@supabase/supabase-js'
import { escapeHtml, isDevMail, isSingleEmail, mailSite, sendAgentMail } from '@/lib/agent-mail'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  const unauthorized = () => Response.json({ error: 'Reconnectez-vous pour envoyer une invitation.' }, { status: 401 })
  if (!token) return unauthorized()

  try {
    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const { data: { user }, error } = await client.auth.getUser(token)
    if (error || !user) return unauthorized()
    // Le droit de recevoir des courriels DEV ne confère pas le droit d’inviter.
    if (!user.email_confirmed_at || user.email !== 'macpinpin@me.com') {
      return Response.json({ error: 'Accès réservé à l’administrateur.' }, { status: 403 })
    }

    const body = await req.json().catch(() => null)
    if (!isSingleEmail(body?.email) ||
        (body.name != null && (typeof body.name !== 'string' || body.name.length > 200))) {
      return Response.json({ error: 'Nom ou adresse e-mail invalide.' }, { status: 400 })
    }
    const dev = isDevMail()
    const url = mailSite() + (dev ? '/login' : '/register')
    const sent = await sendAgentMail('invite', {
      from: 'Eric Perniaux — eNestWork <invitation@e-mo-tec.com>',
      to: body.email,
      subject: dev ? 'Invitation à tester eNestWork en DEV' : '🏠 Votre invitation à rejoindre eNestWork',
      html: `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto">
          <div style="background:#f97316;padding:32px;border-radius:12px 12px 0 0;text-align:center">
            <h1 style="color:white;margin:0;font-size:28px">🏠 eNestWork</h1>
            <p style="color:white;margin:8px 0 0;font-size:14px">Plateforme immobilière pour agents</p>
          </div>
          <div style="background:white;padding:32px;border:1px solid #eee;border-top:none;border-radius:0 0 12px 12px">
            <p style="color:#111;font-size:16px">Bonjour${body.name ? ' ' + escapeHtml(body.name) : ''},</p>
            ${dev ? `
              <p>Eric Perniaux vous invite à tester eNestWork avec votre compte DEV existant.</p>
            ` : `
              <p>Eric Perniaux vous invite à rejoindre eNestWork pour gérer vos biens, vos acheteurs et recevoir des alertes de matching.</p>
              <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:20px;margin:24px 0;text-align:center">
                <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:#f97316">Votre code d’accès bêta</p>
                <p style="margin:0;font-size:28px;font-weight:bold;color:#f97316;letter-spacing:4px">ENESTWORK2025</p>
              </div>
              <p>Après votre inscription, confirmez votre adresse avec le lien reçu par e-mail avant de vous connecter. Pensez à vérifier vos courriers indésirables.</p>
            `}
            <a href="${escapeHtml(url)}" style="display:block;background:#f97316;color:white;text-align:center;padding:16px;border-radius:12px;font-weight:bold;font-size:16px;text-decoration:none;margin:24px 0">
              ${dev ? 'Se connecter en DEV' : 'Créer mon compte'} →
            </a>
          </div>
        </div>`,
    })

    if (!sent) return Response.json({ error: 'Cet envoi est réservé aux SuperUsers en DEV.' }, { status: 403 })
    return Response.json({ success: true })
  } catch {
    return Response.json({ error: 'Envoi de l’invitation impossible. Réessayez.' }, { status: 503 })
  }
}
