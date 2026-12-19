-- DEV only. The caller must verify the project and set the target in this session.
begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.criteria_target', true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;

-- Keep the history, including dismissed/seen state, when a pair stops matching.
alter table public.matches add column dev_active boolean not null default true;
create index matches_buyer_agent_dev_idx on public.matches(buyer_agent_id, dev_active);
create index matches_seller_agent_dev_idx on public.matches(seller_agent_id, dev_active);
-- Existing RLS limits reads and status updates to the two agents on a match.
-- Clients cannot supply a score, pick a partner, remove a row or set notified_at.
revoke all on public.matches from public, anon, authenticated;
grant select, update(status) on public.matches to authenticated;

-- Private SQL equivalent of computeScore in src/lib/criteria-core.ts.
-- It runs next to the data so no other agent's buyer record or confidential
-- property is ever returned to the browser or transferred to the Next.js server.
create function criteria_private.dev_match_score(b public.buyer_forms, p public.property_forms)
returns integer language plpgsql stable security invoker set search_path='' as $$
declare
  points integer := 20;
  area numeric := coalesce(nullif(p.area_bruta_privativa, 0), nullif(p.area_utile, 0));
  d record;
  wanted jsonb;
  actual jsonb;
begin
  if nullif(b.property_type,'') is not null and b.property_type is distinct from p.type then return 0; end if;
  if (b.budget_min is null or p.price >= b.budget_min) and (b.budget_max is null or p.price <= b.budget_max) then
    points := points + 30;
  elsif b.budget_max <> 0 and p.price::double precision <= b.budget_max::double precision * 1.15::double precision then
    points := points + 15;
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
  end loop;

  if nullif(b.district,'') is null then
    points := points + 25;
  elsif b.district=p.district then
    points := points + 10;
    if nullif(b.concelho,'') is null then
      points := points + 15;
    elsif b.concelho=p.concelho then
      points := points + 10;
      if nullif(b.freguesia,'') is null or b.freguesia=p.freguesia then points := points + 5; end if;
    end if;
  end if;
  if coalesce(b.bedrooms_min,0)=0 or coalesce(p.bedrooms,0)>=b.bedrooms_min then points := points + 15; end if;
  if (coalesce(b.area_min,0)=0 and coalesce(b.area_max,0)=0)
     or (area is not null and (b.area_min is null or area>=b.area_min)
         and (b.area_max is null or area<=b.area_max)) then points := points + 10; end if;
  return points;
end $$;
revoke execute on function criteria_private.dev_match_score(public.buyer_forms,public.property_forms)
  from public, anon, authenticated;

-- Only this narrowly scoped operation may compare a caller's records with
-- another agent's private criteria. No caller-supplied IDs, data or scores.
create function criteria_private.run_dev_matching()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  aid uuid := auth.uid();
  result jsonb;
begin
  if aid is null or not exists(
    select 1 from public.agents where account_id=aid and owner_id is null
  ) then raise exception 'Compte agent requis' using errcode='42501'; end if;

  -- Two different agents can recalculate the same pair simultaneously. Serialize
  -- DEV runs and take the snapshot after locking to keep counts idempotent.
  perform pg_advisory_xact_lock(73017, 1);
  with scores as materialized (
    select b.id buyer_id, p.id property_id, b.agent_id buyer_agent_id, p.agent_id seller_agent_id,
           criteria_private.dev_match_score(b,p) as score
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
    returning 1
  )
  select jsonb_build_object('matched',(select count(*) from added),
    'updated',(select count(*) from refreshed),'removed',(select count(*) from hidden),
    'total',(select count(*) from qualified)) into result;
  return result;
end $$;

create function public.run_dev_matching()
returns jsonb language sql volatile security invoker set search_path='' as $$
  select criteria_private.run_dev_matching()
$$;
revoke execute on function criteria_private.run_dev_matching(), public.run_dev_matching() from public, anon;
grant execute on function criteria_private.run_dev_matching(), public.run_dev_matching() to authenticated;
notify pgrst,'reload schema';
commit;
