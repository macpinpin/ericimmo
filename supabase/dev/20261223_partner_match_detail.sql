begin;
set local lock_timeout='5s';
do $$ begin
 if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
 then raise exception 'Cible DEV requise'; end if;
end $$;

-- Keep the existing RPC and participant checks. Only project scoring data.
create or replace function criteria_private.match_detail(p_match uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 aid uuid:=auth.uid();
 b public.buyer_forms;
 p public.property_forms;
 m public.matches;
 result jsonb;
begin
 select * into m from public.matches
 where id=p_match and dev_active and priority_ratio>0.5 and aid in (buyer_agent_id,seller_agent_id);
 if not found then raise insufficient_privilege using message='Match indisponible'; end if;
 select * into strict b from public.buyer_forms where id=m.buyer_id and agent_id=m.buyer_agent_id;
 select * into strict p from public.property_forms where id=m.property_id and agent_id=m.seller_agent_id;

 -- Custom free text could contain a name, phone number or email address.
 -- Administrative locations are selected from the built-in geographic lists.
 with lines as (
   select l.*, c.builtin or c.kind<>'text' as structured
   from criteria_private.priority_lines(b,p) l join public.criteres c on c.code=l.criterion
 )
 select jsonb_build_object(
   'earned',coalesce(sum(obtained),0),'possible',coalesce(sum(available),0),
   'tie',coalesce(sum(tie_points),0),
   'rows',coalesce(jsonb_agg(jsonb_build_object(
      'code',criterion,'label',title,'unit',unit_name,
      'buyerVisible',structured or aid=b.agent_id,
      'propertyVisible',structured or aid=p.agent_id,
      'wanted',case when structured or aid=b.agent_id then request_value end,
      'actual',case when structured or aid=p.agent_id then property_value end,
      'buyerPriority',buyer_level,'propertyPriority',property_level,
      'earned',obtained,'possible',available
   ) order by buyer_level,title,criterion),'[]'::jsonb)
 ) into result from lines;
 return result;
end $$;
revoke execute on function criteria_private.match_detail(uuid) from public,anon;
grant execute on function criteria_private.match_detail(uuid) to authenticated;
commit;
