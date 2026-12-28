-- DEV only. The agent record and the login can have distinct identifiers.
alter table public.agents_partenaires add column local_details jsonb;
alter table public.agents add unique(id,account_id);
alter table public.properties add unique(agent_id,id);
create table criteria_private.partner_properties (
  agent_id uuid not null,
  account_id uuid not null,
  partenaire_id uuid not null,
  property_id uuid not null,
  primary key(agent_id,partenaire_id,property_id),
  foreign key(agent_id,partenaire_id) references public.agents_partenaires on delete cascade,
  foreign key(agent_id,account_id) references public.agents(id,account_id) on delete cascade,
  foreign key(account_id,property_id) references public.properties(agent_id,id) on delete cascade
);
create index partner_property_owner on criteria_private.partner_properties(account_id,property_id);
alter table criteria_private.partner_properties enable row level security;
revoke all on criteria_private.partner_properties from public,anon,authenticated;

create function criteria_private.my_partners(
  action text, person uuid, details jsonb, properties uuid[]
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  aid uuid;
  pid uuid := person;
  given text := nullif(btrim(details->>'first_name'),'');
  family text := nullif(btrim(details->>'last_name'),'');
  mail text := lower(nullif(btrim(details->>'email'),''));
  tel text := nullif(btrim(details->>'phone'),'');
  business text := nullif(btrim(details->>'company'),'');
  label text := coalesce(nullif(concat_ws(' ',given,family),''),nullif(btrim(details->>'name'),''));
  candidates uuid[];
  custom jsonb;
  existing boolean := false;
  result jsonb;
begin
  select a.id into aid from public.agents a where a.account_id=actor and a.owner_id is null;
  if aid is null then raise insufficient_privilege; end if;
  if action='list' then
    select coalesce(jsonb_agg(
      coalesce(ap.local_details,jsonb_build_object('name',p.name,'first_name',p.first_name,
        'last_name',p.last_name,'company',p.company,'email',p.email,'phone',p.phone))
      || jsonb_build_object('id',p.id,'property_ids',array(
        select l.property_id from criteria_private.partner_properties l
        where l.agent_id=aid and l.partenaire_id=p.id order by l.property_id))
      order by coalesce(ap.local_details->>'name',p.name),p.id),'[]') into result
    from public.agents_partenaires ap join public.personnes p on p.id=ap.partenaire_id
    where ap.agent_id=aid;
    return result;
  end if;

  if action in ('edit','delete') then
    perform from public.personnes p join public.agents_partenaires ap on ap.partenaire_id=p.id
      where p.id=pid and ap.agent_id=aid for update of p,ap;
    if not found then raise exception 'Ce partenaire ne figure plus dans votre liste.'; end if;
    if action='delete' then
      delete from public.agents_partenaires where agent_id=aid and partenaire_id=pid;
      delete from public.partenaires where personne_id=pid and not exists(
        select from public.agents_partenaires where partenaire_id=pid);
      return 'true';
    end if;
  elsif action='attach' then
    perform from public.personnes where id=pid and owner_id=actor for update;
    if not found then raise exception 'Personne indisponible.'; end if;
  elsif action is distinct from 'add' or pid is not null then
    raise exception 'Action invalide.';
  end if;
  if properties is null or exists(select from unnest(properties) x where not exists(
    select from public.properties pr where pr.id=x and pr.agent_id=actor))
    then raise exception 'Sélectionnez uniquement vos propres biens.'; end if;

  if action='add' or (action='edit' and details is not null) then
    if (action='add' and (given is null or family is null or mail is null)) or label is null or length(label)>250
      or length(mail)>254 or length(tel)>60 or length(business)>250
      or mail !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
      then raise exception 'Vérifiez le prénom, le nom et les coordonnées.'; end if;
    perform pg_advisory_xact_lock(hashtextextended(criteria_private.identity_key(label),0));
    select array_agg(ap.partenaire_id) into candidates from public.agents_partenaires ap
      where ap.agent_id=aid and criteria_private.identity_key(ap.local_details->>'email')=criteria_private.identity_key(mail)
      and criteria_private.identity_key(ap.local_details->>'first_name')=criteria_private.identity_key(given)
      and criteria_private.identity_key(ap.local_details->>'last_name')=criteria_private.identity_key(family);
    if candidates is null then
    select array_agg(p.id) into candidates from public.personnes p
      where criteria_private.identity_key(p.email)=criteria_private.identity_key(mail)
      and ((criteria_private.identity_key(p.last_name)=criteria_private.identity_key(family)
        and criteria_private.identity_key(p.first_name)=criteria_private.identity_key(given))
        or ((p.first_name is null or p.last_name is null)
          and criteria_private.identity_key(p.name)=criteria_private.identity_key(label)));
    end if;
    if cardinality(candidates)>1 then raise exception 'Plusieurs fiches correspondent. Contactez un administrateur.'; end if;
    custom := jsonb_build_object('name',label,'first_name',given,'last_name',family,
      'email',mail,'company',business,'phone',tel);
    if action='add' then
      pid := candidates[1];
      if pid is null then
        insert into public.personnes(owner_id,kind,name,first_name,last_name,email,phone,company)
          values(actor,'physique',label,given,family,mail,tel,business) returning id into pid;
        custom := null;
      else
        -- Never disclose another portfolio's phone or company on an identity match.
        perform from public.personnes where id=pid for update;
        if not found then raise exception 'Veuillez réessayer.'; end if;
      end if;
    else
      if candidates[1] <> pid then raise exception 'Cette identité existe déjà. Utilisez Ajouter un partenaire.'; end if;
      -- Only a standalone, privately owned partner can change the master identity.
      update public.personnes set name=label,first_name=given,last_name=family,
        email=mail,phone=tel,company=business
        where id=pid and owner_id=actor and kind='physique'
        and not exists(select from public.agents where personne_id=pid)
        and not exists(select from public.buyers where personne_id=pid)
        and not exists(select from public.vendeurs where personne_id=pid)
        and not exists(select from public.agents_partenaires where partenaire_id=pid and agent_id<>aid);
      if found then custom := null; end if;
      update public.agents_partenaires set local_details=custom where agent_id=aid and partenaire_id=pid;
    end if;
  end if;
  if action='edit' then
    delete from criteria_private.partner_properties l where l.agent_id=aid and l.partenaire_id=pid
      and not (l.property_id=any(properties));
  else
    insert into public.partenaires(personne_id) values(pid) on conflict do nothing;
    insert into public.agents_partenaires(agent_id,partenaire_id,local_details)
      values(aid,pid,custom) on conflict do nothing;
    existing := not found;
  end if;
  insert into criteria_private.partner_properties(agent_id,account_id,partenaire_id,property_id)
    select aid,actor,pid,x from unnest(properties) x on conflict do nothing;
  return jsonb_build_object('existing',existing);
end $$;

create function public.my_partners(action text,person uuid default null,details jsonb default null,properties uuid[] default '{}')
returns jsonb language sql set search_path='' as $$
  select criteria_private.my_partners(action,person,details,properties)
$$;
revoke execute on function public.my_partners(text,uuid,jsonb,uuid[]),
  criteria_private.my_partners(text,uuid,jsonb,uuid[]) from public,anon;
grant execute on function public.my_partners(text,uuid,jsonb,uuid[]),
  criteria_private.my_partners(text,uuid,jsonb,uuid[]) to authenticated;
