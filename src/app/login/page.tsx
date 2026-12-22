'use client'

import { Suspense, useState, useSyncExternalStore } from 'react'
import { supabase } from '@/lib/supabase'
import { useRouter, useSearchParams } from 'next/navigation'
import ConfirmEmailNotice from '@/components/ConfirmEmailNotice'

type Mode = 'login' | 'signup' | 'reset'
const titles = { login: 'Connexion agent', signup: 'Créer un compte', reset: 'Réinitialiser le mot de passe' }
const actions = { login: 'Se connecter', signup: 'Créer mon compte', reset: 'Envoyer le lien par e-mail' }

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>
}

function LoginForm() {
  const router = useRouter()
  // Retour depuis l'e-mail de confirmation (?confirmed=1) ou depuis l'inscription (?email=…)
  const params = useSearchParams()
  // Supabase signale un lien expiré / déjà utilisé dans le fragment (#error=…)
  const hash = useSyncExternalStore(() => () => {}, () => window.location.hash, () => '')
  const linkError = /error=/.test(hash)
  const justConfirmed = !!params.get('confirmed') && !linkError
  const [email, setEmail] = useState(params.get('email') || '')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<Mode>(params.get('reset') === '1' ? 'reset' : 'login')
  const [sent, setSent] = useState(false)
  const [notConfirmed, setNotConfirmed] = useState(false)

  function changeMode(next: Mode) {
    setMode(next)
    setSent(false)
    setError('')
    setPassword('')
    if (params.has('reset')) router.replace('/login')
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (loading) return
    setLoading(true)
    setError('')

    if (mode === 'reset') {
      try {
        const response = await fetch('/api/password-reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          redirect: 'error',
          body: JSON.stringify({ email: email.trim() }),
        })
        if (response.ok && (await response.json()).ok) setSent(true)
        else setError('La demande a échoué. Vérifiez votre adresse ou réessayez dans quelques minutes.')
      } catch {
        setError('Impossible de joindre le serveur. Veuillez réessayer.')
      } finally {
        setLoading(false)
      }
      return
    }

    if (mode === 'signup') {
      if (process.env.NEXT_PUBLIC_APP_ENV === 'dev') {
        setLoading(false)
        return setError('Inscription désactivée en DEV. Utilise un compte de test.')
      }
      const { data, error } = await supabase.auth.signUp({
        email, password,
        options: { emailRedirectTo: `${window.location.origin}/login?confirmed=1` },
      })
      if (error) { setError(error.message); setLoading(false); return }
      if (data.session) {
        router.push(params.has('network')?'/dashboard?network=1':'/dashboard')
        return
      }
      setSent(true)
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error && (error.code === 'email_not_confirmed' || /not confirmed/i.test(error.message))) setNotConfirmed(true)
      else if (error) setError('Email ou mot de passe incorrect')
      else if (process.env.NEXT_PUBLIC_APP_ENV === 'dev' && params.has('agence')) router.replace('/activation/agence')
      else router.push(params.has('network')?'/dashboard?network=1':'/dashboard')
    }
    setLoading(false)
  }

  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center p-4 sm:p-8">
      {sent && mode === 'signup' && <ConfirmEmailNotice email={email} variant="signup" onClose={() => changeMode('login')} />}
      {notConfirmed && <ConfirmEmailNotice email={email} variant="login" onClose={() => setNotConfirmed(false)} />}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 sm:p-8 max-w-md w-full">
        <div className="text-center mb-8">
          <div className="text-4xl mb-3">🏠</div>
          <h1 className="text-2xl font-bold text-gray-900">eNestWork</h1>
          <p className="text-gray-500 text-sm mt-1">
            {titles[mode]}
          </p>
        </div>

        {mode === 'login' && linkError && (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3 mb-4">
            ⚠️ Ce lien de confirmation a expiré ou a déjà été utilisé. Connectez-vous pour demander un nouvel e-mail si votre adresse n’est pas encore confirmée.
          </p>
        )}
        {mode === 'login' && justConfirmed && (
          <p className="text-sm text-green-700 bg-green-50 border border-green-100 rounded-xl px-4 py-3 mb-4">
            ✅ Adresse e-mail confirmée. Vous pouvez maintenant vous connecter.
          </p>
        )}

        {mode === 'reset' && sent ? (
          <p role="status" className="text-sm leading-relaxed text-green-800 bg-green-50 border border-green-100 rounded-xl px-4 py-3">
            Si votre adresse est associée à un compte autorisé, vous recevrez un lien pour choisir un nouveau mot de passe.
            Pensez à vérifier vos courriers indésirables.
          </p>
        ) : <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {mode === 'reset' && (
            <p className="text-sm text-gray-600">Saisissez l’adresse e-mail de votre compte agent pour recevoir un lien de réinitialisation.</p>
          )}
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">Adresse e-mail</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              placeholder="votre@email.com"
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-400 transition-colors"
            />
          </div>
          {mode !== 'reset' && <div>
            <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">Mot de passe</label>
            <input
              id="password"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              placeholder="••••••••"
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-400 transition-colors"
            />
          </div>}

          {error && (
            <p role="alert" className="text-red-700 text-sm bg-red-50 px-4 py-2 rounded-lg">{error}</p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors"
          >
            {loading ? 'Chargement…' : actions[mode]}
          </button>
        </form>}

        {mode === 'login' && (
          <button type="button" disabled={loading} onClick={() => changeMode('reset')}
            className="w-full mt-4 text-sm text-orange-700 font-medium hover:underline">
            Réinitialiser le mot de passe
          </button>
        )}
        <p className="text-center text-sm text-gray-500 mt-6">
          {mode === 'login' ? 'Pas encore de compte ? ' : mode === 'signup' ? 'Déjà un compte ? ' : ''}
          <button
            type="button"
            disabled={loading}
            onClick={() => changeMode(mode === 'login' ? 'signup' : 'login')}
            className="text-orange-700 font-medium hover:underline"
          >
            {mode === 'login' ? 'Créer un compte' : mode === 'signup' ? 'Se connecter' : 'Retour à la connexion'}
          </button>
        </p>
      </div>
    </main>
  )
}
