create table public.agences_meres (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name=btrim(name) and length(name) between 1 and 150)
);
create unique index agences_meres_name on public.agences_meres(lower(name));
alter table public.agences_immo add column agence_mere_id uuid references public.agences_meres on delete set null;
create index agences_immo_mere on public.agences_immo(agence_mere_id);

create table public.partenaires (
  personne_id uuid primary key references public.personnes on delete cascade
);
create table public.agents_partenaires (
  agent_id uuid references public.agents on delete cascade,
  partenaire_id uuid references public.partenaires on delete cascade,
  primary key(agent_id,partenaire_id)
);
create index partenaires_agents on public.agents_partenaires(partenaire_id);

create table public.identites_privees (
  personne_id uuid primary key references public.personnes on delete cascade,
  carte_identite text not null check(length(btrim(carte_identite)) between 1 and 64),
  registre_national text not null check(length(btrim(registre_national)) between 1 and 64),
  vat_rate numeric(5,2) check(vat_rate between 0 and 100)
);
alter table public.transactions add column vat_rate numeric(5,2) check(vat_rate between 0 and 100);

alter table public.agences_meres enable row level security;
revoke all on public.agences_meres from public,anon,authenticated;
grant select on public.agences_meres to authenticated;
create policy agences_meres_access on public.agences_meres for all to authenticated
  using (exists(select from public.agents a where a.account_id=(select auth.uid()) and a.owner_id is null and a.superuser));
alter table public.partenaires enable row level security;
revoke all on public.partenaires from public,anon,authenticated;
grant select,insert,delete on public.partenaires to authenticated;
create policy partenaires_access on public.partenaires for all to authenticated
  using (exists(select from public.agents a where a.account_id=(select auth.uid()) and a.owner_id is null and a.superuser));
alter table public.agents_partenaires enable row level security;
revoke all on public.agents_partenaires from public,anon,authenticated;
grant select,insert,delete on public.agents_partenaires to authenticated;
create policy agents_partenaires_access on public.agents_partenaires for all to authenticated
  using (exists(select from public.agents a where a.account_id=(select auth.uid()) and a.owner_id is null and a.superuser));
alter table public.identites_privees enable row level security;
revoke all on public.identites_privees from public,anon,authenticated;
grant select,insert,update on public.identites_privees to authenticated;
create policy identites_privees_access on public.identites_privees for all to authenticated
  using (personne_id in (select a.personne_id from public.agents a where a.account_id=(select auth.uid()) and a.owner_id is null));

create function public.save_my_profile(p_values jsonb,p_card text,p_register text,p_vat numeric)
returns void language plpgsql set search_path='' as $$
declare me uuid;
begin
  select id into strict me from public.agents where account_id=auth.uid() and owner_id is null;
  perform public.save_agent(me,p_values);
  insert into public.identites_privees(personne_id,carte_identite,registre_national,vat_rate)
    select personne_id,btrim(p_card),btrim(p_register),p_vat from public.agents where id=me
  on conflict(personne_id) do update set carte_identite=excluded.carte_identite,
    registre_national=excluded.registre_national,vat_rate=excluded.vat_rate;
end $$;

