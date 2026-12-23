begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;

alter table public.criteres add column match_paused boolean not null default false;
update public.criteres set on_buyer=true, on_search=true,
 search_visible=case when code='bathrooms' then search_visible else false end
 where builtin and code in ('bathrooms','plot','ano_construcao','area_utile','area_bruta_privativa','area_bruta_dependente');

create or replace view public.search_filters with (security_invoker=true) as
 select code,label,search_visible from public.criteres
 where on_search or (builtin and code in ('budget','district','concelho','freguesia'));

-- Les champs natifs ont déjà une saisie dédiée sur la fiche du bien.
create or replace view public.criteria_catalog with (security_invoker=true) as
 select c.code,c.label,c.category,c.kind,c.unit,c.property_types,
 c.on_property and not c.builtin as on_property,
 c.on_search and c.code <> 'bathrooms' as on_search,c.on_buyer,c.on_match and not c.match_paused as on_match,
 c.created_by,array(select o.label from public.criteres_options o where o.code=c.code order by o.position) as options,c.builtin
 from public.criteres c where not c.builtin or c.code in ('bathrooms','plot','ano_construcao','area_utile','area_bruta_privativa','area_bruta_dependente');

create function criteria_private.set_criterion_screen(p_code text,p_screen text,p_enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
 then raise insufficient_privilege using message='Accès réservé aux SuperUsers'; end if;
 perform pg_advisory_xact_lock(73017,1);
 if p_screen='search' then
   perform criteria_private.set_search_visible(p_code,p_enabled);
   return;
 elsif p_screen='property' then
   update public.criteres set on_property=p_enabled where code=p_code and
    (not builtin or code='bedrooms' or code in ('bathrooms','plot','ano_construcao','area_utile','area_bruta_privativa','area_bruta_dependente'));
 elsif p_screen='match' then
   update public.criteres set on_match=true, match_paused=not p_enabled
    where code=p_code and on_buyer and (on_match or p_enabled);
 else raise exception 'Écran invalide';
 end if;
 if not found then raise exception 'Critère indisponible'; end if;
end $$;
create function public.set_criterion_screen(p_code text,p_screen text,p_enabled boolean)
returns void language sql security invoker set search_path='' as $$
 select criteria_private.set_criterion_screen(p_code,p_screen,p_enabled)
$$;
revoke execute on function public.set_criterion_screen(text,text,boolean),criteria_private.set_criterion_screen(text,text,boolean) from public,anon;
grant execute on function public.set_criterion_screen(text,text,boolean),criteria_private.set_criterion_screen(text,text,boolean) to authenticated;

create or replace view public.buyer_forms with (security_invoker=true) as
 select b.id,b.agent_id,p.name,p.email,p.phone,p.nationality,p.birthday,b.source,b.budget_min,b.budget_max,
   b.district,b.concelho,b.freguesia,b.status,b.notes,b.first_contact,b.last_contact,b.created_at,
   b.contact_synced_at,p.first_name,p.last_name,p.company, f.core->>'type' as property_type,(f.core#>>'{bedrooms,min}')::integer as bedrooms_min,
   (f.core#>>'{area,min}')::numeric as area_min,(f.core#>>'{area,max}')::numeric as area_max,
   coalesce(f.extra,'{}'::jsonb) as criteria,
   b.personne_id,p.kind as personne_kind,exists(select from public.agents a where a.personne_id=p.id) as agent_identity,
   exists(select from public.buyers other where other.personne_id=p.id and other.id<>b.id) as shared_identity
 from public.buyers b join public.personnes p on p.id=b.personne_id and p.owner_id=b.agent_id cross join lateral (
   select jsonb_object_agg(v.code,v.valeur) filter(where c.builtin) as core,
          jsonb_object_agg(v.code,v.valeur) filter(where not c.builtin or c.code in ('bathrooms','plot','ano_construcao','area_utile','area_bruta_privativa','area_bruta_dependente')) as extra
   from public.acheteurs_criteres v join public.criteres c using(code) where v.buyer_id=b.id
 ) f;

create or replace function criteria_private.valid_value(c public.criteres,v jsonb,buyer boolean)
returns boolean language plpgsql stable set search_path='' as $$
declare n jsonb;
begin
  if c.kind in ('integer','decimal','year') then
    if buyer then
      if jsonb_typeof(v)<>'object' or v='{}' or v-'min'-'max'<>'{}'
         or (v->'min')>(v->'max') then return false; end if;
    else
      if jsonb_typeof(v)<>'number' then return false; end if;
      v := jsonb_build_object('value',v);
    end if;
    for n in select value from jsonb_each(v) loop
      if jsonb_typeof(n)<>'number' or (c.kind<>'decimal' and (n::numeric<>trunc(n::numeric)
        or n::numeric not between -2147483648 and 2147483647))
        or (c.unit='%' and n::numeric not between 0 and 100)
        or (c.builtin and n::numeric<0)
        or (c.kind='year' and n::numeric not between 1 and 9999) then return false; end if;
    end loop;
    return true;
  elsif c.kind='boolean' then return jsonb_typeof(v)='boolean';
  elsif c.kind='text' then return jsonb_typeof(v)='string' and length(v#>>'{}') between 1 and 500;
  elsif c.kind='single' then
    return jsonb_typeof(v)='string' and exists(
      select 1 from public.criteres_options o where o.code=c.code and o.label=v#>>'{}');
  elsif c.kind='multiple' and jsonb_typeof(v)='array' then
    return jsonb_array_length(v) between 1 and 50 and not exists(
      select 1 from jsonb_array_elements(v) item where jsonb_typeof(item)<>'string' or not exists(
        select 1 from public.criteres_options o where o.code=c.code and o.label=item#>>'{}'));
  end if;
  return false;
end $$;

-- Internal only. Called after the parent has been locked and ownership checked.
create or replace function criteria_private.write_values(entity uuid,buyer boolean,core jsonb,extra jsonb)
returns void language plpgsql set search_path='' as $$
declare
  c public.criteres;
  v jsonb;
  typ text := core->>'type';
begin
  if jsonb_typeof(extra) is distinct from 'object' or exists(
    select 1 from jsonb_object_keys(extra) k where not exists(
      select 1 from public.criteres d where d.code=k and (not d.builtin or (buyer and d.code in ('bathrooms','plot','ano_construcao','area_utile','area_bruta_privativa','area_bruta_dependente')))))
    then raise exception 'Critère inconnu'; end if;
  if not buyer and typ is null then raise exception 'Type de bien obligatoire'; end if;
  for c in select * from public.criteres
      where (case when buyer then on_buyer else on_property end)
        and (typ is null or property_types='{}' or typ=any(property_types))
      order by code for share loop
    v := case when c.builtin and not (buyer and c.code in ('bathrooms','plot','ano_construcao','area_utile','area_bruta_privativa','area_bruta_dependente')) then core->c.code else extra->c.code end;
    if v is null or v='null' or (buyer and c.builtin and v='{}') then
      if buyer then delete from public.acheteurs_criteres where buyer_id=entity and code=c.code;
      else delete from public.biens_criteres where property_id=entity and code=c.code; end if;
    else
      if not criteria_private.valid_value(c,v,buyer) then raise exception 'Valeur invalide pour %',c.label; end if;
      if buyer then
        insert into public.acheteurs_criteres values(entity,c.code,v)
          on conflict (buyer_id,code) do update set valeur=excluded.valeur;
      else
        insert into public.biens_criteres values(entity,c.code,v)
          on conflict (property_id,code) do update set valeur=excluded.valeur;
      end if;
    end if;
  end loop;
end $$;

create or replace function criteria_private.dev_match_score(b public.buyer_forms, p public.property_forms, w jsonb)
returns integer language plpgsql stable security invoker set search_path='' as $$
declare
  points integer := (w->>'type')::int;
  available integer := (w->>'type')::int + (w->>'budget')::int + (w->>'district')::int
    + (w->>'concelho')::int + (w->>'freguesia')::int + (w->>'bedrooms')::int + (w->>'area')::int;
  area numeric := coalesce(nullif(p.area_bruta_privativa, 0), nullif(p.area_utile, 0));
  d record;
  wanted jsonb;
  actual jsonb;
  paused text[];
begin
  select coalesce(array_agg(code),'{}') into paused from public.criteres where on_match and match_paused;
  if cardinality(paused)>0 then
    select jsonb_object_agg(key,case when key=any(paused) then 0 else value::int end) into w from jsonb_each_text(w);
    points := (w->>'type')::int;
    select sum(value::int) into available from jsonb_each_text(w)
      where key in ('type','budget','district','concelho','freguesia','bedrooms','area');
  end if;
  if not ('type'=any(paused)) and nullif(b.property_type,'') is not null and b.property_type is distinct from p.type then return 0; end if;
  if 'budget'=any(paused) or (b.budget_min is null or p.price >= b.budget_min) and (b.budget_max is null or p.price <= b.budget_max) then
    points := points + (w->>'budget')::int;
  elsif b.budget_max <> 0 and p.price::double precision <= b.budget_max::double precision * 1.15::double precision then
    points := points + (w->>'budget')::int / 2;
  else
    return 0;
  end if;

  for d in
    select c.code, c.kind, c.builtin, c.property_types, e.value
    from jsonb_each(b.criteria) e join public.criteres c on c.code=e.key
    where c.on_match and not c.match_paused and (not c.builtin or c.code in ('bathrooms','plot','ano_construcao','area_utile','area_bruta_privativa','area_bruta_dependente')) and (c.property_types='{}'
      or nullif(b.property_type,'') is null or b.property_type=any(c.property_types))
  loop
    wanted := d.value;
    actual := case when d.builtin then to_jsonb(p)->d.code else p.criteria->d.code end;
    if d.property_types<>'{}' and not (p.type=any(d.property_types)) then return 0; end if;
    if actual is null or actual='null'::jsonb then return 0; end if;
    if d.kind in ('decimal','integer','year') then
      if jsonb_typeof(actual)<>'number' or actual::numeric < (wanted->>'min')::numeric
         or actual::numeric > (wanted->>'max')::numeric then return 0; end if;
    elsif d.kind='multiple' then
      if not (actual @> wanted) then return 0; end if;
    elsif d.kind='text' then
      if strpos(lower(actual#>>'{}'), lower(btrim(wanted#>>'{}'))) = 0 then return 0; end if;
    elsif actual is distinct from wanted then
      return 0;
    end if;
    -- Only a requested and satisfied custom criterion earns its configured points.
    points := points + coalesce((w->>d.code)::int,0);
    available := available + coalesce((w->>d.code)::int,0);
  end loop;

  if nullif(b.district,'') is null then
    points := points + (w->>'district')::int + (w->>'concelho')::int + (w->>'freguesia')::int;
  elsif 'district'=any(paused) or b.district=p.district then
    points := points + (w->>'district')::int;
    if nullif(b.concelho,'') is null then
      points := points + (w->>'concelho')::int + (w->>'freguesia')::int;
    elsif 'concelho'=any(paused) or b.concelho=p.concelho then
      points := points + (w->>'concelho')::int;
      if nullif(b.freguesia,'') is null or b.freguesia=p.freguesia then points := points + (w->>'freguesia')::int; end if;
    end if;
  end if;
  if coalesce(b.bedrooms_min,0)=0 or coalesce(p.bedrooms,0)>=b.bedrooms_min then points := points + (w->>'bedrooms')::int; end if;
  if (coalesce(b.area_min,0)=0 and coalesce(b.area_max,0)=0)
     or (area is not null and (b.area_min is null or area>=b.area_min)
         and (b.area_max is null or area<=b.area_max)) then points := points + (w->>'area')::int; end if;
  if available=0 then return 0; end if;
  return round(points * 100::numeric / available)::integer;
end $$;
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
    select * into strict old_c from public.criteres where code=k and not builtin for update;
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
      on_search=d.on_search,on_buyer=d.on_buyer,on_match=d.on_match or (old_c.match_paused and d.on_buyer),
      match_paused=old_c.match_paused and not d.on_match and d.on_buyer where code=k and not builtin;
    delete from public.criteres_options where code=k;
  end if;
  insert into public.criteres_options select k,value,ordinality from jsonb_array_elements_text(opts) with ordinality;
  return k;
end $$;
commit;
