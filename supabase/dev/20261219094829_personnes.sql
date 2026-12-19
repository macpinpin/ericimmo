-- DEV only. Keep the existing API keys and Auth identities. Never match by contact details.
begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;
lock table public.agents,public.buyers,public.property_mandates,public.vendeurs in access exclusive mode;
create temp table old_agents on commit drop as select * from public.agents;
create temp table old_buyers on commit drop as select * from public.buyer_forms;
create temp table old_sellers on commit drop as select * from public.vendeurs;
create temp table old_forms on commit drop as select * from public.mandate_forms;

create table public.personnes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('physique','morale')),
  name text not null, first_name text, last_name text, company text,
  email text, phone text, whatsapp text, photo_url text, nationality text, birthday date,
  civility text, birth_place text, birth_country text, address text, postal_code text, city text, country text,
  tax_number text, document_type text, document_number text, document_expiry text,
  marital_status text, marital_regime text, legal_form text, capital text, registry text,
  created_at timestamptz not null default now(),
  unique(owner_id,id)
);
alter table public.personnes enable row level security;
revoke all on public.personnes from public,anon,authenticated;
grant select on public.personnes to authenticated,service_role;
create policy own_personnes on public.personnes for select to authenticated using (owner_id=(select auth.uid()));
comment on table public.personnes is 'Identité par portefeuille. Les données de rôle et les mentions contractuelles restent distinctes.';

alter table public.agents add column personne_id uuid;
grant insert(personne_id) on public.agents to authenticated;
alter table public.buyers add column personne_id uuid;
alter table public.vendeurs add column personne_id uuid;

-- Prepare role links. The caller cannot bind a login to a supplied identity.
create function criteria_private.prepare_personne() returns trigger
language plpgsql security definer set search_path='' as $$
declare p public.personnes;
begin
  if tg_op='UPDATE' and old.personne_id is not null then
    if new.personne_id is distinct from old.personne_id then
      raise exception 'Identité non modifiable' using errcode='42501';
    end if;
    if tg_table_name='buyers' then
      if new.agent_id<>old.agent_id then new.personne_id:=gen_random_uuid(); end if;
    end if;
    return new;
  end if;
  if new.personne_id is null then
    new.personne_id:=gen_random_uuid();
    return new;
  end if;
  if tg_table_name='agents' then
    -- Private colleagues may reuse a private physical identity, never an Auth profile.
    select * into p from public.personnes where id=new.personne_id and owner_id=new.owner_id
      and kind='physique' and owner_id=auth.uid() for update;
    if not found or p.first_name is null or p.last_name is null
      or exists(select from public.agents where personne_id=p.id) then
      raise exception 'Personne indisponible pour ce contact' using errcode='42501';
    end if;
    new.first_name:=p.first_name; new.last_name:=p.last_name;
    new.email:=p.email; new.phone:=p.phone;
    return new;
  end if;
  select * into p from public.personnes where id=new.personne_id and owner_id=new.agent_id for update;
  if not found or (auth.uid() is not null and auth.uid()<>new.agent_id) then
    raise exception 'Personne indisponible' using errcode='42501';
  end if;
  if tg_table_name='buyers' then
    new.name:=p.name; new.first_name:=p.first_name; new.last_name:=p.last_name;
    new.phone:=p.phone; new.email:=p.email; new.nationality:=p.nationality;
    new.birthday:=p.birthday; new.company:=p.company;
  elsif (new.kind='coletiva')<>(p.kind='morale') then
    raise exception 'Nature de personne incompatible';
  end if;
  return new;
end $$;

-- Existing clients still write the role columns. Materialise identities only
-- after a successful insert (including Auth upserts), never during ON CONFLICT.
create function criteria_private.sync_personne() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  p public.personnes;
  pid uuid:=new.personne_id;
  birth date;
  label text;
