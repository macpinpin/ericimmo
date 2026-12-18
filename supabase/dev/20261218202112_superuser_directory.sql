begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;

comment on column public.agents.superuser is 'DEV : messagerie, gestion du catalogue et annuaire des agences. Aucun droit supplémentaire sur les dossiers.';

create or replace function criteria_private.save_criterion(p_code text,p_definition jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
  aid uuid := auth.uid();
  k text := coalesce(p_code,'custom_'||replace(gen_random_uuid()::text,'-',''));
  d public.criteres;
  old_c public.criteres;
  opts jsonb := coalesce(p_definition->'options','[]'::jsonb);
begin
  if aid is null or not exists(select 1 from public.agents where account_id=aid and superuser and owner_id is null) then
    raise insufficient_privilege using message='Accès réservé aux SuperUsers'; end if;
  select * into d from jsonb_populate_record(null::public.criteres,p_definition);
  d.label := btrim(d.label);
  d.category := btrim(d.category);
  if p_code is not null then
    select * into strict old_c from public.criteres where code=k and created_by=aid and not builtin for update;
    if d.kind is distinct from old_c.kind then raise exception 'Le format doit être conservé'; end if;
    if d.on_search and not old_c.on_search and exists(select 1 from public.biens_criteres where code=k)
      then raise exception 'Des valeurs privées existent déjà pour ce critère.'; end if;
  end if;
  if jsonb_typeof(opts)<>'array' or jsonb_array_length(opts)>50
    or (d.kind in ('single','multiple'))<>(jsonb_array_length(opts)>0)
    or exists(select 1 from jsonb_array_elements(opts) e where jsonb_typeof(e)<>'string')
    or exists(select 1 from public.criteres_options o where o.code=k and not opts ? o.label)
    then raise exception 'Liste de choix invalide ou incomplète'; end if;
  insert into public.categories_criteres values(d.category) on conflict do nothing;
  if p_code is null then
    insert into public.criteres(code,label,category,kind,unit,property_types,on_search,on_buyer,on_match,created_by)
     values(k,d.label,d.category,d.kind,d.unit,d.property_types,d.on_search,d.on_buyer,d.on_match,aid);
  else
    update public.criteres set label=d.label, category=d.category, unit=d.unit,property_types=d.property_types,
      on_search=d.on_search,on_buyer=d.on_buyer,on_match=d.on_match where code=k and created_by=aid;
    delete from public.criteres_options where code=k;
  end if;
  insert into public.criteres_options select k,value,ordinality from jsonb_array_elements_text(opts) with ordinality;
  return k;
end $$;

-- Return only names, retaining each owner's private contacts within their scope.
create function criteria_private.agency_directory()
returns table(agency_id uuid, agency_name text, agent_name text, private_contact boolean)
language plpgsql stable security definer set search_path='' as $$
declare uid uuid := auth.uid();
begin
  if not exists(select from public.agents where account_id=uid and owner_id is null and superuser) then
    raise insufficient_privilege using message='Accès réservé aux SuperUsers';
  end if;
  return query
    select g.id,g.name,case when a.id is not null then
      coalesce(nullif(btrim(a.name),''),nullif(btrim(concat_ws(' ',a.first_name,a.last_name)),''),'Nom non renseigné') end,
      a.owner_id is not null
    from public.agences_immo g full join
      (select * from public.agents where owner_id is null or owner_id=uid) a on a.agency_id=g.id
    order by lower(g.name) nulls last,g.id,3;
end $$;

create function public.agency_directory()
returns table(agency_id uuid, agency_name text, agent_name text, private_contact boolean)
language sql stable security invoker set search_path='' as $$
  select * from criteria_private.agency_directory()
$$;
revoke execute on function public.agency_directory(),criteria_private.agency_directory() from public,anon;
grant execute on function public.agency_directory(),criteria_private.agency_directory() to authenticated;
commit;
