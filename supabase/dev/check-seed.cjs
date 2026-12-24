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
await require('./check-normalisation.cjs')(db);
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
{
const residential=fs.readFileSync('supabase/dev/20261222_residential_search.sql','utf8');
await db.exec("reset ericimmo.criteria_target");
await assert.rejects(db.exec(residential), /Cible DEV requise/);
await db.exec("rollback; set ericimmo.criteria_target='zumzvmeewcdsihecwuck'");
const before=await count('criteres');
await db.exec(residential);
const after=await count('criteres');
assert.ok(after>before);
await db.exec(residential);
assert.equal(await count('criteres'),after);
assert.equal(await count("criteres where code like 'res\\_%' and (on_match or match_weight<>0)"),0);
await db.exec('set role anon');
assert.equal(await count("search_filters where code in ('bathrooms','res_floor')"),2);
assert.equal(await count("criteria_catalog where code='res_floor' and cardinality(options)=3"),1);
assert.equal(await count("criteria_catalog where label='Piscine'"),0);
await db.exec('reset role');
await db.exec(fs.readFileSync('supabase/dev/20261223_criterion_screens.sql','utf8'));
await assert.rejects(db.exec("select set_criterion_screen('bedrooms','property',false)"),{code:'42501'});
await db.exec("update agents set superuser=true where email='third@example.invalid'; set role authenticated");
await db.exec("select set_criterion_screen('bedrooms','property',false),set_criterion_screen('budget','match',false),set_criterion_screen('res_floor','search',false)");
assert.equal(await count("criteres where code='bedrooms' and not on_property"),1);
assert.equal(await count("criteres where code='budget' and match_paused and match_weight=30"),1);
assert.equal(await count("search_filters where code='res_floor' and search_visible"),0);
await db.exec("reset role");
const score = async () => (await db.query(`select criteria_private.dev_match_score(
  jsonb_populate_record(null::buyer_forms,'{"budget_max":100,"criteria":{"bathrooms":{"min":2}}}'),
  jsonb_populate_record(null::property_forms,'{"price":500,"bathrooms":1,"criteria":{}}')) score`)).rows[0].score;
assert.equal(await score(),100);
await db.exec("select set_criterion_screen('bathrooms','match',true)");
assert.equal(await score(),0);
await db.exec("select set_criterion_screen('bathrooms','match',false)");
assert.equal(await score(),100);
await db.exec("select set_criterion_screen('budget','match',true)");
assert.equal(await score(),0);
await db.exec(`do $$
declare c public.criteres; pid uuid;
begin
 c.kind:='decimal'; c.unit:='%';
 assert criteria_private.valid_value(c,'12.75',false);
 assert not criteria_private.valid_value(c,'101',false);
 assert not criteria_private.valid_value(c,'{"min":-1}',true);
 assert not criteria_private.valid_value(c,'"55"',false);
 insert into properties(agent_id,title,status,price,location)
 select account_id,'Test','draft',10,'Porto' from agents where email='third@example.invalid' returning id into pid;
 perform criteria_private.write_values(pid,false,'{"type":"villa"}','{"res_garden":true}');
 perform set_criterion_screen('res_garden','property',false);
 perform criteria_private.write_values(pid,false,'{"type":"villa"}','{}');
 assert exists(select from biens_criteres where property_id=pid and code='res_garden' and valeur='true');
end $$;`);
console.log('Residential search catalogue OK');
await db.exec(fs.readFileSync('supabase/dev/20261223_priorities.sql','utf8'));
await db.exec(`do $$
declare b buyer_forms; p property_forms; s record; pid uuid; bid uuid; aid uuid:=auth.uid();
begin
 b.property_types:=array['villa','apartment']; b.budget_max:=200; b.bedrooms_min:=3; b.area_min:=80; b.criteria:='{"res_garden":true}';
 p.type:='apartment'; p.price:=180; p.bedrooms:=4; p.criteria:='{}';
 assert criteria_private.dev_match_score(b,p)=60;
 p.area_utile:=95; p.criteria:='{"res_garden":true}';
 assert criteria_private.dev_match_score(b,p)=100;
 b.priorities:='{"type":1,"budget":2,"bedrooms":3,"res_garden":2,"area":3}';
 p.price:=250; p.priorities:='{"type":3}';
 select * into s from criteria_private.priority_score(b,p);
 assert s.earned=7 and s.possible=9 and s.tie=10;
 b.bedrooms_min:=null; b.area_min:=null; b.criteria:='{}'; b.priorities:=null;
 assert criteria_private.dev_match_score(b,p)=50;
 b.property_types:='{}'; b.budget_max:=null;
 assert criteria_private.dev_match_score(b,p)=0;
 select id into pid from properties where agent_id=aid limit 1;
 select id into bid from buyers where agent_id=aid limit 1;
 assert bid is not null and pid is not null;
 select * into p from public.save_property(pid,jsonb_build_object('agent_id',aid,'title','Test','location','Porto','type','villa','price',150,'status','active','images','[]'::jsonb,'is_offmarket',false,'priorities','{"type":2}'::jsonb),'{}');
 assert p.priorities='{"type":2}'::jsonb;
 select * into b from public.save_buyer(bid,jsonb_build_object('agent_id',aid,'name','New buyer','first_name','New','last_name','buyer','status','cold','property_types','["villa","apartment"]'::jsonb,'priorities','{"type":3}'::jsonb),'{}');
 assert cardinality(b.property_types)=2 and b.priorities='{"type":3}'::jsonb;
 perform criteria_private.run_dev_matching();
 assert exists(select from matches where buyer_id=bid and property_id=pid and dev_active and score=100);
 assert not exists(select from matches where dev_active and priority_ratio<=0.5);
end $$;`);
await db.exec('set role anon');
assert.equal(await count('property_forms where priorities is not null'),0);
assert.equal(await count('property_priorities'),0);
await db.exec('reset role');
console.log('Priorities, multi-type and threshold OK');
await db.exec(fs.readFileSync('supabase/dev/20261223_match_detail.sql','utf8'));
await db.exec(`do $$
declare b buyer_forms; p property_forms; s record; detail jsonb; mid uuid;
begin
 b.property_types:=array['villa','apartment']; b.budget_max:=200; b.bedrooms_min:=3; b.area_min:=80; b.criteria:='{"res_garden":true}';
 p.type:='apartment'; p.price:=180; p.bedrooms:=4; p.criteria:='{}';
 select * into s from criteria_private.priority_score(b,p);
 assert s.earned=9 and s.possible=15 and s.tie=9;
 assert (select count(*)=5 from criteria_private.priority_lines(b,p));
 assert (select obtained=0 and property_value is null from criteria_private.priority_lines(b,p) where criterion='res_garden');
 b.priorities:='{"budget":2,"bedrooms":3}'; p.priorities:='{"budget":3}';
 assert (select obtained=2 and property_level=3 and tie_points=1 and unit_name='€' from criteria_private.priority_lines(b,p) where criterion='budget');
 select id into strict mid from matches where buyer_agent_id=auth.uid() and seller_agent_id=auth.uid() and dev_active limit 1;
 detail:=public.dev_match_detail(mid);
 assert detail->>'earned'='1' and detail->>'possible'='1' and detail->>'tie'='2';
 assert detail#>>'{rows,0,actual}'='villa' and detail#>>'{rows,0,buyerPriority}'='3';
 perform set_config('app.uid',gen_random_uuid()::text,true);
 begin
   perform public.dev_match_detail(mid);
   raise exception 'Unexpected detail access';
 exception when insufficient_privilege then null;
 end;
end $$;`);
await db.exec('set role anon');
await assert.rejects(db.exec("select public.dev_match_detail(gen_random_uuid())"),{code:'42501'});
await db.exec('reset role');
console.log('Match breakdown, weighted totals and permissions OK');
await db.exec(fs.readFileSync('supabase/dev/20261223_partner_match_detail.sql','utf8'));
await db.exec(`do $$
declare mid uuid; seller uuid; buyer_agent uuid:=auth.uid(); pid uuid; detail jsonb; other_side jsonb;
begin
 select account_id into strict seller from agents where account_id<>buyer_agent and owner_id is null limit 1;
 select id,property_id into strict mid,pid from matches where buyer_agent_id=buyer_agent and seller_agent_id=buyer_agent and dev_active limit 1;
 update properties set agent_id=seller where id=pid;
 update matches set seller_agent_id=seller where id=mid;
 detail:=public.dev_match_detail(mid);
 perform set_config('app.uid',seller::text,true);
 other_side:=public.dev_match_detail(mid);
 assert detail=other_side and detail->>'tie'='2';
 assert detail#>>'{rows,0,buyerPriority}'='3' and detail#>>'{rows,0,propertyPriority}'='2';
 assert detail#>>'{rows,0,actual}'='villa' and detail#>'{rows,0,wanted}' @> '["apartment","villa"]'::jsonb;
 assert detail-array['earned','possible','tie','rows']='{}'::jsonb;
 assert (detail#>'{rows,0}')-array['buyerVisible','propertyVisible','code','label','unit','wanted','actual','buyerPriority','propertyPriority','earned','possible']='{}'::jsonb;
 assert detail::text not ilike '%New buyer%';
 perform set_config('app.uid',gen_random_uuid()::text,true);
 begin
   perform public.dev_match_detail(mid);
   raise exception 'Unexpected detail access';
 exception when insufficient_privilege then null;
 end;
end $$;`);
await db.exec('set role anon');
await assert.rejects(db.exec("select public.dev_match_detail(gen_random_uuid())"),{code:'42501'});
await db.exec('reset role');
console.log('Partner scores, both priorities and buyer privacy OK');
await db.exec(fs.readFileSync('supabase/dev/20261223_match_counts.sql','utf8'));
await db.exec(`do $$
declare b buyer_forms; p property_forms; s record; mid uuid;
begin
 b.property_types:=array['villa','apartment']; b.budget_max:=200; b.bedrooms_min:=3; b.area_min:=80; b.criteria:='{"res_garden":true}';
 p.type:='apartment'; p.price:=180; p.bedrooms:=4; p.criteria:='{}'; p.area_utile:=95;
 select * into s from criteria_private.priority_totals(b,p);
 assert s.satisfied=4 and s.total=5 and s.earned=12 and s.possible=15;
 b.priorities:='{"res_garden":3}';
 select * into s from criteria_private.priority_totals(b,p);
 assert s.satisfied=4 and s.total=5 and s.earned=12 and s.possible=13;
 select id into strict mid from matches where buyer_agent_id=auth.uid() and dev_active and criteria_satisfied=1 and criteria_total=1 limit 1;
 update matches set criteria_satisfied=null,criteria_total=null where id=mid;
 perform criteria_private.run_dev_matching();
 assert exists(select from matches where id=mid and criteria_satisfied=1 and criteria_total=1);
 delete from matches where id=mid;
 perform criteria_private.run_dev_matching();
 assert exists(select from matches where buyer_agent_id=auth.uid() and dev_active and criteria_satisfied=1 and criteria_total=1);
end $$;`);
console.log('Match counts, weighted score, refresh and insert OK');
await db.exec(fs.readFileSync('supabase/dev/20261224115847_dev_buyer_only_priorities.sql','utf8'));
await db.exec(`do $$
declare p property_forms; mid uuid; detail jsonb;
begin
 perform set_criterion_screen('res_garden','property',true);
 select * into strict p from public.save_property(null,jsonb_build_object('agent_id',auth.uid(),'title','Test','location','Porto','type','villa','price',150,'status','active','images','[]'::jsonb,'is_offmarket',false,'priorities','{"type":2}'::jsonb),'{"res_garden":true}');
 assert p.priorities is null and p.criteria->>'res_garden'='true','property values';
 select * into strict p from public.save_property(p.id,jsonb_build_object('agent_id',auth.uid(),'title','Test','location','Porto','type','villa','price',150,'status','active','images','[]'::jsonb,'is_offmarket',false),'{"res_garden":false}');
 assert p.criteria->'res_garden'='false'::jsonb,'unchecked property value';
 perform criteria_private.run_dev_matching();
 assert not exists(select from matches where property_tie is not null),'tie';
 select id into strict mid from matches where dev_active and buyer_agent_id=auth.uid() limit 1;
 detail:=public.dev_match_detail(mid);
 assert not (detail ? 'tie') and (detail->'rows'->0) ? 'buyerPriority',detail;
 assert not exists(select from jsonb_array_elements(detail->'rows') r where r ? 'propertyPriority');
end $$;`);
console.log('Buyer-only priorities OK');
await db.exec(`do $$
declare b buyer_forms; p property_forms; s record; payload jsonb;
begin
 select * into strict b from buyer_forms where agent_id=auth.uid() limit 1;
 payload:=jsonb_build_object('agent_id',auth.uid(),'name','New buyer','first_name','New','last_name','buyer','status','cold','property_types','["villa"]'::jsonb);
 p.type:='villa'; p.criteria:='{"res_garden":false}';
 select * into strict b from public.save_buyer(b.id,payload||'{"priorities":{"res_garden":2}}'::jsonb,'{"res_garden":true}');
 select * into s from criteria_private.priority_totals(b,p);
 assert s.total=2 and s.satisfied=1 and s.possible=5 and s.earned=3,'checked garden';
 select * into strict b from public.save_buyer(b.id,payload||'{"priorities":{}}'::jsonb,'{}');
 assert not (b.criteria ? 'res_garden') and not (b.priorities ? 'res_garden');
 select * into s from criteria_private.priority_totals(b,p);
 assert s.total=1 and s.satisfied=1 and s.possible=3 and s.earned=3,'unchecked garden';
end $$;`);
console.log('Unchecked buyer criterion excluded from points and counts OK');
await db.exec(`do $$
declare mid uuid; previous text;
begin
 perform criteria_private.run_dev_matching();
 select id into strict mid from matches where buyer_agent_id=auth.uid() and dev_active limit 1;
 foreach previous in array array['seen','dismissed'] loop
   update matches set status=previous,dev_active=false where id=mid;
   perform criteria_private.run_dev_matching();
   assert exists(select from matches where id=mid and dev_active and status=previous),'status lost on recalculation';
 end loop;
end $$;`);
console.log('Seen and ignored matches keep their status after reactivation OK');
}
await db.close()})().catch(e=>{console.error(e.stack);process.exit(1)})
