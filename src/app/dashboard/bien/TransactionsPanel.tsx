'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { balanceParts, commissionAmounts, isPair, splitAmount, saleCommission, type CommissionInput, type Part } from '@/lib/commissions'
import TransactionComboBox from './TransactionComboBox'
import { supabase } from '@/lib/supabase'
import { fmtDate } from '@/lib/cmi'
import {
  loadSaleBuyers, loadSales, ROLE_LABELS, saveSale,
  type Sale, type SaleBuyer, type SaleStatus, type TransactionAgentOption, type TransactionRole,
} from '@/lib/transactions'

type Props = {
  mandateId: string
  propertyId: string | null
  agentId: string
  consultantId: string | null
  angariadorId: string | null
  agents: TransactionAgentOption[]
  price: number | null
  commissionType: 'percentage' | 'fixed'
  commissionPercentage: number | null
  commissionFixedAmount: number | null
}

type Records = { vat: number | null; sales: Sale[]; buyers: SaleBuyer[] }
const statusLabels = { draft: 'Brouillon', completed: 'Vente finalisée', cancelled: 'Transaction annulée' }
const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
const percent = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })
const card = 'rounded-2xl border border-gray-100 bg-white p-4 sm:p-6'
const input = 'mt-1 block w-full min-w-0 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-orange-400'
const label = 'block min-w-0 text-xs font-medium text-gray-600'
const primary = 'rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50'
const secondary = 'rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50'

function initialParts(sale: Sale | null, props: Props): Part[] {
  if (sale) return sale.transactions_agents.map(p => ({
    agent_id: p.agent_id, role: p.role, percentage: String(p.commission_percentage),
  }))
  const rows: Part[] = [{ agent_id: props.agentId, role: 'seller_agent', percentage: '' }]
  if (props.consultantId) rows.push({ agent_id: props.consultantId, role: 'consultant', percentage: '' })
  if (props.angariadorId) rows.push({ agent_id: props.angariadorId, role: 'angariador', percentage: '' })
  return rows
}

function savedCommission(sale: Sale): CommissionInput {
  return sale.commission_rate == null
    ? { unit: 'euros', raw: String(sale.commission_total) }
    : { unit: 'rate', raw: String(sale.commission_rate) }
}

function vatSummary(amount: number, rate: number) {
  const tax = Math.round(Math.round(amount * 100) * Math.round(rate * 100) / 10000) / 100
  return `TVA (${percent.format(rate)} %) · ${euros.format(tax)} · TTC ${euros.format(amount + tax)}`
}

