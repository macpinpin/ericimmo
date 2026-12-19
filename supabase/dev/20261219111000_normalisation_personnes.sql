-- DEV only. Compare projected records before committing any column removal.
begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;
lock table public.agents,public.buyers,public.property_mandates,public.vendeurs,public.personnes in access exclusive mode;
create temp table before_agents on commit drop as select * from public.agents;
create temp table before_buyers on commit drop as select * from public.buyer_forms;
create temp table before_vendeurs on commit drop as select * from public.vendeurs;
create temp table before_mandates on commit drop as select * from public.mandate_forms;

drop trigger personne_sync on public.agents;
drop trigger personne_prepare on public.agents;
drop trigger personne_sync on public.buyers;
drop trigger personne_prepare on public.buyers;
drop trigger personne_sync on public.vendeurs;
drop trigger personne_prepare on public.vendeurs;
drop function criteria_private.sync_personne();
drop function criteria_private.prepare_personne();

-- Public accounts expose only agent profile fields. Never expose the underlying private person.
create function criteria_private.agent_card(aid uuid)
returns table(name text,first_name text,last_name text,phone text,email text,photo_url text,whatsapp text)
language sql stable security definer set search_path='' as $$
  select p.name,p.first_name,p.last_name,p.phone,p.email,p.photo_url,p.whatsapp
  from public.agents a join public.personnes p on p.id=a.personne_id
  where a.id=aid and (a.owner_id is null or a.owner_id=auth.uid() or current_setting('role',true) in ('service_role','postgres') or session_user='postgres' and current_setting('role',true)='none')
$$;
revoke all on function criteria_private.agent_card(uuid) from public;

grant execute on function criteria_private.agent_card(uuid) to anon,authenticated,service_role;

create view public.agent_forms with(security_invoker=true) as
select a.id,p.email,p.name,p.phone,p.photo_url,a.network,a.bio,a.created_at,a.slug,a.powered_by,a.bio_translations,p.whatsapp,a.contact_email,a.cmi_defaults,a.owner_id,a.account_id,p.first_name,p.last_name,a.title,a.agency,a.agency_id,a.district,a.specialty,a.property_id,a.notes,a.contact_synced_at,a.concelho,a.superuser,a.personne_id
from public.agents a cross join lateral criteria_private.agent_card(a.id) p;
revoke all on public.agent_forms from public,anon,authenticated;
grant select on public.agent_forms to anon,authenticated,service_role;
create or replace view public.colleagues with(security_invoker=true) as
select id,owner_id as agent_id,first_name,last_name,title,agency,phone,email,district,
 specialty,property_id,notes,contact_synced_at,created_at,concelho
from public.agent_forms where owner_id is not null;

create view public.seller_forms with(security_invoker=true) as
select v.mandate_id,
  v.agent_id,
  v.kind,
  v.position,
  v.active,
  case when v.kind='singular' then p.civility end as "civ",
  case when v.kind='singular' then coalesce(p.first_name,case when p.last_name is null then nullif(p.name,'') end) end as "nome",
  case when v.kind='singular' then p.last_name end as "apelidos",
  case when v.kind='singular' then p.birthday::text end as "nascimento",
  case when v.kind='singular' then p.birth_place end as "naturalidade",
  case when v.kind='singular' then p.birth_country end as "pais",
  case when v.kind='singular' then p.nationality end as "nacionalidade",
  case when v.kind='singular' then p.address end as "morada",
  case when v.kind='singular' then p.postal_code end as "codigoPostal",
  case when v.kind='singular' then p.city end as "localidade",
  case when v.kind='singular' then p.country end as "paisMorada",
  case when v.kind='singular' then p.phone end as "telefone",
  case when v.kind='singular' then p.email end as "email",
  case when v.kind='singular' then p.document_type end as "docTipo",
  case when v.kind='singular' then p.document_number end as "docNumero",
  case when v.kind='singular' then p.document_expiry end as "docValidade",
  case when v.kind='singular' then p.tax_number end as "nif",
  case when v.kind='singular' then p.marital_status end as "estadoCivil",
  case when v.kind='singular' then p.marital_regime end as "regimeBens",
  v.direito,
  case when v.kind='coletiva' then p.company end as "firma",
  case when v.kind='coletiva' then p.legal_form end as "naturezaJuridica",
  case when v.kind='coletiva' then p.capital end as "capital",
  case when v.kind='coletiva' then p.registry end as "conservatoria",
  case when v.kind='coletiva' then p.address end as "sede",
  v.qualidade,
  v.representante,
  v.personne_id
