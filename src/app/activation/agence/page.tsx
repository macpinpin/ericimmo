import { notFound } from 'next/navigation'
import Network from '../../dashboard/Network'

export default function AgencyStep() {
  if (process.env.NEXT_PUBLIC_APP_ENV !== 'dev') notFound()
  return <main className="bg-white mx-auto max-w-xl px-5 py-12 text-gray-900">
    <h1 className="mb-3 text-2xl font-bold">Choisissez votre agence</h1>
    <p className="mb-5">Vous pouvez rejoindre l’agence proposée, en choisir une autre ou créer la vôtre. Vous pourrez modifier ce choix dans votre profil.</p>
    <Network profile onboarding />
  </main>
}
