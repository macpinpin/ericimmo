-- Only change the requested link. Never replace the partner's other properties.
create function criteria_private.property_partners(p_property uuid, p_partner uuid, p_link boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  aid uuid;
begin
  select a.id into aid from public.agents a
    join public.properties pr on pr.agent_id=a.account_id
    where a.account_id=actor and a.owner_id is null and pr.id=p_property;
  if aid is null then raise insufficient_privilege; end if;

  if p_partner is not null or p_link is not null then
    perform from public.agents_partenaires ap
      where ap.agent_id=aid and ap.partenaire_id=p_partner for update;
    if not found or p_link is null then raise insufficient_privilege; end if;
    if p_link then
      insert into criteria_private.partner_properties(agent_id,account_id,partenaire_id,property_id)
        values(aid,actor,p_partner,p_property) on conflict do nothing;
    else
      delete from criteria_private.partner_properties
        where agent_id=aid and account_id=actor and partenaire_id=p_partner and property_id=p_property;
    end if;
  end if;

  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id',ap.partenaire_id,
      'name',case when ap.local_details is null then p.name else ap.local_details->>'name' end,
      'company',case when ap.local_details is null then p.company else ap.local_details->>'company' end,
      'email',case when ap.local_details is null then p.email else ap.local_details->>'email' end,
      'linked',l.property_id is not null)
      order by coalesce(ap.local_details->>'name',p.name),p.id),'[]')
    from public.agents_partenaires ap join public.personnes p on p.id=ap.partenaire_id
    left join criteria_private.partner_properties l on l.agent_id=ap.agent_id
      and l.partenaire_id=ap.partenaire_id and l.property_id=p_property
    where ap.agent_id=aid);
end $$;

create function public.property_partners(p_property uuid,p_partner uuid default null,p_link boolean default null)
returns jsonb language sql set search_path='' as $$
  select criteria_private.property_partners(p_property,p_partner,p_link)
$$;
revoke execute on function public.property_partners(uuid,uuid,boolean),
  criteria_private.property_partners(uuid,uuid,boolean) from public,anon;
grant execute on function public.property_partners(uuid,uuid,boolean),
  criteria_private.property_partners(uuid,uuid,boolean) to authenticated;
