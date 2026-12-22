-- PostgreSQL must also reject a delete racing with a new attachment.
alter table public.agences_immo
  drop constraint agences_immo_agence_mere_id_fkey,
  add constraint agences_immo_agence_mere_id_fkey foreign key (agence_mere_id)
    references public.agences_meres(id) on delete restrict;

create function criteria_private.parent_directory()
returns table(parent_id uuid, name text, agencies text[])
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege; end if;
  return query
    select m.id, m.name, array(select g.name from public.agences_immo g
      where g.agence_mere_id=m.id order by lower(g.name),g.id)
    from public.agences_meres m;
end $$;

create function public.parent_directory()
returns table(parent_id uuid, name text, agencies text[])
language sql stable set search_path='' as $$ select * from criteria_private.parent_directory() $$;

create function criteria_private.manage_agency_parent(p_action text, p_id uuid, p_name text, p_previous text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  label text := btrim(regexp_replace(p_name,'[[:space:]]+',' ','g'));
  result uuid;
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege; end if;
  if p_action in ('create','rename') and (label is null or length(label) not between 1 and 150)
    then raise exception 'Saisissez un nom de 1 à 150 caractères.'; end if;
  if p_action='create' and p_id is null then
    insert into public.agences_meres(name) values(label) returning id into result;
  elsif p_action='rename' then
    update public.agences_meres set name=label where id=p_id and name=p_previous returning id into result;
  elsif p_action='delete' then
    delete from public.agences_meres where id=p_id and name=p_previous returning id into result;
  else
    raise exception 'Action inconnue.';
  end if;
  if result is null then raise exception 'Cette agence mère a été modifiée ou supprimée. Rechargez la page.'; end if;
  return result;
exception when unique_violation then
  raise exception 'Une agence mère porte déjà ce nom.';
when foreign_key_violation then
  raise exception using errcode='23503', message='Impossible de supprimer cette agence mère tant que des agences y sont rattachées.';
end $$;

create function public.manage_agency_parent(p_action text, p_id uuid, p_name text, p_previous text)
returns uuid language sql set search_path='' as $$
  select criteria_private.manage_agency_parent(p_action,p_id,p_name,p_previous)
$$;

revoke execute on function public.parent_directory(),criteria_private.parent_directory(),
  public.manage_agency_parent(text,uuid,text,text),criteria_private.manage_agency_parent(text,uuid,text,text)
  from public,anon;
grant execute on function public.parent_directory(),criteria_private.parent_directory(),
  public.manage_agency_parent(text,uuid,text,text),criteria_private.manage_agency_parent(text,uuid,text,text)
  to authenticated;
