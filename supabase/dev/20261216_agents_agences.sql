-- DEV only. Run as one transaction, after the 2026-12-15 snapshot.
begin;
set local lock_timeout = '5s';
lock table public.agents, public.colleagues in access exclusive mode;

-- account_id retains Auth ownership without creating logins for private contacts.
alter table public.agents
  drop constraint agents_id_fkey,
  alter column id set default gen_random_uuid(),
  alter column email drop not null,
  add column owner_id uuid,
  add column account_id uuid generated always as
    (case when owner_id is null then id end) stored unique references auth.users(id) on delete cascade,
  add column first_name text,
  add column last_name text,
  add column title text,
  add column agency text,
  add column agency_id uuid,
  add column district text,
  add column specialty text,
  add column property_id uuid references public.properties(id) on delete set null,
  add column notes text,
  add column contact_synced_at timestamptz,
  add column concelho text,
  add constraint agents_kind_check check (
    (owner_id is null and email is not null and first_name is null and last_name is null
      and title is null and district is null and specialty is null and property_id is null
      and notes is null and contact_synced_at is null and concelho is null)
    or (owner_id is not null and first_name is not null and last_name is not null and slug is null)
  );
alter table public.agents add foreign key (owner_id) references public.agents(account_id) on delete cascade;
create index agents_owner_created_idx on public.agents(owner_id,created_at desc);
create index agents_property_idx on public.agents(property_id);

-- Keep the existing PostgREST hints and restrict these roles to actual accounts.
alter table public.properties drop constraint properties_agent_id_fkey,
  add constraint properties_agent_id_fkey foreign key (agent_id) references public.agents(account_id) on delete cascade;
alter table public.property_documents drop constraint property_documents_agent_id_fkey,
  add constraint property_documents_agent_id_fkey foreign key (agent_id) references public.agents(account_id) on delete cascade;
alter table public.property_mandates drop constraint property_mandates_agent_id_fkey,
  add constraint property_mandates_agent_id_fkey foreign key (agent_id) references public.agents(account_id) on delete cascade;
alter table public.matches drop constraint matches_buyer_agent_id_fkey,
  add constraint matches_buyer_agent_id_fkey foreign key (buyer_agent_id) references public.agents(account_id) on delete cascade;
alter table public.matches drop constraint matches_seller_agent_id_fkey,
  add constraint matches_seller_agent_id_fkey foreign key (seller_agent_id) references public.agents(account_id) on delete cascade;

drop policy "Agents visibles publiquement" on public.agents;
drop policy "Agent insere son profil" on public.agents;
drop policy "Agent modifie son propre profil" on public.agents;
create policy public_profiles on public.agents for select using (owner_id is null);
create policy insert_profile on public.agents for insert to authenticated
  with check (owner_id is null and id = (select auth.uid()));
create policy edit_profile on public.agents for update to authenticated
  using (owner_id is null and id = (select auth.uid()))
  with check (owner_id is null and id = (select auth.uid()));
create policy own_contacts on public.agents for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.agents from anon, authenticated;
grant select on public.agents to anon, authenticated;
grant insert,update,delete on public.agents to authenticated;

create table public.agences_immo (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.agents(account_id) on delete cascade,
  name text not null check (name = btrim(name) and name <> '')
);
create unique index agences_immo_owner_name on public.agences_immo(owner_id,lower(name));
alter table public.agences_immo enable row level security;
revoke all on public.agences_immo from anon, authenticated;
grant select,insert on public.agences_immo to authenticated;
grant all on public.agences_immo to service_role;
create policy read_agencies on public.agences_immo for select to authenticated
  using (owner_id = (select auth.uid()));
create policy add_agencies on public.agences_immo for insert to authenticated
  with check (owner_id = (select auth.uid()));
alter table public.agents add foreign key (agency_id) references public.agences_immo(id) on delete set null;
create index agents_agency_idx on public.agents(agency_id);

-- Preserve the exact input label for exports and old clients. An explicit FK
-- change takes precedence, including ON DELETE SET NULL.
create function public.link_agent_agency() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  who uuid := coalesce(new.owner_id,new.id);
  label text := nullif(btrim(new.agency),'');
begin
  if tg_op = 'UPDATE' then
    if new.id <> old.id or new.owner_id is distinct from old.owner_id then
      raise exception 'Agent identity cannot change';
    end if;
    if new.agency_id is not distinct from old.agency_id and new.agency is not distinct from old.agency then
      return new;
    end if;
  end if;
  if (tg_op = 'INSERT' and new.agency_id is not null)
    or (tg_op = 'UPDATE' and new.agency_id is distinct from old.agency_id) then
    new.agency := null;
    if new.agency_id is not null then
      select name into strict new.agency from public.agences_immo where id=new.agency_id and owner_id=who;
    end if;
  elsif label is null then
    new.agency_id := null;
  else
    insert into public.agences_immo(owner_id,name) values(who,label)
      on conflict (owner_id,lower(name)) do nothing;
    select id into strict new.agency_id from public.agences_immo
      where owner_id=who and lower(name)=lower(label);
  end if;
  return new;
end $$;
revoke execute on function public.link_agent_agency() from public, anon, authenticated;
create trigger link_agent_agency before insert or update on public.agents
  for each row execute function public.link_agent_agency();

insert into public.agents(id,owner_id,first_name,last_name,title,agency,phone,email,district,
  specialty,property_id,notes,contact_synced_at,created_at,concelho)
select id,agent_id,first_name,last_name,title,agency,phone,email,district,
  specialty,property_id,notes,contact_synced_at,created_at,concelho from public.colleagues;

alter table public.colleagues rename to colleagues_before_merge;
create view public.colleagues with (security_invoker=true) as
select id,owner_id as agent_id,first_name,last_name,title,agency,phone,email,district,
  specialty,property_id,notes,contact_synced_at,created_at,concelho
from public.agents where owner_id is not null with local check option;
revoke all on public.colleagues from anon, authenticated;
grant select,insert,update,delete on public.colleagues to authenticated, service_role;
do $$
begin
  if exists (select * from public.colleagues_before_merge except all select * from public.colleagues)
    or exists (select * from public.colleagues except all select * from public.colleagues_before_merge)
    or exists (select from public.agents where nullif(btrim(agency),'') is not null and agency_id is null)
  then raise exception 'Incomplete contact migration'; end if;
end $$;
drop table public.colleagues_before_merge;
notify pgrst, 'reload schema';
commit;
