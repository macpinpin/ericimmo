'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { filterBuyers } from '@/lib/buyer-search'
import type { SaleBuyer } from '@/lib/transactions'

type Props = { buyers: SaleBuyer[]; value: string; onChange: (id: string) => void }

export default function BuyerComboBox({ buyers, value, onChange }: Props) {
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [query, setQuery] = useState<string | null>(null)
  const [index, setIndex] = useState(0)
  const open = query !== null
  const selected = buyers.find(b => b.id === value)?.label ??
    (value ? 'Acheteur déjà rattaché · réf. ' + value.slice(0, 8) : '')
  const results = filterBuyers(buyers, query ?? '')
  const options = query?.trim() ? results : [{ id: '', label: 'À renseigner' }, ...results]
  const active = options[index]

  useEffect(() => {
    const menu = list.current
    const row = menu?.children[index] as HTMLElement | undefined
    if (!menu || !row) return
    if (row.offsetTop < menu.scrollTop) menu.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > menu.scrollTop + menu.clientHeight)
      menu.scrollTop = row.offsetTop + row.offsetHeight - menu.clientHeight
  }, [index, query])

  function show() {
    setIndex(Math.max(0, buyers.findIndex(b => b.id === value) + 1))
    setQuery('')
  }

  function choose(next: string) {
    if (next !== value) onChange(next)
    setQuery(null)
    field.current?.blur()
  }

  return (
    <div className="relative min-w-0 sm:col-span-2">
      <label htmlFor={id} className="block text-xs font-medium text-gray-600">Acheteur</label>
      <div className="relative mt-1">
        <input ref={field} id={id} role="combobox" autoComplete="off" aria-autocomplete="list"
          aria-expanded={open} aria-controls={open ? id + '-list' : undefined}
          aria-activedescendant={open && active ? id + '-' + index : undefined}
          className="block w-full truncate rounded-xl border border-gray-200 bg-white py-2 pl-3 pr-9 text-sm text-gray-900 outline-none focus:border-orange-400"
          placeholder="Nom, prénom, e-mail ou référence" value={query ?? selected}
          onFocus={show} onClick={() => { if (!open) show() }} onBlur={() => setQuery(null)}
          onChange={event => { setIndex(0); setQuery(event.target.value) }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              if (!open) show()
              else if (options.length) setIndex((index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
            } else if (event.key === 'Enter') {
              event.preventDefault()
              if (!open) show()
              else if (active) choose(active.id)
            } else if (event.key === 'Escape' && open) {
              event.preventDefault()
              setQuery(null)
              field.current?.blur()
            }
          }} />
        <span aria-hidden="true" className="pointer-events-none absolute right-3 top-2 text-gray-500">▾</span>
      </div>
      {open && <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg">
        <ul ref={list} id={id + '-list'} role="listbox" aria-label="Acheteurs"
          className="relative max-h-60 overflow-y-auto overscroll-contain text-sm text-gray-900">
          {options.map((b, i) => <li key={b.id} id={id + '-' + i} role="option" aria-selected={value === b.id}
            className={'cursor-pointer break-words px-3 py-2 hover:bg-orange-50 ' +
              (i === index ? 'bg-orange-100 ' : '') + (value === b.id ? 'font-semibold' : '')}
            onMouseDown={e => e.preventDefault()} onClick={() => choose(b.id)}>{b.label}</li>)}
        </ul>
        {!options.length && <p role="status" className="px-3 py-3 text-sm text-gray-600">Aucun acheteur trouvé.</p>}
      </div>}
    </div>
  )
}
