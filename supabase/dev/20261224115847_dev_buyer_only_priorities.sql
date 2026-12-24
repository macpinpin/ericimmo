begin;
set local lock_timeout='5s';
do $$ begin
 if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
 then raise exception 'Cible DEV requise'; end if;
end $$;
select pg_advisory_xact_lock(73017,1);

-- Keep existing function signatures for callers. Only buyer priorities affect scoring.
create or replace function criteria_private.save_ranked(p_id uuid,p_values jsonb,p_criteria jsonb,buyer boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 prefs jsonb:=case when buyer then p_values->'priorities' end;
 kinds text[];
 saved uuid;
begin
 if auth.uid() is null or auth.uid() is distinct from (p_values->>'agent_id')::uuid then
   raise insufficient_privilege using message='Agent invalide'; end if;
 if prefs is not null and (jsonb_typeof(prefs)<>'object' or exists(
   select from jsonb_each(prefs) e left join public.criteres c on c.code=e.key
   where c.code is null or e.value not in ('1'::jsonb,'2'::jsonb,'3'::jsonb)))
 then raise exception 'Priorité invalide'; end if;
 if buyer then
   if p_values ? 'property_types' then
     kinds:=array(select distinct value from jsonb_array_elements_text(p_values->'property_types') order by value);
     if not (kinds <@ array['villa','apartment','commercial','land','other']) then raise exception 'Type invalide'; end if;
     p_values:=p_values || jsonb_build_object('property_type',case when cardinality(kinds)=1 then kinds[1] end);
   else kinds:=array_remove(array[p_values->>'property_type'],null); end if;
   saved:=criteria_private.save_buyer(p_id,p_values,p_criteria);
   if prefs is not null or p_values ? 'property_types' then
     insert into public.buyer_priorities values(saved,coalesce(prefs,'{}'),kinds)
     on conflict(buyer_id) do update set priorities=excluded.priorities,property_types=excluded.property_types;
   end if;
 else
   saved:=criteria_private.save_property(p_id,p_values-'priorities',p_criteria);
 end if;
 return saved;
end $$;

create or replace function criteria_private.priority_lines(b public.buyer_forms,p public.property_forms)
returns table(criterion text,title text,unit_name text,request_value jsonb,property_value jsonb,
 buyer_level int, property_level int, obtained int, available int, tie_points int, publishable boolean)
language plpgsql stable security invoker set search_path='' as $$
declare
 d record;
 wanted jsonb;
 actual jsonb;
 hit boolean;
 pts integer;
 types text[]:=coalesce(b.property_types,array_remove(array[b.property_type],null));
 surface numeric:=coalesce(nullif(p.area_bruta_privativa,0),nullif(p.area_utile,0));
begin

 for d in select code,label,unit,kind,builtin,property_types,on_search from public.criteres where on_match and not match_paused order by category,label,code
 loop
   if cardinality(types)>0 and cardinality(d.property_types)>0 and not (types && d.property_types) then continue; end if;
   case d.code
     when 'type' then
       if cardinality(types)=0 then continue; end if;
       wanted:=to_jsonb(types); actual:=to_jsonb(p.type);
       hit:=p.type=any(types);
     when 'budget' then
       if b.budget_min is null and b.budget_max is null then continue; end if;
       wanted:=jsonb_strip_nulls(jsonb_build_object('min',b.budget_min,'max',b.budget_max)); actual:=to_jsonb(p.price);
       hit:=p.price is not null and (b.budget_min is null or p.price>=b.budget_min) and (b.budget_max is null or p.price<=b.budget_max);
     when 'area' then
       if b.area_min is null and b.area_max is null then continue; end if;
       wanted:=jsonb_strip_nulls(jsonb_build_object('min',b.area_min,'max',b.area_max)); actual:=to_jsonb(surface);
       hit:=surface is not null and (b.area_min is null or surface>=b.area_min) and (b.area_max is null or surface<=b.area_max);
     when 'bedrooms' then
       if b.bedrooms_min is null then continue; end if;
       wanted:=jsonb_build_object('min',b.bedrooms_min); actual:=to_jsonb(p.bedrooms);
       hit:=p.bedrooms>=b.bedrooms_min;
     when 'district','concelho','freguesia' then
       if nullif(to_jsonb(b)->>d.code,'') is null then continue; end if;
       wanted:=to_jsonb(b)->d.code; actual:=to_jsonb(p)->d.code;
       hit:=wanted=actual;
     else
       wanted:=b.criteria->d.code;
       if wanted is null or wanted in ('null','{}','[]','""') then continue; end if;
       actual:=case when d.builtin then to_jsonb(p)->d.code else p.criteria->d.code end;
       if actual is null or actual='null' or (cardinality(d.property_types)>0 and not p.type=any(d.property_types)) then hit:=false;
       elsif d.kind in ('decimal','year','integer') then
         hit:=jsonb_typeof(actual)='number' and (not wanted?'min' or actual::numeric>=(wanted->>'min')::numeric)
            and (not wanted?'max' or actual::numeric<=(wanted->>'max')::numeric);
       elsif d.kind='multiple' then hit:=actual @> wanted;
       elsif d.kind='text' then hit:=strpos(lower(actual#>>'{}'),lower(btrim(wanted#>>'{}')))>0;
       else hit:=actual=wanted; end if;
   end case;
   pts:=4-coalesce((b.priorities->>d.code)::int,1);
   criterion:=d.code; title:=d.label;
   unit_name:=case when d.code='budget' then '€' else d.unit end;
   request_value:=wanted; property_value:=actual;
   buyer_level:=4-pts;
   property_level:=null;
   obtained:=case when hit then pts else 0 end;
   available:=pts;
   tie_points:=null;
   publishable:=d.builtin or d.on_search;
   return next;
 end loop;
end $$;

create or replace function criteria_private.priority_totals(b public.buyer_forms,p public.property_forms)
returns table(earned integer,possible integer,tie integer,satisfied integer,total integer)
language sql stable security invoker set search_path='' as $$
 select coalesce(sum(obtained),0)::int,coalesce(sum(available),0)::int,null::int,
        (count(*) filter(where obtained>0))::int,count(*)::int
 from criteria_private.priority_lines(b,p)
$$;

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
   'rows',coalesce(jsonb_agg(jsonb_build_object(
      'code',criterion,'label',title,'unit',unit_name,
      'buyerVisible',structured or aid=b.agent_id,
      'propertyVisible',structured or aid=p.agent_id,
      'wanted',case when structured or aid=b.agent_id then request_value end,
      'actual',case when structured or aid=p.agent_id then property_value end,
      'buyerPriority',buyer_level,
      'earned',obtained,'possible',available
   ) order by buyer_level,title,criterion),'[]'::jsonb)
 ) into result from lines;
 return result;
end $$;

update public.matches set property_tie=null where property_tie is not null;
commit;