begin
  select * into p from public.personnes where id=pid for update;
  if tg_table_name='agents' then
    label:=case when new.owner_id is not null then btrim(concat_ws(' ',new.first_name,new.last_name)) else new.name end;
    insert into public.personnes(id,owner_id,kind,name,first_name,last_name,email,phone,whatsapp,photo_url,created_at)
      values(pid,coalesce(new.owner_id,new.id),'physique',label,new.first_name,new.last_name,new.email,new.phone,
        new.whatsapp,new.photo_url,coalesce(new.created_at,now()))
    on conflict(id) do update set name=excluded.name,first_name=excluded.first_name,last_name=excluded.last_name,
       email=excluded.email,phone=excluded.phone,whatsapp=excluded.whatsapp,photo_url=excluded.photo_url;
  elsif tg_table_name='buyers' then
    if p.id is null then
      insert into public.personnes(id,owner_id,kind,name,first_name,last_name,company,email,phone,nationality,birthday,created_at)
        values(pid,new.agent_id,case when nullif(btrim(new.company),'') is not null and
          coalesce(nullif(btrim(new.first_name),''),nullif(btrim(new.last_name),'')) is null
          and (nullif(btrim(new.name),'') is null or new.name=new.company)
          then 'morale' else 'physique' end,new.name,new.first_name,new.last_name,new.company,new.email,new.phone,
          new.nationality,new.birthday,coalesce(new.created_at,now()));
    elsif row(new.name,new.first_name,new.last_name,new.company,new.email,new.phone,new.nationality,new.birthday)
       is distinct from row(p.name,p.first_name,p.last_name,p.company,p.email,p.phone,p.nationality,p.birthday) then
      if exists(select from public.agents where personne_id=pid) then
        raise exception 'Modifiez cette identité depuis la fiche agent.' using errcode='42501';
      end if;
      update public.personnes set name=new.name,first_name=new.first_name,last_name=new.last_name,company=new.company,
        email=new.email,phone=new.phone,nationality=new.nationality,birthday=new.birthday where id=pid and owner_id=new.agent_id;
    else return null;
    end if;
  else
    -- Sellers are contractual snapshots. Never write a CMI correction to a shared profile.
    if p.id is not null and (exists(select from public.agents where personne_id=pid)
       or exists(select from public.buyers where personne_id=pid)
       or exists(select from public.vendeurs v where v.personne_id=pid and
         (v.mandate_id,v.kind,v.position)<>(new.mandate_id,new.kind,new.position))) then return null; end if;
    if new.nascimento ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      begin birth:=new.nascimento::date; exception when datetime_field_overflow or invalid_datetime_format then birth:=null; end;
    end if;
    label:=case when new.kind='coletiva' then coalesce(new.firma,'') else btrim(concat_ws(' ',new.nome,new.apelidos)) end;
    insert into public.personnes(id,owner_id,kind,name,first_name,last_name,company,email,phone,nationality,birthday,
      civility,birth_place,birth_country,address,postal_code,city,country,tax_number,document_type,document_number,
      document_expiry,marital_status,marital_regime,legal_form,capital,registry)
    values(pid,new.agent_id,case when new.kind='coletiva' then 'morale' else 'physique' end,
      label,new.nome,new.apelidos,new.firma,new.email,new.telefone,new.nacionalidade,birth,new.civ,new.naturalidade,
      new.pais,coalesce(new.morada,new.sede),new."codigoPostal",new.localidade,new."paisMorada",new.nif,new."docTipo",
      new."docNumero",new."docValidade",new."estadoCivil",new."regimeBens",new."naturezaJuridica",new.capital,new.conservatoria)
    on conflict(id) do update set name=excluded.name,first_name=excluded.first_name,last_name=excluded.last_name,
      company=excluded.company,email=excluded.email,phone=excluded.phone,nationality=excluded.nationality,birthday=excluded.birthday,
      civility=excluded.civility,birth_place=excluded.birth_place,birth_country=excluded.birth_country,address=excluded.address,
      postal_code=excluded.postal_code,city=excluded.city,country=excluded.country,tax_number=excluded.tax_number,
      document_type=excluded.document_type,document_number=excluded.document_number,document_expiry=excluded.document_expiry,
      marital_status=excluded.marital_status,marital_regime=excluded.marital_regime,legal_form=excluded.legal_form,
      capital=excluded.capital,registry=excluded.registry;
    return null;
  end if;

  -- Keep the legacy read paths for transactions, exports and previous deployments.
  update public.buyers b set name=i.name,first_name=i.first_name,last_name=i.last_name,email=i.email,
    phone=i.phone,company=i.company,nationality=i.nationality,birthday=i.birthday
  from public.personnes i where i.id=pid and b.personne_id=pid and b.agent_id=i.owner_id and
    row(b.name,b.first_name,b.last_name,b.email,b.phone,b.company,b.nationality,b.birthday)
    is distinct from row(i.name,i.first_name,i.last_name,i.email,i.phone,i.company,i.nationality,i.birthday);
  return null;
