const assert = require('node:assert/strict')
const fs = require('node:fs')
const { computeScore } = require('../../src/lib/criteria-core.ts')

// Called by check-seed.cjs on the disposable PGlite database only.
module.exports = async function checkManualMatching(db) {
  const rows = async (q, args) => (await db.query(q, args)).rows
  const one = async (q, args) => (await rows(q, args))[0]
  const run = async () => (await one('select public.run_dev_matching() as result')).result
  const login = async uid => {
    await db.exec('reset role')
    await db.query("select set_config('app.uid',$1,true)", [uid])
    await db.exec('set local role authenticated')
  }
  const seed = await one('select * from matches')
  const seller = seed.seller_agent_id
  const buyer = seed.buyer_agent_id
  await db.exec(fs.readFileSync('supabase/dev/20261217_matching_manuel.sql', 'utf8'))

  await db.exec("set role anon")
  await assert.rejects(run(), /permission denied/)
  await db.exec("reset role; set app.uid='00000000-0000-0000-0000-000000000000'; set role authenticated")
  await assert.rejects(run(), /agent|auth|permission/i)
  for (const statement of [
    'insert into matches select * from matches where false',
    'delete from matches where false',
    'update matches set score=100 where false',
    'update matches set dev_active=false where false',
    'update matches set notified_at=now() where false',
    'select criteria_private.dev_match_score(null,null)',
  ]) await assert.rejects(db.exec(statement), /permission denied/)
  await db.exec('reset role; begin')
  try {
    const { id: outsider } = await one("insert into auth.users values(gen_random_uuid(),'observer@example.invalid') returning id")
    await db.exec("update matches set status='seen', notified_at='2026-01-02T03:04:05Z', score=70")
    const history = await one('select * from matches')
    await login(outsider)
    assert.deepEqual(await run(), { matched: 0, updated: 0, removed: 0, total: 0 })
    assert.deepEqual(await rows('select id from matches'), [])
    assert.deepEqual(await rows("update matches set status='dismissed' returning id"), [])
    await db.exec('reset role')
    assert.deepEqual(await one('select * from matches'), history)

    await login(seller)
    const criterion = async (label, kind, options = [], on_match = true) => {
      const definition = { label, kind, options, category:'Tests', property_types:['apartment'],
        on_search:false, on_buyer:true, on_match }
      return (await one('select save_criterion(null,$1) as code', [definition])).code
    }
    const lift = await criterion('Ascenseur', 'boolean')
    const terrace = await criterion('Superficie terrasse', 'decimal')
    const views = await criterion('Vues', 'multiple', ['Parc','Mer','Rue'])
    const access = await criterion('Transport', 'text')
    const side = await criterion('Orientation', 'single', ['Sud','Nord'])
    const ignored = await criterion('Sans effet', 'boolean', [], false)
    const listing = { agent_id:seller, title:'Essai privé', price:330000, type:'apartment', status:'active',
      district:'Faro', concelho:'Faro', location:'Faro', bedrooms:0, area_bruta_privativa:87.5, area_utile:80,
      images:[], is_offmarket:true }
    const facts = { [lift]:false, [terrace]:10.5, [views]:['Parc','Mer'], [access]:'Gare à pied', [side]:'Sud' }
    const saveListing = (id, changes) => one('select * from save_property($1,$2,$3)', [id, {...listing,...changes}, facts])
    const property = await saveListing(null)
    await login(buyer)
    assert.equal(await one('select * from property_forms where id=$1', [property.id]), undefined)
    const profile = { agent_id:buyer, name:'Test scoring', property_type:'apartment', district:'Faro',
      budget_max:300000, bedrooms_min:2, area_min:87.5, area_max:87.5 }
    const prefs = { [lift]:false, [terrace]:{min:10.5,max:11}, [views]:['Mer'], [access]:'gare', [side]:'Sud', [ignored]:true }
    const saveBuyer = (id, changes) => one('select * from save_buyer($1,$2,$3)', [id, profile, {...prefs,...changes}])
    const prospect = await saveBuyer(null)
    const pair = () => one('select * from matches where buyer_id=$1 and property_id=$2', [prospect.id,property.id])

    // Compare the same complete inputs as the TypeScript engine, including
    // missing custom values, rejected pairs and off-market listings.
    async function parity() {
      await db.exec('reset role')
      const definitions = await rows('select * from criteria_catalog')
      const pairs = await rows(`select to_jsonb(b) as b, to_jsonb(p) as p,
        criteria_private.dev_match_score(b,p) as score
        from buyer_forms b cross join property_forms p where p.status='active'`)
      for (const { b, p, score } of pairs) {
        assert.equal(score, computeScore(b,p,definitions), b.name + ' × ' + p.title)
      }
    }

    await parity()
    await login(seller)
    assert.equal(await one('select * from buyer_forms where id=$1', [prospect.id]), undefined)
    assert.deepEqual(await run(), { matched:2, updated:1, removed:0, total:3 })
    const fresh = await pair()
    assert.equal(fresh.score, 70)
    assert.equal(fresh.notified_at, null)
    assert.equal(fresh.status, 'new')
    assert.deepEqual(await one('select * from matches where id=$1',[seed.id]), {...history,score:100})
    assert.deepEqual(await run(), { matched:0, updated:0, removed:0, total:3 })
    assert.deepEqual(await pair(), fresh)

    await login(buyer)
    assert.deepEqual(await pair(), fresh)
    await db.query("update matches set status='seen' where id=$1", [fresh.id])
    for (const mismatch of [{[lift]:true}, {[terrace]:{max:10.49}}, {[views]:['Rue']}, {[access]:'g%re'}, {[side]:'Nord'}]) {
      await saveBuyer(prospect.id, mismatch)
      await parity()
      await login(buyer)
      assert.equal((await run()).total, 2)
    }
    await db.exec('reset role')
    assert.equal((await pair()).dev_active, false)
    await login(buyer)
    await saveBuyer(prospect.id)
    assert.deepEqual(await run(), { matched:0, updated:1, removed:0, total:3 })
    assert.deepEqual(await pair(), {...fresh,status:'seen'})

    await login(seller)
    await saveListing(property.id, {area_bruta_privativa:0})
    await parity()
    await login(seller)
    assert.deepEqual(await run(), { matched:0, updated:1, removed:0, total:3 })
    assert.deepEqual(await pair(), {...fresh,status:'seen',score:60})
    await db.query("update matches set status='dismissed' where id=$1", [fresh.id])
    assert.deepEqual(await run(), { matched:0, updated:0, removed:0, total:3 })
    assert.equal((await pair()).status, 'dismissed')
    await saveListing(property.id, {status:'draft'})
    assert.deepEqual(await run(), { matched:0, updated:0, removed:2, total:1 })
    assert.deepEqual(await run(), { matched:0, updated:0, removed:0, total:1 })
    await db.exec('reset role')
    assert.equal((await one('select count(*)::int as n from matches where notified_at is not null')).n, 1)
  } finally {
    await db.exec('rollback; reset role')
  }
  console.log('Manual DEV matching, isolation, score parity, history and no notifications OK')
}
