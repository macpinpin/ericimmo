begin;
set local lock_timeout='5s';
do $$ begin
 if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
 then raise exception 'Cible DEV requise'; end if;
end $$;
select pg_advisory_xact_lock(73017,1);

-- Only the owner can read a card's priorities, even for public listings.
create table public.property_priorities(
 property_id uuid primary key references public.properties on delete cascade,
 priorities jsonb not null
);
create table public.buyer_priorities(
 buyer_id uuid primary key references public.buyers on delete cascade,
 priorities jsonb not null,
 property_types text[] not null
);
alter table public.property_priorities enable row level security;
alter table public.buyer_priorities enable row level security;
revoke all on public.property_priorities, public.buyer_priorities from anon,authenticated,public;
grant select on public.property_priorities, public.buyer_priorities to anon,authenticated,service_role;
create policy own_property on public.property_priorities for select to authenticated using
 (exists(select from public.properties p where p.id=property_id and p.agent_id=(select auth.uid())));
create policy own_buyer on public.buyer_priorities for select to authenticated using
 (exists(select from public.buyers b where b.id=buyer_id and b.agent_id=(select auth.uid())));

-- Append without changing the existing column order or joins for people and mandates.
do $$
declare pv text:=rtrim(pg_get_viewdef('public.property_forms'::regclass),E'; \n');
 bv text:=rtrim(pg_get_viewdef('public.buyer_forms'::regclass),E'; \n');
