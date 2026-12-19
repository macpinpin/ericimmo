// Offline route tests. Fail if a DEV handler imports the notification engine.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const ts = require('typescript')
const url = 'https://zumzvmeewcdsihecwuck.supabase.co'
const dev = {
  NEXT_PUBLIC_APP_ENV:'dev', NEXT_PUBLIC_SUPABASE_URL:url,
  NEXT_PUBLIC_SUPABASE_ANON_KEY:'sb_publishable_fake', VERCEL_ENV:'preview',
}
const token = 'dummy-session'
const counts = { matched:1, updated:0, removed:1, total:1 }

function handler(path, options = {}) {
  const calls = []
  const source = fs.readFileSync('src/app/api/match/' + path + 'route.ts', 'utf8')
  const js = ts.transpileModule(source, {
    compilerOptions:{ module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 }
  }).outputText
  const exports = {}
  const load = name => {
    if (name.endsWith('engine')) {
      calls.push('engine')
      return { runMatching: () => { throw Error('Notifications forbidden in DEV') } }
    }
    assert.equal(name, '@supabase/supabase-js')
    return { createClient(target, key, config) {
      calls.push('client')
      assert.equal(target, url)
      assert.equal(key, dev.NEXT_PUBLIC_SUPABASE_ANON_KEY)
      assert.equal(config.global.headers.Authorization, 'Bearer ' + token)
      return {
        auth:{ getUser: async bearer => {
          assert.equal(bearer, token)
          calls.push('auth')
          return { data:{ user:options.invalid ? null : {id:'demo'} } }
        }},
        rpc: async (...args) => {
          assert.deepEqual(args,['run_dev_matching'])
          calls.push('rpc')
          return options.error ? {error:options.error} : {data:counts}
        }
      }
    }}
  }
  new Function('exports', 'require', 'process', js)(exports,load,{env:{...dev,...options.env}})
  return { ...exports, calls }
}

async function test() {
  const request = new Request('https://example.invalid/api/match/run', {
    method:'POST', headers:{authorization:'Bearer ' + token},
    body:JSON.stringify({agent_id:'ignored',notify:true}),
  })
  for (const env of [{NEXT_PUBLIC_SUPABASE_URL:'https://example.invalid'}, {NEXT_PUBLIC_APP_ENV:''},
    {VERCEL_ENV:'production'}, {NEXT_PUBLIC_SUPABASE_ANON_KEY:''}]) {
    const {POST,calls} = handler('run/',{env})
    assert.equal((await POST(request)).status,503)
    assert.deepEqual(calls,[])
  }
  const route = handler('run/')
  assert.equal((await route.POST(new Request(request.url,{method:'POST'}))).status,401)
  assert.deepEqual(route.calls,[])
  const expired = handler('run/',{invalid:true})
  assert.equal((await expired.POST(request)).status,401)
  assert.deepEqual(expired.calls,['client','auth'])
  assert.equal((await handler('run/',{error:{code:'42501'}}).POST(request)).status,403)
  const failed = await handler('run/',{error:{code:'unknown',message:'private-data'}}).POST(request)
  assert.equal(failed.status,500)
  assert.doesNotMatch(await failed.text(),/private-data/)
  const response = await route.POST(request)
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),counts)
  assert.deepEqual(route.calls,['client','auth','rpc'])
  for (const path of ['', 'debug/']) {
    const { GET,calls } = handler(path)
    assert.equal((await GET(new Request('https://example.invalid/api/match/'+path))).status,503)
    assert.ok(!calls.includes('rpc'))
  }
  console.log('DEV manual route, auth, environment, disabled cron and debug OK')
}
test().catch(error=>{console.error(error);process.exitCode=1})
