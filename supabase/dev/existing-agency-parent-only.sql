-- Only an existing network can be selected. NULL explicitly detaches an agency.
create or replace function criteria_private.set_agency_parent(p_agency uuid, p_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare parent uuid;
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege; end if;
  if p_name is not null then
    select id into parent from public.agences_meres where name=p_name for key share;
    if not found then
      raise exception using errcode='22023', message='Agence mère inconnue. Rechargez la liste.';
    end if;
  end if;
  update public.agences_immo set agence_mere_id=parent where id=p_agency;
  if not found then raise exception 'Agence inconnue'; end if;
  return parent;
end $$;
