-- Visibility in the filter panel is independent of publication and scoring.
begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;

alter table public.criteres add column search_visible boolean not null default true;

create view public.search_filters with (security_invoker=true) as
 select code,label,search_visible from public.criteres
 where (builtin and code in ('type','district','concelho','freguesia','bedrooms','area','budget'))
    or (not builtin and on_search);
revoke all on public.search_filters from public,anon,authenticated;
grant select on public.search_filters to anon,authenticated,service_role;

create function criteria_private.set_search_visible(p_code text,p_visible boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege using message='Accès réservé aux SuperUsers'; end if;
  update public.criteres c set search_visible=p_visible
   where c.code=p_code and p_visible is not null
     and exists(select from public.search_filters f where f.code=c.code);
  if not found then raise exception 'Filtre indisponible' using errcode='22023'; end if;
end $$;
create function public.set_search_visible(p_code text,p_visible boolean)
returns void language sql security invoker set search_path='' as $$
  select criteria_private.set_search_visible(p_code,p_visible)
$$;
revoke execute on function public.set_search_visible(text,boolean),criteria_private.set_search_visible(text,boolean) from public,anon;
grant execute on function public.set_search_visible(text,boolean),criteria_private.set_search_visible(text,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
