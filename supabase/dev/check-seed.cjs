const fs=require("fs"),{PGlite}=require(process.env.PGTEST || '@electric-sql/pglite');
(async()=>{
const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;
create schema auth;create table auth.users(id uuid primary key,email text);
create function auth.uid() returns uuid language sql as 'select null::uuid';
create function auth.role() returns text language sql as 'select null::text';
create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[],avif_autodetection boolean default false);
create table storage.objects(name text,bucket_id text);
create function storage.foldername(text) returns text[] language sql as 'select null::text[]';`);
const sql=fs.readFileSync('supabase/snapshots/production-2026-12-15.sql','utf8');
await db.exec(sql);
const seed = fs.readFileSync('supabase/dev/seed.sql','utf8');
const assert = require('node:assert/strict');
await assert.rejects(db.exec(seed), /Cible DEV/);
await db.exec("rollback; set ericimmo.seed_target = 'zumzvmeewcdsihecwuck'");
await db.exec("insert into auth.users values(gen_random_uuid(),'vendeur@example.invalid'),(gen_random_uuid(),'acheteur@example.invalid')");
// The historical snapshot still requires profiles before inserting buyers.
await db.exec("insert into profiles(id,bio) select id,'Legacy bio' from agents; update agents set bio='Live bio' where email='vendeur@example.invalid'");
await db.exec(seed);
await db.exec(seed);
for (const [table, expected] of Object.entries({
  agents:2, profiles:2, properties:4, buyers:3, colleagues:1, matches:1, property_mandates:1, property_documents:1
})) {
  const count = (await db.query('select count(*) as n from public.' + table)).rows[0].n;
  assert.equal(Number(count), expected, table);
  console.log(table, count);
}
await db.exec("update colleagues set agency=' Test '");
await db.exec(fs.readFileSync('supabase/dev/20261216_agents_agences.sql','utf8'));
const migrateBuyers=fs.readFileSync('supabase/dev/20261216_buyers_agents.sql','utf8');
await assert.rejects(db.exec(migrateBuyers), /Missing or stale profiles backup/);
await db.exec("rollback");
const before=(await db.query('select * from buyers order by id')).rows;
await db.exec("select set_config('ericimmo.profiles_backup_md5',md5(jsonb_agg(to_jsonb(p) order by id)::text),false) from profiles p");
await db.exec(migrateBuyers);
assert.deepEqual((await db.query('select * from buyers order by id')).rows,before);
assert.equal((await db.query("select to_regclass('public.profiles') as old")).rows[0].old,null);
assert.deepEqual((await db.query("select bio from agents where account_id is not null order by email")).rows.map(r=>r.bio),['Legacy bio','Live bio']);
await assert.rejects(db.exec("insert into buyers(name,agent_id) select 'Contact',id from colleagues"), /foreign key/);
await db.exec(seed);
assert.equal((await db.query('select count(*)::int n from agents')).rows[0].n,3);
await db.exec(`
  create or replace function auth.uid() returns uuid language sql as
    'select current_setting(''app.uid'',true)::uuid';
  grant usage on schema auth to authenticated,anon;
  select set_config('app.uid',agent_id::text,false) from colleagues;
  set role anon;
`);
const count=async table=>Number((await db.query('select count(*) n from '+table)).rows[0].n);
assert.equal(await count('agents'),2);
await db.exec("set role authenticated");
assert.equal(await count('agents'),3);
assert.equal(await count('agences_immo'),1);
await db.exec("insert into colleagues(agent_id,first_name,last_name,agency) values(auth.uid(),'A','B','test')");
assert.equal(await count('agences_immo'),1);
await db.exec("update colleagues set agency=null where first_name='A'");
assert.equal(await count('agents where agency_id is not null'),1);
await db.exec("update agents set agency='Test' where id=auth.uid()");
assert.equal(await count('agents where agency_id is not null'),2);
assert.equal(await count('agences_immo'),1);
await db.exec("update agents set agency_id=null where id=auth.uid()");
assert.equal(await count('agents where agency is not null'),1);
await assert.rejects(db.exec("update agents set owner_id=null where first_name='A'"));
await db.exec("reset role; select set_config('app.uid',(select id::text from agents where owner_id is null and id<>auth.uid()),false); set role authenticated");
assert.equal(await count('colleagues'),0);
assert.equal(await count('agences_immo'),0);
await db.exec("delete from agents");
await db.exec("reset role");
assert.equal(await count('agents'),4);
await require('./check-vendeurs.cjs')(db);
await require('./check-criteria.cjs')(db);
await require('./check-manual-matching.cjs')(db);
await require('./check-transactions.cjs')(db);
await require('./check-mail-db.cjs')(db);
await db.exec(fs.readFileSync('supabase/dev/20261219094829_personnes.sql','utf8'));
console.log('Personnes migration OK');
await require('./check-personnes.cjs')(db);
await assert.rejects(db.exec("update properties set agent_id=(select id from colleagues limit 1)"), /foreign key/);
await db.exec("delete from properties where id in (select property_id from colleagues)");
assert.equal(await count('colleagues where property_id is not null'),0);
const removeSeller="delete from public.agents where id in (select agent_id from colleagues)";
await assert.rejects(db.exec(removeSeller), /buyers_agent_id_fkey/);
await db.exec("update buyers set agent_id=(select account_id from agents where email='acheteur@example.invalid' and account_id is not null) where agent_id in (select agent_id from colleagues)");
await db.exec(removeSeller);
assert.equal(await count('buyers'),3);
assert.equal(await count('agents'),1);
assert.equal(await count('agences_immo'),0);
await db.exec("insert into auth.users values(gen_random_uuid(),'third@example.invalid')");
assert.equal(await count('agents where account_id=id'),2);
await db.exec("select set_config('app.uid',id::text,false) from agents where email='third@example.invalid'; set role authenticated");
await db.exec("insert into buyers(name,agent_id) values ('New buyer',auth.uid())");
assert.equal(await count("buyers where name='New buyer'"),1);
await assert.rejects(db.exec("insert into buyers(name,agent_id) select 'Other',id from agents where id<>auth.uid()"), /row-level security/);
await db.exec("reset role");
await assert.rejects(db.exec("delete from agents where email='third@example.invalid'"), /buyers_agent_id_fkey/);
console.log('Buyer ownership, profile migration and RLS OK');
console.log('Merge, agency and isolation OK');
await db.close()})().catch(e=>{console.error(e.stack);process.exit(1)})
