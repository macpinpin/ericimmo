import { escapeHtml, isDevMail, isSingleEmail, mailSite, sendNetworkMail } from '@/lib/agent-mail'

type Notice = {kind:'approval'|'invited'|'pending'; to:string; ticket?:string; person:string; agency?:string}

async function notify(m:Notice) {
  if (!isSingleEmail(m.to)) throw Error()
  const owner=m.kind==='approval'
  const activation=m.kind==='invited'
  const subject=owner?'Adhésion à valider':activation?'Activez votre compte agent':'Invitation entre collègues'
  const agency=escapeHtml(m.agency || 'Pas d’agence')
  const url=mailSite()+(activation?'/activation#'+encodeURIComponent(m.ticket!):'/dashboard?network=1')
  const body=owner ? `Validez ou refusez la demande de ${escapeHtml(m.person)} pour rejoindre votre agence <strong>${agency}</strong>.`
    : `${escapeHtml(m.person)} vous invite à devenir collègue. Agence proposée en cas d’acceptation : <strong>${agency}</strong>. ${activation?'Choisissez votre mot de passe dans les 48 heures pour accepter.':'Connectez-vous pour accepter ou refuser dans l’onglet Collègues.'}`
  await sendNetworkMail({to:m.to,from:'eNestWork <invitation@e-mo-tec.com>',subject,
    html:`<div style="font:16px/1.6 Arial;color:#243042"><h2>${subject}</h2><p>${body}</p><p><a href="${escapeHtml(url)}">${activation?'Accepter et activer mon compte':'Ouvrir les demandes'}</a></p><p>Si vous ne reconnaissez pas cette demande, ignorez ce message.</p></div>`})
}

export async function POST(req: Request) {
  const secret=process.env.DEV_MAIL_GATEWAY_TOKEN
  if (!isDevMail() || !secret || process.env.VERCEL_ENV!=='preview' || process.env.VERCEL_GIT_COMMIT_REF!=='develop') return new Response(null,{status:403})
  try {
    const {cmd,args={}}=await req.json()
    const session=req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
    if (typeof cmd!=='string' || !args || typeof args!=='object' || Array.isArray(args) || JSON.stringify(args).length>12000) return new Response(null,{status:400})
    const response=await fetch('https://zumzvmeewcdsihecwuck.supabase.co/functions/v1/dev-network',{
      method:'POST',redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},
      body:JSON.stringify({cmd,args,session})})
    const result=await response.json()
    if (!response.ok) return Response.json({error:result.error || 'Session ou service indisponible.'},{status:response.status})
    if (cmd==='list') return Response.json(result)
    const sent=await Promise.allSettled((result.mails || []).map(notify))
    return Response.json({ok:true,warning:sent.some(m=>m.status==='rejected')?'Enregistré, mais un e-mail a échoué. Vous pouvez relancer après 90 secondes.':null})
  } catch { return Response.json({error:'Service temporairement indisponible.'},{status:503}) }
}
