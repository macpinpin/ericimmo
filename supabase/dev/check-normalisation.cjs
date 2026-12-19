const assert = require('node:assert/strict')
module.exports = async function checkPeople(db) {
  const one = async (q,args) => (await db.query(q,args)).rows[0]
  const {seller_agent_id:a,buyer_agent_id:b} = await one('select * from matches limit 1')
  const base = await one('select * from property_mandates limit 1')
  const login = async uid => {
    await db.exec('reset role')
    await db.query("select set_config('app.uid',$1,true)",[uid])
    await db.exec('set local role authenticated')
  }
  async function denied(fn) {
    await db.exec('savepoint no_access')
    try { await assert.rejects(fn(), {code:'42501'}) }
    finally { await db.exec('rollback to no_access; release savepoint no_access') }
  }
  await db.exec('begin')
  await db.exec(require('node:fs').readFileSync('supabase/dev/20261219111000_normalisation_personnes.sql','utf8').replace(/^begin;$/m,'').replace(/^commit;$/m,''))
  await db.exec("insert into auth.users values(gen_random_uuid(),'test-normalized@example.invalid')")
  assert.ok(await one("select id from agent_forms where email='test-normalized@example.invalid'"))
  assert.equal((await one("select count(*)::int n from information_schema.columns where table_schema='public' and table_name in ('agents','buyers','vendeurs') and column_name in ('name','email','nome','phone','nif')")).n,0)

  try {
    await login(a)
    const account = await one('select * from agent_forms where id=auth.uid()')
    const buyer = async (personne_id, id=null, name='Ana Test') => one(
      "select * from save_buyer($1,$2,'{}')",[id,{personne_id,agent_id:a,name,first_name:'Ana',last_name:'Test',email:'shared@example.invalid',status:'warm'}])
    const x = await buyer(null)
    const y = await buyer(null)
    const company = await one("select * from save_buyer(null,$1,'{}')",[{agent_id:a,company:'Exemple SA',name:'Exemple SA',status:'warm'}])
    assert.equal(company.personne_kind,'morale')
    const contact = await one("select id,first_name from save_agent(null,jsonb_build_object('owner_id',auth.uid(),'personne_id',$1::uuid))",[y.personne_id])
    assert.equal(contact.first_name,'Ana')
    await db.query("select * from save_agent($1,jsonb_build_object('phone','456'))",[contact.id])
    assert.equal((await one('select phone from buyer_forms where id=$1',[y.id])).phone,'456')
    await db.query('delete from agents where id=$1',[contact.id])
    assert.notEqual(x.personne_id,y.personne_id)
    const other = await buyer(x.personne_id)
    assert.equal(other.personne_id,x.personne_id)
    await buyer(null,x.id,'Ana Maria Test')
    assert.equal((await one('select name from buyer_forms where id=$1',[other.id])).name,'Ana Maria Test')
    const self = await buyer(account.personne_id)
    assert.equal(self.agent_identity,true)
    assert.equal(self.email,account.email)
    await denied(()=>buyer(null,self.id))
    await db.exec("select * from save_agent(auth.uid(),jsonb_build_object('phone','123'))")
    assert.equal((await one('select phone from buyer_forms where id=$1',[self.id])).phone,'123')
    const save = async (id, person, status='draft') => (await one('select save_mandate($1,$2,$3) id',
      [id,{...base,agent_id:a,consultant_agent_id:null,angariador_agent_id:null,status,
        signed_at:status==='signed'?'2026-12-19':null,data:{registo:'test'}},
       {owners:[person],ownerKind:'singular',empresa:{firma:'Demo',representante:{nome:'Test'}}}])).id
    const party = {nome:'Ana',apelidos:'Test',email:'historical@example.invalid',personne_id:x.personne_id}
    const mid = await save(null,party,'signed')
    await db.exec('set constraints all immediate; set constraints all deferred')
    const read = () => one('select * from mandate_forms where id=$1',[mid])
    const form = await read()
    assert.equal(form.seller_links['singular:1'],x.personne_id)
    assert.ok(!('personne_id' in form.data.owners[0]))
    const legal = form.seller_links['coletiva:1']
    assert.equal((await one('select kind from personnes where id=$1',[legal])).kind,'morale')
    await save(mid,{...party,nome:'Correction'},'signed')
    assert.deepEqual((await read()).seller_links,form.seller_links)
    await db.exec('set constraints all immediate; set constraints all deferred')
    assert.equal((await one('select snapshot from mandate_signatures where mandate_id=$1',[mid])).snapshot.data.owners[0].nome,'Ana')
    assert.equal((await one('select name from personnes where id=$1',[x.personne_id])).name,'Ana Maria Test')
    const solo = await save(null,{nome:'Marie',nascimento:'1985-07-14'})
    const individual = await one("select personne_id from vendeurs where mandate_id=$1 and kind='singular'",[solo])
    await save(solo,{nome:'Maria',personne_id:individual.personne_id})
    assert.equal((await one('select first_name from personnes where id=$1',[individual.personne_id])).first_name,'Maria')
    await db.query('delete from buyers where id=$1',[y.id])
    await db.exec('set constraints all immediate; set constraints all deferred')
    assert.equal(await one('select id from personnes where id=$1',[y.personne_id]),undefined)
    await db.exec('reset role')
    await db.exec(require('node:fs').readFileSync('supabase/dev/20261219180000_personne_unique.sql','utf8').replace(/^begin;$/m,'').replace(/^commit;$/m,''))
    await db.exec(require('node:fs').readFileSync('supabase/dev/20261219190000_person_directory.sql','utf8').replace(/^begin;$/m,'').replace(/^commit;$/m,''))
    // Disposable database only. One seller has two buyer searches, but must occupy one row.
    await db.query('update agents set superuser=(id=$1) where owner_id is null',[b])
    const expected = (await one('select count(*)::int as n from personnes')).n
    await login(b)
    const directory = (await db.query('select * from person_directory()')).rows
    assert.equal(directory.length,expected)
    assert.equal(new Set(directory.map(row=>row.personne_id)).size,expected)
    const shared = directory.find(row=>row.personne_id===x.personne_id)
    assert.deepEqual([shared.agent,shared.vendeur,shared.acheteur],[false,true,true])
    assert.equal(directory.find(row=>row.personne_id===account.personne_id).agent,true)
    await login(a)
    await denied(()=>db.exec('select * from person_directory()'))
    await db.exec('reset role; set local role anon')
    await denied(()=>db.exec('select * from person_directory()'))
    await db.exec('reset role')
    console.log('Person directory: multi-role, repeated searches, SuperUser only OK')
    const find = () => one("select * from find_personne(' TEST ', ' aNA ', ' SHARED@example.invalid ')")
    await login(a)
    assert.equal((await find()).personne_id,x.personne_id)
    assert.equal(await one("select * from find_personne('Test','Ana','  ')"),undefined)
    assert.equal(await one("select * from find_personne('Test','Ana','different@example.invalid')"),undefined)
    await db.exec('savepoint duplicate')
    await assert.rejects(buyer(null),{code:'23505'})
    await db.exec('rollback to duplicate; release duplicate')
    assert.equal((await buyer(x.personne_id)).personne_id,x.personne_id)
    await login(b)
    assert.equal(await find(),undefined)
    console.log('Personne uniqueness, explicit reuse and private duplicate checks OK')
    await denied(()=>db.query("insert into agents(owner_id,personne_id) values(auth.uid(),$1)",[x.personne_id]))
    assert.equal(await one('select * from personnes where id=$1',[x.personne_id]),undefined)
    assert.equal(await one('select * from mandate_signatures where mandate_id=$1',[mid]),undefined)
    await denied(()=>db.query("select * from save_buyer(null,jsonb_build_object('agent_id',auth.uid(),'name','Test','personne_id',$1::uuid),'{}')",[x.personne_id]))
    await denied(()=>db.exec("update personnes set name='test'"))
    await db.exec('reset role; set local role anon')
    await denied(()=>db.exec('select * from personnes'))
    assert.ok(await one('select name from agent_forms where owner_id is null limit 1'))
    assert.equal(await one('select * from agent_forms where owner_id is not null'),undefined)
    console.log('Normalized roles, company, signatures, independent duplicates, owner isolation, cleanup OK')
  } finally { await db.exec('rollback; reset role') }
}
