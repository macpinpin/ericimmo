'use client'
import { PersonPreview } from './ContactPreview'
import {useEffect,useState} from 'react'
import {network} from '@/lib/network'
import Link from 'next/link'

type Agency={id:string;name:string;valid:boolean|null;owner:boolean}
type Link={id:string;name:string;status:'pending'|'accepted'|'invited'|'declined';email:string;agency:string|null;incoming:boolean;local:boolean;details?:Record<string,string>}
type State={current:string|null;suggested?:string|null; agencies:Agency[];requests:{id:string;name:string;agent:string;person:string;email:string}[];links:Link[]}
const button="rounded-lg px-3 py-2 bg-orange-600 hover:bg-orange-700 text-sm font-medium text-white disabled:opacity-50"
const secondary="rounded-lg px-3 py-2 bg-gray-100 text-sm font-medium text-gray-800 disabled:opacity-50"
const input="rounded-lg p-2 border border-gray-300 bg-white text-sm min-w-0 max-w-full"
const statuses={pending:'Réponse attendue',accepted:'Collègue confirmé',invited:'Activation attendue',declined:'Invitation refusée'}

function linkStatus(l: Link) { return l.incoming && l.status==='pending'?'Vous invite à devenir collègue':statuses[l.status] }

export default function Network({profile=false,notice='',onboarding=false}:{profile?:boolean;notice?:string;onboarding?:boolean}){
  const [data,setData]=useState<State>()
  const [choice,choose]=useState('')
  const [name,setName]=useState('')
  const [message,setMessage]=useState(notice)
  const [busy,setBusy]=useState(false)
  function show(d:State,initial=false){
    setData(d)
    choose(d.current || (initial && d.suggested) || '')
  }
  useEffect(()=>{
    let live=true
    network('list').then(d=>{if(live)show(d,onboarding)}).catch(e=>{if(live)setMessage(e.message)})
    return ()=>{live=false}
  },[onboarding])
  async function run(cmd:string,args:object){
    setBusy(true)
    try{
      const result=await network(cmd,args)
      setMessage(result.warning || (cmd==='create'?'Agence créée. Vous en êtes propriétaire.':
        cmd==='join' && selected && !selected.valid?'Demande en attente de validation.':'Choix enregistré.'))
      setName('')
      show(await network('list'))
    }catch(e){setMessage((e as Error).message)}finally{setBusy(false)}
  }
  if(!data) return <p role="status" className="text-black">{message||'Chargement du réseau…'}</p>
  const current=data.agencies.find(a=>a.id===data.current)
  const selected=data.agencies.find(a=>a.id===choice)
  return <section className="mb-5 min-w-0 rounded-2xl bg-white text-black border border-gray-200 p-3 sm:p-5 space-y-4 [overflow-wrap:anywhere]">
    <h3 className="font-semibold">Mon agence · {current?.name||'Pas d’agence'}</h3>
    <div className="flex flex-wrap gap-2">
      <select disabled={busy} aria-label="Mon agence" className={input+' w-full sm:flex-1'} value={choice} onChange={e=>{choose(e.target.value);setMessage('')}}>
        <option value="">Pas d’agence</option>
        {data.agencies.map(a=><option key={a.id} value={a.id}>{a.name}{a.owner?' · propriétaire':a.valid===false?' · en attente':a.valid?' · validée':''}</option>)}
        <option value="new">+ Créer une agence</option>
      </select>
      {choice==='new' && <input disabled={busy} aria-label="Nom de l’agence" className={input} placeholder="Nom de l’agence" maxLength={100} value={name} onChange={e=>setName(e.target.value)}/>}
      <button type="button" className={button} disabled={busy || (choice==='new'?name.trim().length<2:choice===(data.current||''))}
        onClick={()=>choice==='new'?run('create',{name}):run('join',{agency:choice||null})}>
        {choice==='new'?'Créer et devenir propriétaire':selected?.valid===false?'Relancer':selected&&!selected.valid?'Demander à rejoindre':'Sélectionner'}
      </button>
    </div>
    {selected?.valid===null && <p className="text-sm">Le propriétaire de {selected.name} recevra votre demande par e-mail. Votre adhésion prendra effet après sa validation.</p>}
    {data.agencies.filter(a=>a.valid===false).map(a=><p key={a.id} className="text-sm text-amber-800">{a.name} · En attente de validation du propriétaire</p>)}
    {message && <p role="status" className="bg-orange-50 rounded-lg p-3 text-sm text-orange-900">{message}</p>}
    {onboarding && !busy && choice===(data.current||'') &&
      <Link className="block font-medium text-orange-800 underline" href="/dashboard">Continuer vers le tableau de bord</Link>}
    {data.requests.map(r=><div key={r.id+r.agent} className="border-t border-gray-200 pt-3 flex flex-wrap gap-2 items-center">
      <p className="flex-1 text-sm"><strong>{r.person}</strong> ({r.email}) souhaite rejoindre {r.name}.</p>
      {['approve','reject'].map((cmd,i)=><button type="button" key={cmd} disabled={busy} className={i?secondary:button} onClick={()=>run(cmd,{agency:r.id,agent:r.agent})}>{i?'Refuser':'Valider'}</button>)}
    </div>)}
    {!profile && <><p className="text-sm">Les invitations proposent votre agence actuelle. Chaque adhésion doit être validée par son propriétaire, qui recevra un e-mail.</p>
    {data.links.map(l=><div key={l.id} className="border-t border-gray-200 pt-3 flex flex-wrap gap-2 items-center">
      <div className="relative min-w-0 basis-full text-sm sm:flex-1 sm:min-w-48">
        <PersonPreview name={l.name} agency={l.agency} email={l.email} phone={l.details?.phone} notes={l.details?.notes}
          details={[
            ['Statut', linkStatus(l)], ['Fonction', l.details?.title], ['Spécialité', l.details?.specialty],
            ['Zone', [l.details?.district, l.details?.concelho].filter(Boolean).join(' › ')],
          ]} />
        <strong>{l.name}</strong> · {l.agency||'Pas d’agence'}
        <p>{l.email}</p>
        <p className="text-orange-800">{linkStatus(l)}</p>
        {l.details && <p>{[l.details.title,l.details.phone,l.details.specialty,l.details.district,l.details.concelho,l.details.notes].filter(Boolean).join(' · ')}</p>}
      </div>
      {l.incoming && l.status==='pending' && ['accept','decline'].map((cmd,i)=><button key={cmd} disabled={busy} className={i?secondary:button} onClick={()=>run(cmd,{agent:l.id})}>{i?'Refuser':'Accepter'}</button>)}
      {!l.incoming && ['pending','invited'].includes(l.status) && <button className={secondary} disabled={busy} onClick={()=>run('resend',{agent:l.id})}>Renvoyer le mail</button>}
    </div>)}</>}
  </section>
}
