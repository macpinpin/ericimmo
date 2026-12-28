begin;
do $$
declare
 a uuid; b uuid; ids uuid[]; other_id uuid; pid uuid; original uuid; obj jsonb;
 d jsonb := jsonb_build_object('first_name','DEV','last_name','Fixture','email',gen_random_uuid()::text||'@example.invalid','phone','111');
begin
 select agent_id,array_agg(id) into a,ids from public.properties group by agent_id having count(*)>=2 order by count(*) desc limit 1;
 select agent_id,id into b,other_id from public.properties where agent_id<>a limit 1;
 assert b is not null;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.my_partners('add',null,d,ids[1:1]);
 perform public.my_partners('add',null,d||'{"first_name":" dev  "}',ids[2:2]);
 select id into strict pid from public.personnes where email=d->>'email';
 select x into strict obj from jsonb_array_elements(public.my_partners('list')) x where x->>'id'=pid::text;
 assert jsonb_array_length(obj->'property_ids')=2;
 perform set_config('request.jwt.claim.sub',b::text,true);
 assert not exists(select from jsonb_array_elements(public.my_partners('list')) x where x->>'id'=pid::text);
 begin
   perform public.my_partners('attach',pid);
   raise exception using errcode='23514', message='foreign attach';
 exception when raise_exception then assert sqlerrm='Personne indisponible.'; end;
 begin
   perform public.my_partners('add',null,d,ids);
   raise exception using errcode='23514', message='foreign property';
 exception when raise_exception then assert sqlerrm like 'Sélectionnez%'; end;
 assert not exists(select from jsonb_array_elements(public.property_partners(other_id)) x where x->>'id'=pid::text);
 begin
   perform public.property_partners(other_id,pid,true);
   raise exception using errcode='23514', message='foreign partner';
 exception when insufficient_privilege then null; end;
 begin
   perform public.property_partners(ids[1]);
   raise exception using errcode='23514', message='foreign list';
 exception when insufficient_privilege then null; end;
 perform public.my_partners('add',null,d-'phone',array[other_id]);
 select x into strict obj from jsonb_array_elements(public.my_partners('list')) x where x->>'id'=pid::text;
 assert obj->'property_ids'=to_jsonb(array[other_id]) and obj->>'phone' is null;
 begin
   perform public.property_partners(ids[1],pid,false);
   raise exception using errcode='23514', message='foreign property unlink';
 exception when insufficient_privilege then null; end;
 perform public.my_partners('edit',pid,d||'{"phone":"222"}',array[other_id]);
 perform set_config('request.jwt.claim.sub',a::text,true);
 select x into strict obj from jsonb_array_elements(public.my_partners('list')) x where x->>'id'=pid::text;
 assert obj->>'phone'='111';
 assert public.property_partners(ids[1]) @> jsonb_build_array(jsonb_build_object('id',pid,'linked',true));
 assert public.property_partners(ids[1],pid,false) @> jsonb_build_array(jsonb_build_object('id',pid,'linked',false));
 assert public.property_partners(ids[2]) @> jsonb_build_array(jsonb_build_object('id',pid,'linked',true));
 assert public.property_partners(ids[1],pid,true) @> jsonb_build_array(jsonb_build_object('id',pid,'linked',true));
 perform public.property_partners(ids[1],pid,true);
 perform public.my_partners('delete',pid);
 perform set_config('request.jwt.claim.sub',b::text,true);
 select x into strict obj from jsonb_array_elements(public.my_partners('list')) x where x->>'id'=pid::text;
 assert obj->>'phone'='222' and obj->'property_ids'=to_jsonb(array[other_id]);
 perform public.my_partners('delete',pid);
 assert not exists(select from criteria_private.partner_properties where partenaire_id=pid);
 for original,a in select p.id,p.owner_id from public.personnes p where not exists(select from public.partenaires where personne_id=p.id)
 and exists(select from public.agents where account_id=p.owner_id and owner_id is null)
 and (exists(select from public.agents where personne_id=p.id) or exists(select from public.buyers where personne_id=p.id) or exists(select from public.vendeurs where personne_id=p.id))
 loop
   perform set_config('request.jwt.claim.sub',a::text,true);
   perform public.my_partners('attach',original);
   assert exists(select from jsonb_array_elements(public.my_partners('list')) x where x->>'id'=original::text);
   perform public.my_partners('delete',original);
 end loop;
end $$;
set constraints all immediate;
select 'ok' as checks;
rollback;
