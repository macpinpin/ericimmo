import Network from '../../dashboard/Network'

export default function AgencyStep() {
  return <main className="mx-auto max-w-xl px-5 py-12 text-gray-900">
    <h1 className="mb-3 text-2xl font-bold">Choisissez votre agence</h1>
    <p className="mb-5">Sélectionnez une agence existante ou créez la vôtre. Vous pouvez aussi continuer sans agence et modifier ce choix dans votre profil.</p>
    <Network profile onboarding />
  </main>
}