begin
 execute format('create or replace view public.property_forms with (security_invoker=true) as
 select f.*,pr.priorities from (%s) f left join public.property_priorities pr on pr.property_id=f.id',pv);
 execute format('create or replace view public.buyer_forms with (security_invoker=true) as
 select f.*,pr.priorities,coalesce(pr.property_types,array_remove(array[f.property_type],null)) as property_types
 from (%s) f left join public.buyer_priorities pr on pr.buyer_id=f.id',bv);
end $$;

create function criteria_private.save_ranked(p_id uuid,p_values jsonb,p_criteria jsonb,buyer boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 prefs jsonb:=p_values->'priorities';
 kinds text[];
 saved uuid;
begin
 if auth.uid() is null or auth.uid() is distinct from (p_values->>'agent_id')::uuid then
   raise insufficient_privilege using message='Agent invalide'; end if;
 if prefs is not null and (jsonb_typeof(prefs)<>'object' or exists(
   select from jsonb_each(prefs) e left join public.criteres c on c.code=e.key
   where c.code is null or e.value not in ('1'::jsonb,'2'::jsonb,'3'::jsonb)))
 then raise exception 'Priorité invalide'; end if;
 if buyer then
   if p_values ? 'property_types' then
     kinds:=array(select distinct value from jsonb_array_elements_text(p_values->'property_types') order by value);
     if not (kinds <@ array['villa','apartment','commercial','land','other']) then raise exception 'Type invalide'; end if;
     p_values:=p_values || jsonb_build_object('property_type',case when cardinality(kinds)=1 then kinds[1] end);
   else kinds:=array_remove(array[p_values->>'property_type'],null); end if;
   saved:=criteria_private.save_buyer(p_id,p_values,p_criteria);
   if prefs is not null or p_values ? 'property_types' then
     insert into public.buyer_priorities values(saved,coalesce(prefs,'{}'),kinds)
     on conflict(buyer_id) do update set priorities=excluded.priorities,property_types=excluded.property_types;
   end if;
 else
   saved:=criteria_private.save_property(p_id,p_values,p_criteria);
   if prefs is not null then
     insert into public.property_priorities values(saved,prefs)
     on conflict(property_id) do update set priorities=excluded.priorities;
   end if;
 end if;
 return saved;
end $$;
revoke execute on function criteria_private.save_ranked(uuid,jsonb,jsonb,boolean) from public,anon;
grant execute on function criteria_private.save_ranked(uuid,jsonb,jsonb,boolean) to authenticated;

create or replace function public.save_property(p_id uuid,p_values jsonb,p_criteria jsonb)
returns setof public.property_forms language plpgsql security invoker set search_path='' as $$
declare saved uuid;
begin
 saved:=criteria_private.save_ranked(p_id,p_values,p_criteria,false);
 return query select * from public.property_forms where id=saved;
end $$;
create or replace function public.save_buyer(p_id uuid,p_values jsonb,p_criteria jsonb)
returns setof public.buyer_forms language plpgsql security invoker set search_path='' as $$
declare saved uuid;
begin
 saved:=criteria_private.save_ranked(p_id,p_values,p_criteria,true);
 return query select * from public.buyer_forms where id=saved;
end $$;

-- Existing suspended criteria stay suspended. New housing fields now participate when requested.
update public.criteres set on_match=true where on_buyer and not on_match
 and (left(code,4)='res_' or builtin);
alter table public.matches add column priority_ratio numeric, add column property_tie integer;

create function criteria_private.priority_score(b public.buyer_forms,p public.property_forms)
returns table(earned integer,possible integer,tie integer)
language plpgsql stable security invoker set search_path='' as $$
declare
 d record;
 wanted jsonb;
 actual jsonb;
 hit boolean;
 pts integer;
 types text[]:=coalesce(b.property_types,array_remove(array[b.property_type],null));
 surface numeric:=coalesce(nullif(p.area_bruta_privativa,0),nullif(p.area_utile,0));
begin
 earned:=0; possible:=0; tie:=0;
 for d in select code,kind,builtin,property_types from public.criteres where on_match and not match_paused
 loop
   if cardinality(types)>0 and cardinality(d.property_types)>0 and not (types && d.property_types) then continue; end if;
   case d.code
     when 'type' then
       if cardinality(types)=0 then continue; end if;
       hit:=p.type=any(types);
     when 'budget' then
       if b.budget_min is null and b.budget_max is null then continue; end if;
       hit:=p.price is not null and (b.budget_min is null or p.price>=b.budget_min) and (b.budget_max is null or p.price<=b.budget_max);
     when 'area' then
       if b.area_min is null and b.area_max is null then continue; end if;
       hit:=surface is not null and (b.area_min is null or surface>=b.area_min) and (b.area_max is null or surface<=b.area_max);
     when 'bedrooms' then
       if b.bedrooms_min is null then continue; end if;
       hit:=p.bedrooms>=b.bedrooms_min;
     when 'district','concelho','freguesia' then
       if nullif(to_jsonb(b)->>d.code,'') is null then continue; end if;
       hit:=(to_jsonb(b)->>d.code)=(to_jsonb(p)->>d.code);
     else
       wanted:=b.criteria->d.code;
       if wanted is null or wanted in ('null','{}','[]','""') then continue; end if;
       actual:=case when d.builtin then to_jsonb(p)->d.code else p.criteria->d.code end;
       if actual is null or actual='null' or (cardinality(d.property_types)>0 and not p.type=any(d.property_types)) then hit:=false;
       elsif d.kind in ('decimal','year','integer') then
         hit:=jsonb_typeof(actual)='number' and (not wanted?'min' or actual::numeric>=(wanted->>'min')::numeric)
            and (not wanted?'max' or actual::numeric<=(wanted->>'max')::numeric);
       elsif d.kind='multiple' then hit:=actual @> wanted;
       elsif d.kind='text' then hit:=strpos(lower(actual#>>'{}'),lower(btrim(wanted#>>'{}')))>0;
       else hit:=actual=wanted; end if;
   end case;
   pts:=4-coalesce((b.priorities->>d.code)::int,1);
   possible:=possible+pts;
   if hit then
     earned:=earned+pts;
     tie:=tie+4-coalesce((p.priorities->>(case when d.code<>'area' then d.code
       when nullif(p.area_bruta_privativa,0) is not null then 'area_bruta_privativa' else 'area_utile' end))::int,1);
   end if;
 end loop;
 return next;
end $$;
revoke execute on function criteria_private.priority_score(public.buyer_forms,public.property_forms) from public,anon,authenticated;

create or replace function criteria_private.dev_match_score(b public.buyer_forms,p public.property_forms,w jsonb)
returns integer language sql stable security invoker set search_path='' as $$
 select coalesce(round(100.0*earned/nullif(possible,0)),0)::int from criteria_private.priority_score(b,p)
$$;
create or replace function criteria_private.run_dev_matching()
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
           round(100.0*s.earned/nullif(s.possible,0))::int as score,
           s.earned::numeric/nullif(s.possible,0) as ratio,s.tie
    from public.buyer_forms b cross join public.property_forms p
    cross join lateral criteria_private.priority_score(b,p) s
    where p.status='active' and (b.agent_id=aid or p.agent_id=aid)
  ), qualified as materialized (
    select * from scores where ratio > 0.5
  ), hidden as (
    update public.matches m set dev_active=false
    where (m.buyer_agent_id=aid or m.seller_agent_id=aid) and m.dev_active
      and not exists(select 1 from qualified q where q.buyer_id=m.buyer_id and q.property_id=m.property_id)
    returning 1
  ), refreshed as (
    update public.matches m set score=q.score,priority_ratio=q.ratio,property_tie=q.tie, dev_active=true,
      buyer_agent_id=q.buyer_agent_id, seller_agent_id=q.seller_agent_id
    from qualified q where m.buyer_id=q.buyer_id and m.property_id=q.property_id
      and (not m.dev_active or m.priority_ratio is distinct from q.ratio or m.property_tie is distinct from q.tie or m.score is distinct from q.score
        or m.buyer_agent_id is distinct from q.buyer_agent_id or m.seller_agent_id is distinct from q.seller_agent_id)
    returning 1
  ), added as (
    insert into public.matches(buyer_id, property_id, buyer_agent_id, seller_agent_id, score, priority_ratio, property_tie, status, notified_at)
    select q.buyer_id,q.property_id,q.buyer_agent_id,q.seller_agent_id,q.score,q.ratio,q.tie,'new',null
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


-- Re-rank existing matches only, preserving status and notification history.
with ranked as (
 select m.id, s.earned::numeric/nullif(s.possible,0) ratio,s.tie,p.status
 from public.matches m join public.buyer_forms b on b.id=m.buyer_id
 join public.property_forms p on p.id=m.property_id
 cross join lateral criteria_private.priority_score(b,p) s
)
update public.matches m set score=coalesce(round(r.ratio*100),0),priority_ratio=r.ratio,property_tie=r.tie,
 dev_active=coalesce(r.status='active' and r.ratio>0.5,false)
from ranked r where m.id=r.id;
commit;
