-- DEV only. The deployment supplies the two confirmed login addresses.
begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;

alter table public.agents add column superuser boolean not null default false
  check (not superuser or owner_id is null);
comment on column public.agents.superuser is 'Autorise les courriels DEV. Ne confère aucun droit sur les dossiers.';

do $grant$
declare
  allowed text[] := string_to_array(current_setting('ericimmo.mail_accounts',true),',');
  n int;
  columns text;
begin
  update public.agents a set superuser=true
    from auth.users u where u.id=a.account_id and u.email_confirmed_at is not null
      and lower(u.email)=any(allowed) and lower(u.email)=lower(a.email);
  get diagnostics n = row_count;
  if n<>2 or cardinality(allowed)<>2 then raise exception 'Deux comptes confirmés requis'; end if;

  -- Table grants take precedence over a column REVOKE. Regrant only the old fields.
  revoke insert,update on public.agents from public,anon,authenticated;
  select string_agg(quote_ident(attname),',' order by attnum) into columns
    from pg_attribute where attrelid='public.agents'::regclass
      and attnum>0 and not attisdropped and attname<>'superuser';
  execute format('grant insert(%1$s),update(%1$s) on public.agents to authenticated',columns);
end $grant$;

-- Server-side rate limit per confirmed account and purpose, shared across instances.
create table criteria_private.mail_limits (
  agent_id uuid not null references public.agents(account_id) on delete cascade,
  purpose text not null,
  last_request timestamptz not null,
  primary key(agent_id,purpose)
);
alter table criteria_private.mail_limits enable row level security;
revoke all on criteria_private.mail_limits from public,anon,authenticated;

create function criteria_private.reserve_agent_mail(p_email text,p_kind text,p_dev boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  agent uuid;
begin
  if p_kind is null or p_kind not in ('recovery','contact','invite','match') then return null; end if;
  select a.account_id into agent from public.agents a
    join auth.users u on u.id=a.account_id
    where u.email_confirmed_at is not null and lower(u.email)=lower(p_email)
      and (p_dev is false or a.superuser) and a.owner_id is null;
  if agent is null then return null; end if;
  if p_kind<>'match' then
    insert into criteria_private.mail_limits as l values(agent,p_kind,clock_timestamp())
      on conflict (agent_id,purpose) do update set last_request=excluded.last_request
        where l.last_request < excluded.last_request -
          case when p_kind='recovery' then interval '90 seconds' else interval '10 seconds' end;
    if not found then return null; end if;
  end if;
  return agent;
end $$;

create function public.reserve_agent_mail(p_email text,p_kind text,p_dev boolean)
returns uuid language sql volatile security invoker set search_path='' as $$
  select criteria_private.reserve_agent_mail(p_email,p_kind,p_dev)
$$;
revoke execute on function public.reserve_agent_mail(text,text,boolean),
  criteria_private.reserve_agent_mail(text,text,boolean) from public,anon,authenticated;
grant usage on schema criteria_private to service_role;
grant execute on function public.reserve_agent_mail(text,text,boolean),
  criteria_private.reserve_agent_mail(text,text,boolean) to service_role;

-- Supabase Auth > Send Email hook, DEV only. Built-in Auth never sends directly.
-- The app generates recovery links without sending and checks the recipient before dispatch.
create function public.dev_block_auth_mail(event jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select '{}'::jsonb
$$;
revoke execute on function public.dev_block_auth_mail(jsonb) from public,anon,authenticated;
grant execute on function public.dev_block_auth_mail(jsonb) to supabase_auth_admin;

-- Return only the agent IDs on newly inserted pairs. No buyer or property data.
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
notify pgrst,'reload schema';
commit;
