'use client'

import { useEffect, useId, useRef, useState } from 'react'

type Question = { identity: string; action: string; answer: (yes: boolean) => void }

function DuplicateDialog({ question }: { question: Question }) {
  const ref = useRef<HTMLDialogElement>(null)
  const title = useId()
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} aria-labelledby={title} onCancel={() => question.answer(false)}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-6 text-gray-900 shadow-xl backdrop:bg-black/50">
      <h2 id={title} className="text-lg font-bold">Doublon possible</h2>
      <p className="mt-3 text-sm">Cette personne figure dans votre portefeuille.</p>
      <p className="my-3 break-words rounded-xl bg-gray-50 p-3 font-medium">{question.identity}</p>
      <p className="text-sm">Est-ce la même personne ? Vous pouvez associer {question.action} à sa fiche et conserver ses coordonnées.</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2 text-sm">
        <button type="button" className="rounded-xl border border-gray-300 px-4 py-2" onClick={() => question.answer(false)}>Corriger la saisie</button>
        <button type="button" className="rounded-xl bg-orange-600 px-4 py-2 font-semibold text-white" onClick={() => question.answer(true)}>Oui, utiliser cette fiche</button>
      </div>
    </dialog>
  )
}

export function useDuplicateDialog() {
  const [question, setQuestion] = useState<Question | null>(null)
  function ask(identity: string, action: string) {
    return new Promise<boolean>(resolve => {
      setQuestion({ identity, action, answer: yes => { setQuestion(null); resolve(yes) } })
    })
  }
  return { ask, dialog: question && <DuplicateDialog question={question} /> }
}
