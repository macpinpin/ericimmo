import {supabase} from './supabase'
export async function network(cmd:string,args:object={}) {
  const token=cmd==='activate'?null:(await supabase.auth.getSession()).data.session?.access_token
  const response=await fetch('/api/network',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({cmd,args})})
  const data=await response.json().catch(()=>null)
  if(!response.ok || !data) throw Error(data?.error || 'Service indisponible. Reconnectez-vous.')
  return data
}
