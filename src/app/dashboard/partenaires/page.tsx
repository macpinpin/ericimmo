'use client'

import BrandHeader from '@/components/BrandHeader'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { DirectorySearch, useDirectory } from '@/lib/use-directory'
import { matchesContacts, type PersonRow, type Relations } from '@/lib/person-directory'
import { supabase } from '@/lib/supabase'

type Details = {
  kind: 'physique' | 'morale'
  name: string
  first_name: string | null
  last_name: string | null
  company: string | null
  email: string | null
  phone: string | null
}
type Partner = {
  personne_id: string
  identity_name: string
  details: Details
  shared: boolean
  agent_ids: string[]
}
const empty: Details = { kind: 'physique', name: '', first_name: '', last_name: '', company: '', email: '', phone: '' }
const control = 'mt-1 block w-full min-w-0 rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm focus:outline-orange-500'
const primary = 'rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50'
const secondary = 'rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium hover:border-orange-500'
const french = new Intl.Collator('fr', { sensitivity: 'base', numeric: true })

function matches(values: (string | null)[], query: string) {
  return matchesContacts(values.map(value => ({ identity_name: value ?? '', email: null })), query)
}

function agentText(row: Relations) {
  return [row.agent.identity_name, row.agency_name, row.parent_name, row.agent.email].filter(Boolean).join(' · ')
}

function PersonPicker({ select }: { select: (person: PersonRow) => void }) {
  const { rows, failed } = useDirectory<PersonRow>('non_partner_directory')
  const [query, setQuery] = useState('')
  if (!rows) return <p>{failed ? 'Annuaire indisponible.' : 'Chargement…'}</p>
  const results = rows.filter(row => matchesContacts([row], query))
    .sort((a,b) => french.compare(a.identity_name, b.identity_name))
  return (
    <div>
      <DirectorySearch value={query} onChange={setQuery} hint="Rechercher une personne existante" />
      <div className="max-h-56 divide-y divide-gray-100 overflow-y-auto">
        {results.map(row => (
          <button type="button" className="block w-full px-2 py-2 text-left hover:bg-orange-50" key={row.personne_id}
            onClick={() => select(row)}>
            <strong>{row.identity_name}</strong> · {row.email || 'Sans e-mail'}
          </button>
        ))}
        {!results.length && <p>Aucune personne disponible.</p>}
      </div>
    </div>
  )
}

function Editor({ partner, agents, close }: {
  partner: Partner | null
  agents: Relations[]
  close: (saved: boolean) => void
}) {
  const [attach, setAttach] = useState(false)
  const [person, setPerson] = useState<PersonRow | null>(null)
  const [details, setDetails] = useState(partner?.details ?? empty)
  const [selected, setSelected] = useState(partner?.agent_ids ?? [])
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changed = partner && JSON.stringify(details) !== JSON.stringify(partner.details)
  const visible = agents.filter(row => matches([agentText(row)], filter))

  function field(key: Exclude<keyof Details, 'kind'>, title: string, required = false) {
    return <label className="min-w-0">{title}{required && ' *'}
      <input className={control} type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'}
        required={required} maxLength={key === 'phone' ? 60 : key === 'email' ? 254 : 125}
        value={details[key] ?? ''} onChange={e => setDetails({ ...details, [key]: e.target.value })} />
    </label>
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || (attach && !person)) return
    if (partner?.shared && changed && !confirm('Ces coordonnées seront aussi modifiées dans les autres rôles de cette personne. Confirmer ?')) return
    setBusy(true)
    setError('')
    const { error: failure } = await supabase.rpc('save_partner', {
      p_mode: partner ? 'edit' : attach ? 'attach' : 'create',
      p_id: partner?.personne_id ?? person?.personne_id ?? null,
      p_values: attach || (partner && !changed) ? null : details,
      p_agents: selected,
      p_previous: partner,
    })
    setBusy(false)
    if (failure) {
      setError(failure.code === 'P0001' ? failure.message : 'Enregistrement impossible. Vérifiez vos droits et réessayez.')
      return
    }
    close(true)
  }

  return (
    <form onSubmit={save} className="rounded-2xl border border-gray-200 bg-white p-4 text-sm sm:p-6">
      <fieldset disabled={busy} className="min-w-0 space-y-5">
        <h2 className="text-lg font-semibold">{partner ? 'Modifier le partenaire' : 'Nouveau partenaire'}</h2>
        {!partner && <div className="flex flex-wrap gap-2">
          {[false, true].map(existing => <button key={String(existing)} type="button" aria-pressed={attach === existing}
            className={attach === existing ? primary : secondary}
            onClick={() => { setAttach(existing); setPerson(null); setError('') }}>
            {existing ? 'Personne existante' : 'Nouvelle personne'}
          </button>)}
        </div>}
        {attach ? person ? (
          <div className="rounded-xl bg-orange-50 p-3">
            <strong>{person.identity_name}</strong> · {person.email}
            <button type="button" className="ml-3 text-orange-800 underline" onClick={() => setPerson(null)}>Changer</button>
            <p className="mt-1">Après enregistrement, cette fiche sera accessible dans Partenaires et masquée dans Personnes et rôles.</p>
          </div>
        ) : <PersonPicker select={setPerson} /> : (
          <>
            {partner?.shared && <p className="rounded-xl bg-amber-50 p-3 text-amber-900">
              Les coordonnées sont partagées avec les autres rôles de cette personne.
              Vous pouvez changer uniquement les agents associés.
            </p>}
            <div className="grid gap-4 sm:grid-cols-2">
              {!partner && <label className="sm:col-span-2">Type de partenaire
                <select className={control} value={details.kind}
                  onChange={e => setDetails({ ...details, kind: e.target.value as Details['kind'], first_name: '', last_name: '' })}>
                  <option value="physique">Personne physique</option>
                  <option value="morale">Société</option>
                </select>
              </label>}
              {details.kind === 'physique' && (partner && !partner.details.last_name && !partner.details.first_name
                ? field('name', 'Nom complet', true)
                : <>{field('first_name', 'Prénom')}{field('last_name', 'Nom', !partner || !!partner.details.last_name)}</>)}
              {field('company', 'Société', details.kind === 'morale')}
              {field('email', 'E-mail')}
              {field('phone', 'Téléphone')}
            </div>
          </>
        )}
        <fieldset className="min-w-0 border-t border-gray-200 pt-4">
          <legend className="pr-3 font-semibold">Agents associés ({selected.length})</legend>
          <DirectorySearch value={filter} onChange={setFilter} hint="Rechercher un agent, une agence ou un réseau" />
          <div className="max-h-64 divide-y divide-gray-100 overflow-y-auto">
            {visible.map(row => <label key={row.agent_id} className="flex cursor-pointer items-start gap-3 p-2 hover:bg-gray-50">
              <input type="checkbox" className="mt-1 size-4 shrink-0 accent-orange-600" checked={selected.includes(row.agent_id)}
                onChange={e => setSelected(e.target.checked ? [...selected, row.agent_id] : selected.filter(id => id !== row.agent_id))} />
              <span>{agentText(row)}</span>
            </label>)}
            {!visible.length && <p>Aucun agent trouvé.</p>}
          </div>
        </fieldset>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={secondary} onClick={() => close(false)}>Annuler</button>
          <button disabled={busy || (attach && !person)} className={primary}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
        </div>
      </fieldset>
    </form>
  )
}