function SaleEditor({ defaultVat, sale, buyers, completed, dossier, close }: {
  defaultVat: number | null; sale: Sale | null; buyers: SaleBuyer[]; completed: boolean; dossier: Props
  close: (notice: string) => void
}) {
  const { agents, propertyId, mandateId } = dossier
  const agentOptions = agents.map(a => ({
    id: a.id, searchKey: a.searchKey,
    label: [a.name, a.owner_id ? 'Collègue' : 'Agent', a.agency, a.contact_email || a.email || a.phone].filter(Boolean).join(' · '),
  }))
  const [vat, setVat] = useState(String((sale ? sale.vat_rate : defaultVat) ?? ''))
  const [buyer, setBuyer] = useState(sale?.buyer_id ?? '')
  const [price, setPrice] = useState(String((sale ? sale.sale_price : dossier.price) ?? ''))
  const [date, setDate] = useState(sale?.sale_date ?? '')
  const [commission, setCommission] = useState<CommissionInput>(() =>
    sale ? savedCommission(sale)
      : dossier.commissionType === 'percentage'
        ? { unit: 'rate', raw: String(dossier.commissionPercentage ?? '') }
        : { unit: 'euros', raw: String(dossier.commissionFixedAmount ?? '') })
  const [parts, setParts] = useState(() => balanceParts(initialParts(sale, dossier)))
  const [money, setMoney] = useState<{ index: number; raw: string } | null>(() => {
    if (!sale || !isPair(sale.transactions_agents) || !sale.commission_total) return null
    const first = sale.transactions_agents[0].commission_amount
    const derived = commissionAmounts(sale.commission_total, parts.map(p => Number(p.percentage)))
    return first === derived[0] ? null : { index: 0, raw: String(first) }
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { amount, rate } = saleCommission(Number(price), commission)
  function changeCommission(unit: CommissionInput['unit'], raw: string) {
    setMoney(null)
    setCommission({ unit, raw })
  }
  const percentages = parts.map(p => Number(p.percentage))
  const basisPoints = percentages.reduce((sum, n) => sum + Math.round(n * 100), 0)
  // Preview only finite values representable in cents, including while typing.
  const validAmounts = [Number(price), Number(amount), ...percentages].every(n =>
    n >= 0 && Number.isSafeInteger(Math.round(n * 100)) && n === Math.round(n * 100) / 100)
  const pair = isPair(parts)
  const exact = money && pair ? splitAmount(Number(amount), money.index, Number(money.raw)) : null
  const shares = validAmounts ? exact?.amounts ?? commissionAmounts(Number(amount), percentages) : []

  function changeMoney(index: number, raw: string) {
    setMoney({index, raw})
    const split = splitAmount(Number(amount), index, Number(raw))
    if (split) setParts(parts.map((p,i) => ({...p, percentage: String(split.percentages[i])})))
  }
  function updateParts(next: Part[]) {
    setMoney(null)
    setParts(next)
  }

  function changeBuyer(next: string) {
    const nextAgent = buyers.find(b => b.id === next)?.agent_id
    setBuyer(next)
    const previous = parts.findIndex(p => p.role === 'buyer_agent')
    if (!nextAgent) {
      if (previous !== -1) removePart(previous)
    } else if (previous === -1) {
      updateParts(balanceParts<Part>([...parts, { agent_id: nextAgent, role: 'buyer_agent', percentage: '' }]))
    } else changePart(previous, { agent_id: nextAgent })
  }

  function removePart(index: number) {
    updateParts(balanceParts(parts.filter((_, i) => i !== index)))
  }

  function changePart(index: number, patch: Partial<Part>) {
    const updated = parts.map((part, i) => i === index ? { ...part, ...patch } : part)
    if (patch.agent_id && pair && isPair(updated)) {
      setParts(updated)
      return
    }
    updateParts(balanceParts(updated, patch.percentage === undefined ? undefined : index))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    const status: SaleStatus = submitter?.getAttribute('value') === 'completed' ? 'completed' : 'draft'
    if (commission.unit === 'rate' && rate && !amount)
      return setError('Indiquez un prix de vente positif et un taux valide pour calculer la commission.')
    if (money && !exact) return setError('Vérifiez les montants des deux agents.')
    if (!validAmounts) return setError('Vérifiez les montants et les pourcentages. Deux décimales maximum sont admises.')
    if (parts.some(p => !p.agent_id)) return setError('Choisissez un agent pour chaque ligne ou retirez les lignes vides.')
    if (new Set(parts.map(p => p.agent_id + '/' + p.role)).size !== parts.length)
      return setError('Un même agent ne peut pas avoir deux fois le même rôle.')
    if (basisPoints > 10000) return setError('La somme des parts dépasse 100 %.')
    if (status === 'completed') {
      if (!propertyId || completed) return setError('La finalisation est indisponible pour ce mandat.')
      if (!buyer || !date || Number(price) <= 0 || !parts.length)
        return setError('Indiquez un acheteur, un prix positif, une date et au moins un intervenant.')
      if (Number(amount) > 0 && basisPoints !== 10000)
        return setError('Répartissez la totalité de la commission avant de finaliser.')
      if (!confirm(`Finaliser la vente pour ${euros.format(Number(price))} avec une commission de ${euros.format(Number(amount))} ? La transaction sera en lecture seule. Le statut de l’annonce restera inchangé.`)) return
    }
    await persist(status)
  }

  async function persist(status: SaleStatus) {
    if (busy) return
    if (status === 'cancelled' && !confirm('Annuler définitivement cette transaction ? Les modifications non enregistrées seront perdues.')) return
    setError('')
    setBusy(true)
    try {
      // Cancelling keeps the last saved terms, not any unfinished edits.
      const saved = status === 'cancelled' ? sale : null
      await saveSale({
        id: sale?.id ?? null,
        mandate_id: mandateId,
        updated_at: sale?.updated_at ?? null,
        buyer_id: saved ? saved.buyer_id : buyer || null,
        sale_price: saved ? saved.sale_price : price ? Number(price) : null,
        sale_date: saved ? saved.sale_date : date || null,
        ...(!saved && exact && { first_share_amount: exact.amounts[0] }),
        vat_rate: saved ? saved.vat_rate : vat === '' ? null : Number(vat),
        commission_rate: saved ? saved.commission_rate : commission.unit === 'rate' && rate !== '' ? Number(rate) : null,
        commission_total: saved ? saved.commission_total : Number(amount),
        status,
      }, (saved ? initialParts(saved, dossier) : parts).map(p => ({
        agent_id: p.agent_id, role: p.role, commission_percentage: Number(p.percentage),
      })))
      close(status === 'draft' ? 'Brouillon enregistré.' : statusLabels[status] + '.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Enregistrement impossible. Réessayez.')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-gray-900">{sale ? 'Modifier le brouillon' : 'Nouvelle transaction'}</h2>
            <button type="button" className="text-sm text-gray-600 hover:underline" onClick={() => close('')}>Retour à la liste</button>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <TransactionComboBox kind="buyer" items={buyers} value={buyer} onChange={changeBuyer} />
            <label className={label}>Prix de vente (€)
              <input className={input} type="number" step="0.01" min="0.01" max="999999999999.99" value={price} onChange={e => { if (commission.unit === 'rate') setMoney(null); setPrice(e.target.value) }} />
            </label>
            <label className={label}>Date de vente
              <input className={input} type="date" value={date} onChange={e => setDate(e.target.value)} />
            </label>
            <label className={label}>Commission totale (% du prix de vente)
              <input className={input} type="number" step="0.0001" min="0"
                disabled={!(Number(price) > 0)} placeholder={Number(price) > 0 ? '0' : 'Indiquez le prix de vente'}
                value={rate} onChange={e => changeCommission('rate', e.target.value)} />
            </label>
            <label className={label}>Commission HT (€)
              <input className={input} type="number" step="0.01" min="0" max="999999999999.99" placeholder="0" value={amount} onChange={e => changeCommission('euros', e.target.value)} />
            </label>
            <label className={label}>Taux de TVA (%)
              <input className={input} type="number" step="0.01" min="0" max="100" value={vat} onChange={e => setVat(e.target.value)} />
            </label>
          </div>
          {vat !== '' && <p className="mt-2 text-sm text-gray-700">{vatSummary(Number(amount), Number(vat))}</p>}
          <p className="mt-2 text-xs text-gray-600">
            {commission.unit === 'rate'
              ? 'Si le prix de vente change, le taux reste fixe.'
              : 'Si le prix de vente change, le montant de la commission reste fixe.'}
          </p>
        </section>

        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-gray-900">Intervenants et commissions</h3>
            <button type="button" className={secondary} onClick={() => updateParts([...parts, { agent_id: '', role: 'other', percentage: '' }])}>+ Ajouter un intervenant</button>
          </div>
          {parts.length === 1 && parts[0].role === 'seller_agent' && (
            <p className="mt-2 text-sm text-gray-600">L’agent vendeur reçoit la totalité de la commission.</p>
          )}
          {pair && <p className="mt-2 text-sm text-gray-600">Modifiez une part en % ou en euros. L’autre agent reçoit le solde de la commission.</p>}
          {parts.map((p, index) => {
            const agent = agents.find(a => a.id === p.agent_id)
            const snapshot = sale?.transactions_agents.find(a => a.agent_id === p.agent_id)
            return (
              <div key={index} className="mt-4 grid grid-cols-2 gap-3 border-t border-gray-100 pt-4 sm:grid-cols-12">
                <TransactionComboBox kind="agent" items={agentOptions} value={p.agent_id}
                  fallback={snapshot?.agent_name || 'Agent indisponible'}
                  onChange={agent_id => changePart(index, { agent_id })} />
                <label className={label + ' col-span-2 sm:col-span-3'}>Rôle
                  <select className={input} value={p.role} onChange={e => changePart(index, { role: e.target.value as TransactionRole })}>
                    {Object.entries(ROLE_LABELS).map(([role, name]) => <option key={role} value={role}>{name}</option>)}
                  </select>
                </label>
                <label className={label + ' sm:col-span-2'}>Part (%)
                  <input className={input} type="number" min="0" max="100" step="0.01" placeholder="0"
                    readOnly={parts.length === 1 && p.role === 'seller_agent'}
                    value={p.percentage} onChange={e => changePart(index, { percentage: e.target.value })} />
                </label>
                <div className="min-w-0 sm:col-span-3">
                  {pair ? (
                    <label className={label}>Montant (€)
                      <input className={input + ' tabular-nums'} type="number" step="0.01" min="0"
                        max={amount || 0} disabled={!validAmounts || Number(amount) <= 0}
                        value={money?.index === index ? money.raw : validAmounts ? shares[index].toFixed(2) : ''}
                        onChange={e => changeMoney(index, e.target.value)}
                        onBlur={() => { if (money?.index === index && exact) setMoney({index, raw: exact.amounts[index].toFixed(2)}) }} />
                    </label>
                  ) : <>
                  <p className={label}>Montant</p>
                  <p className="mt-3 break-words text-sm font-semibold tabular-nums text-gray-900">{validAmounts ? euros.format(shares[index]) : '—'}</p>
                  </>}
                </div>
                <div className="col-span-full flex items-center justify-between gap-2 text-xs">
                  <span className="break-words text-gray-500">{(agent ? agent.agency : snapshot?.agency_name) || 'Agence non renseignée'}</span>
                  <button type="button" className="text-red-600 hover:underline" aria-label={`Retirer l’intervenant ${index + 1}`}
                    onClick={() => removePart(index)}>Retirer</button>
                </div>
              </div>
            )
          })}
          <p aria-live="polite" className={`mt-4 rounded-xl px-4 py-3 text-sm font-medium ${basisPoints > 10000 ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-700'}`}>
            {money && !exact ? 'Indiquez un montant compris entre 0 et la commission totale, avec deux décimales maximum.' : validAmounts
              ? `${percent.format(basisPoints / 100)} % répartis · ${euros.format(shares.reduce((sum, share) => sum + share, 0))} sur ${euros.format(Number(amount))}`
              : 'Vérifiez les montants et les pourcentages.'}
          </p>
        </section>

        {!propertyId && <p className="text-sm text-gray-600">Associez un bien au mandat dans l’onglet Annonce pour finaliser la vente.</p>}
        {completed && <p className="text-sm text-gray-600">Une vente a déjà été finalisée pour ce mandat.</p>}
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {sale && <button type="button" className="mr-auto text-sm text-red-600 hover:underline" onClick={() => persist('cancelled')}>Annuler la transaction</button>}
          <button type="submit" className={secondary} value="draft">{busy ? 'Enregistrement…' : 'Enregistrer le brouillon'}</button>
          <button type="submit" className={primary} value="completed" disabled={!propertyId || completed}>Finaliser la vente</button>
        </div>
      </fieldset>
    </form>
  )
}

export default function TransactionsPanel(props: Props) {
  const { mandateId, propertyId, agentId, agents } = props
  const [records, setRecords] = useState<Records | null>(null)
  const [edit, setEdit] = useState<Sale | null | undefined>(undefined)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let current = true
    Promise.all([loadSales(mandateId), loadSaleBuyers(mandateId, agentId, agents),
      supabase.from('identites_privees').select('vat_rate').maybeSingle().throwOnError()])
      .then(([sales, buyers, profile]) => {
        if (current) { setRecords({ sales, buyers, vat: profile.data?.vat_rate ?? null }); setError('') }
      })
      .catch(() => { if (current) setError('Impossible de charger les transactions de ce mandat.') })
    return () => { current = false }
  }, [mandateId, propertyId, agentId, agents, revision])

  function close(message: string) {
    setEdit(undefined)
    setNotice(message)
    if (message) {
      setRecords(null)
      setRevision(n => n + 1)
    }
  }

  const completed = !!records?.sales.some(s => s.status === 'completed')
  if (edit !== undefined && records) {
    return <SaleEditor defaultVat={records.vat} sale={edit} buyers={records.buyers} completed={completed} dossier={props} close={close} />
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold text-gray-900">Transactions du mandat</h2>
        {records && !completed && !error && (
          <button type="button" className={primary} onClick={() => setEdit(null)}>Nouvelle transaction</button>
        )}
      </div>
      {notice && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
      {error ? (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
          {error} <button type="button" className="underline" onClick={() => { setError(''); setRevision(n => n + 1) }}>Réessayer</button>
        </p>
      ) : !records ? (
        <p role="status" className="text-sm text-gray-500">Chargement des transactions…</p>
      ) : !records.sales.length ? (
        <p className={card + ' text-sm text-gray-600'}>Aucune transaction enregistrée pour ce mandat.</p>
      ) : records.sales.map(sale => {
        const name = records.buyers.find(b => b.id === sale.buyer_id)?.label
        return (
          <article key={sale.id} className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="break-words font-semibold text-gray-900">{name || (sale.buyer_id ? 'Acheteur lié · réf. ' + sale.buyer_id.slice(0, 8) : 'Acheteur à renseigner')}</h3>
              <span className={`rounded-lg px-2 py-1 text-xs font-medium ${sale.status === 'completed' ? 'bg-green-50 text-green-800' : 'bg-gray-100 text-gray-600'}`}>
                {statusLabels[sale.status]}
              </span>
            </div>
            <dl className="my-4 grid gap-2 text-sm sm:grid-cols-3">
              <div><dt className={label}>Prix de vente</dt><dd className="text-gray-900">{sale.sale_price == null ? '—' : euros.format(sale.sale_price)}</dd></div>
              <div><dt className={label}>Date de vente</dt><dd className="text-gray-900">{sale.sale_date ? fmtDate(sale.sale_date) : '—'}</dd></div>
              <div><dt className={label}>Commission totale</dt><dd className="text-gray-900">
                {euros.format(sale.commission_total)}
                {sale.vat_rate != null && <span className="block text-xs">HT · {vatSummary(sale.commission_total, sale.vat_rate)}</span>}
                {sale.sale_price != null && sale.sale_price > 0 && (
                  <span className="block text-xs text-gray-600">{Number(saleCommission(sale.sale_price, savedCommission(sale)).rate).toLocaleString('fr-FR', { maximumFractionDigits: 4 })} % du prix{sale.status === 'draft' && (sale.commission_rate == null ? ' · montant fixe' : ' · taux fixe')}</span>
                )}
              </dd></div>
            </dl>
            <ul className="text-sm text-gray-700">
              {sale.transactions_agents.map(p => (
                <li key={p.agent_id + p.role} className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 py-2">
                  <div className="min-w-0 break-words">
                    <p className="font-medium">{p.agent_name}</p>
                    <p className="text-xs text-gray-500">{ROLE_LABELS[p.role]} · {p.agency_name || 'Agence non renseignée'}</p>
                  </div>
                  <span className="tabular-nums">{percent.format(p.commission_percentage)} % · {euros.format(p.commission_amount)}</span>
                </li>
              ))}
            </ul>
            {sale.status === 'completed' && (
              <p className="mt-3 text-xs text-gray-500">Le statut du bien se gère séparément dans l’onglet Annonce.</p>
            )}
            {sale.status === 'draft' && (
              <button type="button" className={secondary + ' mt-3'} onClick={() => setEdit(sale)}>Modifier le brouillon</button>
            )}
          </article>
        )
      })}
    </div>
  )
}
