'use client'

import { useState } from 'react'
import { supabase } from '@/lib/supabase'

type Props = {
  email: string
  // 'signup' : juste après l'inscription — 'login' : tentative de connexion sans email validé
  context: 'signup' | 'login'
  onClose: () => void
}

export default function EmailConfirmModal({ email, context, onClose }: Props) {
  const [resending, setResending] = useState(false)
  const [resent, setResent] = useState(false)
  const [resendError, setResendError] = useState('')

  async function resend() {
    setResending(true)
    setResendError('')
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
    })
    setResending(false)
    if (error) {
      setResendError(
        error.status === 429
          ? 'Trop de demandes. Patientez quelques minutes avant de réessayer.'
          : "L'email n'a pas pu être renvoyé. Réessayez dans quelques minutes."
      )
    } else {
      setResent(true)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-confirm-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-xl">
        <div className="mb-4 text-5xl">✉️</div>
        <h2 id="email-confirm-title" className="mb-3 text-xl font-bold text-gray-900">
          {context === 'signup' ? 'Dernière étape : validez votre email' : 'Votre email n’est pas encore validé'}
        </h2>

        <p className="mb-4 text-sm text-gray-600">
          {context === 'signup' ? (
            <>Votre compte a bien été créé. Un email de confirmation vient d’être envoyé à</>
          ) : (
            <>Votre mot de passe est correct, mais vous devez d’abord valider votre adresse. L’email de confirmation a été envoyé à</>
          )}
          <br />
          <strong className="text-gray-900">{email}</strong>
        </p>

        <div className="mb-6 rounded-xl border border-orange-200 bg-orange-50 p-4 text-left text-sm text-orange-800">
          <p className="mb-1 font-semibold">Que faire ?</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Ouvrez votre boîte mail.</li>
            <li>Ouvrez l’email « Confirm your signup » et cliquez sur le lien de confirmation.</li>
            <li>Revenez ici et connectez-vous.</li>
          </ol>
          <p className="mt-2 text-xs text-orange-700">
            Pas reçu ? Vérifiez vos <strong>spams / courriers indésirables</strong>.
          </p>
        </div>

        {resent && (
          <p className="mb-4 rounded-lg bg-green-50 px-4 py-2 text-sm text-green-700">
            ✅ Un nouvel email vient d’être envoyé.
          </p>
        )}
        {resendError && (
          <p className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{resendError}</p>
        )}

        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl bg-orange-500 py-3 font-semibold text-white transition-colors hover:bg-orange-600"
          >
            J’ai compris
          </button>
          <button
            type="button"
            onClick={resend}
            disabled={resending || resent}
            className="w-full text-sm font-medium text-orange-500 hover:underline disabled:opacity-50 disabled:no-underline"
          >
            {resending ? 'Envoi…' : 'Renvoyer l’email de confirmation'}
          </button>
        </div>
      </div>
    </div>
  )
}
