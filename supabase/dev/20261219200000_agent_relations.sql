-- DEV only. Expose a limited global directory without opening the underlying tables.
begin;
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;

create function criteria_private.agent_relations()
returns table(agent_id uuid, agent jsonb, collegues jsonb, acheteurs jsonb, vendeurs jsonb)
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select from public.agents a where a.account_id=auth.uid() and a.owner_id is null and a.superuser)
    then raise insufficient_privilege using message='Accès réservé aux SuperUsers'; end if;
  return query
    with identities as materialized (
      select d.personne_id as id, jsonb_build_object('identity_name',d.identity_name,'email',d.email) as contact
      from criteria_private.person_directory() d
    )
    select a.id, p.contact,
      (select jsonb_agg(i.contact order by i.id) from identities i where i.id<>p.id and exists(
        select from public.agents c where c.agency_id=a.agency_id and c.personne_id=i.id)),
      (select jsonb_agg(i.contact order by i.id) from identities i where exists(
        select from public.buyers b where b.agent_id=a.account_id and b.personne_id=i.id)),
      (select jsonb_agg(i.contact order by i.id) from identities i where exists(
        select from public.vendeurs v where v.agent_id=a.account_id and v.personne_id=i.id))
    from public.agents a join identities p on p.id=a.personne_id;
end $$;

create function public.agent_relations()
returns table(agent_id uuid, agent jsonb, collegues jsonb, acheteurs jsonb, vendeurs jsonb)
language sql stable security invoker set search_path='' as $$
  select * from criteria_private.agent_relations()
$$;
revoke execute on function public.agent_relations(),criteria_private.agent_relations() from public,anon;
grant execute on function public.agent_relations(),criteria_private.agent_relations() to authenticated;
notify pgrst,'reload schema';
commit;
