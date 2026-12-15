'use client'

import { Suspense, useState, useSyncExternalStore } from 'react'
import { supabase } from '@/lib/supabase'
import { useRouter, useSearchParams } from 'next/navigation'
import ConfirmEmailNotice from '@/components/ConfirmEmailNotice'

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
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [sent, setSent] = useState(false)
  const [notConfirmed, setNotConfirmed] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')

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
        router.push('/dashboard')
        return
      }
      setSent(true)
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error && (error.code === 'email_not_confirmed' || /not confirmed/i.test(error.message))) setNotConfirmed(true)
      else if (error) setError('Email ou mot de passe incorrect')
      else router.push('/dashboard')
    }
    setLoading(false)
  }

  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center p-8">
      {sent && <ConfirmEmailNotice email={email} variant="signup" onClose={() => { setSent(false); setMode('login') }} />}
      {notConfirmed && <ConfirmEmailNotice email={email} variant="login" onClose={() => setNotConfirmed(false)} />}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 max-w-md w-full">
        <div className="text-center mb-8">
          <div className="text-4xl mb-3">🏠</div>
          <h1 className="text-2xl font-bold text-gray-900">EricImmo</h1>
          <p className="text-gray-500 text-sm mt-1">
            {mode === 'login' ? 'Connexion agent' : 'Créer un compte'}
          </p>
        </div>

        {linkError && (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3 mb-4">
            ⚠️ Ce lien de confirmation a expiré ou a déjà été utilisé. Si vous avez déjà confirmé votre adresse, connectez-vous simplement ; sinon, essayez de vous connecter et demandez un nouvel e-mail dans la fenêtre qui s&apos;ouvre.
          </p>
        )}
        {justConfirmed && (
          <p className="text-sm text-green-700 bg-green-50 border border-green-100 rounded-xl px-4 py-3 mb-4">
            ✅ Adresse e-mail confirmée. Vous pouvez maintenant vous connecter.
          </p>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              placeholder="votre@email.com"
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-400 transition-colors"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Mot de passe</label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              placeholder="••••••••"
              className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-orange-400 transition-colors"
            />
          </div>

          {error && (
            <p className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{error}</p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors"
          >
            {loading ? 'Chargement…' : mode === 'login' ? 'Se connecter' : 'Créer mon compte'}
          </button>
        </form>

        <p className="text-center text-sm text-gray-500 mt-6">
          {mode === 'login' ? "Pas encore de compte ?" : "Déjà un compte ?"}{' '}
          <button
            onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}
            className="text-orange-500 font-medium hover:underline"
          >
            {mode === 'login' ? 'Créer un compte' : 'Se connecter'}
          </button>
        </p>
      </div>
    </main>
  )
}