from public.vendeurs v join public.personnes p on p.id=v.personne_id and p.owner_id=v.agent_id;
revoke all on public.seller_forms from public,anon,authenticated;
grant select on public.seller_forms to authenticated,service_role;

create or replace view public.mandate_forms with (security_invoker=true) as
select m.id,m.agent_id,m.property_id,m.contract_type,m.status,m.price,m.signed_at,
       m.created_at,m.updated_at,
       m.data || coalesce((select jsonb_build_object('ownerKind',s1.snapshot#>'{data,ownerKind}',
          'owners',s1.snapshot#>'{data,owners}','empresa',s1.snapshot#>'{data,empresa}')
          from public.mandate_signatures s1 where s1.mandate_id=m.id),jsonb_build_object(
         'ownerKind',case when s.company_active then 'coletiva' else 'singular' end,
         'owners',coalesce(s.people,'[{"civ":"","nome":"","apelidos":"","nascimento":"","naturalidade":"","pais":"","nacionalidade":"","morada":"","codigoPostal":"","localidade":"","paisMorada":"","telefone":"","email":"","docTipo":"","docNumero":"","docValidade":"","nif":"","estadoCivil":"","regimeBens":"","direito":""}]'::jsonb),
         'empresa',coalesce(s.company,'{"firma":"","naturezaJuridica":"","capital":"","conservatoria":"","sede":"","qualidade":"","representante":{"civ":"","nome":"","apelidos":"","nascimento":"","naturalidade":"","pais":"","nacionalidade":"","morada":"","codigoPostal":"","localidade":"","paisMorada":"","telefone":"","email":"","docTipo":"","docNumero":"","docValidade":"","nif":""}}'::jsonb)
       )) as data, m.consultant_agent_id, m.angariador_agent_id, s.seller_links,
       exists(select from public.mandate_signatures ms where ms.mandate_id=m.id) as sellers_frozen
from public.property_mandates m
cross join lateral (
  select jsonb_object_agg(kind||':'||position,personne_id) as seller_links,
         bool_or(kind='coletiva' and active) as company_active,
         jsonb_agg(fields order by position) filter(where kind='singular') as people,
         (jsonb_agg(fields) filter(where kind='coletiva'))->0 as company
  from (
    select v.kind,v.active,v.position,v.personne_id,
      jsonb_strip_nulls(to_jsonb(v))-array['agent_id','mandate_id','kind','position','active','personne_id'] as fields
    from public.seller_forms v where v.mandate_id=m.id and v.agent_id=m.agent_id
  ) details
) s;


-- Remove storage only after the views have been redirected. No cascading drops.
alter table public.agents
  drop column "name",
  drop column "first_name",
  drop column "last_name",
  drop column "phone",
  drop column "email",
  drop column "photo_url",
  drop column "whatsapp";
alter table public.buyers
  drop column "name",
  drop column "first_name",
  drop column "last_name",
  drop column "phone",
  drop column "email",
  drop column "nationality",
  drop column "birthday",
  drop column "company";
alter table public.vendeurs
  drop column "civ",
  drop column "nome",
  drop column "apelidos",
  drop column "nascimento",
  drop column "naturalidade",
  drop column "pais",
  drop column "nacionalidade",
  drop column "morada",
  drop column "codigoPostal",
  drop column "localidade",
  drop column "paisMorada",
  drop column "telefone",
  drop column "email",
  drop column "docTipo",
  drop column "docNumero",
  drop column "docValidade",
  drop column "nif",
  drop column "estadoCivil",
  drop column "regimeBens",
  drop column "firma",
  drop column "naturezaJuridica",
  drop column "capital",
  drop column "conservatoria",
  drop column "sede";
alter table public.agents add constraint agents_kind_check check (
 (owner_id is null and title is null and district is null and specialty is null and property_id is null
   and notes is null and contact_synced_at is null and concelho is null) or (owner_id is not null and slug is null));
revoke insert,update on public.agents from authenticated,anon;
revoke insert(id,network,bio,created_at,slug,powered_by,bio_translations,contact_email,cmi_defaults,owner_id,account_id,title,agency,agency_id,district,specialty,property_id,notes,contact_synced_at,concelho,superuser,personne_id),update(id,network,bio,created_at,slug,powered_by,bio_translations,contact_email,cmi_defaults,owner_id,account_id,title,agency,agency_id,district,specialty,property_id,notes,contact_synced_at,concelho,superuser,personne_id) on public.agents from authenticated,anon;
grant update(bio,bio_translations,cmi_defaults,contact_synced_at,powered_by) on public.agents to authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path='' as $$
declare pid uuid;
begin
  insert into public.personnes(owner_id,kind,name,email) values(new.id,'physique','',new.email) returning id into pid;
  insert into public.agents(id,personne_id) values(new.id,pid);
  return new;
end $$;


-- Only allow profile fields for self and professional fields for owned contacts.
create function criteria_private.save_agent(p_id uuid,p_values jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  aid uuid:=auth.uid();
  a public.agents;
  p public.personnes;
  r public.agent_forms;
  saved uuid;
begin
  if aid is null then raise insufficient_privilege; end if;
  if p_id is null then
    if (p_values->>'owner_id')::uuid is distinct from aid then raise insufficient_privilege; end if;
    r:=jsonb_populate_record(null::public.agent_forms,p_values);
    if r.personne_id is null then
      insert into public.personnes(owner_id,kind,name,first_name,last_name,phone,email)
      values(aid,'physique',btrim(concat_ws(' ',r.first_name,r.last_name)),r.first_name,r.last_name,r.phone,r.email)
      returning * into p;
    else
      select * into p from public.personnes where id=r.personne_id and owner_id=aid and kind='physique' for update;
    end if;
    if p.first_name is null or p.last_name is null then raise insufficient_privilege; end if;
    insert into public.agents(owner_id,personne_id,title,agency,district,concelho,specialty,property_id,notes)
      values(aid,p.id,r.title,r.agency,r.district,r.concelho,r.specialty,r.property_id,r.notes) returning id into saved;
    return saved;
  end if;

  select * into a from public.agents where id=p_id and (owner_id=aid or account_id=aid) for update;
  if not found then raise insufficient_privilege; end if;
  select * into strict p from public.personnes where id=a.personne_id and owner_id=aid for update;
  select * into strict r from public.agent_forms where id=a.id;
  r:=jsonb_populate_record(r,p_values);
  if a.owner_id is null then
    update public.personnes set name=r.name,phone=r.phone,whatsapp=r.whatsapp,photo_url=r.photo_url where id=p.id;
    update public.agents set agency=r.agency,slug=r.slug,bio=r.bio,powered_by=r.powered_by,
      contact_email=r.contact_email where id=a.id;
  else
    if r.first_name is null or r.last_name is null then raise exception 'Nom et prénom requis'; end if;
    update public.personnes set name=btrim(concat_ws(' ',r.first_name,r.last_name)),first_name=r.first_name,
      last_name=r.last_name,email=r.email,phone=r.phone where id=p.id;
    update public.agents set title=r.title,agency=r.agency,district=r.district,concelho=r.concelho,
      specialty=r.specialty,property_id=r.property_id,notes=r.notes where id=a.id;
  end if;
  return a.id;
end $$;
revoke all on function criteria_private.save_agent(uuid,jsonb) from public,anon;
grant execute on function criteria_private.save_agent(uuid,jsonb) to authenticated;
create function public.save_agent(p_id uuid,p_values jsonb) returns setof public.agent_forms
language plpgsql security invoker set search_path='' as $$
declare saved uuid;
begin
  saved:=criteria_private.save_agent(p_id,p_values);
  return query select * from public.agent_forms where id=saved;
end $$;
revoke all on function public.save_agent(uuid,jsonb) from public,anon;
grant execute on function public.save_agent(uuid,jsonb) to authenticated;

CREATE OR REPLACE FUNCTION criteria_private.save_buyer(p_id uuid, p_values jsonb, p_criteria jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  aid uuid := auth.uid();
  saved uuid;
  r public.buyer_forms;
  p public.personnes;
begin
  if aid is null or aid is distinct from (p_values->>'agent_id')::uuid then raise exception 'Agent invalide'; end if;
  select * into r from jsonb_populate_record(null::public.buyer_forms,p_values);
  if p_id is null then
    if r.personne_id is null then
      insert into public.personnes(owner_id,kind,name,first_name,last_name,company,email,phone,nationality,birthday)
      values(aid,case when nullif(btrim(r.company),'') is not null and r.first_name is null and r.last_name is null
        and r.name=r.company then 'morale' else 'physique' end,r.name,r.first_name,r.last_name,r.company,r.email,r.phone,r.nationality,r.birthday)
        returning id into r.personne_id;
    elsif not exists(select from public.personnes where id=r.personne_id and owner_id=aid for update) then
      raise insufficient_privilege;
    end if;
    insert into public.buyers(agent_id,personne_id,source,budget_min,budget_max,district,concelho,freguesia,status,notes,first_contact,last_contact)
    values(aid,r.personne_id,r.source,r.budget_min,r.budget_max,r.district,r.concelho,r.freguesia,r.status,r.notes,r.first_contact,r.last_contact)
      returning id into saved;
  else
    select i.* into strict p from public.buyers b join public.personnes i on b.personne_id=i.id
      where b.id=p_id and b.agent_id=aid and i.owner_id=aid for update;
    if exists(select from public.agents where personne_id=p.id) then
      if row(r.name,r.first_name,r.last_name,r.company,r.email,r.phone,r.nationality,r.birthday)
        is distinct from row(p.name,p.first_name,p.last_name,p.company,p.email,p.phone,p.nationality,p.birthday)
        then raise insufficient_privilege using message='Modifiez cette identité depuis la fiche agent.'; end if;
    else
      update public.personnes set name=r.name,first_name=r.first_name,last_name=r.last_name,company=r.company,
        email=r.email,phone=r.phone,nationality=r.nationality,birthday=r.birthday where id=p.id;
    end if;
    update public.buyers set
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
end $function$
;

CREATE OR REPLACE FUNCTION criteria_private.agency_directory()
 RETURNS TABLE(agency_id uuid, agency_name text, agent_name text, private_contact boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid := auth.uid();
begin
  if not exists(select from public.agents where account_id=uid and owner_id is null and superuser) then
    raise insufficient_privilege using message='Accès réservé aux SuperUsers';
  end if;
  return query
    select g.id,g.name,case when a.id is not null then
      coalesce(nullif(btrim(a.name),''),nullif(btrim(concat_ws(' ',a.first_name,a.last_name)),''),'Nom non renseigné') end,
      a.owner_id is not null
    from public.agences_immo g full join
      (select * from public.agent_forms where owner_id is null or owner_id=uid) a on a.agency_id=g.id
    order by lower(g.name) nulls last,g.id,3;
end $function$
;

CREATE OR REPLACE FUNCTION criteria_private.save_transaction(p_id uuid, p_values jsonb, p_participants jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        coalesce((select nullif(btrim(name),'') from public.personnes where id=a.personne_id),'Sans nom'),
        a.agency,part->>'role',pos,pct,next_amount-paid);
    paid := next_amount;
  end loop;
  if state='completed' and total>0 and allocated<>100 then
    raise exception 'La répartition doit atteindre 100 %% pour finaliser la vente.';
  end if;
  return sid;
end $function$
;
drop function public.cmi_seller_rows(uuid,uuid,jsonb);
CREATE OR REPLACE FUNCTION public.cmi_seller_rows(mid uuid, aid uuid, parties jsonb)
 RETURNS SETOF public.seller_forms
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  mode text := coalesce(parties->>'ownerKind','singular');
  people jsonb := coalesce(parties->'owners','[]');
  company jsonb := coalesce(parties->'empresa','{}');
  item record;
  seller public.seller_forms;
begin
  if mode not in ('singular','coletiva') or jsonb_typeof(people)<>'array'
    or jsonb_typeof(company)<>'object' then raise exception 'Invalid seller data'; end if;
  for item in
    select 'singular' as kind, n as pos, person as fields
    from jsonb_array_elements(people) with ordinality as p(person,n)
    where jsonb_array_length(people)>1 or person->>'personne_id' is not null or (person-'personne_id') not in ('{}'::jsonb,'{"civ":"","nome":"","apelidos":"","nascimento":"","naturalidade":"","pais":"","nacionalidade":"","morada":"","codigoPostal":"","localidade":"","paisMorada":"","telefone":"","email":"","docTipo":"","docNumero":"","docValidade":"","nif":"","estadoCivil":"","regimeBens":"","direito":""}'::jsonb)
    union all
    select 'coletiva', 1, company
    where mode='coletiva' or company->>'personne_id' is not null or (company-'personne_id') not in ('{}'::jsonb,'{"firma":"","naturezaJuridica":"","capital":"","conservatoria":"","sede":"","qualidade":"","representante":{"civ":"","nome":"","apelidos":"","nascimento":"","naturalidade":"","pais":"","nacionalidade":"","morada":"","codigoPostal":"","localidade":"","paisMorada":"","telefone":"","email":"","docTipo":"","docNumero":"","docValidade":"","nif":""}}'::jsonb)
  loop
    seller := jsonb_populate_record(null::public.seller_forms,item.fields);
    seller.agent_id := aid;
    seller.mandate_id := mid;
    seller.kind := item.kind;
    seller.position := item.pos;
    seller.active := mode=item.kind;
    if jsonb_strip_nulls(item.fields) is distinct from
      (jsonb_strip_nulls(to_jsonb(seller)) - array['agent_id','mandate_id','kind','position','active'])
    then raise exception 'Invalid or unrecognised seller fields'; end if;
    return next seller;
  end loop;
end $function$
;
revoke all on function public.cmi_seller_rows(uuid,uuid,jsonb) from public,anon;
grant execute on function public.cmi_seller_rows(uuid,uuid,jsonb) to authenticated;

-- The caller writes the mandate under RLS. Only this helper may write its private identities.
create function criteria_private.save_parties(mid uuid,parties jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
  aid uuid:=auth.uid();
  party public.seller_forms;
  p public.personnes;
  prev public.seller_forms[];
  legal boolean;
  fresh boolean;
  protected boolean;
  signed boolean;
  fields jsonb;
  people jsonb:='[]';
  company jsonb;
begin
  select status='signed' or signed_at is not null into signed from public.property_mandates
    where id=mid and agent_id=aid for update;
  if not found then raise insufficient_privilege; end if;
  if exists(select from public.mandate_signatures where mandate_id=mid) then return; end if;
  select array_agg(v) into prev from public.seller_forms v where v.mandate_id=mid;
  delete from public.vendeurs where mandate_id=mid;
  for party in select * from public.cmi_seller_rows(mid,aid,parties) loop
    legal:=party.kind='coletiva';
    fields:=case when legal then parties->'empresa' else parties->'owners'->(party.position::int-1) end;
    if not (fields ? 'personne_id') then
      select v.personne_id into party.personne_id from unnest(prev) v
       where (to_jsonb(v)-'personne_id'-'active')=(to_jsonb(party)-'personne_id'-'active');
    end if;
    if legal then company:=fields-'personne_id'; else people:=people||jsonb_build_array(fields-'personne_id'); end if;
    fresh:=party.personne_id is null;
    if fresh then
      insert into public.personnes(owner_id,kind,name)
        values(aid,case when legal then 'morale' else 'physique' end,'') returning * into p;
    else
      select * into p from public.personnes where id=party.personne_id and owner_id=aid for update;
      if not found or (p.kind='morale')<>legal then raise insufficient_privilege; end if;
    end if;
    protected:=exists(select from public.agents where personne_id=p.id);
    -- A signed contract can have a different address from a shared profile.
    if fresh or not signed or not (protected or exists(select from public.buyers where personne_id=p.id)
      or exists(select from public.vendeurs where personne_id=p.id)) then
      if legal then
        update public.personnes set name=coalesce(party.firma,''),company=party.firma,legal_form=party."naturezaJuridica",
          capital=party.capital,registry=party.conservatoria,address=party.sede where id=p.id;
      else
        if protected and not signed and (coalesce(party.email,'')<>coalesce(p.email,'') or coalesce(party.telefone,'')<>coalesce(p.phone,'')
          or btrim(concat_ws(' ',party.nome,party.apelidos))<>p.name) then
          raise exception 'Modifiez les coordonnées depuis la fiche agent ou détachez la fiche.';
        end if;
        update public.personnes set
          name=case when protected then p.name else btrim(concat_ws(' ',party.nome,party.apelidos)) end,
          civility=party."civ",
          first_name=case when protected then p.first_name else party."nome" end,
          last_name=case when protected then p.last_name else party."apelidos" end,
          birthday=nullif(party.nascimento,'')::date,
          birth_place=party."naturalidade",
          birth_country=party."pais",
          nationality=party."nacionalidade",
          address=party."morada",
          postal_code=party."codigoPostal",
          city=party."localidade",
          country=party."paisMorada",
          phone=case when protected then p.phone else party."telefone" end,
          email=case when protected then p.email else party."email" end,
          document_type=party."docTipo",
          document_number=party."docNumero",
          document_expiry=party."docValidade",
          tax_number=party."nif",
          marital_status=party."estadoCivil",
          marital_regime=party."regimeBens"
        where id=p.id;
      end if;
    end if;
    insert into public.vendeurs(mandate_id,agent_id,kind,position,active,direito,qualidade,representante,personne_id)
      values(mid,aid,party.kind,party.position,party.active,party.direito,party.qualidade,party.representante,p.id);
  end loop;
  if signed then
    insert into public.mandate_signatures(mandate_id,agent_id,signed_at,snapshot)
    select mid,aid,m.signed_at,(to_jsonb(m)-'seller_links'-'sellers_frozen')||jsonb_build_object('data',m.data||jsonb_build_object(
      'owners',case when people='[]' then m.data->'owners' else people end,
      'empresa',coalesce(company,m.data->'empresa'),'ownerKind',parties->'ownerKind'))
    from public.mandate_forms m where m.id=mid on conflict do nothing;
  end if;
end $$;
revoke all on function criteria_private.save_parties(uuid,jsonb) from public,anon;
grant execute on function criteria_private.save_parties(uuid,jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.save_mandate(p_id uuid, p_values jsonb, p_parties jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  end if;
  perform criteria_private.save_parties(mid,p_parties);
  return mid;
end $function$
;

do $$ begin
  if exists(select from before_agents a full join public.agent_forms b using(id)
    where (to_jsonb(a)-'name') is distinct from (to_jsonb(b)-'name') or
       (a.name is distinct from b.name and (a.owner_id is null or a.name<>'')))
    or exists(select from before_buyers a full join public.buyer_forms b using(id) where to_jsonb(a) is distinct from to_jsonb(b))
    or exists(select from before_vendeurs a full join public.seller_forms b using(mandate_id,kind,position)
      where to_jsonb(a) is distinct from to_jsonb(b))
    or exists(select from before_mandates a full join public.mandate_forms b using(id) where to_jsonb(a) is distinct from (to_jsonb(b)-'sellers_frozen'))
    then raise exception 'Écart dans la normalisation'; end if;
end $$;
notify pgrst,'reload schema';
commit;
