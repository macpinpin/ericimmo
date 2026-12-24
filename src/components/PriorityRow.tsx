'use client'

import { useState, type ReactNode } from 'react'
import { getDistricts, getConcelhos, getFreguesias } from '@/lib/portugal'
import { PROPERTY_TYPES, PROPERTY_TYPE_LABELS } from '@/lib/property-criteria'

export type Priorities = Record<string, number>
export function usePriorities(initial?: Priorities | null) {
  const [values, setValues] = useState<Priorities>(initial ?? {})
  function set(code: string, level: number) {
    setValues(prev => {
      const next = {...prev}
      if (level) next[code] = level
      else delete next[code]
      return next
    })
  }
  return {values, set}
}

export function TypeChoices({ selected, change, label = key => PROPERTY_TYPE_LABELS[key] }: {
  selected: string[]
  change: (next: string[]) => void
  label?: (key: string) => string
}) {
  return <div className="flex flex-wrap gap-x-4 gap-y-2 py-1 text-sm text-gray-800">
    {PROPERTY_TYPES.map(type => <label key={type} className="flex cursor-pointer items-center gap-2">
      <input type="checkbox" className="size-4 accent-orange-600" checked={selected.includes(type)}
        onChange={event => change(event.target.checked ? [...selected,type] : selected.filter(t => t !== type))}/>
      {label(type)}
    </label>)}
  </div>
}

const palette = [
  {backgroundColor:'#f9fafb', color:'#4b5563'},
  {backgroundColor:'#dcfce7', color:'#14532d'},
  {backgroundColor:'#ffedd5', color:'#9a3412'},
  {backgroundColor:'#fee2e2', color:'#991b1b'},
]
const colors = [
  'border-gray-200 bg-gray-50 text-gray-500',
  'border-green-300 bg-green-50 text-green-900',
  'border-orange-300 bg-orange-50 text-orange-900',
  'border-red-300 bg-red-50 text-red-900',
]
export function PriorityRow({code, title, priorities, filled, clear, choose, fixed, children, paused}: {
  code: string
  title: string
  priorities?: ReturnType<typeof usePriorities>
  filled: boolean
  clear: () => void
  choose?: () => void
  fixed?: boolean
  paused?: boolean
  children?: ReactNode
}) {
  const [opened,setOpened] = useState(false)
  const checked = !!fixed || opened || filled
  const level = checked && priorities ? priorities.values[code] ?? 1 : 0
  return <div className={'grid items-center gap-x-2 gap-y-1 border-b border-gray-100 py-2 '+(priorities ? 'grid-cols-[minmax(0,1fr)_8.8rem] @lg:grid-cols-[minmax(7rem,1fr)_minmax(9rem,1.3fr)_9rem]' : 'grid-cols-1 @lg:grid-cols-[minmax(7rem,1fr)_minmax(9rem,1.3fr)]')}>
    <label className="flex min-h-9 items-center gap-2 text-sm font-medium text-gray-800">
      <input type="checkbox" checked={checked} disabled={fixed} className="size-4 shrink-0 accent-orange-600"
        ref={node => { node?.setCustomValidity(checked && !filled && !fixed ? 'Précisez la valeur de ce critère ou décochez-le.' : '') }}
        onChange={e => {
          const active = e.target.checked
          setOpened(active)
          priorities?.set(code, active ? 1 : 0)
          if (active) choose?.()
          else clear()
        }}/>
      <span className="min-w-0 break-words">{title}{paused && <small className="block font-normal text-gray-500">Hors matching</small>}</span>
    </label>
    <div className={'row-start-2 min-w-0 empty:hidden @lg:col-span-1 @lg:col-start-2 @lg:row-start-1 '+(priorities ? 'col-span-2' : '')}>{checked && children}</div>
    {priorities && <select style={palette[level]} aria-label={'Priorité · '+title} disabled={!checked} value={level}
      onChange={e => priorities?.set(code,Number(e.target.value))}
      className={'col-start-2 row-start-1 w-full rounded-lg border px-1 py-2 text-xs font-semibold @lg:col-start-3 '+colors[level]}>
      {!checked && <option value="0">Priorité</option>}
      <option value="1" style={palette[1]}>1 · Obligatoire</option>
      <option value="2" style={palette[2]}>2 · Important</option>
      <option value="3" style={palette[3]}>3 · Intéressant</option>
    </select>}
  </div>
}

export function LocationRows({form, set, priorities, input}: {
  form: { district: string; concelho: string; freguesia: string }
  set: (field: string, value: string) => void
  priorities?: ReturnType<typeof usePriorities>
  input: string
}) {
  return <div className="@container">
    {(['district','concelho','freguesia'] as const).map((code,index) => {
      if ((index > 0 && !form.district) || (index === 2 && !form.concelho && !form.freguesia)) return null
      const title = ['District','Concelho','Freguesia'][index]
      const options = index === 0 ? getDistricts() : index === 1 ? getConcelhos(form.district) : getFreguesias(form.district,form.concelho)
      function change(value: string) {
        set(code,value)
        if (index === 0) { set('concelho',''); priorities?.set('concelho',0) }
        if (index < 2) { set('freguesia',''); priorities?.set('freguesia',0) }
      }
      return <PriorityRow key={code+(index ? form.district : "")+(index===2 ? form.concelho : "")} priorities={priorities} code={code} title={title} filled={!!form[code]} clear={()=>change('')}>
        <select className={input} aria-label={title} value={form[code]} onChange={e=>change(e.target.value)}>
          <option value="">Choisir…</option>
          {options.map(item => <option key={item}>{item}</option>)}
        </select>
      </PriorityRow>
    })}
  </div>
}
