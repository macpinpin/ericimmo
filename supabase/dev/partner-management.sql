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
