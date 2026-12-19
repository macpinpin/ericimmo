const assert = require('node:assert/strict')
const fs = require('node:fs')

// Only called from check-seed.cjs on the disposable PGlite database. No delivery.
module.exports = async function checkMail(db) {
  const migration = fs.readFileSync('supabase/dev/20261218145353_agent_mail_dev.sql', 'utf8')
  const rows = async (q, args) => (await db.query(q, args)).rows
  const one = async (q, args) => (await rows(q, args))[0]
  const reserve = async (email, kind, dev = true) => (await one(
    'select public.reserve_agent_mail($1,$2,$3) as id', [email,kind,dev])).id
  const login = async uid => {
    await db.exec('reset role')
    await db.query("select set_config('app.uid',$1,true)", [uid])
    await db.exec('set local role authenticated')
  }
  async function denied(sql) {
    await db.exec('savepoint expect_denied')
    try {
      await assert.rejects(db.exec(sql), { code:'42501' })
    } finally {
      await db.exec('rollback to expect_denied; release savepoint expect_denied')
    }
  }

  const sellerEmail = 'vendeur@example.invalid'
  const buyerEmail = 'acheteur@example.invalid'
  const otherEmail = 'ordinary@example.invalid'
  const { seller_agent_id:seller, buyer_agent_id:buyer } = await one('select * from matches')
  await db.exec(`
    create role supabase_auth_admin;
    alter table auth.users add column email_confirmed_at timestamptz;
    update auth.users set email_confirmed_at=now() where email='vendeur@example.invalid';
    set ericimmo.mail_accounts='vendeur@example.invalid,acheteur@example.invalid'
  `)
  const { id:other } = await one('insert into auth.users values(gen_random_uuid(),$1,now()) returning id', [otherEmail])
  // An unconfirmed login and a private contact with its email cannot qualify.
  await assert.rejects(db.exec(migration), /Deux comptes confirmés requis/)
  await db.exec('rollback')
  await db.query('update auth.users set email_confirmed_at=now() where id=$1', [buyer])
  await db.exec(migration)
  await db.exec(fs.readFileSync('supabase/dev/20261218202112_superuser_directory.sql', 'utf8'))
  await db.exec(fs.readFileSync('supabase/dev/20261218205244_matching_weights.sql', 'utf8'))
  await db.exec(fs.readFileSync('supabase/dev/20261218211320_search_visibility.sql', 'utf8'))
  await db.exec(fs.readFileSync('supabase/dev/20261218211934_shared_criteria_management.sql', 'utf8'))
  await db.exec('begin')
  try {
    assert.deepEqual((await rows('select id from agents where superuser')).map(a => a.id).sort(), [seller,buyer].sort())
    await db.exec("insert into auth.users values(gen_random_uuid(),'new-agent@example.invalid',now())")
    assert.equal((await one("select superuser from agents where email='new-agent@example.invalid'")).superuser, false)
    await login(other)
    const profile = await one("update agents set name='Agent test' where id=auth.uid() returning name,superuser")
    assert.deepEqual(profile, { name:'Agent test', superuser:false })
    const contact = await one(`insert into agents(owner_id,first_name,last_name,email)
      values(auth.uid(),'Contact','Local','contact@example.invalid') returning superuser`)
    assert.equal(contact.superuser, false)
    await denied('select * from public.agency_directory()')
    await denied('select * from criteria_private.agency_directory()')
    await denied("select set_search_visible('area',false)")
    await denied("update criteres set search_visible=false")
    await denied("select save_criterion(null,'{}')")
    await denied("select criteria_private.save_criterion('test','{}')")
    assert.ok((await rows('select * from criteres')).length)
    await denied('update agents set superuser=true where id=auth.uid()')
    await denied(`insert into agents(id,email,superuser) values(auth.uid(),'ordinary@example.invalid',true)
      on conflict (id) do update set superuser=true`)
    await login(seller)
    const directory = await rows('select * from agency_directory()')
    assert.ok(directory.some(r=>r.agent_name==='Agent test'))
    assert.ok(!directory.some(r=>r.agent_name==='Contact Local'))
    const def = {label:'Test admin',category:'Tests',kind:'boolean',options:[],property_types:['apartment'],
      on_search:true,on_buyer:true,on_match:true}
    const {code} = await one('select save_criterion(null,$1) code',[def])
    await login(buyer)
    await db.query('select save_criterion($1,$2)',[code,{...def,label:'Test admin modifié'}])
    assert.deepEqual(await one('select label,created_by from criteres where code=$1',[code]),
      {label:'Test admin modifié',created_by:seller})
    await login(other)
    await denied("select save_criterion('" + code + "','{}')")
    await login(seller)
    console.log('Shared criterion edits and original author OK')
    await require('./check-weights.cjs')(db,login,seller,other,code)
    const snapshot = () => rows('select code,on_search,on_buyer,on_match,match_weight from criteres order by code')
    const beforeVisibility = await snapshot()
    await db.query('select set_search_visible($1,false)',[code])
    await db.exec("select set_search_visible('budget',false)")
    assert.deepEqual(await snapshot(),beforeVisibility)
    await db.exec('reset role; set local role anon')
    await denied("select set_search_visible('budget',true)")
    assert.equal((await rows("select * from search_filters where code in ($1,'budget') and search_visible",[code])).length,0)
    assert.ok(await one('select * from criteria_catalog where code=$1',[code]))
    await login(buyer)
    await db.query('select set_search_visible($1,true)',[code])
    await db.exec("select set_search_visible('budget',true)")
    assert.equal((await rows("select * from search_filters where code in ($1,'budget') and search_visible",[code])).length,2)
    console.log('Search visibility, publication, matching and SuperUser permissions OK')
    assert.ok((await rows('select * from agency_directory()')).length)
    await db.exec('reset role; set local role anon')
    await denied('select * from agency_directory()')
    await login(seller)
    console.log('SuperUser directory and criterion privileges OK')
    await denied('update agents set superuser=false where id=auth.uid()')
    await db.exec("update agents set email='profile@example.invalid',contact_email='alias@example.invalid' where id=auth.uid()")

    for (const role of ['authenticated','anon']) {
      await db.exec('set local role ' + role)
      await denied("select public.reserve_agent_mail('ordinary@example.invalid','recovery',false)")
      await denied("select criteria_private.reserve_agent_mail('ordinary@example.invalid','recovery',false)")
      await denied('select * from criteria_private.mail_limits')
      await denied("select public.dev_block_auth_mail('{}')")
    }
    await db.exec('set local role supabase_auth_admin')
    assert.deepEqual((await one("select public.dev_block_auth_mail('{}') as result")).result, {})
    await db.exec('set local role service_role')
    for (const kind of ['recovery','contact','invite','match']) {
      assert.equal(await reserve(otherEmail,kind), null)
      assert.equal(await reserve(otherEmail,kind,false), other)
    }
    for (const email of ['profile@example.invalid','alias@example.invalid','contact@example.invalid']) {
      assert.equal(await reserve(email,'match'), null)
      assert.equal(await reserve(email,'match',false), null)
    }
    assert.equal(await reserve(sellerEmail,'invalid'), null)
    assert.equal(await reserve(sellerEmail.toUpperCase(),'recovery'), seller)
    assert.equal(await reserve(sellerEmail,'recovery'), null)
    assert.equal(await reserve(buyerEmail,'recovery'), buyer)
    assert.equal(await reserve(sellerEmail,'contact'), seller)
    assert.equal(await reserve(sellerEmail,'contact'), null)
    assert.equal(await reserve(sellerEmail,'invite'), seller)
    assert.equal(await reserve(sellerEmail,'invite'), null)
    await db.exec("reset role; update criteria_private.mail_limits set last_request=now()-interval '15 seconds'; set local role service_role")
    assert.equal(await reserve(sellerEmail,'recovery'), null)
    assert.equal(await reserve(sellerEmail,'contact'), seller)
    assert.equal(await reserve(sellerEmail,'invite'), seller)
    await db.exec("reset role; update criteria_private.mail_limits set last_request=now()-interval '2 minutes'; set local role service_role")
    assert.equal(await reserve(sellerEmail,'recovery'), seller)
    await db.exec('reset role')
    await db.query('update auth.users set email_confirmed_at=null where id=$1', [buyer])
    await db.exec('set local role service_role')
    assert.equal(await reserve(buyerEmail,'match'), null)
    assert.equal(await reserve(buyerEmail,'match',false), null)

    // Two new pairs for the same agents should yield two distinct recipients only once.
    await db.exec('reset role; delete from matches')
    await login(buyer)
    await db.query("select public.save_buyer(null,$1,'{}')", [{
      agent_id:buyer, name:'Second test', property_type:'apartment', budget_max:310000, bedrooms_min:2,
    }])
    await login(seller)
    const run = async () => (await one('select public.run_dev_matching() as result')).result
    const first = await run()
    assert.equal(first.matched, 2)
    assert.deepEqual(first.new_agents.sort(), [buyer,seller].sort())
    assert.deepEqual((await run()).new_agents, [])
    await db.exec('reset role; update matches set dev_active=false')
    await login(buyer)
    assert.deepEqual(await run(), { matched:0, updated:2, removed:0, total:2, new_agents:[] })
  } finally {
    await db.exec('rollback; reset role')
    await db.query('delete from auth.users where id=$1', [other])
  }
  console.log('Mail roles, confirmed recipients, rate limits and new match notifications OK')
}
