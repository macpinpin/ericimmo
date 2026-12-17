'use client'

// Fenêtre « Confirmez votre adresse e-mail » : affichée après l'inscription,
// et à la connexion si l'adresse n'est pas encore confirmée (sinon Supabase
// refuse la connexion, ce qui ressemblait à un mauvais mot de passe).

import { useState } from 'react'
import { supabase } from '@/lib/supabase'

export default function ConfirmEmailNotice({ email, variant, onClose }: {
  email: string
  /** « signup » juste après l'inscription, « login » lors d'une connexion refusée. */
  variant: 'signup' | 'login'
  onClose?: () => void
}) {
  const [sending, setSending] = useState(false)
  const [resent, setResent] = useState(false)
  const [error, setError] = useState('')

  async function resend() {
    if (process.env.NEXT_PUBLIC_APP_ENV === 'dev') return setError('E-mails désactivés en DEV.')
    setSending(true)
    setError('')
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: `${window.location.origin}/login?confirmed=1` },
    })
    setSending(false)
    if (error) setError(error.message.includes('seconds') ? 'Patientez une minute avant de demander un nouvel e-mail.' : error.message)
    else setResent(true)
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-start sm:items-center justify-center p-4 overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="confirm-email-title">
      <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-8 text-center">
        <div className="text-5xl mb-3">📧</div>
        <h2 id="confirm-email-title" className="text-xl font-bold text-gray-900">
          {variant === 'signup' ? 'Dernière étape : confirmez votre adresse e-mail' : 'Votre adresse e-mail n’est pas encore confirmée'}
        </h2>
        <p className="text-gray-600 text-sm mt-3 leading-relaxed">
          {variant === 'signup' ? 'Votre compte est créé. ' : 'Votre mot de passe est correct, mais '}
          {variant === 'signup' ? 'Nous venons d’envoyer un e-mail de confirmation à' : 'il faut d’abord confirmer l’adresse'}{' '}
          <strong className="text-gray-900 break-all">{email}</strong>.
        </p>

        <ol className="text-left text-sm text-gray-700 bg-orange-50 border border-orange-100 rounded-xl p-4 mt-5 space-y-2 list-decimal pl-9">
          <li>Ouvrez votre boîte de réception.</li>
          <li>Ouvrez l’e-mail de confirmation <span className="text-gray-500">(regardez aussi dans les courriers indésirables / spam)</span>.</li>
          <li>Cliquez sur le lien de confirmation <span className="text-gray-500">(« Confirm your mail »)</span>.</li>
          <li>Revenez ici et connectez-vous avec votre mot de passe.</li>
        </ol>

        <p className="text-xs text-gray-400 mt-4">Tant que l’adresse n’est pas confirmée, la connexion est refusée.</p>

        {error && <p className="text-sm text-red-500 bg-red-50 rounded-lg px-3 py-2 mt-4">{error}</p>}
        {resent && <p className="text-sm text-green-700 bg-green-50 rounded-lg px-3 py-2 mt-4">✅ Nouvel e-mail envoyé à {email}.</p>}

        <div className="flex flex-col gap-2 mt-6">
          {onClose && (
            <button type="button" onClick={onClose}
              className="w-full bg-orange-500 hover:bg-orange-600 text-white font-semibold py-3 rounded-xl transition-colors">
              {variant === 'signup' ? 'J’ai confirmé, me connecter' : 'Compris'}
            </button>
          )}
          <button type="button" onClick={resend} disabled={sending || resent}
            className="w-full text-sm text-orange-600 hover:text-orange-700 font-medium py-2 disabled:opacity-50">
            {sending ? 'Envoi…' : resent ? 'E-mail renvoyé' : 'Je n’ai rien reçu : renvoyer l’e-mail'}
          </button>
        </div>
      </div>
    </div>
  )
}
