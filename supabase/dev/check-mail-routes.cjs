// No network. Exercise the actual server modules against isolated Auth/Resend doubles.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const dev = {
  NEXT_PUBLIC_APP_ENV: 'dev', VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'develop',
  NEXT_PUBLIC_SUPABASE_URL: 'https://zumzvmeewcdsihecwuck.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-public', DEV_MAIL_GATEWAY_TOKEN: 'preview-token',
  DEV_RESEND_API_KEY: 'ignored', RESEND_API_KEY: 'test-live',
}
const production = {
  VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main', SUPABASE_SERVICE_ROLE_KEY: 'test-service',
  NEXT_PUBLIC_SUPABASE_URL: 'https://bznztsufkektfabevojb.supabase.co', RESEND_API_KEY: 'test-live',
}
const allowed = 'demo@example.invalid'
const ordinary = 'ordinary@example.invalid'
const token = 'a'.repeat(56)
function scenario(env) {
  const mails = [], tasks = [], changes = [], signouts = [], calls = []
  let used = false
  let mail
  const load = name => {
    if (name === 'next/server') return { after: f => tasks.push(f) }
    if (name === '@/lib/agent-mail') return mail
    if (name === 'resend') return { Resend: class {
      constructor(key) {
        this.emails = { send: async body => { mails.push({key, body}); return { data: { id: 'mock' } } } }
      }
    }}
    assert.equal(name, '@supabase/supabase-js')
    return { createClient(url, key, options) {
      assert.equal(url,env.NEXT_PUBLIC_SUPABASE_URL)
      assert.equal(options.auth.persistSession,false)
      return {
        rpc: async (method,params) => {
          assert.equal(method,'reserve_agent_mail')
          assert.equal(params.p_dev,false)
          assert.equal(key,'test-service')
          return {data:'ordinary-id'}
        },
        auth:{
          admin:{generateLink:async ({email,type})=>{
            assert.equal(type,'recovery')
            return {data:{user:{id:'ordinary-id',email},properties:{verification_type:type,hashed_token:token}}}
          }},
          verifyOtp:async params=>{
            assert.equal(key,'test-public')
            assert.equal(params.type,'recovery')
            if(used || params.token_hash!==token) return {error:{status:403}}
            used=true
            return {data:{user:{id:'test'},session:{access_token:'never-return'}}}
          },
          updateUser:async params=>{ changes.push(params);return {} },
          signOut:async params=>{ signouts.push(params);return {} },
        }
      }
    }}
  }
  async function gateway(url, init) {
    if(url===dev.NEXT_PUBLIC_SUPABASE_URL+'/functions/v1/dev-network'){
      assert.equal(init.headers.Authorization,'Bearer preview-token')
      assert.equal(JSON.parse(init.body).cmd,'join')
      return Response.json({mails:[{kind:'approval',to:allowed,person:'Alice <test>',agency:'A & B'}]})
    }
    assert.equal(url,dev.NEXT_PUBLIC_SUPABASE_URL+'/functions/v1/dev-agent-mail')
    assert.equal(init.headers.Authorization,'Bearer preview-token')
    const {email,kind} = JSON.parse(init.body)
    calls.push({email,kind})
    return Response.json({allowed:email===allowed,hash:kind==='recovery'?token:undefined})
  }
  function compile(path) {
    const source = fs.readFileSync('src/'+path+'.ts','utf8')
    const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
    const exports = {}
    new Function('exports','require','process','fetch','console',js)(exports,load,{env},gateway,{info(){},error(){}})
    return exports
  }
  mail = compile('lib/agent-mail')
  const network = compile('app/api/network/route')
  const request = compile('app/api/password-reset/route')
  const confirm = compile('app/api/password-reset/confirm/route')
  const post = (handler, body) => handler.POST(new Request('https://untrusted.invalid',{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)
  }))
  return {mail, mails, tasks, changes, signouts, calls, ask:email=>post(request,{email,redirectTo:'https://untrusted.invalid'}),
    join:()=>post(network,{cmd:'join',args:{agency:'example'}}),change:body=>post(confirm,body)}
}

