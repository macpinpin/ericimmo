-- DEV only. The caller must verify the project and set the target in this session.
begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;
lock table public.property_mandates in access exclusive mode;
create temporary table original_mandates on commit drop as select * from public.property_mandates;

-- A participant may be a registered agent or a private contact. Keep the CMI
-- text and identifiers as printed, independently of future directory changes.
alter table public.property_mandates
  add column consultant_agent_id uuid references public.agents(id) on delete restrict,
  add column angariador_agent_id uuid references public.agents(id) on delete restrict;
create index mandates_consultant_idx on public.property_mandates(consultant_agent_id);
create index mandates_angariador_idx on public.property_mandates(angariador_agent_id);

-- Only link a uniquely named consultant when the name is the mandate owner's.
-- For an angariador require an unambiguous name and a matching phone or email.
with visible as (
  select m.id mid, m.agent_id, a.id aid, lower(btrim(m.data->>'consultor')) consultant,
    lower(btrim(m.lister_name)) lister, coalesce(m.data->>'angariadorNA','false')='true' as absent,
    lower(btrim(coalesce(nullif(btrim(a.name),''),concat_ws(' ',a.first_name,a.last_name)))) as agent_name,
    nullif(lower(btrim(m.lister_email)),'') in (lower(btrim(a.email)),lower(btrim(a.contact_email))) as email_ok,
    right(regexp_replace(m.lister_phone,'[^0-9]','','g'),9) as tel,
    right(regexp_replace(a.phone,'[^0-9]','','g'),9) as agent_tel
  from public.property_mandates m join public.agents a on a.owner_id is null or a.owner_id=m.agent_id
), candidates as (
  select mid,agent_id,
    array_agg(aid) filter(where consultant<>'' and consultant=agent_name) as consultants,
    array_agg(aid) filter(where not absent and lister<>'' and lister=agent_name
        and (email_ok or (length(tel)=9 and tel=agent_tel))) as listers
  from visible group by mid,agent_id
)
update public.property_mandates m set
  consultant_agent_id=case when c.consultants=array[c.agent_id] then c.agent_id end,
  angariador_agent_id=case when cardinality(c.listers)=1 then c.listers[1] end
from candidates c where c.mid=m.id;

do $$ begin
  if exists(select from original_mandates o full join public.property_mandates m using(id)
    where to_jsonb(o) is distinct from to_jsonb(m)-'consultant_agent_id'-'angariador_agent_id')
  then raise exception 'Les mandats historiques ne sont pas identiques'; end if;
