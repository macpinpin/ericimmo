-- Supabase DEV. One transaction. No edits to Auth, Storage, properties or documents.
begin;
set local lock_timeout = '5s';
lock table public.property_mandates in access exclusive mode;
create temporary table original_cmi on commit drop as
  select id, agent_id, data, owners from public.property_mandates;

-- A seller is a contract-specific record, never matched by name or tax ID.
alter table public.property_mandates add constraint mandates_id_agent_key unique(id,agent_id);
create table public.vendeurs (
  mandate_id uuid not null,
  agent_id uuid not null,
  kind text not null check (kind in ('singular','coletiva')),
  position integer not null check (position > 0),
  active boolean not null,
  civ text,
  nome text,
  apelidos text,
  nascimento text,
  naturalidade text,
  pais text,
  nacionalidade text,
  morada text,
  "codigoPostal" text,
  localidade text,
  "paisMorada" text,
  telefone text,
  email text,
  "docTipo" text,
  "docNumero" text,
  "docValidade" text,
  nif text,
  "estadoCivil" text,
  "regimeBens" text,
  direito text,
  firma text,
  "naturezaJuridica" text,
  capital text,
  conservatoria text,
  sede text,
  qualidade text,
  representante jsonb check (jsonb_typeof(representante) = 'object'),
  primary key (mandate_id,kind,position),
  foreign key (mandate_id,agent_id) references public.property_mandates(id,agent_id) on delete cascade,
  check (kind <> 'coletiva' or position = 1)
);
create index vendeurs_agent_mandate_idx on public.vendeurs(agent_id,mandate_id);
alter table public.vendeurs enable row level security;
revoke all on public.vendeurs from public, anon, authenticated;
grant select,insert,update,delete on public.vendeurs to authenticated, service_role;
create policy manage_own_sellers on public.vendeurs for all to authenticated
  using (agent_id=(select auth.uid())) with check (agent_id=(select auth.uid()));

-- Keep entered values for both tabs if the user switches between individual
-- and company. A single untouched form is a placeholder, not a seller.
create function public.cmi_seller_rows(mid uuid, aid uuid, parties jsonb)
returns setof public.vendeurs language plpgsql immutable security invoker set search_path='' as $$
declare
  mode text := coalesce(parties->>'ownerKind','singular');
  people jsonb := coalesce(parties->'owners','[]');
  company jsonb := coalesce(parties->'empresa','{}');
  item record;
  seller public.vendeurs;
begin
  if mode not in ('singular','coletiva') or jsonb_typeof(people)<>'array'
    or jsonb_typeof(company)<>'object' then raise exception 'Invalid seller data'; end if;
  for item in
    select 'singular' as kind, n as pos, person as fields
    from jsonb_array_elements(people) with ordinality as p(person,n)
    where jsonb_array_length(people)>1 or person not in ('{}'::jsonb,'{"civ":"","nome":"","apelidos":"","nascimento":"","naturalidade":"","pais":"","nacionalidade":"","morada":"","codigoPostal":"","localidade":"","paisMorada":"","telefone":"","email":"","docTipo":"","docNumero":"","docValidade":"","nif":"","estadoCivil":"","regimeBens":"","direito":""}'::jsonb)
    union all
    select 'coletiva', 1, company
    where mode='coletiva' or company not in ('{}'::jsonb,'{"firma":"","naturezaJuridica":"","capital":"","conservatoria":"","sede":"","qualidade":"","representante":{"civ":"","nome":"","apelidos":"","nascimento":"","naturalidade":"","pais":"","nacionalidade":"","morada":"","codigoPostal":"","localidade":"","paisMorada":"","telefone":"","email":"","docTipo":"","docNumero":"","docValidade":"","nif":""}}'::jsonb)
  loop
    seller := jsonb_populate_record(null::public.vendeurs,item.fields);
    seller.agent_id := aid;
    seller.mandate_id := mid;
    seller.kind := item.kind;
    seller.position := item.pos;
    seller.active := mode=item.kind;
    if item.fields is distinct from
      (jsonb_strip_nulls(to_jsonb(seller)) - array['agent_id','mandate_id','kind','position','active'])
    then raise exception 'Invalid or unrecognised seller fields'; end if;
    return next seller;
  end loop;
