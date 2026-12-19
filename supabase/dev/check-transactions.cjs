const assert = require('node:assert/strict')
const fs = require('node:fs')

// Only run in the disposable PGlite database built by check-seed.cjs.
module.exports = async function checkTransactions(db) {
  const rows = async (q, args) => (await db.query(q, args)).rows
  const one = async (q, args) => (await rows(q, args))[0]
  const login = async uid => {
    await db.exec('reset role')
    await db.query("select set_config('app.uid',$1,false)", [uid])
    await db.exec('set role authenticated')
  }
  // Recover the enclosing fixture transaction after each intentional SQL error.
  async function denied(operation) {
    await db.exec('savepoint expect_error')
    try {
      await assert.rejects(operation, error => typeof error.code === 'string' && error.code.length === 5)
    } finally {
      await db.exec('rollback to expect_error; release savepoint expect_error')
    }
  }

  const match = await one('select * from matches where dev_active')
  const { seller_agent_id: seller, buyer_agent_id: partner, property_id: property, buyer_id: prospect } = match
  const own = (await one('select id from buyers where agent_id=$1', [seller])).id
  const unrelated = (await one('select id from buyers where agent_id=$1 and id<>$2', [partner,prospect])).id
  const ownerName = (await one('select name from agents where id=$1', [seller])).name
  const parties = { ownerKind:'singular', owners:[{nome:'Test',apelidos:'Mandat'}], empresa:{} }
  const old = {
    contract_type:'exclusivo', business_type:'compra', price:285000,
    liens_free:true, commission_type:'percentage', commission_percentage:5,
    payment_full_at_deed:true, contract_duration_months:6,
    status:'signed', signed_at:'2026-12-01', updated_at:'2026-12-01T10:00:00Z',
    lister_name:'Noé Test', lister_email:'acheteur@example.invalid',
    data:{ consultor:ownerName, angariador:{ nome:'Noé Test',email:'acheteur@example.invalid' },
      contratEditado:{html:'Document historique',at:'2026-12-01'} },
  }
  const saveMandate = async (id, values) => (await one(
    'select save_mandate($1,$2::jsonb,$3::jsonb) id', [id,values,parties])).id
  const form = id => one('select * from mandate_forms where id=$1', [id])

  // Exercise an existing signed CMI whose
  // lister email occurs on both a private contact and a login account.
  await login(seller)
  const legacy = await saveMandate(null, old)
  const before = await form(legacy)
  const known = { ...old, lister_name:ownerName, lister_email:'vendeur@example.invalid',
    data:{consultor:'Autre consultant',angariador:{nome:ownerName,email:'vendeur@example.invalid'}} }
  const exact = await saveMandate(null,known)
  const exempt = await saveMandate(null,{...known,data:{...known.data,angariadorNA:true}})
  await db.exec('reset role')
  const historicalRows = () => one(`select
    (select jsonb_agg(to_jsonb(m)-'consultant_agent_id'-'angariador_agent_id' order by id)
      from property_mandates m) as mandates,
    (select jsonb_agg(to_jsonb(v) order by mandate_id,kind,position) from vendeurs v) as sellers,
    (select jsonb_agg(to_jsonb(d) order by id) from property_documents d) as docs,
    (select jsonb_agg(to_jsonb(p) order by id) from property_forms p) as properties,
    (select jsonb_agg(to_jsonb(b) order by id) from buyer_forms b) as buyers,
    (select jsonb_agg(to_jsonb(m) order by id) from matches m) as matches,
    (select jsonb_agg(to_jsonb(a) order by id) from agents a) as agents`)
  const initialRows = await historicalRows()
  await db.exec(fs.readFileSync('supabase/dev/20261218_transactions.sql', 'utf8'))
  assert.deepEqual(await historicalRows(), initialRows)
  await db.exec('begin')
  try {
    const { id: outsider } = await one("insert into auth.users values(gen_random_uuid(),'third-sale@example.invalid') returning id")
    await login(partner)
    const hidden = await one(`insert into agents(owner_id,first_name,last_name,name)
      values(auth.uid(),'Private','Partner','Private Partner') returning id`)
    const partnerInfo = await one(`update agents set agency='Agence B',name='Partenaire B'
      where id=auth.uid() returning name,agency_id,agency`)

    await login(seller)
    const { consultant_agent_id, angariador_agent_id, ...historical } = await form(legacy)
    assert.deepEqual(historical, before)
    assert.equal(consultant_agent_id, seller)
    assert.equal(angariador_agent_id, null)
    assert.equal((await form(exact)).consultant_agent_id, null)
    assert.equal((await form(exact)).angariador_agent_id, seller)
    assert.equal((await form(exempt)).angariador_agent_id, null)
    const contact = await one(`insert into agents(owner_id,first_name,last_name,name,agency)
      values(auth.uid(),'Contact','Local','Contact Local','Agence C') returning id,agency_id`)
    const linked = {
      ...old, status:'draft', signed_at:null, consultant_agent_id:seller, angariador_agent_id:contact.id,
      data:{consultor:ownerName,angariador:{nome:'Contact Local'}},
      lister_name:'Contact Local',lister_email:null,
    }
    const mid = await saveMandate(null, linked)
    const original = await form(mid)
    assert.equal(original.consultant_agent_id, seller)
    assert.equal(original.angariador_agent_id, contact.id)
    assert.deepEqual(original.data.owners, parties.owners)
    await denied(() => db.query('update property_mandates set consultant_agent_id=$1 where id=$2', [hidden.id,mid]))
    await denied(() => saveMandate(mid, {...linked, consultant_agent_id:hidden.id}))
    await denied(() => saveMandate(mid, {...linked, angariador_agent_id:hidden.id}))
    assert.deepEqual(await form(mid), original)
    // Older clients omit the links. Only an explicit change may clear them.
    const { consultant_agent_id: cid, angariador_agent_id: aid, ...olderClient } = linked
    await saveMandate(mid, olderClient)
    assert.equal((await form(mid)).consultant_agent_id, cid)
    assert.equal((await form(mid)).angariador_agent_id, aid)
    await saveMandate(mid, {...linked, data:{...linked.data,angariadorNA:true}})
    assert.equal((await form(mid)).angariador_agent_id, null)
    await saveMandate(mid, linked)

    const sale = { mandate_id:mid, buyer_id:prospect, sale_price:275000, sale_date:'2026-12-16',
      commission_total:100.01, status:'completed' }
    const parts = [
      {agent_id:seller, role:'seller_agent', commission_percentage:33.33},
      {agent_id:partner, role:'buyer_agent', commission_percentage:33.33},
      {agent_id:contact.id, role:'angariador', commission_percentage:33.34},
    ]
    const save = async (id, values, agents=parts) => (await one(
      'select save_transaction($1,$2::jsonb,$3::jsonb) id',
      [id, JSON.stringify(values), JSON.stringify(agents)])).id
    const read = id => one('select *, updated_at::text as version from transactions where id=$1', [id])
    const members = id => rows('select * from transactions_agents where transaction_id=$1 order by position', [id])
    await denied(() => save(null,{...sale,buyer_id:own}))
    await db.query('update property_mandates set property_id=$1 where id=$2', [property,mid])
    // A legitimate match allows a reference but no read access to a partner's buyer.
    assert.equal(await one('select id from buyers where id=$1', [prospect]), undefined)
    await denied(() => save(null, {...sale,buyer_id:unrelated}))
    await denied(() => save(null, sale, [{...parts[0],agent_id:hidden.id,commission_percentage:100}]))
    await db.exec('reset role; update matches set dev_active=false')
    await login(seller)
    await denied(() => save(null,sale))
    await db.exec('reset role; update matches set dev_active=true')
    await login(seller)
    assert.deepEqual(await rows('select id from transactions'), [])

    const cancelled = await save(null,{...sale,status:'draft'},[
      {...parts[0],commission_percentage:60},
      {...parts[0],role:'consultant',commission_percentage:40},
    ])
    assert.equal((await members(cancelled)).length,2)
    const cancel = { ...sale, status:'cancelled', updated_at:(await read(cancelled)).version }
    await save(cancelled,cancel)
    const archived = await read(cancelled)
    assert.equal(archived.status,'cancelled')
    assert.deepEqual((await members(cancelled)).map(m=>m.role), ['seller_agent','consultant'])
    await denied(() => save(cancelled, {...sale,updated_at:archived.version}))

    const draftId = await save(null,{mandate_id:mid,status:'draft',commission_total:0},[])
    const initial = await read(draftId)
    assert.equal(initial.status, 'draft')
    assert.equal(initial.buyer_id, null)
    const draft = { ...sale, buyer_id:own, status:'draft', updated_at:initial.version }
    assert.equal(await save(draftId,draft,parts.slice(0,2)), draftId)
    const saved = await read(draftId)
    assert.equal(saved.buyer_id, own)
    const draftMembers = await members(draftId)
    assert.equal(draftMembers.length,2)
    const final = { ...sale, updated_at:saved.version }
    // A participant can read only their own allocation and cannot edit the
    // owner's draft even with its correct optimistic-lock timestamp.
    await login(partner)
    assert.equal(await read(cancelled), undefined)
    assert.deepEqual(await members(cancelled), [])
    assert.equal((await read(draftId)).status, 'draft')
    assert.deepEqual(await members(draftId), [draftMembers[1]])
    assert.equal(await one('select id from buyer_forms where id=$1', [own]), undefined)
    await denied(() => save(draftId, final))
    await denied(() => save(draftId, {...final,status:'cancelled'}))
    await login(seller)
    await denied(() => save(draftId, {...final,updated_at:null}))
    assert.notEqual(saved.version, initial.version)
    await denied(() => save(draftId, {...final,updated_at:initial.version}))
    for (const bad of [{buyer_id:null},{sale_price:0},{sale_price:1.123},{sale_date:null},{commission_total:-1},{commission_total:1.111}]) {
      await denied(() => save(draftId, {...final,...bad}))
    }
    for (const bad of [
      [], parts.slice(0,2), [...parts,{...parts[0],role:'consultant',commission_percentage:0.01}],
      [{...parts[0],commission_percentage:50},{...parts[0],commission_percentage:50}],
      [{...parts[0],role:'invalid',commission_percentage:100}],
      [{...parts[0],commission_percentage:49.999},{...parts[1],commission_percentage:50.001}],
    ]) await denied(() => save(draftId, final, bad))
    assert.deepEqual(await read(draftId), saved)
    assert.deepEqual(await members(draftId), draftMembers)
    assert.equal(await save(draftId,final),draftId)
    const closed = await read(draftId)
    const snapshots = await members(draftId)
    assert.equal(closed.status, 'completed')
    assert.equal(closed.buyer_id, prospect)
    // Cumulative percentages round to 33.33, 66.67 and 100.01 euros.
    assert.deepEqual(snapshots.map(m=>Number(m.commission_amount)), [33.33,33.34,33.34])
    assert.equal(snapshots[1].agent_name,partnerInfo.name)
    assert.equal(snapshots[1].agency_id,partnerInfo.agency_id)
    assert.equal(snapshots[1].agency_name,partnerInfo.agency)
    assert.equal(snapshots[2].agency_id,contact.agency_id)
    await denied(() => save(null,sale))
    await denied(() => save(draftId,{...draft,updated_at:closed.version}))
    await denied(() => db.query('update property_mandates set property_id=null where id=$1',[mid]))
    await denied(() => db.query('delete from properties where id=$1',[property]))
    await denied(() => db.query('delete from property_mandates where id=$1',[mid]))
    await denied(() => db.query('delete from agents where id=$1',[contact.id]))

    for (const table of ['transactions','transactions_agents']) {
      await denied(() => db.exec('insert into '+table+' select * from '+table+' where false'))
      await denied(() => db.exec('delete from '+table))
    }
    await denied(() => db.exec('update transactions set commission_total=1'))
    await denied(() => db.exec('update transactions_agents set commission_percentage=0'))

    await login(partner)
    assert.equal(await form(mid),undefined)
    assert.equal((await read(draftId)).id, draftId)
    assert.deepEqual(await members(draftId), [snapshots[1]])
    await denied(() => save(null,{...sale,status:'draft'}))
    await denied(() => db.query('delete from buyers where id=$1', [prospect]))
    await db.exec("update agents set name='Nouveau nom',agency='Autre agence' where id=auth.uid()")
    await login(seller)
    assert.deepEqual(await members(draftId), snapshots)
    assert.deepEqual(await read(draftId), closed)
    assert.deepEqual((await form(mid)).data, original.data)
    assert.deepEqual((await form(legacy)).data, before.data)

    await login(outsider)
    assert.equal(await read(draftId),undefined)
    assert.deepEqual(await members(draftId),[])
    await denied(() => save(null,{...sale,status:'draft'},[]))
    await db.exec('set role anon')
    await denied(() => read(draftId))
    await denied(() => members(draftId))
    await denied(() => save(null,sale))
  } finally {
    await db.exec('rollback; reset role')
    await db.query('delete from property_mandates where id in ($1,$2,$3)',[legacy,exact,exempt])
  }
  console.log('Transaction roles, commission rounding, CMI history, buyer privacy and agency snapshots OK')
}
