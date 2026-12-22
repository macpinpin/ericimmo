-- Load all choices, including agencies without any active member.
create function criteria_private.agency_choices()
returns table(agency_id uuid, agency_name text, parent_id uuid, parent_name text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege; end if;
  return query select g.id,g.name,m.id,m.name from public.agences_immo g
    left join public.agences_meres m on m.id=g.agence_mere_id;
end $$;

create function public.agency_choices()
returns table(agency_id uuid, agency_name text, parent_id uuid, parent_name text)
language sql stable set search_path='' as $$ select * from criteria_private.agency_choices() $$;

-- Apply only the changes made in this dropdown. Any stale choice rolls back the batch.
create function criteria_private.change_parent_agencies(p_parent uuid,p_attach uuid[],p_detach uuid[])
returns integer language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege; end if;
  if p_attach is null or p_detach is null or p_attach && p_detach
    then raise exception 'Sélection invalide.'; end if;
  perform from public.agences_meres where id=p_parent for key share;
  if not found then raise exception 'Cette agence mère n’existe plus.'; end if;
  perform from public.agences_immo where id=any(p_attach || p_detach) order by id for update;
  update public.agences_immo
    set agence_mere_id=case when id=any(p_attach) then p_parent else null end
    where (id=any(p_attach) and agence_mere_id is null)
       or (id=any(p_detach) and agence_mere_id=p_parent);
  get diagnostics changed = row_count;
  if changed<>cardinality(p_attach)+cardinality(p_detach) then
    raise exception 'Les rattachements ont changé. Rouvrez la liste pour vérifier votre sélection.';
  end if;
  return changed;
end $$;

create function public.change_parent_agencies(p_parent uuid,p_attach uuid[],p_detach uuid[])
returns integer language sql set search_path='' as $$
  select criteria_private.change_parent_agencies(p_parent,p_attach,p_detach)
$$;

revoke execute on function public.agency_choices(),criteria_private.agency_choices(),
  public.change_parent_agencies(uuid,uuid[],uuid[]),criteria_private.change_parent_agencies(uuid,uuid[],uuid[])
  from public,anon;
grant execute on function public.agency_choices(),criteria_private.agency_choices(),
  public.change_parent_agencies(uuid,uuid[],uuid[]),criteria_private.change_parent_agencies(uuid,uuid[],uuid[])
  to authenticated;
