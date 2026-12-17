-- DEV only. The caller must explicitly supply the checked project reference.
begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;
lock table public.properties, public.buyers in access exclusive mode;
create schema criteria_private;
revoke all on schema criteria_private from public,anon,authenticated;
grant usage on schema criteria_private to authenticated;

-- Original values only, no names or contact details. Not accessible from the Data API.
create table criteria_private.original_properties as
  select id,type,area_bruta_privativa,area_bruta_dependente,area_utile,plot,bedrooms,bathrooms,ano_construcao
  from public.properties;
create table criteria_private.original_buyers as
  select id,property_type,bedrooms_min,area_min,area_max from public.buyers;
revoke all on criteria_private.original_properties,criteria_private.original_buyers from public,anon,authenticated;
alter table criteria_private.original_properties enable row level security;
alter table criteria_private.original_buyers enable row level security;
create temporary table before_properties on commit drop as select * from public.properties;
create temporary table before_buyers on commit drop as select * from public.buyers;

create table public.categories_criteres (
  name text primary key check (length(btrim(name)) between 1 and 60)
);
create table public.criteres (
  code text primary key,
  label text not null check (length(btrim(label)) between 1 and 80),
  category text not null references public.categories_criteres(name),
  kind text not null check (kind in ('boolean','integer','decimal','year','single','multiple','text')),
  unit text check(length(unit)<=20),
  property_types text[] not null default '{}' check (property_types <@ array['villa','apartment','land','commercial','other']),
  on_property boolean not null default true,
  on_search boolean not null default false,
  on_buyer boolean not null default false,
  on_match boolean not null default false check(not on_match or on_buyer),
  builtin boolean not null default false,
  created_by uuid references public.agents(account_id) on delete set null
);
create unique index criteres_label_idx on public.criteres(lower(label));
create index criteres_category_idx on public.criteres(category);
create index criteres_author_idx on public.criteres(created_by);
create table public.criteres_options (
  code text not null references public.criteres(code) on delete cascade,
  label text not null check(length(btrim(label)) between 1 and 80),
  position smallint not null check(position between 1 and 50),
  primary key(code,label),
  unique(code,position)
);
create table public.biens_criteres (
  property_id uuid not null references public.properties(id) on delete cascade,
  code text not null references public.criteres(code),
  valeur jsonb not null check(jsonb_typeof(valeur) not in ('null','object')),
  primary key(property_id,code)
);
create index biens_criteres_code_idx on public.biens_criteres(code);
create table public.acheteurs_criteres (
  buyer_id uuid not null references public.buyers(id) on delete cascade,
  code text not null references public.criteres(code),
  valeur jsonb not null check(jsonb_typeof(valeur)<>'null'),
  primary key(buyer_id,code)
);
create index acheteurs_criteres_code_idx on public.acheteurs_criteres(code);

insert into public.categories_criteres values ('Caractéristiques'),('Surfaces');
insert into public.criteres(code,label,category,kind,unit,on_property,on_search,on_buyer,on_match,builtin) values
 ('type','Type de bien','Caractéristiques','single',null,true,true,true,true,true),
 ('bedrooms','Chambres','Caractéristiques','integer',null,true,true,true,true,true),
 ('bathrooms','Salles de bain','Caractéristiques','integer',null,true,false,false,false,true),
 ('ano_construcao','Année de construction','Caractéristiques','year',null,true,false,false,false,true),
 ('plot','Surface du terrain','Surfaces','decimal','m²',true,false,false,false,true),
 ('area_bruta_privativa','Surface brute privative','Surfaces','decimal','m²',true,false,false,false,true),
 ('area_bruta_dependente','Surface brute dépendante','Surfaces','decimal','m²',true,false,false,false,true),
 ('area_utile','Surface utile','Surfaces','decimal','m²',true,false,false,false,true),
 -- The historical search area is derived, never a duplicate measurement.
 ('area','Superficie','Surfaces','decimal','m²',false,true,true,true,true);
insert into public.criteres_options values
 ('type','villa',1),('type','apartment',2),('type','land',3),('type','commercial',4),('type','other',5);

insert into public.biens_criteres
  select p.id,e.key,e.value from criteria_private.original_properties p
  cross join lateral jsonb_each(jsonb_strip_nulls(to_jsonb(p)-'id')) e;
insert into public.acheteurs_criteres
  select b.id,v.code,v.valeur from public.buyers b cross join lateral (values
    ('type',to_jsonb(b.property_type)),
    ('bedrooms',jsonb_strip_nulls(jsonb_build_object('min',b.bedrooms_min))),
    ('area',jsonb_strip_nulls(jsonb_build_object('min',b.area_min,'max',b.area_max)))
  ) as v(code,valeur) where v.valeur is not null and v.valeur <> '{}'::jsonb;

alter table public.properties drop column type, drop column bedrooms, drop column bathrooms,
  drop column ano_construcao, drop column area_bruta_privativa, drop column area_bruta_dependente,
  drop column area_utile, drop column plot;
alter table public.buyers drop column property_type, drop column bedrooms_min, drop column area_min, drop column area_max;