export default function PartnersPage() {
  const [revision, refresh] = useState(0)
  const partners = useDirectory<Partner>('partner_directory', revision)
  const directory = useDirectory<Relations>('grouped_relations')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Partner | null | undefined>(undefined)
  const [message, setMessage] = useState('')

  if (partners.failed || directory.failed) return <p role="alert" className="p-8">Annuaire indisponible.</p>
  if (!partners.rows || !directory.rows) return <p role="status" className="p-8">Chargement…</p>
  const agents = [...directory.rows].sort((a,b) => french.compare(agentText(a), agentText(b)))
  const byId = new Map(agents.map(row => [row.agent_id, row]))
  const results = partners.rows.map(partner => ({
    ...partner,
    links: partner.agent_ids.map(id => byId.get(id)).filter((row): row is Relations => !!row),
  })).filter(p => matches([p.identity_name, p.details.company, p.details.phone, p.details.email, ...p.links.map(agentText)], query))
    .sort((a,b) => french.compare(a.identity_name, b.identity_name))

  function close(saved: boolean) {
    if (saved) {
      setMessage(editing ? 'Modifications enregistrées.' : 'Partenaire créé.')
      setQuery('')
      refresh(n => n + 1)
    }
    setEditing(undefined)
  }

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900 [overflow-wrap:anywhere]">
      <BrandHeader>
        <Link href="/dashboard/superuser" className="rounded-lg border border-gray-500 px-3 py-2 text-center text-sm text-white hover:bg-gray-800">← Dashboard SuperUser</Link>
      </BrandHeader>
      <div className="mx-auto max-w-4xl px-3 py-8 sm:px-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">Partenaires</h1>
          {editing === undefined && <button className={primary} onClick={() => { setMessage(''); setEditing(null) }}>Ajouter un partenaire</button>}
        </div>
        {editing !== undefined ? <Editor partner={editing} agents={agents} close={close} /> : (
          <>
            {message && <p className="mb-4 text-sm text-green-800" role="status">{message}</p>}
            <DirectorySearch hint="Nom, société, e-mail, téléphone, agent ou agence" value={query} onChange={setQuery} />
            <p className="mb-3 text-sm text-gray-600">{results.length} {results.length === 1 ? 'partenaire' : 'partenaires'}</p>
            <div className="space-y-3">
              {results.map(({links, ...partner}) => (
                <article key={partner.personne_id} className="grid gap-3 rounded-2xl border border-gray-200 bg-white p-4 text-sm sm:grid-cols-[1fr_1fr_auto] sm:p-5">
                  <div>
                    <h2 className="text-base font-semibold">{partner.identity_name}</h2>
                    {partner.details.kind !== 'morale' && partner.details.company && <p>{partner.details.company}</p>}
                    <p className="text-gray-600">{partner.details.email}</p>
                    <p className="text-gray-600">{partner.details.phone}</p>
                  </div>
                  <div>
                    <h3 className="mb-1 font-medium">Agents associés ({links.length})</h3>
                    {!links.length && <p className="text-gray-600">Aucun agent associé</p>}
                    <ul>{links.map(row => <li key={row.agent_id}>{row.agent.identity_name}
                      {row.agency_name && <span className="text-gray-600"> · {row.agency_name}</span>}
                    </li>)}</ul>
                  </div>
                  <button className={secondary + ' self-start'} onClick={() => { setMessage(''); setEditing(partner); window.scrollTo(0,0) }}>Modifier</button>
                </article>
              ))}
              {!results.length && <p className="rounded-xl bg-white p-6 text-center text-gray-600">
                {query ? 'Aucun résultat pour cette recherche.' : 'Ajoutez un partenaire pour commencer.'}
              </p>}
            </div>
          </>
        )}
      </div>
    </main>
  )
}
