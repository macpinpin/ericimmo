-- Run only on DEV, always roll back.
begin;
do $test$
declare
  admin_id uuid;
  a uuid;
  b uuid;
  pid uuid;
  other_person uuid;
  original jsonb;
  details jsonb := '{"kind":"physique","first_name":"Élise","last_name":"Test QA","email":"qa-partner-60eaa70@example.invalid"}';
begin
  select account_id into strict a from public.agent_forms where email='vendeur@example.invalid' and account_id is not null;
  select account_id into strict b from public.agent_forms where email='acheteur@example.invalid' and account_id is not null;
  select account_id into strict admin_id from public.agents where superuser and account_id is not null limit 1;
  select personne_id into strict other_person from public.agents where id=a;
  perform set_config('request.jwt.claim.sub',a::text,true);
  set local role authenticated;
  begin
    perform public.partner_directory();
    raise exception 'Unrestricted directory';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_partner('create',null,details,array[a],null);
    raise exception 'Unrestricted write';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  pid:=public.save_partner('create',null,details,array[a,b,a],null);
  select to_jsonb(d) into strict original from public.partner_directory() d where personne_id=pid and cardinality(agent_ids)=2;
  if exists(select from public.non_partner_directory() where personne_id=pid) then raise exception 'Partner visible'; end if;
  begin
    perform public.save_partner('create',null,details,array[a],null);
    raise exception 'Duplicate accepted';
  exception when raise_exception then if sqlerrm not like '%existe déjà%' then raise; end if; end;
  perform public.save_partner('edit',pid,details||'{"phone":"555"}',array[b],original);
  begin
    perform public.save_partner('edit',pid,null,array[a],original);
    raise exception 'Stale write';
  exception when raise_exception then if sqlerrm not like '%fiche a changé%' then raise; end if; end;
  if not exists(select from public.partner_directory() d where d.personne_id=pid and d.details->>'phone'='555' and d.agent_ids=array[b])
    then raise exception 'Incorrect edit'; end if;
  if exists(select from public.non_partner_directory() where personne_id=other_person) then
    perform public.save_partner('attach',other_person,null,array[b],null);
    if not exists(select from public.partner_directory() d where d.personne_id=other_person and d.shared and d.agent_ids=array[b])
      then raise exception 'Attach failed'; end if;
  end if;
  reset role;
end $test$;
select 'OK' as partner_regression;
rollback;
