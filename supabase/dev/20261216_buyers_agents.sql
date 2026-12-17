-- DEV only. The caller must supply the digest of the verified profiles backup
-- in ericimmo.profiles_backup_md5 before running this single transaction.
begin;
set local lock_timeout = '5s';
lock table public.agents, public.buyers, public.profiles in access exclusive mode;

do $$
begin
  if current_setting('ericimmo.profiles_backup_md5', true) is distinct from
      (select md5(coalesce(jsonb_agg(to_jsonb(p) order by id)::text,'[]')) from public.profiles p)
  then raise exception 'Missing or stale profiles backup'; end if;
  if exists (select from public.profiles p left join public.agents a on a.account_id=p.id
             where a.id is null)
  then raise exception 'Profile without an agent account'; end if;
end $$;

-- Existing content is authoritative for the public site.
update public.agents a set
  bio = case when nullif(btrim(a.bio),'') is null and nullif(btrim(p.bio),'') is not null
             then p.bio else a.bio end,
  powered_by = case when nullif(btrim(a.powered_by),'') is null and nullif(btrim(p.powered_by),'') is not null
                    then p.powered_by else a.powered_by end
from public.profiles p
where a.account_id=p.id and (nullif(btrim(a.bio),'') is null or nullif(btrim(a.powered_by),'') is null);

-- Only accounts can own buyers. Never cascade a deletion to the buyer list.
alter table public.buyers
  drop constraint buyers_agent_id_fkey,
  alter column agent_id set not null,
  add constraint buyers_agent_id_fkey foreign key (agent_id)
    references public.agents(account_id) on delete no action;
create index if not exists buyers_agent_id_idx on public.buyers(agent_id);
drop table public.profiles restrict;
notify pgrst, 'reload schema';
commit;