end $$;

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid not null references public.property_mandates(id) on delete restrict,
  buyer_id uuid references public.buyers(id) on delete restrict,
  sale_price numeric(14,2) check(sale_price>0),
  sale_date date,
  commission_total numeric(14,2) not null default 0 check(commission_total>=0),
  status text not null default 'draft' check(status in ('draft','completed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id,mandate_id),
  check (status<>'completed' or (buyer_id is not null and sale_price is not null and sale_date is not null))
);
create unique index transactions_completed_idx on public.transactions(mandate_id) where status='completed';
create index transactions_mandate_idx on public.transactions(mandate_id);
create index transactions_buyer_idx on public.transactions(buyer_id);
create table public.transactions_agents (
  transaction_id uuid not null,
  mandate_id uuid not null,
  agent_id uuid not null references public.agents(id) on delete restrict,
  agency_id uuid references public.agences_immo(id) on delete restrict,
  agent_name text not null,
  agency_name text,
  role text not null check(role in ('seller_agent','buyer_agent','consultant','angariador','other')),
  position integer not null check(position>0),
  commission_percentage numeric(5,2) not null check(commission_percentage between 0 and 100),
  commission_amount numeric(14,2) not null check(commission_amount>=0),
  primary key(transaction_id,agent_id,role),
  unique(transaction_id,position),
  foreign key(transaction_id,mandate_id) references public.transactions(id,mandate_id) on delete cascade
);
create index transactions_agents_agent_idx on public.transactions_agents(agent_id,transaction_id);
create index transactions_agents_agency_idx on public.transactions_agents(agency_id);
create index transactions_agents_mandate_idx on public.transactions_agents(mandate_id);

alter table public.transactions enable row level security;
alter table public.transactions_agents enable row level security;
revoke all on public.transactions,public.transactions_agents from public,anon,authenticated;
grant select on public.transactions,public.transactions_agents to authenticated, service_role;
-- The owner reads the entire allocation. Other participants see their own
-- lines and the sale summary only. Buyer and mandate RLS are unchanged.
create policy read_sale_participation on public.transactions_agents for select to authenticated using (
  agent_id=(select auth.uid()) or exists(
    select 1 from public.property_mandates m where m.id=transactions_agents.mandate_id and m.agent_id=(select auth.uid()))
);
create policy read_sale on public.transactions for select to authenticated using (
  exists(select 1 from public.property_mandates m where m.id=transactions.mandate_id and m.agent_id=(select auth.uid()))
  or exists(select 1 from public.transactions_agents l where l.transaction_id=transactions.id and l.agent_id=(select auth.uid()))
);

-- Also guard direct writes through the existing mandate API.
create function criteria_private.guard_mandate_links()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if tg_op='UPDATE' and old.property_id is not null and old.property_id is distinct from new.property_id
    and exists(select from public.transactions t where t.mandate_id=old.id)
    then raise exception 'Ce bien est rattaché à une transaction.'; end if;
  if exists(select from unnest(array[new.consultant_agent_id,new.angariador_agent_id]) ref
      where ref is not null and not exists(
        select from public.agents a where a.id=ref and (a.owner_id is null or a.owner_id=new.agent_id)))
    then raise exception 'Agent indisponible pour ce dossier.'; end if;
  if new.data->>'angariadorNA'='true' then new.angariador_agent_id:=null; end if;
  return new;
end $$;
revoke execute on function criteria_private.guard_mandate_links() from public,anon,authenticated;
create trigger verify_mandate_agents before insert or update on public.property_mandates
for each row execute function criteria_private.guard_mandate_links();

-- Append the two links without rewriting any CMI JSON or changing the old API signature.
create or replace view public.mandate_forms with (security_invoker=true) as
select m.id,m.agent_id,m.property_id,m.contract_type,m.status,m.price,m.signed_at,
       m.created_at,m.updated_at,
       m.data || jsonb_build_object(
         'ownerKind',case when s.company_active then 'coletiva' else 'singular' end,
         'owners',coalesce(s.people,'[{"civ":"","nome":"","apelidos":"","nascimento":"","naturalidade":"","pais":"","nacionalidade":"","morada":"","codigoPostal":"","localidade":"","paisMorada":"","telefone":"","email":"","docTipo":"","docNumero":"","docValidade":"","nif":"","estadoCivil":"","regimeBens":"","direito":""}]'::jsonb),
         'empresa',coalesce(s.company,'{"firma":"","naturezaJuridica":"","capital":"","conservatoria":"","sede":"","qualidade":"","representante":{"civ":"","nome":"","apelidos":"","nascimento":"","naturalidade":"","pais":"","nacionalidade":"","morada":"","codigoPostal":"","localidade":"","paisMorada":"","telefone":"","email":"","docTipo":"","docNumero":"","docValidade":"","nif":""}}'::jsonb)
       ) as data, m.consultant_agent_id, m.angariador_agent_id
from public.property_mandates m
cross join lateral (
  select bool_or(kind='coletiva' and active) as company_active,
         jsonb_agg(fields order by position) filter(where kind='singular') as people,
         (jsonb_agg(fields) filter(where kind='coletiva'))->0 as company
  from (
    select v.kind,v.active,v.position,
      jsonb_strip_nulls(to_jsonb(v))-array['agent_id','mandate_id','kind','position','active'] as fields
    from public.vendeurs v where v.mandate_id=m.id and v.agent_id=m.agent_id
  ) details
) s;

create or replace function public.save_mandate(p_id uuid,p_values jsonb,p_parties jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  aid uuid := auth.uid();
  mid uuid;
  r public.property_mandates;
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
    delete from public.vendeurs where mandate_id=mid and agent_id=aid;
  end if;
  insert into public.vendeurs select * from public.cmi_seller_rows(mid,aid,p_parties);
  return mid;
end $$;

-- One write path to enforce ownership, buyer privacy, totals and immutable
-- snapshots. All updates are atomic, including the participant allocations.
create function criteria_private.save_transaction(p_id uuid,p_values jsonb,p_participants jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  aid uuid := auth.uid();
  mid uuid := (p_values->>'mandate_id')::uuid;
  bid uuid := (p_values->>'buyer_id')::uuid;
  price numeric := (p_values->>'sale_price')::numeric;
  sold date := (p_values->>'sale_date')::date;
  total numeric := coalesce((p_values->>'commission_total')::numeric,0);
  state text := coalesce(p_values->>'status','draft');
  pid uuid;
  sid uuid;
  previous public.transactions;
  part jsonb;
  a public.agents;
  pct numeric;
  allocated numeric := 0;
  paid numeric := 0;
  next_amount numeric;
  pos integer := 0;
begin
  if aid is null then raise exception 'Connexion requise.'; end if;
  select property_id into pid from public.property_mandates where id=mid and agent_id=aid for update;
  if not found or (pid is not null and not exists(
      select 1 from public.properties p where p.id=pid and p.agent_id=aid))
    then raise exception 'Mandat inaccessible.'; end if;

  if p_id is not null then
    select * into previous from public.transactions where id=p_id and mandate_id=mid for update;
    if not found or previous.status<>'draft'
      then raise exception 'Seul un brouillon peut être modifié.'; end if;
    if previous.updated_at is distinct from (p_values->>'updated_at')::timestamptz
      then raise exception 'Transaction modifiée entre-temps. Rechargez la page.'; end if;
    if state='cancelled' then
      update public.transactions set status='cancelled',updated_at=clock_timestamp() where id=p_id;
      return p_id;
    end if;
  end if;
  if state not in ('draft','completed') or jsonb_typeof(p_participants) is distinct from 'array'
    then raise exception 'Transaction invalide.'; end if;
  if price<=0 or price>=1000000000000 or price<>round(price,2)
     or total<0 or total>=1000000000000 or total<>round(total,2)
    then raise exception 'Vérifiez les montants et leurs décimales.'; end if;
  if state='completed' and (pid is null or bid is null or price is null or sold is null or not isfinite(sold)
    or jsonb_array_length(p_participants)=0)
    then raise exception 'Indiquez le bien, l’acheteur, le prix, la date et les intervenants.'; end if;
  if bid is not null and not exists(
    select 1 from public.buyers b where b.id=bid and (
      b.agent_id=aid or exists(select 1 from public.matches m where m.property_id=pid
       and m.buyer_id=b.id and m.seller_agent_id=aid and m.buyer_agent_id=b.agent_id and m.dev_active)
      or (previous.buyer_id=bid and p_id is not null)
    )
  ) then raise exception 'Acheteur inaccessible pour ce bien.'; end if;

  if p_id is null then
    insert into public.transactions(mandate_id,buyer_id,sale_price,sale_date,commission_total,status)
    values(mid,bid,price,sold,total,state) returning id into sid;
  else
    update public.transactions set buyer_id=bid,sale_price=price,sale_date=sold,commission_total=total,
      status=state,updated_at=greatest(clock_timestamp(),previous.updated_at+interval '1 microsecond')
      where id=p_id returning id into sid;
    delete from public.transactions_agents where transaction_id=sid;
  end if;
  for part in select value from jsonb_array_elements(p_participants) loop
    select * into a from public.agents
      where id=(part->>'agent_id')::uuid and (owner_id is null or owner_id=aid) for share;
    if not found then raise exception 'Intervenant inaccessible.'; end if;
    pct := (part->>'commission_percentage')::numeric;
    if pct is null or pct not between 0 and 100 or pct<>round(pct,2) or allocated+pct>100
      then raise exception 'Parts de commission invalides ou supérieures à 100 %%.'; end if;
    pos := pos+1;
    allocated := allocated+pct;
    next_amount := round(total*allocated/100,2);
    insert into public.transactions_agents(transaction_id,mandate_id,agent_id,agency_id,
      agent_name,agency_name,role,position,commission_percentage,commission_amount)
      values(sid,mid,a.id,a.agency_id,
        coalesce(nullif(btrim(a.name),''),nullif(btrim(concat_ws(' ',a.first_name,a.last_name)),''),'Sans nom'),
        a.agency,part->>'role',pos,pct,next_amount-paid);
    paid := next_amount;
  end loop;
  if state='completed' and total>0 and allocated<>100 then
    raise exception 'La répartition doit atteindre 100 %% pour finaliser la vente.';
  end if;
  return sid;
end $$;

create function public.save_transaction(p_id uuid,p_values jsonb,p_participants jsonb)
returns uuid language sql volatile security invoker set search_path='' as $$
  select criteria_private.save_transaction(p_id,p_values,p_participants)
$$;
revoke execute on function criteria_private.save_transaction(uuid,jsonb,jsonb),
  public.save_transaction(uuid,jsonb,jsonb) from public,anon;
grant execute on function criteria_private.save_transaction(uuid,jsonb,jsonb),
  public.save_transaction(uuid,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
