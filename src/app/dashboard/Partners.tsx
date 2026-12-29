'use client'

import { PersonPreview } from './ContactPreview'
import ListHeading from './ListHeading'
import { useEffect, useState, type FormEvent } from 'react'
import { usePersonnes } from '@/components/PersonneSelect'
import { supabase } from '@/lib/supabase'
import { matchesContacts } from '@/lib/person-directory'
import type { Property } from '@/lib/types'

type Partner = {
  id: string
  name: string
  first_name: string | null
  last_name: string | null
  company: string | null
  email: string | null
  phone: string | null
  property_ids: string[]
}
type Props = { properties: Property[]; onOpen: (property: Property) => void; revision: number }
const field = 'block w-full min-w-0 mt-1 rounded-xl border border-gray-200 px-3 py-2.5 bg-white text-gray-900 focus:outline-orange-500'
const primary = 'rounded-xl bg-orange-700 px-4 py-2.5 font-semibold text-white hover:bg-orange-800 disabled:bg-gray-200 disabled:text-gray-700'
const secondary = 'rounded-xl border border-gray-200 bg-white text-gray-900 px-3 py-2 font-medium hover:border-orange-400'
const card = 'min-w-0 rounded-2xl border border-gray-200 bg-white text-gray-900 p-4 sm:p-5 [overflow-wrap:anywhere]'
const propertyName = (p: Property) => [p.ref, p.title || 'Bien sans titre', p.location].filter(Boolean).join(' · ')
const matches = (text: string, search: string) => matchesContacts([{ identity_name: text, email: null }], search)
const failureText = (error: {code: string; message: string}) => error.code === 'P0001'
  ? error.message : 'Enregistrement impossible. Vérifiez vos données et réessayez.'

function Picker({onChange}: {onChange: (id: string) => void}) {
  const { rows, error } = usePersonnes()
  const [query, setQuery] = useState('')
  const results = rows.filter(p => matches([p.name,p.email,p.company].join(' '),query))
  return <div>
    <label>Rechercher dans mes fiches
      <input type="search" className={field} value={query} onChange={e => {setQuery(e.target.value); onChange('')}}
        placeholder="Agent, vendeur ou contact" />
    </label>
    {error ? <p role="alert">Fiches indisponibles.</p> :
      <div className="mt-2 max-h-52 divide-y overflow-y-auto">
        {!results.length && <p>Aucune fiche à afficher.</p>}
        {results.map(p => <label key={p.id} className="flex items-center gap-3 p-2 hover:bg-orange-50">
          <input type="radio" name="person" key={query} onChange={() => onChange(p.id)} />
          <span>{p.name} <span className="text-gray-700">{p.email}</span></span>
        </label>)}
      </div>}
  </div>
}

function Editor({ partner, properties, close }: {
  partner: Partner | null
  properties: Property[]
  close: (notice?: string) => void
}) {
  const [attach, setAttach] = useState(false)
  const [person, setPerson] = useState('')
  const [ids, setIds] = useState(partner?.property_ids ?? [])
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fields = [
    ['first_name','Prénom','text'], ['last_name','Nom','text'], ['email','E-mail','email'],
    ['phone','Téléphone','tel'], ['company','Société','text']
  ] as const
  const visible = properties.filter(p => matches(propertyName(p),search))

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const values = new FormData(e.currentTarget)
    const details = Object.fromEntries(fields.map(([key]) => [key, String(values.get(key) ?? '').trim()]))
    const changed = fields.some(([key]) => details[key] !== (partner?.[key] ?? ''))
    setBusy(true)
    const { data, error } = await supabase.rpc('my_partners', {
      action: partner ? 'edit' : attach ? 'attach' : 'add',
      person: partner?.id || person || null,
      details: attach || !changed ? null : { ...details, name: partner?.name },
      properties: ids,
    })
    setBusy(false)
    if (error) return setError(failureText(error))
    close(data.existing ? 'Partenaire déjà présent. Les liens existants ont été conservés.' :
      partner ? 'Partenaire mis à jour.' : 'Partenaire ajouté.')
  }

  return <form className={card} onSubmit={save}>
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      <h2 className="text-lg font-semibold">{partner ? 'Modifier le partenaire · ' + partner.name : 'Ajouter un partenaire'}</h2>
      {!partner && <div className="flex flex-wrap gap-2">
        {[false,true].map(value => <button key={String(value)} type="button" aria-pressed={attach === value}
          className={attach === value ? primary : secondary}
          onClick={() => {setAttach(value); setError(''); setPerson('')}}>
          {value ? 'Personne existante' : 'Saisie manuelle'}
        </button>)}
      </div>}
      {attach ? <Picker onChange={setPerson} /> : <>
        <p className="text-gray-600">{partner
          ? 'Les modifications des fiches partagées restent propres à votre liste.'
          : 'Si le prénom, le nom et l’e-mail correspondent à une fiche existante, elle sera liée à votre liste.'}</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {fields.map(([key,title,type]) => {
            const required = (key === 'first_name' || key === 'last_name' || key === 'email') && (!partner || !!partner[key])
            return <label key={key}>{title}{required && ' *'}
              <input name={key} type={type} required={required} className={field} defaultValue={partner?.[key] ?? ''}
                maxLength={type === 'tel' ? 60 : type === 'email' ? 254 : 125} />
            </label>
          })}
        </div>
      </>}
      <div className="border-t pt-4">
        <h3 className="font-semibold">Mes biens liés ({ids.length})</h3>
        {properties.length > 0 && <input type="search" aria-label="Rechercher un bien" placeholder="Titre, référence ou lieu"
          className={field} value={search} onChange={e => setSearch(e.target.value)} />}
        <div className="mt-2 max-h-60 divide-y overflow-y-auto">
          {visible.map(p => <label key={p.id} className="flex items-center gap-3 p-2.5 hover:bg-orange-50">
            <input type="checkbox" className="h-4 w-4 shrink-0 accent-orange-600" checked={ids.includes(p.id)}
              onChange={e => setIds(e.target.checked ? [...ids,p.id] : ids.filter(id => id !== p.id))} />
            {propertyName(p)}
          </label>)}
          {!visible.length && <p className="text-gray-700">Aucun bien disponible pour cette sélection.</p>}
        </div>
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={secondary} onClick={() => close()}>Annuler</button>
        <button className={primary} disabled={busy || (attach && !person)}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
    </fieldset>
  </form>
}

