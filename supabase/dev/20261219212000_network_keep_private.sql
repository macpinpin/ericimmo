-- DEV only. The gateway is the only caller of network_action.
begin;
set local lock_timeout='5s';
do $$ begin
 if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
 then raise exception 'Cible DEV requise'; end if;
end $$;

create or replace function criteria_private.release_personne() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='agents' and tg_op='UPDATE' then
    if old.owner_id is not null and new.owner_id is null then return null; end if;
  end if;
  delete from public.personnes p where p.id=old.personne_id
    and not exists(select from public.agents where personne_id=p.id)
    and not exists(select from public.buyers where personne_id=p.id)
    and not exists(select from public.vendeurs where personne_id=p.id);
  return null;
end $$;
commit;