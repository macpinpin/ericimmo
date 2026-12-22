-- Keep the existing SuperUser checks and private-contact scope of both directories.
create function criteria_private.agency_directory_with_owners()
returns table(agency_id uuid, agency_name text, agent_name text, private_contact boolean,
              parent_name text, owner_name text)
language sql stable security definer set search_path='' as $$
  select d.*, coalesce(nullif(btrim(a.name),''),
    nullif(btrim(concat_ws(' ',a.first_name,a.last_name)),''))
  from criteria_private.grouped_agencies() d
  left join public.agences_immo g on g.id=d.agency_id
  left join public.agent_forms a on a.account_id=g.owner_id and a.owner_id is null
  order by lower(d.parent_name) nulls last, lower(d.agency_name) nulls last,
           d.agency_id, lower(d.agent_name)
$$;

create function public.agency_directory_with_owners()
returns table(agency_id uuid, agency_name text, agent_name text, private_contact boolean,
              parent_name text, owner_name text)
language sql stable set search_path='' as $$
  select * from criteria_private.agency_directory_with_owners()
$$;

-- Filter only this screen. The relations directory still needs every identity.
create function public.non_partner_directory()
returns table(personne_id uuid, identity_name text, email text, agent boolean, vendeur boolean, acheteur boolean)
language sql stable set search_path='' as $$
  select d.* from criteria_private.person_directory() d
  where not exists (select from public.partenaires p where p.personne_id=d.personne_id)
$$;

revoke execute on function criteria_private.agency_directory_with_owners(),
  public.agency_directory_with_owners(), public.non_partner_directory() from public, anon;
grant execute on function criteria_private.agency_directory_with_owners(),
  public.agency_directory_with_owners(), public.non_partner_directory() to authenticated;
