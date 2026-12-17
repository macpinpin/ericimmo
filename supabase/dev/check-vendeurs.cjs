const assert = require('node:assert/strict')
const fs = require('node:fs')

// Run in the disposable database created by check-seed.cjs.
module.exports = async function checkVendeurs(db) {
  const sql = fs.readFileSync('supabase/dev/20261217_vendeurs.sql', 'utf8')
  await db.exec("reset role")
  const old = (await db.query("select * from property_mandates limit 1")).rows[0]
  assert.ok(old)
  const base = { ...old, data: { registo: 'A' }, updated_at: '2026-12-17T10:00:00Z' }
  const people = [{ nome: 'Ana', nif: '10' }, { nome: 'Lina' }, { nome: 'Noé' }]
  const empresa = { firma: 'Société test', representante: { nome: 'João', docNumero: 'DEMO' } }
  const parties = { ownerKind: 'singular', owners: people, empresa }
  // An unmatched old summary must abort the whole migration.
  await db.query("update property_mandates set owners=$1::jsonb where id=$2", ['[{"name":"unmatched"}]',old.id])
  await assert.rejects(db.exec(sql), /Seller migration/)
  await db.exec('rollback')
  await db.query('update property_mandates set owners=$1::jsonb where id=$2', ['[]',old.id])
  await db.exec(sql)
  await db.exec('set role anon')
  await assert.rejects(db.exec('select * from vendeurs'), /permission denied/)
  await assert.rejects(db.exec('select * from mandate_forms'), /permission denied/)
  await db.exec('reset role')
  await db.query("select set_config('app.uid',$1,false)",[old.agent_id])
  await db.exec('set role authenticated')
  const save = async (id,p=parties,row=base) =>
    (await db.query('select save_mandate($1,$2::jsonb,$3::jsonb) as id',
      [id, JSON.stringify(row), JSON.stringify(p)])).rows[0].id
  const id = await save(null)
  const read = async () => (await db.query('select data from mandate_forms where id=$1',[id])).rows[0]?.data
  const sellers = async () => (await db.query('select kind,position,active from vendeurs where mandate_id=$1 order by kind,position',[id])).rows
  assert.deepEqual((await read()).owners,people)
  assert.equal((await sellers()).filter(v=>v.active).length,3)
  assert.deepEqual((await db.query('select data from property_mandates where id=$1',[id])).rows[0].data,base.data)
  await save(id,{...parties,ownerKind:'coletiva'})
  assert.deepEqual((await read()).empresa,empresa)
  assert.deepEqual((await read()).owners,people)
  assert.deepEqual((await sellers()).filter(v=>v.active).map(v=>v.kind),['coletiva'])
  const edited = { html: 'Correction test', at: '2026-12-17' }
  await db.query('select edit_mandate_print($1,$2::jsonb,$3)',[id,JSON.stringify(edited),base.updated_at])
  assert.deepEqual((await read()).contratEditado,edited)
  await assert.rejects(db.query('select edit_mandate_print($1,null,null)',[id]),/Mandat modifié/)
  await db.query('select edit_mandate_print($1,null,$2)',[id,base.updated_at])
  assert.equal((await read()).contratEditado,undefined)
  await assert.rejects(save(id,{...parties, owners:[{ unknown: 'unexpected' }]},
    {...base,data:{registo:'B'}}),/seller fields/)
  assert.equal((await read()).registo,'A')
  assert.equal((await read()).ownerKind,'coletiva')
  await save(id,{...parties,owners:[people[2],people[0]],empresa:{}})
  assert.deepEqual((await read()).owners,[people[2],people[0]])
  assert.equal((await sellers()).length,2)
  await db.exec("reset role")
  const other=(await db.query("select account_id from agents where account_id<>$1 limit 1",[old.agent_id])).rows[0].account_id
  await db.query("select set_config('app.uid',$1,false)",[other])
  await db.exec("set role authenticated")
  assert.equal(await read(),undefined)
  assert.equal((await sellers()).length,0)
  await assert.rejects(save(id), /no rows/)
  await assert.rejects(db.query("insert into vendeurs(mandate_id,agent_id,kind,position,active) values($1,auth.uid(),'singular',99,true)",[id]),/foreign key/)
  await db.exec("reset role")
  await db.query('delete from property_mandates where id=$1',[id])
  assert.equal((await sellers()).length,0)
  console.log('Sellers, company, print, transaction rollback, cascade and isolation OK')
}
