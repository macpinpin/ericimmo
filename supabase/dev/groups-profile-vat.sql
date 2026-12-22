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

create function criteria_private.set_agency_parent(p_agency uuid,p_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare parent uuid;
begin
  if not exists(select from public.agents where account_id=auth.uid() and owner_id is null and superuser)
    then raise insufficient_privilege; end if;
  if nullif(btrim(p_name),'') is not null then
    insert into public.agences_meres(name) values(btrim(p_name))
      on conflict(lower(name)) do update set name=agences_meres.name returning id into parent;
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
