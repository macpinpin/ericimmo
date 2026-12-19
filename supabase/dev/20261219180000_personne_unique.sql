-- DEV only. Keep the original spelling, including accents. Unknown fields stay distinct.
begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;

create function criteria_private.identity_key(v text) returns text
language sql immutable strict parallel safe set search_path='' as $$
  select nullif(lower(btrim(regexp_replace(v,'[[:space:]]+',' ','g'))),'')
$$;
revoke all on function criteria_private.identity_key(text) from public,anon;
grant execute on function criteria_private.identity_key(text) to authenticated,service_role;

-- NULLs are distinct. Also covers updates and simultaneous saves from different portfolios.
create unique index personnes_nom_prenom_email_unique on public.personnes (
  criteria_private.identity_key(last_name),
  criteria_private.identity_key(first_name),
  criteria_private.identity_key(email)
);

-- Never reveal an identifier from a different portfolio. The existing RLS also applies.
create function public.find_personne(p_last_name text,p_first_name text,p_email text)
returns table(personne_id uuid,has_agent boolean)
language sql stable security invoker set search_path='' as $$
  select p.id,exists(select from public.agents a where a.personne_id=p.id)
  from public.personnes p
  where p.owner_id=auth.uid() and p.kind='physique'
    and criteria_private.identity_key(p.email)=criteria_private.identity_key(p_email)
    and criteria_private.identity_key(p_first_name) is not null
    and criteria_private.identity_key(p_last_name) is not null
    and ((criteria_private.identity_key(p.last_name)=criteria_private.identity_key(p_last_name)
      and criteria_private.identity_key(p.first_name)=criteria_private.identity_key(p_first_name))
    or (criteria_private.identity_key(p.first_name) is null and criteria_private.identity_key(p.last_name) is null
      and criteria_private.identity_key(p.name)=criteria_private.identity_key(p_first_name||' '||p_last_name)))
  order by criteria_private.identity_key(p.last_name) is null,p.id
  limit 1
$$;
revoke all on function public.find_personne(text,text,text) from public,anon;
grant execute on function public.find_personne(text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