export default function Partners({properties, onOpen, revision}: Props) {
  const [rows,setRows] = useState<Partner[] | null>(null)
  const [editing,setEditing] = useState<Partner | null>()
  const [query,setQuery] = useState('')
  const [notice,setNotice] = useState('')
  const [failed,setFailed] = useState(false)
  const [refresh,setRefresh] = useState(0)
  const [busy,setBusy] = useState(false)
  const [removing,setRemoving] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    supabase.rpc('my_partners',{action:'list'}).then(({data,error}) => {
      if (!active) return
      setFailed(!!error)
      setRows(error ? null : data)
    })
    return () => {active = false}
  },[refresh,revision])

  function close(message?: string) {
    setEditing(undefined)
    if (!message) return
    setNotice(message)
    setQuery('')
    setRows(null)
    setRefresh(n => n+1)
  }

  async function remove(row: Partner) {
    if (busy || removing !== row.id) return
    setBusy(true)
    const {error} = await supabase.rpc('my_partners',{action:'delete',person:row.id})
    setBusy(false)
    setRemoving(null)
    if (error) return setNotice(failureText(error))
    close('Partenaire retiré de votre liste.')
  }

  if (editing !== undefined) return <div className="text-sm"><Editor partner={editing} properties={properties} close={close} /></div>
  if (failed) return <button className={secondary} onClick={() => setRefresh(n => n+1)}>Liste indisponible · Réessayer</button>
  if (!rows) return <p>Chargement des partenaires…</p>
  const byId = new Map(properties.map(p => [p.id,p]))
  const items = rows.map(row => ({
    row, linked: row.property_ids.map(id => byId.get(id)).filter((p): p is Property => !!p)
  })).filter(({row,linked}) => matches([row.name,row.company,row.email,row.phone,...linked.map(propertyName)].join(' '),query))
  return <section className="space-y-4 text-sm">
    <ListHeading title="Mes partenaires" item="un partenaire" disabled={busy}
      onAdd={() => {setRemoving(null);setNotice('');setEditing(null)}} />
    {notice && <p role="status" className="rounded-xl bg-white p-3">{notice}</p>}
    {!!rows.length && <input type="search" aria-label="Rechercher dans mes partenaires" className={field}
      placeholder="Nom, société, e-mail, téléphone ou bien lié…" value={query} onChange={e => {setRemoving(null);setQuery(e.target.value)}} />}
    {!items.length && <p className={card}>{rows.length ? 'Aucun résultat pour cette recherche.' : 'Vous n’avez pas encore de partenaire.'}</p>}
    {items.map(({row,linked}) => <article key={row.id} className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="relative min-w-0 basis-full sm:flex-1">
          <PersonPreview name={row.name} agency={row.company} phone={row.phone} email={row.email}>
            <section className="mt-4">
              <h3 className="font-semibold">{linked.length ? 'Mes biens liés' : 'Aucun bien lié'}</h3>
              <ul className="divide-y divide-gray-100">
                {linked.map(p => <li key={p.id}>
                  <button type="button" aria-haspopup="dialog" onClick={() => onOpen(p)}
                    className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-2 text-left font-medium text-orange-800 hover:bg-orange-50 focus-visible:outline-2 focus-visible:outline-orange-700">
                    <span>{propertyName(p)}</span>
                    <span aria-hidden="true">→</span>
                  </button>
                </li>)}
              </ul>
            </section>
          </PersonPreview>
          <h3 className="text-base font-semibold">{row.name}</h3>
          {row.company && <p className="text-gray-600">{row.company}</p>}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-gray-600">
            {row.email && <a className="relative hover:underline" href={'mailto:'+row.email}>{row.email}</a>}
            {row.phone && <a className="relative hover:underline" href={'tel:'+row.phone}>{row.phone}</a>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button disabled={busy} className={secondary} onClick={() => {setRemoving(null);setEditing(row);setNotice('')}}>Modifier / Lier des biens</button>
          <button disabled={busy} className="rounded-xl px-3 py-2 text-red-700 hover:bg-red-50" onClick={() => setRemoving(row.id)}>Supprimer</button>
        </div>
      </div>
      {removing === row.id && <div className="mt-3 rounded-xl bg-red-50 p-3 text-red-900">
        <p>Retirer {row.name} de votre liste et délier vos biens ? Ses autres rôles et ses liens avec les autres agents seront conservés.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button disabled={busy} className={secondary} onClick={() => setRemoving(null)}>Annuler</button>
          <button disabled={busy} className="rounded-xl bg-red-700 px-3 py-2 text-white" onClick={() => remove(row)}>Confirmer le retrait</button>
        </div>
      </div>}
      <div className="mt-4 border-t pt-3">
        <h4 className="font-medium text-gray-600">{linked.length ? 'Mes biens liés ('+linked.length+')' : 'Aucun bien lié'}</h4>
        {linked.map(p => <button key={p.id} className="block w-full py-2 text-left text-orange-700 hover:underline"
          onClick={() => onOpen(p)}>🏠 {propertyName(p)}</button>)}
      </div>
    </article>)}
  </section>
}
