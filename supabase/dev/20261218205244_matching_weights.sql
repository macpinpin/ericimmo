-- DEV only. The new built-ins describe existing columns, never duplicate form values.
begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;

create temporary table previous_scores on commit drop as
  select b.id buyer_id,p.id property_id,criteria_private.dev_match_score(b,p) score
  from public.buyer_forms b cross join public.property_forms p where p.status='active';

alter table public.criteres add column match_weight smallint not null default 0
  constraint match_weight_valid check ((on_match or match_weight=0) and match_weight between 0 and 100 and (code <> 'budget' or match_weight%2=0));
insert into public.categories_criteres(name) values ('Budget'),('Localisation') on conflict do nothing;
insert into public.criteres(code,label,category,kind,on_property,on_buyer,on_match,builtin,match_weight) values
  ('budget','Budget','Budget','decimal',false,true,true,true,30),
  ('district','District','Localisation','text',false,true,true,true,10),
  ('concelho','Concelho','Localisation','text',false,true,true,true,10),
  ('freguesia','Freguesia','Localisation','text',false,true,true,true,5);
update public.criteres set match_weight=case code when 'type' then 20 when 'bedrooms' then 15 when 'area' then 10 end
  where builtin and code in ('type','bedrooms','area');

create function criteria_private.match_weights()
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_object_agg(code,match_weight) from public.criteres where on_match
$$;
revoke execute on function criteria_private.match_weights() from public,anon,authenticated;

