// Offline production route test. No Supabase or email provider connections.
const fs=require('node:fs')
const ts=require('typescript')
const assert=require('node:assert/strict')
const url='https://bznztsufkektfabevojb.supabase.co'
const env={NEXT_PUBLIC_SUPABASE_URL:url,VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',SUPABASE_SERVICE_ROLE_KEY:'fake',RESEND_API_KEY:'fake'}
const mails=[],created=[],ticket='00000000-0000-4000-8000-000000000001'
const address='guest@example.invalid'
const db={
  auth:{
    getUser:async token=>({data:{user:token==='valid'?{id:'sender',email_confirmed_at:'confirmed'}:null}}),
    admin:{createUser:async user=>{created.push(user);return {data:{user}}}},
  },
  rpc:async (name,{actor,cmd,args})=>{
    assert.equal(name,'network_action')
    if(cmd==='activate'){
      assert.deepEqual(args,{ticket})
      return {data:{id:'guest',email:address}}
    }
    assert.equal(actor,'sender')
    if(cmd==='list')return {data:{links:[]}}
    if(cmd==='join') return {data:{mails:[{kind:'approval',to:'owner@example.invalid',person:'A & B',agency:'Agence'}]}}
    return {data:{mails:[{kind:'invited',to:address,person:'A & B',ticket}]}}
  }
}
const modules={
  '@supabase/supabase-js':{createClient:(base,key)=>{assert.equal(base,url);assert.equal(key,'fake');return db}},
  resend:{Resend:class{emails={send:async m=>{mails.push(m);return {data:{id:'mock'}}}}}},
}
function load(path){
  const mod={}
  const code=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  new Function('exports','require','process','fetch',code)(mod,key=>modules[key],{env},()=>{throw Error('Network disabled')})
  return mod
}
modules['@/lib/agent-mail']=load('src/lib/agent-mail.ts')
const {POST}=load('src/app/api/network/route.ts')
function call(cmd,args={},token='valid'){
  return POST(new Request('https://example.invalid/api/network',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({cmd,args})}))
}
;(async()=>{
  assert.equal((await call('list',{},'bad')).status,401)
  assert.deepEqual(await (await call('list')).json(),{links:[]})
  const result=await call('invite',{actor:'other',email:address})
  assert.deepEqual(await result.json(),{ok:true,warning:null})
  assert.equal(mails.length,1)
  assert.deepEqual(await (await call('join',{agency:'example'})).json(),{ok:true,warning:null})
  assert.equal(mails.length,2)
  assert.equal(mails[1].to,'owner@example.invalid')
  assert.ok(mails[1].html.includes('A &amp; B'))
  assert.ok(mails[0].html.includes('https://www.e-mo-tec.com/activation#'+ticket))
  assert.ok(mails[0].html.includes('A &amp; B'))
  assert.ok(!mails[1].html.includes(ticket))
  assert.ok(mails[1].html.includes('https://www.e-mo-tec.com/dashboard?network=1'))
  assert.equal((await call('activate',{ticket,password:'short'})).status,400)
  assert.equal((await call('activate',{ticket,password:'example-only',id:'other',email:'other@example.invalid'})).status,200)
  assert.deepEqual(created,[{id:'guest',email:address,password:'example-only',email_confirm:true}])
  console.log('Production network route: authentication, invitation, approval, activation and private ticket OK')
})().catch(err=>{console.error(err);process.exitCode=1})
