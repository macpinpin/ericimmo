begin;
set local lock_timeout='5s';
do $$ begin
 if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
 then raise exception 'Cible DEV requise'; end if;
end $$;
select pg_advisory_xact_lock(73017,1);

-- Store the numerator and denominator from the same run as the weighted score.
-- Null denotes an older inactive match without a current calculation.
alter table public.matches
 add column criteria_satisfied integer,
 add column criteria_total integer,
 add constraint matches_criteria_counts check (
   (criteria_satisfied is null and criteria_total is null) or
   (criteria_satisfied is not null and criteria_total is not null and
    criteria_total>0 and criteria_satisfied between 0 and criteria_total)
 );

create function criteria_private.priority_totals(b public.buyer_forms,p public.property_forms)
returns table(earned integer,possible integer,tie integer,satisfied integer,total integer)
language sql stable security invoker set search_path='' as $$
 select coalesce(sum(obtained),0)::int,coalesce(sum(available),0)::int,coalesce(sum(tie_points),0)::int,
        (count(*) filter(where obtained>0))::int,count(*)::int
 from criteria_private.priority_lines(b,p)
$$;
revoke execute on function criteria_private.priority_totals(public.buyer_forms,public.property_forms) from public,anon,authenticated;

create or replace function criteria_private.priority_score(b public.buyer_forms,p public.property_forms)
returns table(earned integer,possible integer,tie integer)
language sql stable security invoker set search_path='' as $$
 select s.earned,s.possible,s.tie from criteria_private.priority_totals(b,p) s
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
           s.earned::numeric/nullif(s.possible,0) as ratio,s.tie,s.satisfied,s.total
    from public.buyer_forms b cross join public.property_forms p
    cross join lateral criteria_private.priority_totals(b,p) s
    where p.status='active' and (b.agent_id=aid or p.agent_id=aid)
  ), qualified as materialized (
    select * from scores where ratio > 0.5
  ), hidden as (
    update public.matches m set dev_active=false
    where (m.buyer_agent_id=aid or m.seller_agent_id=aid) and m.dev_active
      and not exists(select 1 from qualified q where q.buyer_id=m.buyer_id and q.property_id=m.property_id)
    returning 1
  ), refreshed as (
    update public.matches m set score=q.score,priority_ratio=q.ratio,property_tie=q.tie,
      criteria_satisfied=q.satisfied,criteria_total=q.total,dev_active=true,
      buyer_agent_id=q.buyer_agent_id, seller_agent_id=q.seller_agent_id
    from qualified q where m.buyer_id=q.buyer_id and m.property_id=q.property_id
      and (not m.dev_active or m.priority_ratio is distinct from q.ratio or m.property_tie is distinct from q.tie or m.score is distinct from q.score
        or m.criteria_satisfied is distinct from q.satisfied or m.criteria_total is distinct from q.total
        or m.buyer_agent_id is distinct from q.buyer_agent_id or m.seller_agent_id is distinct from q.seller_agent_id)
    returning 1
  ), added as (
    insert into public.matches(buyer_id, property_id, buyer_agent_id, seller_agent_id, score, priority_ratio, property_tie, criteria_satisfied, criteria_total, status, notified_at)
    select q.buyer_id,q.property_id,q.buyer_agent_id,q.seller_agent_id,q.score,q.ratio,q.tie,q.satisfied,q.total,'new',null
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

-- Fill only existing active scores that still correspond to the current forms.
with counts as (
 select m.id,s.satisfied,s.total
 from public.matches m join public.buyer_forms b on b.id=m.buyer_id
 join public.property_forms p on p.id=m.property_id
 cross join lateral criteria_private.priority_totals(b,p) s
 where m.dev_active and m.priority_ratio=s.earned::numeric/nullif(s.possible,0)
)
update public.matches m set criteria_satisfied=c.satisfied,criteria_total=c.total
from counts c where m.id=c.id;
commit;
