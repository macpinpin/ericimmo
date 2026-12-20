import type { TransactionRole } from './transactions'

export type Part = { agent_id: string; role: TransactionRole; percentage: string }

// Preserve the edited string while typing. The other share is computed in
// hundredths of a percent, so 33.33 always has a complement of exactly 66.67.
export function balanceParts<T extends Part>(input: T[], edited?: number): T[] {
  const sellers = new Set(input.filter(p => p.role === 'seller_agent' && p.agent_id).map(p => p.agent_id))
  const rows = input.filter(p => p.role !== 'buyer_agent' || !sellers.has(p.agent_id))
  if (rows.length === 1 && rows[0].role === 'seller_agent') {
    return [{ ...rows[0], percentage: '100' }]
  }
  if (rows.length !== 2 || !rows[0].agent_id || !rows[1].agent_id || rows[0].agent_id === rows[1].agent_id) return rows

  const changed = edited === undefined ? -1 : rows.indexOf(input[edited])
  const seller = rows.findIndex(p => p.role === 'seller_agent')
  let anchor = changed >= 0 ? changed : Math.max(0, seller)
  if (changed < 0 && rows.some(p => p.percentage === '')) {
    const filled = rows.findIndex(p => p.percentage !== '')
    if (filled < 0 || Number(rows[filled].percentage) === 100) {
      return rows.map(p => ({ ...p, percentage: '50' }))
    }
    anchor = filled
  }
  const points = Math.round(Number(rows[anchor].percentage) * 100)
  if (!Number.isFinite(points) || points < 0 || points > 10000) return rows
  return rows.map((p, i) => i === anchor ? p : { ...p, percentage: String((10000 - points) / 100) })
}

// Round cumulative shares to cents. A full allocation always adds up to the total.
export function commissionAmounts(total: number, percentages: number[]): number[] {
  const cents = BigInt(Math.round(total * 100))
  let units = BigInt(0)
  let previous = BigInt(0)
  return percentages.map(p => {
    units += BigInt(Math.round(p * 100))
    const cumulative = (cents * units + BigInt(5000)) / BigInt(10000)
    const amount = Number(cumulative - previous) / 100
    previous = cumulative
    return amount
  })
}


export function isPair(parts: {agent_id: string}[]) {
  return parts.length === 2 && !!parts[0].agent_id && !!parts[1].agent_id && parts[0].agent_id !== parts[1].agent_id
}

// Round the first percentage once. Derive both complements by subtraction.
export function splitAmount(total: number, index: number, value: number) {
  const cents = Math.round(total * 100)
  const entered = Math.round(value * 100)
  if (total <= 0 || value < 0 || value > total || !Number.isSafeInteger(cents) ||
      cents / 100 !== total || entered / 100 !== value) return null
  const first = index === 0 ? entered : cents - entered
  const points = Number((BigInt(first) * BigInt(20000) + BigInt(cents)) / (BigInt(2) * BigInt(cents)))
  return {
    amounts: [first / 100, (cents - first) / 100],
    percentages: [points / 100, (10000 - points) / 100],
  }
}

// Four decimal places for the rate, integer cents for money.
// Only derive the opposite field. Rounding a displayed rate must not alter euros.
export type CommissionInput = { unit: 'rate' | 'euros'; raw: string }

export function saleCommission(price: number, entry: CommissionInput) {
  const rateMode = entry.unit === 'rate'
  const result = { rate: rateMode ? entry.raw : '', amount: rateMode ? '' : entry.raw }
  const cents = Math.round(price * 100)
  const scale = rateMode ? 10000 : 100
  const value = Number(entry.raw)
  const units = Math.round(value * scale)
  if (entry.raw === '' || cents <= 0 || !Number.isSafeInteger(cents) || cents / 100 !== price ||
      units < 0 || !Number.isSafeInteger(units) || units / scale !== value) return result
  const factor = BigInt(1000000)
  if (rateMode) {
    const amount = (BigInt(cents) * BigInt(units) + factor / BigInt(2)) / factor
    result.amount = (Number(amount) / 100).toFixed(2)
  } else {
    const rate = (BigInt(units) * factor + BigInt(cents) / BigInt(2)) / BigInt(cents)
    result.rate = String(Number(rate) / 10000)
  }
  return result
}