create function criteria_private.save_match_weights(p_previous jsonb,p_weights jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare current_weights jsonb;
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege using message='Accès réservé aux SuperUsers'; end if;
  perform pg_advisory_xact_lock(73017,1);
  lock table public.criteres in share row exclusive mode;
  current_weights := criteria_private.match_weights();
  if current_weights is distinct from p_previous then
    raise exception 'Pondérations modifiées. Rechargez la page.' using errcode='40001';
  end if;
  if jsonb_typeof(p_weights) is distinct from 'object' or
    (select count(*) from jsonb_object_keys(p_weights)) <> (select count(*) from jsonb_object_keys(current_weights)) or
    exists(select from jsonb_each(p_weights) e where not (current_weights ? e.key)
      or jsonb_typeof(e.value)<>'number' or e.value::text !~ '^(0|[1-9][0-9]?|100)$') or
    (select sum(value::int) from jsonb_each_text(p_weights)) <> 100 or
    (p_weights->>'budget')::int%2<>0
    then raise exception 'Barème invalide' using errcode='22023'; end if;
  update public.criteres c set match_weight=e.value::smallint
    from jsonb_each_text(p_weights) e where c.code=e.key and c.on_match;
end $$;
create function public.save_match_weights(p_previous jsonb,p_weights jsonb)
returns void language sql security invoker set search_path='' as $$
  select criteria_private.save_match_weights(p_previous,p_weights)
$$;
revoke execute on function public.save_match_weights(jsonb,jsonb),criteria_private.save_match_weights(jsonb,jsonb) from public,anon;
grant execute on function public.save_match_weights(jsonb,jsonb),criteria_private.save_match_weights(jsonb,jsonb) to authenticated;

-- Read a single snapshot per run. Keep the two-argument entry for diagnostics.
create function criteria_private.dev_match_score(b public.buyer_forms, p public.property_forms, w jsonb)
returns integer language plpgsql stable security invoker set search_path='' as $$
declare
  points integer := (w->>'type')::int;
  available integer := (w->>'type')::int + (w->>'budget')::int + (w->>'district')::int
    + (w->>'concelho')::int + (w->>'freguesia')::int + (w->>'bedrooms')::int + (w->>'area')::int;
  area numeric := coalesce(nullif(p.area_bruta_privativa, 0), nullif(p.area_utile, 0));
  d record;
  wanted jsonb;
  actual jsonb;
begin
  if nullif(b.property_type,'') is not null and b.property_type is distinct from p.type then return 0; end if;
  if (b.budget_min is null or p.price >= b.budget_min) and (b.budget_max is null or p.price <= b.budget_max) then
    points := points + (w->>'budget')::int;
  elsif b.budget_max <> 0 and p.price::double precision <= b.budget_max::double precision * 1.15::double precision then
    points := points + (w->>'budget')::int / 2;
  else
    return 0;
  end if;

  for d in
    select c.code, c.kind, c.property_types, e.value
    from jsonb_each(b.criteria) e join public.criteres c on c.code=e.key
    where c.on_match and not c.builtin and (c.property_types='{}'
      or nullif(b.property_type,'') is null or b.property_type=any(c.property_types))
  loop
    wanted := d.value;
    actual := p.criteria->d.code;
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
  elsif b.district=p.district then
    points := points + (w->>'district')::int;
    if nullif(b.concelho,'') is null then
      points := points + (w->>'concelho')::int + (w->>'freguesia')::int;
    elsif b.concelho=p.concelho then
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
revoke execute on function criteria_private.dev_match_score(public.buyer_forms,public.property_forms,jsonb)
  from public,anon,authenticated;

create or replace function criteria_private.dev_match_score(b public.buyer_forms,p public.property_forms)
returns integer language sql stable security invoker set search_path='' as $$
  select criteria_private.dev_match_score(b,p,criteria_private.match_weights())
$$;

create or replace function criteria_private.run_dev_matching()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  aid uuid := auth.uid();
  result jsonb;
  weights jsonb;
begin
  if aid is null or not exists(
    select 1 from public.agents where account_id=aid and owner_id is null
  ) then raise exception 'Compte agent requis' using errcode='42501'; end if;

  -- Two different agents can recalculate the same pair simultaneously. Serialize
  -- DEV runs and take the snapshot after locking to keep counts idempotent.
  perform pg_advisory_xact_lock(73017, 1);
  weights := criteria_private.match_weights();
  with scores as materialized (
    select b.id buyer_id, p.id property_id, b.agent_id buyer_agent_id, p.agent_id seller_agent_id,
           criteria_private.dev_match_score(b,p,weights) as score
    from public.buyer_forms b cross join public.property_forms p
    where p.status='active' and (b.agent_id=aid or p.agent_id=aid)
  ), qualified as materialized (
    select * from scores where score >= 60
  ), hidden as (
    update public.matches m set dev_active=false
    where (m.buyer_agent_id=aid or m.seller_agent_id=aid) and m.dev_active
      and not exists(select 1 from qualified q where q.buyer_id=m.buyer_id and q.property_id=m.property_id)
    returning 1
  ), refreshed as (
    update public.matches m set score=q.score, dev_active=true,
      buyer_agent_id=q.buyer_agent_id, seller_agent_id=q.seller_agent_id
    from qualified q where m.buyer_id=q.buyer_id and m.property_id=q.property_id
      and (not m.dev_active or m.score is distinct from q.score
        or m.buyer_agent_id is distinct from q.buyer_agent_id or m.seller_agent_id is distinct from q.seller_agent_id)
    returning 1
  ), added as (
    insert into public.matches(buyer_id, property_id, buyer_agent_id, seller_agent_id, score, status, notified_at)
    select q.buyer_id,q.property_id,q.buyer_agent_id,q.seller_agent_id,q.score,'new',null
    from qualified q where not exists(
      select 1 from public.matches m where m.buyer_id=q.buyer_id and m.property_id=q.property_id
    )
    on conflict (buyer_id, property_id) do nothing
    returning buyer_agent_id,seller_agent_id
  )
  select jsonb_build_object('matched',(select count(*) from added),
    'updated',(select count(*) from refreshed),'removed',(select count(*) from hidden),
    'total',(select count(*) from qualified),
    'new_agents',coalesce((select jsonb_agg(x.id) from (
      select buyer_agent_id as id from added union select seller_agent_id from added
    ) x),'[]'::jsonb)) into result;
  return result;
end $$;

do $$ begin
  if (select count(*) from public.criteres where on_match and builtin)<>7
     or (select sum(match_weight) from public.criteres)<>100
     or exists(select from previous_scores s join public.buyer_forms b on b.id=s.buyer_id
       join public.property_forms p on p.id=s.property_id
       where s.score is distinct from criteria_private.dev_match_score(b,p))
  then raise exception 'Écart de score à la migration'; end if;
end $$;
notify pgrst,'reload schema';
commit;
