// Run from the repository root with Node 24. No production target is accepted.
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const project = 'zumzvmeewcdsihecwuck'
const sql = fs.readFileSync(path.join(__dirname,'regression-dev.sql'),'utf8')
const args = new Set(process.argv.slice(2))
for (const flag of args) assert.ok(['--api','--sql'].includes(flag), 'Unknown test flag')

const tests = [
  ['Environment safeguards','supabase/dev/check-env.cjs'],
  ['Seed, migrations, RLS and business rules','supabase/dev/check-seed.cjs'],
  ['Image processing','supabase/dev/check-hd.cjs'],
  ['Filters and scoring','supabase/dev/check-matching.cjs'],
  ['Manual matching route','supabase/dev/check-match-route.cjs'],
  ['Email and reset flows with simulated providers','supabase/dev/check-mail-routes.cjs'],
  ['Network invitations and activation (offline)','supabase/dev/check-network-route.cjs'],
  ['Commission splits and totals','supabase/dev/check-commissions.cjs'],
  ['Agent and buyer search','supabase/dev/check-buyer-search.cjs'],
  ['TypeScript','node_modules/typescript/bin/tsc','--noEmit','--incremental','false'],
  ['Public pages lint','node_modules/eslint/bin/eslint.js','--quiet',
    'src/app/agents/[slug]/page.tsx','src/app/agents/eric-perniaux/page.tsx',
    'src/app/biens/page.tsx','src/app/register/page.tsx','src/lib/usePublicLanguage.ts'],
]

async function checkApi() {
  require('@next/env').loadEnvConfig(process.cwd(),true)
  const url = 'https://' + project + '.supabase.co'
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  assert.ok(process.env.NEXT_PUBLIC_APP_ENV==='dev' && process.env.NEXT_PUBLIC_SUPABASE_URL===url &&
    key?.startsWith('sb_publishable_'), 'Invalid DEV configuration')
  const client = () => require('@supabase/supabase-js').createClient(url,key,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  })
  const api = client()
  const directory = await api.from('agent_forms').select('id,name,owner_id,slug')
  if (directory.error) throw new Error('Public agent query failed: '+directory.error.message)
  assert.ok(directory.data.length && directory.data.every(a=>a.owner_id===null))
  const listings = await api.from('property_forms').select('id,agent_id,title,images')
    .eq('status','active').eq('is_offmarket',false)
  assert.ok(!listings.error && listings.data.length && listings.data.every(p=>directory.data.some(a=>a.id===p.agent_id)))
  const privateRows = await api.from('personnes').select('id').limit(1)
  assert.ok(privateRows.error?.code==='42501' || (!privateRows.error && !privateRows.data.length))
  console.log('Anonymous DEV API: public agents and listings, private identities OK')
  for (const role of ['vendeur','acheteur']) {
    const password = process.env['DEV_TEST_'+role.toUpperCase()+'_PASSWORD']
    if (!password) { console.log('SKIP password login: '+role); continue }
    const session = client()
    const {data,error} = await session.auth.signInWithPassword({email:role+'@example.invalid',password})
    assert.ok(!error && data.user, 'Login failed: '+role)
    try {
      const me = await session.from('agent_forms').select('account_id,superuser').eq('account_id',data.user.id).single()
      assert.ok(!me.error && !me.data.superuser)
      const list = await session.from('buyer_forms').select('agent_id')
      assert.ok(!list.error && list.data.every(b=>b.agent_id===data.user.id))
      const matches = await session.from('matches').select('id,buyer:buyer_forms(id),buyer_agent:agent_forms!buyer_agent_id(id),seller_agent:agent_forms!seller_agent_id(id)').limit(1)
      assert.ok(!matches.error,'Match relations failed')
      console.log('DEV password login and dashboard queries OK: '+role)
    } finally {
      const {error} = await session.auth.signOut({scope:'local'})
      assert.ok(!error,'Test session logout failed')
    }
  }
}

async function checkSql() {
  const token = process.env.SUPABASE_ACCESS_TOKEN
  assert.ok(token,'Missing SUPABASE_ACCESS_TOKEN. Alternatively run regression-dev.sql via the DEV connector.')
  assert.ok(sql.trimEnd().endsWith('rollback;'))
  const res = await fetch('https://api.supabase.com/v1/projects/'+project+'/database/query',{
    method:'POST', redirect:'error', signal:AbortSignal.timeout(90000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({query:sql}),
  })
  assert.ok(res.ok,'SQL request failed: HTTP '+res.status)
  const rows = await res.json()
  assert.deepEqual(rows.map(row=>row.seq),Array.from({length:10},(_,i)=>i+1))
  console.table(rows)
}

async function run() {
  let failed=0
  for (const [label,...argv] of tests) {
    console.log('\n'+label)
    const result = spawnSync(process.execPath,argv,{stdio:'inherit'})
    if (result.status!==0) { console.error('FAIL '+label); failed++ }
  }
  console.log('\nLocal suites passed: '+(tests.length-failed)+'/'+tests.length)
  if (failed) throw new Error('Local regression failure')
  if (args.has('--api')) await checkApi()
  else console.log('SKIP DEV API (use --api)')
  if (args.has('--sql')) await checkSql()
  else console.log('SKIP remote SQL (use --sql or run regression-dev.sql via the DEV connector)')
}
run().catch(error=>{console.error(error.message);process.exitCode=1})