alter table public.categories_criteres enable row level security;
alter table public.criteres enable row level security;
alter table public.criteres_options enable row level security;
alter table public.biens_criteres enable row level security;
alter table public.acheteurs_criteres enable row level security;
revoke all on public.categories_criteres,public.criteres,public.criteres_options,public.biens_criteres,public.acheteurs_criteres
  from public,anon,authenticated;
grant select on public.categories_criteres,public.criteres,public.criteres_options,public.biens_criteres
  to anon,authenticated,service_role;
grant select on public.acheteurs_criteres to authenticated,service_role;
-- Parent creation goes through the atomic RPC so a property always has a type.
revoke insert on public.properties from public,anon,authenticated;
create policy agent_catalog on public.criteres for select to authenticated using (true);
create policy public_catalog on public.criteres for select to anon using (builtin or on_search);
create policy visible_categories on public.categories_criteres for select using (
  exists(select 1 from public.criteres c where c.category=name)
);
create policy visible_options on public.criteres_options for select using (
  exists(select 1 from public.criteres c where c.code=criteres_options.code)
);
create policy visible_property_values on public.biens_criteres for select using (
  exists(select 1 from public.properties p where p.id=biens_criteres.property_id
    and (p.agent_id=(select auth.uid()) or exists(
      select 1 from public.criteres c where c.code=biens_criteres.code and (c.builtin or c.on_search))))
);
create policy own_buyer_values on public.acheteurs_criteres for select to authenticated using (
  exists(select 1 from public.buyers b where b.id=acheteurs_criteres.buyer_id and b.agent_id=(select auth.uid()))
);

create view public.criteria_catalog with (security_invoker=true) as
 select c.code,c.label,c.category,c.kind,c.unit,c.property_types,c.on_property,c.on_search,c.on_buyer,c.on_match,
   c.created_by, array(select o.label from public.criteres_options o where o.code=c.code order by o.position) as options
 from public.criteres c where not c.builtin;

create view public.property_forms with (security_invoker=true) as
 select p.*, f.core->>'type' as type,(f.core->>'bedrooms')::integer as bedrooms,
   (f.core->>'bathrooms')::integer as bathrooms,(f.core->>'ano_construcao')::integer as ano_construcao,
   (f.core->>'area_bruta_privativa')::numeric as area_bruta_privativa,
   (f.core->>'area_bruta_dependente')::numeric as area_bruta_dependente,
   (f.core->>'area_utile')::numeric as area_utile,(f.core->>'plot')::numeric as plot,
   coalesce(f.extra,'{}'::jsonb) as criteria
 from public.properties p cross join lateral (
   select jsonb_object_agg(v.code,v.valeur) filter(where c.builtin) as core,
          jsonb_object_agg(v.code,v.valeur) filter(where not c.builtin) as extra
   from public.biens_criteres v join public.criteres c using(code) where v.property_id=p.id
 ) f;