-- Only an existing network can be selected. NULL explicitly detaches an agency.
create or replace function criteria_private.set_agency_parent(p_agency uuid, p_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare parent uuid;
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege; end if;
  if p_name is not null then
    select id into parent from public.agences_meres where name=p_name for key share;
    if not found then
      raise exception using errcode='22023', message='Agence mère inconnue. Rechargez la liste.';
    end if;
  end if;
  update public.agences_immo set agence_mere_id=parent where id=p_agency;
  if not found then raise exception 'Agence inconnue'; end if;
  return parent;
end $$;
create function public.set_agency_parent(p_agency uuid,p_name text)
returns uuid language sql set search_path='' as $$
  select criteria_private.set_agency_parent(p_agency,p_name)
$$;

create function criteria_private.grouped_agencies()
returns table(agency_id uuid,agency_name text,agent_name text,private_contact boolean,parent_name text)
language sql stable security definer set search_path='' as $$
  select d.*,m.name from criteria_private.agency_directory() d
  left join public.agences_immo g on g.id=d.agency_id
  left join public.agences_meres m on m.id=g.agence_mere_id
  order by lower(m.name),lower(d.agency_name),d.agency_id,d.agent_name
$$;
create function public.grouped_agencies()
returns table(agency_id uuid,agency_name text,agent_name text,private_contact boolean,parent_name text)
language sql stable set search_path='' as $$ select * from criteria_private.grouped_agencies() $$;

create function criteria_private.grouped_relations()
returns table(agent_id uuid,agent jsonb,collegues jsonb,acheteurs jsonb,vendeurs jsonb,agency_name text,parent_name text)
language sql stable security definer set search_path='' as $$
  select r.*,coalesce(g.name,nullif(a.agency,'')),m.name
  from criteria_private.agent_relations() r join public.agents a on a.id=r.agent_id
  left join public.agences_immo g on g.id=a.agency_id
  left join public.agences_meres m on m.id=g.agence_mere_id
$$;
create function public.grouped_relations()
returns table(agent_id uuid,agent jsonb,collegues jsonb,acheteurs jsonb,vendeurs jsonb,agency_name text,parent_name text)
language sql stable set search_path='' as $$ select * from criteria_private.grouped_relations() $$;

revoke execute on function public.save_my_profile(jsonb,text,text,numeric) from public,anon;
grant execute on function public.save_my_profile(jsonb,text,text,numeric) to authenticated;
revoke execute on function public.set_agency_parent(uuid,text) from public,anon;
grant execute on function public.set_agency_parent(uuid,text) to authenticated;
revoke execute on function criteria_private.set_agency_parent(uuid,text) from public,anon;
grant execute on function criteria_private.set_agency_parent(uuid,text) to authenticated;
revoke execute on function public.grouped_agencies() from public,anon;
grant execute on function public.grouped_agencies() to authenticated;
revoke execute on function criteria_private.grouped_agencies() from public,anon;
grant execute on function criteria_private.grouped_agencies() to authenticated;
revoke execute on function public.grouped_relations() from public,anon;
grant execute on function public.grouped_relations() to authenticated;
revoke execute on function criteria_private.grouped_relations() from public,anon;
grant execute on function criteria_private.grouped_relations() to authenticated;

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
    insert into public.transactions(mandate_id,buyer_id,sale_price,sale_date,commission_total,status,commission_rate,vat_rate)
    values(mid,bid,price,sold,total,state,(p_values->>'commission_rate')::numeric,(p_values->>'vat_rate')::numeric) returning id into sid;
  else
    update public.transactions set vat_rate=case when p_values ? 'vat_rate' then (p_values->>'vat_rate')::numeric else previous.vat_rate end,
      buyer_id=bid,sale_price=price,sale_date=sold,commission_total=total,commission_rate=(p_values->>'commission_rate')::numeric,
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
    if p_values->>'first_share_amount' is not null then
      if jsonb_array_length(p_participants)<>2 or total<=0 or
         (p_participants->0->>'agent_id')::uuid=(p_participants->1->>'agent_id')::uuid then
        raise exception 'Deux agents distincts et une commission positive sont requis.';
      end if;
      if pos=1 then
        next_amount := (p_values->>'first_share_amount')::numeric;
        if next_amount not between 0 and total or next_amount<>round(next_amount,2)
           or pct<>div(next_amount*20000+total,2*total)/100 then
          raise exception 'Montant et pourcentage de commission incohérents.';
        end if;
      else
        if allocated<>100 then raise exception 'Répartissez la totalité de la commission.'; end if;
        next_amount := total;
      end if;
    else
      next_amount := round(total*allocated/100,2);
    end if;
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
end $function$;

CREATE OR REPLACE FUNCTION criteria_private.release_personne()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if tg_table_name='agents' and tg_op='UPDATE' then
    if old.owner_id is not null and new.owner_id is null then return null; end if;
  end if;
  delete from public.personnes p where p.id=old.personne_id
    and not exists(select from public.agents where personne_id=p.id)
    and not exists(select from public.buyers where personne_id=p.id)
    and not exists(select from public.partenaires where personne_id=p.id)
    and not exists(select from public.vendeurs where personne_id=p.id);
  return null;
end $function$;
create constraint trigger release_partner after delete or update of personne_id on public.partenaires
  deferrable initially deferred for each row execute function criteria_private.release_personne();

-- Keep the existing SuperUser checks and private-contact scope of both directories.
create function criteria_private.agency_directory_with_owners()
returns table(agency_id uuid, agency_name text, agent_name text, private_contact boolean,
              parent_name text, owner_name text)
language sql stable security definer set search_path='' as $$
  select d.*, coalesce(nullif(btrim(a.name),''),
    nullif(btrim(concat_ws(' ',a.first_name,a.last_name)),''))
  from criteria_private.grouped_agencies() d
  left join public.agences_immo g on g.id=d.agency_id
  left join public.agent_forms a on a.account_id=g.owner_id and a.owner_id is null
  order by lower(d.parent_name) nulls last, lower(d.agency_name) nulls last,
           d.agency_id, lower(d.agent_name)
$$;

create function public.agency_directory_with_owners()
returns table(agency_id uuid, agency_name text, agent_name text, private_contact boolean,
              parent_name text, owner_name text)
language sql stable set search_path='' as $$
  select * from criteria_private.agency_directory_with_owners()
$$;

-- Filter only this screen. The relations directory still needs every identity.
create function public.non_partner_directory()
returns table(personne_id uuid, identity_name text, email text, agent boolean, vendeur boolean, acheteur boolean)
language sql stable set search_path='' as $$
  select d.* from criteria_private.person_directory() d
  where not exists (select from public.partenaires p where p.personne_id=d.personne_id)
$$;

revoke execute on function criteria_private.agency_directory_with_owners(),
  public.agency_directory_with_owners(), public.non_partner_directory() from public, anon;
grant execute on function criteria_private.agency_directory_with_owners(),
  public.agency_directory_with_owners(), public.non_partner_directory() to authenticated;

-- Partner administration is restricted to SuperUsers. Never expose private ID data.
create function criteria_private.partner_directory()
returns table(personne_id uuid, identity_name text, details jsonb, shared boolean, agent_ids uuid[])
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege; end if;
  return query
    select p.id, d.identity_name,
      jsonb_build_object('kind',p.kind,'name',p.name,'first_name',p.first_name,'last_name',p.last_name,
                         'company',p.company,'email',p.email,'phone',p.phone),
      d.agent or d.vendeur or d.acheteur,
      array(select ap.agent_id from public.agents_partenaires ap where ap.partenaire_id=p.id order by ap.agent_id)
    from public.partenaires t join public.personnes p on p.id=t.personne_id
    join criteria_private.person_directory() d on d.personne_id=p.id;
end $$;

create function public.partner_directory()
returns table(personne_id uuid, identity_name text, details jsonb, shared boolean, agent_ids uuid[])
language sql stable set search_path='' as $$ select * from criteria_private.partner_directory() $$;

-- Create, attach an existing person, or edit the partner and all links atomically.
create function criteria_private.save_partner(p_mode text,p_id uuid,p_values jsonb,p_agents uuid[],p_previous jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  pid uuid := p_id;
  current_row jsonb;
  kind_in text := p_values->>'kind';
  given text := nullif(btrim(p_values->>'first_name'),'');
  family text := nullif(btrim(p_values->>'last_name'),'');
  company_in text := nullif(btrim(p_values->>'company'),'');
  mail text := nullif(btrim(p_values->>'email'),'');
  tel text := nullif(btrim(p_values->>'phone'),'');
  label text;
begin
  if not exists(select from public.agents where account_id=actor and owner_id is null and superuser)
    then raise insufficient_privilege; end if;
  if p_mode is null or p_mode not in ('create','attach','edit') or (p_mode='create')<>(pid is null)
     or p_agents is null or exists(select from unnest(p_agents) x where not exists(select from public.agents a where a.id=x))
    then raise exception 'Sélection invalide. Rechargez la liste des agents.'; end if;

  if p_mode='edit' then
    perform from public.partenaires t join public.personnes p on p.id=t.personne_id
      where t.personne_id=pid for update of t,p;
    if not found then raise exception 'Partenaire introuvable.'; end if;
    select to_jsonb(d) into current_row from criteria_private.partner_directory() d where d.personne_id=pid;
    if p_previous is distinct from current_row then
      raise exception 'Cette fiche a changé. Rechargez la page avant de la modifier.'; end if;
  elsif p_mode='attach' then
    perform from public.personnes where id=pid for update;
    if not found then raise exception 'Personne introuvable.'; end if;
  end if;

  if p_mode='create' or (p_mode='edit' and p_values is not null) then
    if kind_in is null or kind_in not in ('physique','morale') or
       (p_mode='edit' and kind_in is distinct from current_row#>>'{details,kind}')
      then raise exception 'Type de personne invalide.'; end if;
    label := case when kind_in='morale' then company_in
                  else coalesce(nullif(concat_ws(' ',given,family),''),nullif(btrim(p_values->>'name'),'')) end;
    if label is null or length(label)>250 or length(company_in)>250 or length(tel)>60
       or length(mail)>254 or mail !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
      then raise exception 'Vérifiez le nom et les coordonnées.'; end if;
    if p_mode='create' then
      perform pg_advisory_xact_lock(hashtextextended(criteria_private.identity_key(label),0));
    end if;
    if exists(select from public.personnes p where p.id is distinct from pid and
      criteria_private.identity_key(p.email) is not distinct from criteria_private.identity_key(mail)
      and (criteria_private.identity_key(p.name)=criteria_private.identity_key(label)
        or (family is not null and criteria_private.identity_key(p.last_name)=criteria_private.identity_key(family)
          and criteria_private.identity_key(p.first_name) is not distinct from criteria_private.identity_key(given))))
      then raise exception 'Cette personne existe déjà. Recherchez sa fiche dans les partenaires ou les personnes existantes.'; end if;
    if p_mode='create' then
      insert into public.personnes(owner_id,kind,name,first_name,last_name,company,email,phone)
        values(actor,kind_in,label,given,family,company_in,mail,tel) returning id into pid;
    else
      update public.personnes set name=label,first_name=given,last_name=family,
        company=company_in,email=mail,phone=tel where id=pid;
    end if;
  end if;
  if p_mode<>'edit' then
    insert into public.partenaires(personne_id) values(pid);
  end if;
  delete from public.agents_partenaires where partenaire_id=pid and not (agent_id=any(p_agents));
  insert into public.agents_partenaires(partenaire_id,agent_id)
    select pid,x from unnest(p_agents) x on conflict do nothing;
  return pid;
exception when unique_violation then
  raise exception 'Cette personne ou ce partenaire existe déjà.';
end $$;

create function public.save_partner(p_mode text,p_id uuid,p_values jsonb,p_agents uuid[],p_previous jsonb)
returns uuid language sql set search_path='' as $$
  select criteria_private.save_partner(p_mode,p_id,p_values,p_agents,p_previous)
$$;
revoke execute on function public.partner_directory(), criteria_private.partner_directory(),
  public.save_partner(text,uuid,jsonb,uuid[],jsonb), criteria_private.save_partner(text,uuid,jsonb,uuid[],jsonb)
  from public, anon;
grant execute on function public.partner_directory(), criteria_private.partner_directory(),
  public.save_partner(text,uuid,jsonb,uuid[],jsonb), criteria_private.save_partner(text,uuid,jsonb,uuid[],jsonb)
  to authenticated;

-- PostgreSQL must also reject a delete racing with a new attachment.
alter table public.agences_immo
  drop constraint agences_immo_agence_mere_id_fkey,
  add constraint agences_immo_agence_mere_id_fkey foreign key (agence_mere_id)
    references public.agences_meres(id) on delete restrict;

create function criteria_private.parent_directory()
returns table(parent_id uuid, name text, agencies text[])
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege; end if;
  return query
    select m.id, m.name, array(select g.name from public.agences_immo g
      where g.agence_mere_id=m.id order by lower(g.name),g.id)
    from public.agences_meres m;
end $$;

create function public.parent_directory()
returns table(parent_id uuid, name text, agencies text[])
language sql stable set search_path='' as $$ select * from criteria_private.parent_directory() $$;

create function criteria_private.manage_agency_parent(p_action text, p_id uuid, p_name text, p_previous text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  label text := btrim(regexp_replace(p_name,'[[:space:]]+',' ','g'));
  result uuid;
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege; end if;
  if p_action in ('create','rename') and (label is null or length(label) not between 1 and 150)
    then raise exception 'Saisissez un nom de 1 à 150 caractères.'; end if;
  if p_action='create' and p_id is null then
    insert into public.agences_meres(name) values(label) returning id into result;
  elsif p_action='rename' then
    update public.agences_meres set name=label where id=p_id and name=p_previous returning id into result;
  elsif p_action='delete' then
    delete from public.agences_meres where id=p_id and name=p_previous returning id into result;
  else
    raise exception 'Action inconnue.';
  end if;
  if result is null then raise exception 'Cette agence mère a été modifiée ou supprimée. Rechargez la page.'; end if;
  return result;
exception when unique_violation then
  raise exception 'Une agence mère porte déjà ce nom.';
when foreign_key_violation then
  raise exception using errcode='23503', message='Impossible de supprimer cette agence mère tant que des agences y sont rattachées.';
end $$;

create function public.manage_agency_parent(p_action text, p_id uuid, p_name text, p_previous text)
returns uuid language sql set search_path='' as $$
  select criteria_private.manage_agency_parent(p_action,p_id,p_name,p_previous)
$$;

revoke execute on function public.parent_directory(),criteria_private.parent_directory(),
  public.manage_agency_parent(text,uuid,text,text),criteria_private.manage_agency_parent(text,uuid,text,text)
  from public,anon;
grant execute on function public.parent_directory(),criteria_private.parent_directory(),
  public.manage_agency_parent(text,uuid,text,text),criteria_private.manage_agency_parent(text,uuid,text,text)
  to authenticated;

-- Load all choices, including agencies without any active member.
create function criteria_private.agency_choices()
returns table(agency_id uuid, agency_name text, parent_id uuid, parent_name text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege; end if;
  return query select g.id,g.name,m.id,m.name from public.agences_immo g
    left join public.agences_meres m on m.id=g.agence_mere_id;
end $$;

create function public.agency_choices()
returns table(agency_id uuid, agency_name text, parent_id uuid, parent_name text)
language sql stable set search_path='' as $$ select * from criteria_private.agency_choices() $$;

-- Apply only the changes made in this dropdown. Any stale choice rolls back the batch.
create function criteria_private.change_parent_agencies(p_parent uuid,p_attach uuid[],p_detach uuid[])
returns integer language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege; end if;
  if p_attach is null or p_detach is null or p_attach && p_detach
    then raise exception 'Sélection invalide.'; end if;
  perform from public.agences_meres where id=p_parent for key share;
  if not found then raise exception 'Cette agence mère n’existe plus.'; end if;
  perform from public.agences_immo where id=any(p_attach || p_detach) order by id for update;
  update public.agences_immo
    set agence_mere_id=case when id=any(p_attach) then p_parent else null end
    where (id=any(p_attach) and agence_mere_id is null)
       or (id=any(p_detach) and agence_mere_id=p_parent);
  get diagnostics changed = row_count;
  if changed<>cardinality(p_attach)+cardinality(p_detach) then
    raise exception 'Les rattachements ont changé. Rouvrez la liste pour vérifier votre sélection.';
  end if;
  return changed;
end $$;

create function public.change_parent_agencies(p_parent uuid,p_attach uuid[],p_detach uuid[])
returns integer language sql set search_path='' as $$
  select criteria_private.change_parent_agencies(p_parent,p_attach,p_detach)
$$;

revoke execute on function public.agency_choices(),criteria_private.agency_choices(),
  public.change_parent_agencies(uuid,uuid[],uuid[]),criteria_private.change_parent_agencies(uuid,uuid[],uuid[])
  from public,anon;
grant execute on function public.agency_choices(),criteria_private.agency_choices(),
  public.change_parent_agencies(uuid,uuid[],uuid[]),criteria_private.change_parent_agencies(uuid,uuid[],uuid[])
  to authenticated;
