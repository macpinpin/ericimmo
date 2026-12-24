// Offline: verify that DEV imports use only the correct branch and caller's session.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const url = 'https://zumzvmeewcdsihecwuck.supabase.co'
const env = { NEXT_PUBLIC_APP_ENV: 'dev', NEXT_PUBLIC_SUPABASE_URL: url,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_fake', VERCEL_ENV: 'preview',
  VERCEL_GIT_COMMIT_REF: 'develop', DEV_IMPORT_LISTING_AI: 'shared', ANTHROPIC_API_KEY: 'mock-ai' }
const source = fs.readFileSync('src/app/api/import-listing/route.ts', 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText

function handler(extra = {}, invalid = false) {
  const calls = []
  const config = { ...env, ...extra }
  const exports = {}
  class Anthropic {
    constructor({ apiKey }) {
      assert.equal(apiKey, config.DEV_IMPORT_LISTING_AI === 'dedicated' ? 'mock-dev-ai' : 'mock-ai')
      calls.push('ai')
      this.messages = { create: async () => ({ content: [{ type: 'text', text: '{"title":"Villa test","price":250000,"type":"villa"}' }] }) }
    }
    static APIError = class extends Error {}
  }
  const requireMock = name => {
    if (name === '@anthropic-ai/sdk') return Anthropic
    if (name === 'next/server') return { NextResponse: Response }
    if (name === 'node:dns/promises') return { lookup: async () => [{ address: '8.8.8.8' }] }
    if (name === 'node:net') return require(name)
    if (name.endsWith('/portugal')) return { getDistricts: () => [], getConcelhos: () => [], getFreguesias: () => [] }
    if (name.endsWith('/render-page')) return { renderPage: async target => {
      calls.push('render'); return { html: '<title>Villa test</title>', finalUrl: target, images: ['https://example.com/photo.jpg'] }
    } }
    if (name.endsWith('/listing-images')) return { selectListingImages: candidates => candidates }
    if (name.endsWith('/import-hd')) return { importHD: async buffer => buffer }
    assert.equal(name, '@supabase/supabase-js')
    return { createClient(target, key, options) {
      calls.push('client')
      assert.equal(target, url)
      assert.equal(key, env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
      assert.equal(options.global.headers.Authorization, 'Bearer session')
      return { auth: { getUser: async token => {
        calls.push('auth'); assert.equal(token, 'session')
        return { data: { user: invalid ? null : { id: 'dev-agent' } } }
      } }, storage: { from: bucket => {
        assert.equal(bucket, 'property-images')
        return { upload: async path => {
          calls.push('upload'); assert.match(path, /^dev-agent\/import-.*\.webp$/); return { error: null }
        }, getPublicUrl: path => ({ data: { publicUrl: `${url}/storage/v1/object/public/${bucket}/${path}` } }) }
      } } }
    } }
  }
  const fakeFetch = async () => new Response(new Uint8Array(30_000), { headers: { 'Content-Type': 'image/jpeg' } })
  new Function('exports', 'require', 'process', 'fetch', js)(exports, requireMock, { env: config }, fakeFetch)
  return { ...exports, calls }
}
const request = (token = 'session', link = 'https://example.com/listing') => new Request('https://dev.example.invalid/api/import-listing', {
  method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify({ url: link }),
})

async function test() {
  for (const extra of [{ DEV_IMPORT_LISTING_AI: '' }, { ANTHROPIC_API_KEY: '' },
    { VERCEL_GIT_COMMIT_REF: 'feature' }, { VERCEL_ENV: 'production' }, { NEXT_PUBLIC_APP_ENV: '' },
    { NEXT_PUBLIC_SUPABASE_URL: 'https://other.invalid' }, { NEXT_PUBLIC_SUPABASE_ANON_KEY: 'wrong' },
    { SUPABASE_SERVICE_ROLE_KEY: 'forbidden' }, { CRON_SECRET: 'forbidden' }]) {
    const route = handler(extra)
    assert.equal((await route.POST(request())).status, 503)
    assert.deepEqual(route.calls, [])
  }
  const local = handler({DEV_IMPORT_LISTING_AI:'',ANTHROPIC_API_KEY:''})
  const image = 'https://img4.idealista.com/blur/WEB_DETAIL-XL-L/0/id.pro.es.image.master/ab/cd/ef/123.jpg'
  const pasted = "Appartement à vendre - Exemple, 6\n467 900 €\nCentre, Ville Voir la carte\nCaractéristiques de base\n155 m² construits, Surface habitable 135 m²\n4 chambres\n2 salles de bains\nBalcon\nD'occasion/en bon état\nArmoires encastrées\nAvec ascenseur\nDiagnostic de performance énergétique\nRéférence de l'annonce\n3857\n"+image+'\n'+image
  const resultLocal = await local.POST(new Request('https://dev.example.invalid/api/import-listing',{method:'POST', headers:{authorization:'Bearer session'},body:JSON.stringify({url:'https://www.idealista.com/fr/inmueble/123/',pasted})}))
  const fields = await resultLocal.json()
  assert.equal(fields.price,467900)
  assert.equal(fields.area_utile,135)
  assert.equal(fields.area_bruta_privativa,null)
  assert.equal(fields.bedrooms,4)
  assert.equal(fields.bathrooms,2)
  assert.equal(fields.ref,'3857')
  assert.deepEqual(fields.criteria,{res_balcony:true,res_lift:true,res_wardrobes:true,res_condition:'En bon état',res_apt_style:'Appartement'})
  assert.equal(fields.images.length,1)
  assert.deepEqual(local.calls,['client','auth','upload'])
  const noToken = handler()
  assert.equal((await noToken.POST(request(''))).status, 401)
  assert.deepEqual(noToken.calls, [])
  const expired = handler({}, true)
  assert.equal((await expired.POST(request())).status, 401)
  assert.deepEqual(expired.calls, ['client', 'auth'])
  const invalidUrl = handler()
  assert.equal((await invalidUrl.POST(request('session', 'file:///etc/passwd'))).status, 400)
  assert.deepEqual(invalidUrl.calls, ['client', 'auth'])
  for (const extra of [{}, { DEV_IMPORT_LISTING_AI: 'dedicated', ANTHROPIC_API_KEY: '', DEV_IMPORT_ANTHROPIC_API_KEY: 'mock-dev-ai' }]) {
    const route = handler(extra)
    const result = await route.POST(request())
    assert.equal(result.status, 200)
    const data = await result.json()
    assert.equal(data.price, 250000)
    assert.equal(data.title, 'Villa test')
    assert.equal(data.images.length, 1)
    assert.ok(data.images[0].startsWith(url + '/storage/'))
    assert.deepEqual(route.calls, ['client', 'auth', 'render', 'ai', 'upload'])
  }
  console.log('DEV listing import: environment, authentication, AI and photo storage OK (mocked)')
}
test().catch(error => { console.error(error); process.exitCode = 1 })