end $$;

-- Defer collection so a seller can be reinserted during a single mandate save.
create function criteria_private.release_personne() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from public.personnes p where p.id=old.personne_id
    and not exists(select from public.agents where personne_id=p.id)
    and not exists(select from public.buyers where personne_id=p.id)
    and not exists(select from public.vendeurs where personne_id=p.id);
  return null;
end $$;
revoke execute on function criteria_private.prepare_personne(),criteria_private.sync_personne(),
  criteria_private.release_personne() from public,anon,authenticated;

create trigger personne_prepare before insert or update on public.agents
  for each row execute function criteria_private.prepare_personne();
create trigger personne_sync after insert or update on public.agents
  for each row execute function criteria_private.sync_personne();
create constraint trigger personne_release after delete or update of personne_id on public.agents
  deferrable initially deferred for each row when (old.personne_id is not null)
  execute function criteria_private.release_personne();
create trigger personne_prepare before insert or update on public.buyers
  for each row execute function criteria_private.prepare_personne();
create trigger personne_sync after insert or update on public.buyers
  for each row execute function criteria_private.sync_personne();
create constraint trigger personne_release after delete or update of personne_id on public.buyers
  deferrable initially deferred for each row when (old.personne_id is not null)
  execute function criteria_private.release_personne();
create trigger personne_prepare before insert or update on public.vendeurs
  for each row execute function criteria_private.prepare_personne();
create trigger personne_sync after insert or update on public.vendeurs
  for each row execute function criteria_private.sync_personne();
create constraint trigger personne_release after delete or update of personne_id on public.vendeurs
  deferrable initially deferred for each row when (old.personne_id is not null)
  execute function criteria_private.release_personne();
-- Allocate a fresh identity for every old row. No automatic deduplication.
update public.agents set personne_id=null;
update public.buyers set personne_id=null;
update public.vendeurs set personne_id=null;
alter table public.agents alter column personne_id set not null,
  add constraint agent_personne_unique unique(personne_id),
  add foreign key(personne_id) references public.personnes(id) deferrable initially deferred;
alter table public.buyers alter column personne_id set not null,
  add foreign key(agent_id,personne_id) references public.personnes(owner_id,id) deferrable initially deferred;
alter table public.vendeurs alter column personne_id set not null,
  add foreign key(agent_id,personne_id) references public.personnes(owner_id,id) deferrable initially deferred;
create index buyers_personne on public.buyers(personne_id,agent_id);
create index vendeurs_personne on public.vendeurs(personne_id,agent_id);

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
          jsonb_object_agg(v.code,v.valeur) filter(where not c.builtin) as extra
   from public.acheteurs_criteres v join public.criteres c using(code) where v.buyer_id=b.id
 ) f;

