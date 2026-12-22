import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'

const devUrl = 'https://zumzvmeewcdsihecwuck.supabase.co'
const prodUrl = 'https://bznztsufkektfabevojb.supabase.co'
type Kind = 'contact' | 'invite' | 'match'
type Mail = { to: string; from: string; subject: string; html: string; replyTo?: string }

export function isDevMail() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (process.env.NEXT_PUBLIC_APP_ENV === 'dev' && url === devUrl && process.env.VERCEL_ENV !== 'production') return true
  if (process.env.VERCEL_ENV === 'production' && url === prodUrl &&
      process.env.VERCEL_GIT_COMMIT_REF !== 'develop' && process.env.NEXT_PUBLIC_APP_ENV !== 'dev') return false
  throw new Error('Environnement de messagerie non reconnu.')
}

// Use fixed origins. A Host header or a redirect supplied in a form must never
// determine the destination of a recovery link.
export function mailSite() {
  return isDevMail() ? 'https://ericimmo-git-develop-eric-perniaux.vercel.app' : 'https://ericimmo.vercel.app'
}

export function isSingleEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 &&
    /^[^\s@,;<>:"()\\[\]]+@(?:[a-z0-9-]+\.)+[a-z0-9-]+$/i.test(value) && !/[\r\n]/.test(value)
}

export function escapeHtml(value: unknown) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

function devTransportAllowed() {
  return process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'develop' &&
    Boolean(process.env.DEV_MAIL_GATEWAY_TOKEN?.trim())
}

export function mailReady() {
  return Boolean(process.env.RESEND_API_KEY?.trim()) &&
    (isDevMail() ? devTransportAllowed() : Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()))
}

function transport() {
  if (!mailReady()) throw new Error('Envoi non configuré.')
  return new Resend(process.env.RESEND_API_KEY!)
}

// The gateway authenticates the server and checks the confirmed Auth address.
// No session or Supabase admin key is sent to or accepted from the browser.
async function authorizeDev(email: string, kind: Kind | 'recovery') {
  const token = process.env.DEV_MAIL_GATEWAY_TOKEN
  if (!token || !isDevMail() || !mailReady()) throw new Error('Accès DEV non configuré.')
  const response = await fetch(devUrl + '/functions/v1/dev-agent-mail', {
    method: 'POST', cache: 'no-store', redirect: 'error',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ email, kind }),
  })
  if (!response.ok) throw new Error('Autorisation des courriels indisponible.')
  const result = await response.json()
  return result.allowed === true ? result as { hash?: string } : null
}

async function deliver(mail: Mail) {
  const dev = isDevMail()
  const { data, error } = await transport().emails.send({
    from: mail.from, to: mail.to, replyTo: mail.replyTo, html: mail.html,
    subject: (dev ? '[DEV] ' : '') + mail.subject,
  })
  if (error || !data?.id) {
    if (dev) console.error('DEV mail rejected', error?.statusCode ?? 'unknown')
    throw new Error('Envoi refusé.')
  }
  // Never log a recipient, the request, or the link.
  if (dev) console.info('DEV mail accepted', data.id)
}

export async function sendAgentMail(kind: Kind, mail: Mail) {
  if (!isSingleEmail(mail.to) || (mail.replyTo !== undefined && !isSingleEmail(mail.replyTo))) return false
  const to = mail.to.toLowerCase()
  if (isDevMail() && !await authorizeDev(to, kind)) return false
  await deliver({ ...mail, to })
  return true
}

async function productionRecovery(email: string) {
  const db = createClient(prodUrl, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  const { data: id, error } = await db.rpc('reserve_agent_mail', { p_email: email, p_kind: 'recovery', p_dev: false })
  if (error) throw new Error('Contrôle indisponible.')
  if (!id) return null
  const { data, error: failed } = await db.auth.admin.generateLink({ type: 'recovery', email })
  if (failed || data.user.id !== id || data.user.email?.toLowerCase() !== email ||
      data.properties.verification_type !== 'recovery') throw new Error('Lien indisponible.')
  return data.properties.hashed_token
}

export async function sendPasswordReset(address: string) {
  if (!isSingleEmail(address)) return false
  const email = address.toLowerCase()
  const hash = isDevMail() ? (await authorizeDev(email, 'recovery'))?.hash : await productionRecovery(email)
  if (!hash) return false
  const url = mailSite() + '/reset-password#token_hash=' + encodeURIComponent(hash)
  await deliver({
    from: 'eNestWork <invitation@e-mo-tec.com>', to: email,
    subject: 'Réinitialiser votre mot de passe eNestWork',
    html: `<div style="font:16px/1.55 Arial,sans-serif;max-width:540px;margin:auto;color:#1f2937">
      <h2>eNestWork${isDevMail() ? ' · DEV' : ''}</h2>
      <p>Vous avez demandé à réinitialiser votre mot de passe.</p>
      <p><a href="${escapeHtml(url)}" style="display:inline-block;background:#c2410c;color:white;border-radius:10px;padding:12px 20px">Choisir un nouveau mot de passe</a></p>
      <p>Ce lien est temporaire et à usage unique. Si vous n’êtes pas à l’origine de cette demande, ignorez ce message. Votre mot de passe reste inchangé.</p>
    </div>`,
  })
  return true
}

export async function sendNetworkMail(mail: Mail) {
  if (!isDevMail() || !devTransportAllowed() || !isSingleEmail(mail.to)) throw Error()
  await deliver(mail)
}
