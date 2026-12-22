CREATE OR REPLACE FUNCTION criteria_private.release_personne()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if tg_table_name='agents' and tg_op='UPDATE' then
    if old.owner_id is not null and new.owner_id is null then return null; end if;
  end if;
  delete from public.personnes p where p.id=old.personne_id
    and not exists(select from public.agents where personne_id=p.id)
    and not exists(select from public.buyers where personne_id=p.id)
    and not exists(select from public.partenaires where personne_id=p.id)
    and not exists(select from public.vendeurs where personne_id=p.id);
  return null;
end $function$;
create constraint trigger release_partner after delete or update of personne_id on public.partenaires
  deferrable initially deferred for each row execute function criteria_private.release_personne();
