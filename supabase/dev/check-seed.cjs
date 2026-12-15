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
await db.exec(seed);
await db.exec(seed);
for (const [table, expected] of Object.entries({
  agents:2, profiles:2, properties:4, buyers:3, colleagues:1, matches:1, property_mandates:1, property_documents:1
})) {
  const count = (await db.query('select count(*) as n from public.' + table)).rows[0].n;
  assert.equal(Number(count), expected, table);
  console.log(table, count);
}
await db.close()})().catch(e=>{console.error(e.message,e.position,e.where);process.exit(1)})
