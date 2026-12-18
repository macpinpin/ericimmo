const assert = require('node:assert/strict')
const fs = require('node:fs')

module.exports = async function checkCriteria(db) {
  const migration = fs.readFileSync('supabase/dev/20261217_criteres.sql', 'utf8')
  await assert.rejects(db.exec(migration), /Cible DEV requise/)
  await db.exec("rollback; set ericimmo.criteria_target='zumzvmeewcdsihecwuck'")
  await db.exec(migration)
  const rows = async (q, args) => (await db.query(q, args)).rows
  const one = async (q, args) => (await rows(q,args))[0]
  const ids = await one("select (select id from agents where owner_id is null and email='vendeur@example.invalid') seller, (select id from agents where owner_id is null and email='acheteur@example.invalid') buyer")
  const login = async uid => {
    await db.exec("reset role")
    await db.query("select set_config('app.uid',$1,false)",[uid])
    await db.exec("set role authenticated")
  }
  await login(ids.seller)
  const definition = {label:'Terrasse',category:'Extérieur',kind:'decimal',unit:'m²',
    options:[],property_types:['apartment'],on_search:true,on_buyer:true,on_match:true}
  const create = async def => (await one('select save_criterion(null,$1) code',[def])).code
  const area = await create(definition)
  const pool = await create({...definition,label:'Piscine',kind:'boolean',on_search:false})
  const options = await create({...definition,label:'Équipement',kind:'multiple',options:['A','B']})
  const content = {agent_id:ids.seller,type:'apartment',bedrooms:0,area_utile:89.75,bathrooms:1,
    title:'Fiche de test',price:1234,status:'active',location:'Faro',images:[],is_offmarket:false}
  const save = (id,values,extra) => one('select * from save_property($1,$2,$3)',[id,values,extra])
  const wanted = {[area]:23.75,[pool]:false,[options]:['B']}
  const p = await save(null,content,wanted)
  assert.deepEqual(p.criteria,wanted)
  assert.equal(p.bedrooms,0)
  assert.equal(Number(p.area_utile),89.75)
  await assert.rejects(save(p.id,{...content,title:'Should fail'},{[options]:['X']}),/Valeur invalide/)
  await assert.rejects(save(p.id,{...content,type:'invalid'},{}),/Valeur invalide/)
  assert.equal((await one('select title from properties where id=$1',[p.id])).title,content.title)
  assert.deepEqual((await save(p.id,{...content,type:'villa'},{})).criteria,wanted)
  assert.deepEqual((await save(p.id,content,wanted)).criteria,wanted)
  await assert.rejects(db.exec("update biens_criteres set valeur='true'"),/permission denied/)
  await assert.rejects(db.query('select save_criterion($1,$2)',[pool,{...definition,kind:'boolean'}]),/privées/)
  await db.exec("reset role; set app.uid='00000000-0000-0000-0000-000000000000'; set role anon")
  const visible = await rows("select * from property_forms")
  assert.ok(visible.every(x=>x.status==='active'&&!x.is_offmarket))
  assert.deepEqual(visible.find(x=>x.id===p.id).criteria,{[area]:23.75,[options]:['B']})
  await assert.rejects(db.exec("select * from buyer_forms"),/permission denied/)
  await assert.rejects(db.exec("select * from acheteurs_criteres"),/permission denied/)
  await assert.rejects(create(definition),/permission denied/)
  await login(ids.buyer)
  await assert.rejects(save(p.id,content,{}),/Agent invalide/)
  await assert.rejects(save(p.id,{...content,agent_id:ids.buyer},{}),/no rows/)
  await assert.rejects(db.query('select save_criterion($1,$2)',[area,definition]),/no rows/)
  const saveBuyer = (id,extra) => one('select * from save_buyer($1,$2,$3)',
    [id,{agent_id:ids.buyer,name:'Test',property_type:'apartment',bedrooms_min:0,area_min:12.5,area_max:90},extra])
  const prefs = {[pool]:false,[area]:{min:23.75,max:24}}
  const b = await saveBuyer(null,prefs)
  assert.deepEqual(b.criteria,prefs)
  // “Pas important” removes the preference. False remains a real requirement.
  const neutral = {[area]:prefs[area]}
  assert.deepEqual((await saveBuyer(b.id,neutral)).criteria,neutral)
  assert.deepEqual((await one('select criteria from buyer_forms where id=$1',[b.id])).criteria,neutral)
  assert.deepEqual((await saveBuyer(b.id,prefs)).criteria,prefs)
  assert.equal(b.bedrooms_min,0)
  assert.equal(Number(b.area_min),12.5)
  await assert.rejects(saveBuyer(b.id,{[area]:{min:20,max:1}}),/Valeur invalide/)
  await login(ids.seller)
  assert.equal(await one('select * from buyer_forms where id=$1',[b.id]),undefined)
  await db.query('delete from properties where id=$1',[p.id])
  await db.exec('reset role')
  await db.query('delete from buyers where id=$1',[b.id])
  assert.equal(await one('select * from biens_criteres where property_id=$1',[p.id]),undefined)
  assert.equal(await one('select * from acheteurs_criteres where buyer_id=$1',[b.id]),undefined)
  await db.exec("reset role")
  console.log('Criteria migration, RLS and transactional forms OK')
}
