-- DEV only. Expose a limited global directory without opening the underlying tables.
begin;
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;

create function criteria_private.person_directory()
returns table(personne_id uuid, identity_name text, email text, agent boolean, vendeur boolean, acheteur boolean)
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select from public.agents a where a.account_id=auth.uid() and a.owner_id is null and a.superuser)
    then raise insufficient_privilege using message='Accès réservé aux SuperUsers'; end if;
  return query
    select p.id,
      coalesce(case when p.kind='morale' then nullif(btrim(p.company),'') end,
        case when nullif(btrim(p.last_name),'') is not null and nullif(btrim(p.first_name),'') is not null
          then btrim(p.last_name)||' '||btrim(p.first_name) end,
        nullif(btrim(p.name),''),nullif(btrim(concat_ws(' ',p.last_name,p.first_name)),''),'Nom non renseigné'),
      nullif(btrim(p.email),''),
      exists(select from public.agents a where a.personne_id=p.id),
      exists(select from public.vendeurs v where v.personne_id=p.id),
      exists(select from public.buyers b where b.personne_id=p.id)
    from public.personnes p;
end $$;

create function public.person_directory()
returns table(personne_id uuid, identity_name text, email text, agent boolean, vendeur boolean, acheteur boolean)
language sql stable security invoker set search_path='' as $$
  select * from criteria_private.person_directory()
$$;
revoke execute on function public.person_directory(),criteria_private.person_directory() from public,anon;
grant execute on function public.person_directory(),criteria_private.person_directory() to authenticated;
notify pgrst,'reload schema';
commit;