create or replace function criteria_private.save_buyer(p_id uuid,p_values jsonb,p_criteria jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  aid uuid := auth.uid();
  saved uuid;
  r public.buyers;
begin
  if aid is null or aid is distinct from (p_values->>'agent_id')::uuid then raise exception 'Agent invalide'; end if;
  select * into r from jsonb_populate_record(null::public.buyers,p_values);
  if p_id is null then
    insert into public.buyers(agent_id,personne_id,name,first_name,last_name,company,email,phone,nationality,birthday,source,budget_min,budget_max,district,concelho,freguesia,status,notes,first_contact,last_contact)
    values(aid,r.personne_id,r.name,r.first_name,r.last_name,r.company,r.email,r.phone,r.nationality,r.birthday,r.source,r.budget_min,r.budget_max,r.district,r.concelho,r.freguesia,r.status,r.notes,r.first_contact,r.last_contact) returning id into saved;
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

create or replace view public.mandate_forms with (security_invoker=true) as
select m.id,m.agent_id,m.property_id,m.contract_type,m.status,m.price,m.signed_at,
       m.created_at,m.updated_at,
       m.data || jsonb_build_object(
         'ownerKind',case when s.company_active then 'coletiva' else 'singular' end,
         'owners',coalesce(s.people,'[{"civ":"","nome":"","apelidos":"","nascimento":"","naturalidade":"","pais":"","nacionalidade":"","morada":"","codigoPostal":"","localidade":"","paisMorada":"","telefone":"","email":"","docTipo":"","docNumero":"","docValidade":"","nif":"","estadoCivil":"","regimeBens":"","direito":""}]'::jsonb),
         'empresa',coalesce(s.company,'{"firma":"","naturezaJuridica":"","capital":"","conservatoria":"","sede":"","qualidade":"","representante":{"civ":"","nome":"","apelidos":"","nascimento":"","naturalidade":"","pais":"","nacionalidade":"","morada":"","codigoPostal":"","localidade":"","paisMorada":"","telefone":"","email":"","docTipo":"","docNumero":"","docValidade":"","nif":""}}'::jsonb)
       ) as data, m.consultant_agent_id, m.angariador_agent_id, s.seller_links
from public.property_mandates m
cross join lateral (
  select jsonb_object_agg(kind||':'||position,personne_id) as seller_links,
         bool_or(kind='coletiva' and active) as company_active,
         jsonb_agg(fields order by position) filter(where kind='singular') as people,
         (jsonb_agg(fields) filter(where kind='coletiva'))->0 as company
  from (
    select v.kind,v.active,v.position,v.personne_id,
      jsonb_strip_nulls(to_jsonb(v))-array['agent_id','mandate_id','kind','position','active','personne_id'] as fields
    from public.vendeurs v where v.mandate_id=m.id and v.agent_id=m.agent_id
  ) details
) s;

create or replace function public.save_mandate(p_id uuid,p_values jsonb,p_parties jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  aid uuid := auth.uid();
  mid uuid;
  r public.property_mandates;
  previous public.vendeurs[];
  party public.vendeurs;
begin
  if aid is null or p_parties is null or not (p_parties ?& array['owners','ownerKind','empresa'])
     or jsonb_typeof(p_parties->'owners')<>'array' or jsonb_typeof(p_parties->'empresa')<>'object'
     or p_parties->>'ownerKind' is null
  then raise exception 'Missing seller form'; end if;
  r := jsonb_populate_record(null::public.property_mandates,p_values);
  if p_id is null then
    insert into public.property_mandates (
      agent_id,consultant_agent_id,angariador_agent_id,contract_type,
      business_type,
      price,
      additional_service_fee,
      liens_free,
      liens_description,
      commission_type,
      commission_percentage,
      commission_fixed_amount,
      payment_full_at_deed,
      payment_split_promissory_pct,
      payment_split_deed_pct,
      lister_name,
      lister_id_doc,
      lister_nif,
      lister_phone,
      lister_email,
      competent_court,
      special_conditions,
      contract_duration_months,
      status,
      signed_at,
      data,
      updated_at
    ) values (
      aid,r.consultant_agent_id,r.angariador_agent_id,r.contract_type,
      r.business_type,
      r.price,
      r.additional_service_fee,
      r.liens_free,
      r.liens_description,
      r.commission_type,
      r.commission_percentage,
      r.commission_fixed_amount,
      r.payment_full_at_deed,
      r.payment_split_promissory_pct,
      r.payment_split_deed_pct,
      r.lister_name,
      r.lister_id_doc,
      r.lister_nif,
      r.lister_phone,
      r.lister_email,
      r.competent_court,
      r.special_conditions,
      r.contract_duration_months,
      r.status,
      r.signed_at,
      r.data,
      r.updated_at
    ) returning id into strict mid;
  else
    update public.property_mandates set
      consultant_agent_id=case when p_values ? 'consultant_agent_id' then r.consultant_agent_id else consultant_agent_id end,
      angariador_agent_id=case when p_values ? 'angariador_agent_id' then r.angariador_agent_id else angariador_agent_id end,
      contract_type=r.contract_type,
      business_type=r.business_type,
      price=r.price,
      additional_service_fee=r.additional_service_fee,
      liens_free=r.liens_free,
      liens_description=r.liens_description,
      commission_type=r.commission_type,
      commission_percentage=r.commission_percentage,
      commission_fixed_amount=r.commission_fixed_amount,
      payment_full_at_deed=r.payment_full_at_deed,
      payment_split_promissory_pct=r.payment_split_promissory_pct,
      payment_split_deed_pct=r.payment_split_deed_pct,
      lister_name=r.lister_name,
      lister_id_doc=r.lister_id_doc,
      lister_nif=r.lister_nif,
      lister_phone=r.lister_phone,
      lister_email=r.lister_email,
      competent_court=r.competent_court,
      special_conditions=r.special_conditions,
      contract_duration_months=r.contract_duration_months,
      status=r.status,
      signed_at=r.signed_at,
      data=r.data,
      updated_at=r.updated_at
    where id=p_id and agent_id=aid returning id into strict mid;
    select array_agg(v) into previous from public.vendeurs v where v.mandate_id=mid and v.agent_id=aid;
    delete from public.vendeurs where mandate_id=mid and agent_id=aid;
  end if;
  for party in select * from public.cmi_seller_rows(mid,aid,p_parties) loop
    -- Compatibility for old clients: only reuse an unchanged row of this exact contract.
    -- Older clients omit the key. An explicit JSON null requests an independent identity.
    if party.personne_id is null and not coalesce((case when party.kind='coletiva' then p_parties->'empresa'
      else p_parties->'owners'->(party.position::int-1) end) ? 'personne_id',false) then
      select v.personne_id into party.personne_id from unnest(previous) v
       where (to_jsonb(v)-'personne_id'-'active')=(to_jsonb(party)-'personne_id'-'active');
    end if;
    insert into public.vendeurs select party.*;
  end loop;
  return mid;
end $$;

-- Preserve a complete copy at signature. Direct profile edits never rewrite contracts.
create table public.mandate_signatures (
  mandate_id uuid primary key references public.property_mandates(id) on delete cascade,
  agent_id uuid not null, signed_at date, captured_at timestamptz not null default now(), snapshot jsonb not null
);
alter table public.mandate_signatures enable row level security;
revoke all on public.mandate_signatures from public,anon,authenticated;
grant select on public.mandate_signatures to authenticated,service_role;
create policy read_own_signature on public.mandate_signatures for select to authenticated using(agent_id=(select auth.uid()));
insert into public.mandate_signatures(mandate_id,agent_id,signed_at,snapshot)
  select id,agent_id,signed_at,to_jsonb(m)-'seller_links' from public.mandate_forms m where status='signed' or signed_at is not null;

create function criteria_private.capture_signature() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.mandate_signatures(mandate_id,agent_id,signed_at,snapshot)
    select id,agent_id,signed_at,to_jsonb(m)-'seller_links' from public.mandate_forms m
     where m.id=new.id and (m.status='signed' or m.signed_at is not null)
    on conflict(mandate_id) do nothing;
  return null;
end $$;
revoke execute on function criteria_private.capture_signature() from public,anon,authenticated;
create constraint trigger capture_signature after insert or update on public.property_mandates
  deferrable initially deferred for each row when (new.status='signed' or new.signed_at is not null)
  execute function criteria_private.capture_signature();

do $$ begin
  if (select count(*) from public.personnes)<>(select count(*) from old_agents)+(select count(*) from old_buyers)+(select count(*) from old_sellers)
    or exists(select from old_agents x full join public.agents y using(id)
      where to_jsonb(x) is distinct from (to_jsonb(y)-'personne_id'))
    or exists(select from old_buyers x full join public.buyer_forms y using(id)
      where to_jsonb(x) is distinct from (to_jsonb(y)-'personne_id'-'personne_kind'-'agent_identity'-'shared_identity'))
    or exists(select from old_sellers x full join public.vendeurs y using(mandate_id,kind,position)
      where to_jsonb(x) is distinct from (to_jsonb(y)-'personne_id'))
    or exists(select from old_forms x full join public.mandate_forms y using(id)
      where to_jsonb(x) is distinct from (to_jsonb(y)-'seller_links'))
    then raise exception 'Écart dans la reprise des personnes'; end if;
end $$;
notify pgrst,'reload schema';
commit;