;(async()=>{
  const agency = scenario(dev)
  assert.deepEqual(await (await agency.join()).json(),{ok:true,warning:null})
  assert.equal(agency.mails.length,1)
  const approval = agency.mails[0].body
  assert.equal(approval.to,allowed)
  assert.equal(approval.subject,'[DEV] Adhésion à valider')
  assert.ok(approval.html.includes('Alice &lt;test&gt;') && approval.html.includes('A &amp; B'))
  assert.ok(approval.html.includes(agency.mail.mailSite()+'/dashboard?network=1'))
  assert.equal((await scenario(production).join()).status,403)
  const d = scenario(dev)
  for(const kind of ['contact','invite','match']){
    for(const to of [[allowed,ordinary],allowed+', '+ordinary,allowed+'\r\nBcc: other@example.invalid',ordinary]){
      assert.equal(await d.mail.sendAgentMail(kind,{to}),false)
    }
    assert.equal(await d.mail.sendAgentMail(kind,{to:allowed,subject:'Test'}),true)
  }
  assert.equal(d.mails.length,3)
  const bad = await d.ask([allowed])
  assert.equal(bad.status,400)
  for(const email of [ordinary,allowed.toUpperCase(),'missing@example.invalid']){
    const response = await d.ask(email)
    assert.equal(response.status,200)
    assert.deepEqual(await response.json(),{ok:true})
    await d.tasks.shift()()
  }
  assert.equal(d.mails.length,4)
  assert.ok(d.mails.every(m=>m.key==='test-live' && m.body.to===allowed && m.body.subject.startsWith('[DEV] ')))
  assert.equal(d.mails.at(-1).body.from,'eNestWork <invitation@e-mo-tec.com>')
  assert.ok(d.mails.at(-1).body.html.includes(d.mail.mailSite()+'/reset-password#token_hash='+token))
  assert.ok(!d.mails.at(-1).body.html.includes('untrusted.invalid'))
  const update = {token_hash:token,password:'only-a-fixture',user_id:'untrusted'}
  assert.equal((await d.change({...update,password:'short'})).status,422)
  assert.equal((await d.change({...update,token_hash:'b'.repeat(56)})).status,410)
  assert.deepEqual(d.changes,[])
  const response = await d.change(update)
  assert.deepEqual(await response.json(),{ok:true})
  assert.equal((await d.change(update)).status,410)
  assert.deepEqual(d.changes,[{password:update.password}])
  assert.deepEqual(d.signouts,[{scope:'local'}])
  for (const extra of [{RESEND_API_KEY:''},{DEV_MAIL_GATEWAY_TOKEN:' '},{VERCEL_ENV:'development'},
    {VERCEL_GIT_COMMIT_REF:'feature'},{VERCEL_GIT_COMMIT_REF:undefined}]) {
    const blocked = scenario({...dev,...extra})
    assert.equal((await blocked.ask(allowed)).status,503)
    assert.equal(blocked.tasks.length,0)
    await assert.rejects(blocked.mail.sendAgentMail('match',{to:allowed}))
    await assert.rejects(blocked.mail.sendPasswordReset(allowed))
    assert.equal(blocked.calls.length,0)
    assert.equal(blocked.mails.length,0)
  }
  assert.throws(()=>scenario({...production,VERCEL_ENV:'preview'}).mail.mailSite())
  assert.throws(()=>scenario({...dev,VERCEL_ENV:'production'}).mail.mailSite())
  const p = scenario(production)
  await p.ask(ordinary)
  await p.tasks.shift()()
  for (const kind of ['contact','match','invite']) await p.mail.sendAgentMail(kind,{to:ordinary,subject:'Test'})
  assert.equal(p.mails.length,4)
  assert.equal(p.mails[0].body.from,d.mails.at(-1).body.from)
  assert.ok(p.mails.every(m=>!m.body.subject.startsWith('[DEV] ')))
  assert.ok(p.mails.every(m=>m.key==='test-live' && m.body.to===ordinary))
  assert.equal(p.calls.length,0)
  console.log('Offline mail policy, fixed origin, reset privacy, single-use token and PROD simulation OK')
})().catch(err=>{console.error(err);process.exitCode=1})
