const assert = require('node:assert/strict')
const { computeScore, DEFAULT_WEIGHTS, readWeights } = require('../../src/lib/criteria-core.ts')

module.exports = async function checkWeights(db, login, seller, other, code) {
  const save = (before,after) => db.query('select save_match_weights($1,$2)', [before,after])
  const weights = async () => ({...readWeights((await db.query('select code, match_weight from criteres where on_match')).rows)})
  const reject = async (fn, error) => {
    await db.exec('savepoint bad_weights')
    await assert.rejects(fn(), {code:error})
    await db.exec('rollback to bad_weights; release savepoint bad_weights')
  }
  const initial = await weights()
  const custom = Object.keys(initial).filter(key=>key.startsWith('custom_'))
  assert.ok(custom.includes(code))
  assert.deepEqual(initial, {...DEFAULT_WEIGHTS,...Object.fromEntries(custom.map(key=>[key,0]))})
  const changed = {...initial,budget:24,bedrooms:10,area:14,district:7,concelho:12,freguesia:6,[code]:7}
  await login(other)
  await reject(()=>save(initial,changed),'42501')
  await reject(()=>db.exec('update criteres set match_weight=0'),'42501')
  await login(seller)
  for (const invalid of [{...initial,type:19},{...initial,type:21,budget:29},{...initial,alien:0},
    {...initial,area:-1,type:31},{...initial,type:'20'},{...initial,[code]:null}]) {
    await reject(()=>save(initial,invalid),'22023')
  }
  await save(initial,changed)
  assert.deepEqual(await weights(),changed)
  await reject(()=>save(initial,initial),'40001')
  await db.exec('reset role')
  const buyer = {property_type:'apartment',budget_max:100,district:'D',concelho:'C',freguesia:'F',criteria:{[code]:false}}
  const property = {type:'apartment',price:100,district:'D',concelho:'C',freguesia:'F',criteria:{[code]:false}}
  const defs = [{code,kind:'boolean',property_types:['apartment'],on_match:true}]
  for (const [b,p,expected] of [
    [{},{},100],[{criteria:{}},{},100],[{},{criteria:{}},0],[{},{criteria:{[code]:true}},0],
    [{criteria:{}},{criteria:{[code]:true},district:'other'},73],
    [{criteria:{}},{criteria:{},district:'other'},73],
    [{criteria:{[code]:true}},{criteria:{[code]:true}},100],
    [{criteria:{[code]:true}},{criteria:{[code]:false}},0],
    [{},{price:110},88],[{},{price:116},0],[{},{type:'villa'},0],
    [{},{district:'other'},75],[{},{concelho:'other'},82],[{},{freguesia:'other'},94],
    [{district:null},{district:'other'},100],[{concelho:null},{concelho:'other'},100],
    [{bedrooms_min:3},{bedrooms:2},90],[{area_min:90},{area_utile:89},86],
  ]) {
    const pair = [{...buyer,...b},{...property,...p}]
    const result = await db.query('select criteria_private.dev_match_score(jsonb_populate_record(null::buyer_forms,$1),jsonb_populate_record(null::property_forms,$2)) score',pair)
    assert.equal(result.rows[0].score,expected)
    assert.equal(computeScore(...pair,defs,changed),expected)
  }
  await login(seller)
  await save(changed,initial)
  console.log('Matching weights, permissions, stale edits, SQL and TypeScript parity OK')
}
