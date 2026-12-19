'use client'

import { useSyncExternalStore } from 'react'
import { LANGS, type Lang } from './translations'

const key = 'ep_lang'
const change = 'ep-language-change'

function subscribe(refresh: () => void) {
  window.addEventListener('storage', refresh)
  window.addEventListener(change, refresh)
  return () => {
    window.removeEventListener('storage', refresh)
    window.removeEventListener(change, refresh)
  }
}

function readLanguage(): Lang {
  const saved = localStorage.getItem(key)
  return LANGS.find(lang => lang.code === saved)?.code ?? 'fr'
}

function setLanguage(code: Lang) {
  localStorage.setItem(key, code)
  window.dispatchEvent(new Event(change))
}

export function usePublicLanguage() {
  const lang = useSyncExternalStore(subscribe, readLanguage, () => 'fr')
  return [lang, setLanguage] as const
}
