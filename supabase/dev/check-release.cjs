// Only called with the in-memory PGlite fixture.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const read = file => fs.readFileSync('supabase/'+file,'utf8').replaceAll('\r\n','\n')
module.exports = async function checkRelease(db) {
  await db.exec('begin')
  try {
    for(const name of ['20261219111000_normalisation_personnes','20261219180000_personne_unique','20261219190000_person_directory','20261219200000_agent_relations']){
      await db.exec(read('dev/'+name+'.sql').replace(/^begin;$/m,'').replace(/^commit;$/m,''))
    }
    await db.exec(`alter table auth.users add column if not exists email_confirmed_at timestamptz;
      update auth.users set email_confirmed_at=now();
      create or replace function auth.uid() returns uuid language sql as
        'select nullif(current_setting(''request.jwt.claim.sub'', true),'''')::uuid';
      set local ericimmo.release_target='bznztsufkektfabevojb';`)
    const body=read('migrations/20261220_transaction_network.sql').replace(/^begin;$/m,'').replace(/^commit;$/m,'')
    await db.exec(body)
    await db.exec(read('migrations/20261221_agency_choice.sql'))
    assert.equal((await db.query("select has_function_privilege('authenticated','public.network_action(uuid,text,jsonb)','execute') as allowed")).rows[0].allowed,false)
    for (const test of ['check-network','check-exact-commission','check-transaction-rate']) {
      await db.exec('savepoint fixture')
      await db.exec(read('dev/'+test+'.sql').replace(/^begin;$/m,'').replace(/^rollback;$/m,''))
      await db.exec('rollback to fixture; release fixture')
      console.log(test+' OK')
    }
    await db.exec("insert into auth.users(id,email) values(gen_random_uuid(),'regular@example.invalid'); update auth.users set email_confirmed_at=now() where email='regular@example.invalid'")
    assert.equal((await db.query("select count(*)::int as n from public.agent_forms where email='regular@example.invalid'")).rows[0].n,1)
    console.log('Standard signup OK')
  } finally { await db.exec('rollback; reset role') }
}