end $$;
revoke execute on function public.cmi_seller_rows(uuid,uuid,jsonb) from public,anon;
grant execute on function public.cmi_seller_rows(uuid,uuid,jsonb) to authenticated,service_role;

insert into public.vendeurs
select v.* from original_cmi m
cross join lateral public.cmi_seller_rows(m.id,m.agent_id,m.data) v;

update public.property_mandates set data=data-array['owners','ownerKind','empresa']
where data ?| array['owners','ownerKind','empresa'];
alter table public.property_mandates
  drop column owners,
  add constraint mandates_no_embedded_sellers check (
    jsonb_typeof(data)='object' and not data ?| array['owners','ownerKind','empresa']
  );

-- Read model for the dashboard, editor and printable CMI. RLS applies to both tables.
create view public.mandate_forms with (security_invoker=true) as
select m.id,m.agent_id,m.property_id,m.contract_type,m.status,m.price,m.signed_at,
       m.created_at,m.updated_at,
       m.data || jsonb_build_object(
         'ownerKind',case when s.company_active then 'coletiva' else 'singular' end,
         'owners',coalesce(s.people,'[{"civ":"","nome":"","apelidos":"","nascimento":"","naturalidade":"","pais":"","nacionalidade":"","morada":"","codigoPostal":"","localidade":"","paisMorada":"","telefone":"","email":"","docTipo":"","docNumero":"","docValidade":"","nif":"","estadoCivil":"","regimeBens":"","direito":""}]'::jsonb),
         'empresa',coalesce(s.company,'{"firma":"","naturezaJuridica":"","capital":"","conservatoria":"","sede":"","qualidade":"","representante":{"civ":"","nome":"","apelidos":"","nascimento":"","naturalidade":"","pais":"","nacionalidade":"","morada":"","codigoPostal":"","localidade":"","paisMorada":"","telefone":"","email":"","docTipo":"","docNumero":"","docValidade":"","nif":""}}'::jsonb)
       ) as data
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
revoke all on public.mandate_forms from public,anon,authenticated;
grant select on public.mandate_forms to authenticated,service_role;

-- Verify the complete form and the old, derived owners summary before committing.
do $$
begin
  if exists (
    select from original_cmi o left join public.mandate_forms f using(id,agent_id)
    where f.id is null or (o.data ?| array['owners','ownerKind','empresa'] and f.data is distinct from o.data)
       or (not (o.data ?| array['owners','ownerKind','empresa']) and o.owners <> '[]'::jsonb)
       or (o.owners <> '[]'::jsonb and o.owners is distinct from (
         select jsonb_agg(jsonb_build_object('kind',kind,'name',
           case when kind='coletiva' then firma else concat_ws(' ',nullif(nome,''),nullif(apelidos,'')) end)
           order by position)
         from public.vendeurs where mandate_id=o.id and active
         having count(*)>0
       ) and not (o.owners='[{"kind":"singular","name":""}]'::jsonb
                   and not exists(select from public.vendeurs where mandate_id=o.id and active)))
  ) then raise exception 'Seller migration would change existing form data'; end if;
end $$;

-- Serialize saves on the parent. Failed writes roll back both sides.
create function public.save_mandate(p_id uuid,p_values jsonb,p_parties jsonb)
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
      agent_id,contract_type,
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
      aid,r.contract_type,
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
revoke execute on function public.save_mandate(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.save_mandate(uuid,jsonb,jsonb) to authenticated;

-- Print corrections must never rewrite the sellers or a newer form.
create function public.edit_mandate_print(p_id uuid,p_edit jsonb,p_updated_at timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
begin
  update public.property_mandates
  set data=case when p_edit is null then data-'contratEditado'
                else jsonb_set(data,'{contratEditado}',p_edit) end
  where id=p_id and agent_id=(select auth.uid()) and updated_at is not distinct from p_updated_at;
  if not found then raise exception 'Mandat modifié ou inaccessible. Rechargez le contrat.'; end if;
end $$;
revoke execute on function public.edit_mandate_print(uuid,jsonb,timestamptz) from public,anon;
grant execute on function public.edit_mandate_print(uuid,jsonb,timestamptz) to authenticated;
notify pgrst,'reload schema';
commit;