create view public.buyer_forms with (security_invoker=true) as
 select b.*, f.core->>'type' as property_type,(f.core#>>'{bedrooms,min}')::integer as bedrooms_min,
   (f.core#>>'{area,min}')::numeric as area_min,(f.core#>>'{area,max}')::numeric as area_max,
   coalesce(f.extra,'{}'::jsonb) as criteria
 from public.buyers b cross join lateral (
   select jsonb_object_agg(v.code,v.valeur) filter(where c.builtin) as core,
          jsonb_object_agg(v.code,v.valeur) filter(where not c.builtin) as extra
   from public.acheteurs_criteres v join public.criteres c using(code) where v.buyer_id=b.id
 ) f;
revoke all on public.property_forms,public.buyer_forms,public.criteria_catalog from public,anon,authenticated;
grant select on public.property_forms,public.criteria_catalog to anon,authenticated,service_role;
grant select on public.buyer_forms to authenticated,service_role;

do $$ begin
 if exists(select 1 from before_properties b full join public.property_forms p using(id)
    where to_jsonb(b) is distinct from to_jsonb(p)-'criteria') or
    exists(select 1 from before_buyers b full join public.buyer_forms p using(id)
    where to_jsonb(b) is distinct from to_jsonb(p)-'criteria')
 then raise exception 'Échec de la comparaison des fiches avant et après migration'; end if;
end $$;

-- Only authenticated agents can call the three entry points. The privileged
-- functions are outside the exposed schema and always derive ownership from Auth.
create function criteria_private.save_criterion(p_code text,p_definition jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
  aid uuid := auth.uid();
  k text := coalesce(p_code,'custom_'||replace(gen_random_uuid()::text,'-',''));
  d public.criteres;
  old_c public.criteres;
  opts jsonb := coalesce(p_definition->'options','[]'::jsonb);
begin
  if aid is null or not exists(select 1 from public.agents where account_id=aid) then raise exception 'Agent requis'; end if;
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

create function criteria_private.valid_value(c public.criteres,v jsonb,buyer boolean)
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
create function criteria_private.write_values(entity uuid,buyer boolean,core jsonb,extra jsonb)
returns void language plpgsql set search_path='' as $$
declare
  c public.criteres;
  v jsonb;
  typ text := core->>'type';
begin
  if jsonb_typeof(extra) is distinct from 'object' or exists(
    select 1 from jsonb_object_keys(extra) k where not exists(
      select 1 from public.criteres d where d.code=k and not d.builtin))
    then raise exception 'Critère inconnu'; end if;
  if not buyer and typ is null then raise exception 'Type de bien obligatoire'; end if;
  for c in select * from public.criteres
      where (case when buyer then on_buyer else on_property end)
        and (typ is null or property_types='{}' or typ=any(property_types))
      order by code for share loop
    v := case when c.builtin then core->c.code else extra->c.code end;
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

create function criteria_private.save_property(p_id uuid,p_values jsonb,p_criteria jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  aid uuid := auth.uid();
  saved uuid;
  r public.properties;
begin
  if aid is null or aid is distinct from (p_values->>'agent_id')::uuid then raise exception 'Agent invalide'; end if;
  select * into r from jsonb_populate_record(null::public.properties,p_values);
  if p_id is null then
    insert into public.properties(agent_id,title,description,price,status,location,district,concelho,freguesia,images,matterport_url,video_url,ref,is_offmarket,translations)
    values(aid,r.title,r.description,r.price,r.status,r.location,r.district,r.concelho,r.freguesia,r.images,r.matterport_url,r.video_url,r.ref,r.is_offmarket,r.translations) returning id into saved;
  else
    update public.properties set
      title=r.title,
      description=r.description,
      price=r.price,
      status=r.status,
      location=r.location,
      district=r.district,
      concelho=r.concelho,
      freguesia=r.freguesia,
      images=r.images,
      matterport_url=r.matterport_url,
      video_url=r.video_url,
      ref=r.ref,
      is_offmarket=r.is_offmarket,
      translations=r.translations
    where id=p_id and agent_id=aid returning id into strict saved;
  end if;
  perform criteria_private.write_values(saved,false,p_values,p_criteria);
  return saved;
end $$;

create function criteria_private.save_buyer(p_id uuid,p_values jsonb,p_criteria jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  aid uuid := auth.uid();
  saved uuid;
  r public.buyers;
begin
  if aid is null or aid is distinct from (p_values->>'agent_id')::uuid then raise exception 'Agent invalide'; end if;
  select * into r from jsonb_populate_record(null::public.buyers,p_values);
  if p_id is null then
    insert into public.buyers(agent_id,name,first_name,last_name,company,email,phone,nationality,birthday,source,budget_min,budget_max,district,concelho,freguesia,status,notes,first_contact,last_contact)
    values(aid,r.name,r.first_name,r.last_name,r.company,r.email,r.phone,r.nationality,r.birthday,r.source,r.budget_min,r.budget_max,r.district,r.concelho,r.freguesia,r.status,r.notes,r.first_contact,r.last_contact) returning id into saved;
  else
    update public.buyers set
      name=r.name,
      first_name=r.first_name,
      last_name=r.last_name,
      company=r.company,
      email=r.email,
      phone=r.phone,
      nationality=r.nationality,
      birthday=r.birthday,
      source=r.source,
      budget_min=r.budget_min,
      budget_max=r.budget_max,
      district=r.district,
      concelho=r.concelho,
      freguesia=r.freguesia,
      status=r.status,
      notes=r.notes,
      first_contact=r.first_contact,
      last_contact=r.last_contact
    where id=p_id and agent_id=aid returning id into strict saved;
  end if;
  perform criteria_private.write_values(saved,true,jsonb_strip_nulls(jsonb_build_object(
    'type',p_values->'property_type',
    'bedrooms',jsonb_build_object('min',p_values->'bedrooms_min'),
    'area',jsonb_build_object('min',p_values->'area_min','max',p_values->'area_max'))),p_criteria);
  return saved;
end $$;

revoke execute on all functions in schema criteria_private from public,anon,authenticated;
grant execute on function criteria_private.save_criterion(text,jsonb),
  criteria_private.save_property(uuid,jsonb,jsonb),criteria_private.save_buyer(uuid,jsonb,jsonb) to authenticated;

create function public.save_criterion(p_code text,p_definition jsonb)
returns text language sql security invoker set search_path='' as $$
  select criteria_private.save_criterion(p_code,p_definition)
$$;
create function public.save_property(p_id uuid,p_values jsonb,p_criteria jsonb)
returns setof public.property_forms language plpgsql security invoker set search_path='' as $$
declare saved uuid;
begin
  saved := criteria_private.save_property(p_id,p_values,p_criteria);
  return query select * from public.property_forms where id=saved;
end $$;
create function public.save_buyer(p_id uuid,p_values jsonb,p_criteria jsonb)
returns setof public.buyer_forms language plpgsql security invoker set search_path='' as $$
declare saved uuid;
begin
  saved := criteria_private.save_buyer(p_id,p_values,p_criteria);
  return query select * from public.buyer_forms where id=saved;
end $$;
revoke execute on function public.save_criterion(text,jsonb),public.save_property(uuid,jsonb,jsonb),
  public.save_buyer(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.save_criterion(text,jsonb),public.save_property(uuid,jsonb,jsonb),
  public.save_buyer(uuid,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
