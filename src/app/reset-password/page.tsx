'use client'

import Link from 'next/link'
import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react'

const field = 'w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-400 transition-colors'
const button = 'block w-full text-center bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors'
const retry = <Link href="/login?reset=1" className="font-medium text-orange-700 underline">Demander un nouveau lien</Link>

export default function ResetPasswordPage() {
  // Le serveur ne reçoit pas le fragment. Attendre l'hydratation avant de le lire.
  const ready = useSyncExternalStore(() => () => {}, () => true, () => false)
  return ready ? <ResetForm /> : <p role="status" className="text-center text-gray-500 text-sm">Chargement…</p>
}

function readToken() {
  return new URLSearchParams(window.location.hash.slice(1)).get('token_hash') || ''
}

function ResetForm() {
  const [token, setToken] = useState(readToken)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    // Garder le jeton en mémoire uniquement, même si React relance cet effet en mode strict.
    window.history.replaceState(null, '', window.location.pathname)
    // Un deuxième lien ouvert dans le même onglet doit remplacer le formulaire en cours.
    const reload = () => window.location.reload()
    window.addEventListener('hashchange', reload)
    return () => window.removeEventListener('hashchange', reload)
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (loading || !token) return
    if (password.length < 8) return setError('Choisissez un mot de passe d’au moins 8 caractères.')
    if (password !== confirmation) return setError('Les deux mots de passe ne correspondent pas.')
    setLoading(true)
    setError('')
    try {
      const response = await fetch('/api/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        redirect: 'error',
        body: JSON.stringify({ token_hash: token, password }),
      })
      if (response.status === 400 || response.status === 410) {
        setToken('')
      } else if (response.status === 422) {
        setError('Ce mot de passe a été refusé. Essayez un autre mot de passe ou demandez un nouveau lien.')
      } else if (response.ok && (await response.json()).ok) {
        setToken('')
        setDone(true)
      } else {
        setError('La réinitialisation a échoué. Réessayez dans quelques minutes.')
      }
    } catch {
      setError('Impossible de joindre le serveur. Veuillez réessayer.')
    } finally {
      setPassword('')
      setConfirmation('')
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center p-4 sm:p-8">
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 sm:p-8 max-w-md w-full">
        <div className="text-center mb-8">
          <div className="text-4xl mb-3" aria-hidden="true">🏠</div>
          <h1 className="text-2xl font-bold text-gray-900">eNestWork</h1>
          <p className="text-gray-500 text-sm mt-1">Réinitialiser le mot de passe</p>
        </div>
        {done ? (
          <div className="space-y-4">
            <p role="status" className="text-sm text-green-800 bg-green-50 rounded-xl px-4 py-3">
              Votre mot de passe a été modifié. Connectez-vous avec votre nouveau mot de passe.
            </p>
            <Link href="/login" className={button}>Se connecter</Link>
          </div>
        ) : !token ? (
          <div role="alert" className="text-sm text-amber-900 bg-amber-50 rounded-xl px-4 py-3 space-y-2">
            <p>Ce lien est invalide, a expiré ou a déjà été utilisé.</p>
            {retry}
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <div>
              <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">Nouveau mot de passe</label>
              <input id="password" type="password" autoComplete="new-password" required minLength={8}
                aria-describedby="requirement" className={field} disabled={loading}
                value={password} onChange={event => setPassword(event.target.value)} />
              <p id="requirement" className="text-xs text-gray-600 mt-1">8 caractères minimum</p>
            </div>
            <div>
              <label htmlFor="confirmation" className="block text-sm font-medium text-gray-700 mb-1">Confirmer le mot de passe</label>
              <input id="confirmation" type="password" autoComplete="new-password" required minLength={8}
                className={field} disabled={loading}
                value={confirmation} onChange={event => setConfirmation(event.target.value)} />
            </div>
            {error && <div role="alert" className="text-sm bg-red-50 text-red-700 px-4 py-3 rounded-xl space-y-2">
              <p>{error}</p>
              {retry}
            </div>}
            <button type="submit" disabled={loading} className={button}>
              {loading ? 'Enregistrement…' : 'Enregistrer le mot de passe'}
            </button>
          </form>
        )}
        {!done && <Link href="/login" className="block mt-6 text-center text-sm text-orange-700 font-medium hover:underline">
          Retour à la connexion
        </Link>}
      </div>
    </main>
  )
}
