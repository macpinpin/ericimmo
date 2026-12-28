'use client'
import {useState} from 'react'
import {network} from '@/lib/network'

export default function Activation(){
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const [done,setDone]=useState(false)
  return <main className="bg-white max-w-md mx-auto p-8 mt-16">
    <h1 className="text-2xl font-bold mb-4">Activation du compte agent</h1>
    {done ? <a className="text-orange-700 underline" href="/login?agence=1">Compte activé. Se connecter pour choisir mon agence</a> :
    <form className="grid gap-4" onSubmit={async e=>{
      e.preventDefault()
      const fields=new FormData(e.currentTarget)
      if(fields.get('password')!==fields.get('repeat')) return setMessage('Les mots de passe diffèrent.')
      setBusy(true)
      try {
        await network('activate',{password:fields.get('password'),ticket:location.hash.slice(1)})
        history.replaceState(null,'','/activation')
        setDone(true)
      }catch(err){setMessage((err as Error).message)}finally{setBusy(false)}
    }}>
      <p>En activant votre compte, vous acceptez l’invitation de votre collègue.</p>
      {['password','repeat'].map((key,i)=><label key={key}>{i?'Confirmez votre mot de passe':'Mot de passe (10 caractères minimum)'}
      <input className="block border rounded-lg p-3 w-full" type="password" autoComplete="new-password" name={key} required minLength={10} maxLength={128}/></label>)}
      <button disabled={busy} className="bg-orange-600 rounded-xl p-3 text-white">Accepter et activer</button>
      <p role="alert">{message}</p>
    </form>}
  </main>
}
