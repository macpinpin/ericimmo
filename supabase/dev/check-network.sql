begin;
do $test$
declare a uuid; b uuid; g uuid; t uuid; r jsonb; x uuid; ad text:=gen_random_uuid()::text||'@example.invalid';
begin
 select id into a from auth.users where email_confirmed_at is not null limit 1;
 select id into b from auth.users where email_confirmed_at is not null and id<>a and exists(select from public.agents where account_id=auth.users.id) limit 1;
 begin
 perform public.network_action(a,'create',jsonb_build_object('name',ad));
 select agency_id into strict g from public.agents where id=a;
 assert exists(select from public.agences_immo where id=g and owner_id=a);
 assert exists(select from criteria_private.memberships where agency_id=g and agent_id=a and valid);
 r:=public.network_action(a,'invite',jsonb_build_object('agency','','email',(select email from auth.users where id=b)));
 assert r#>>'{mails,0,kind}'='pending';
 r:=public.network_action(b,'accept',jsonb_build_object('agent',a));
 assert r#>>'{mails,0,kind}'='approval';
 begin
   perform public.network_action(b,'approve',jsonb_build_object('agent',b,'agency',g));
   raise exception 'non-owner approved';
 exception when no_data_found then null; end;
 perform public.network_action(a,'reject',jsonb_build_object('agent',b,'agency',g));
 assert not exists(select from criteria_private.memberships where agency_id=g and agent_id=b);
 perform public.network_action(b,'join',jsonb_build_object('agency',g));
 perform public.network_action(a,'approve',jsonb_build_object('agent',b,'agency',g));
 assert exists(select from public.agents where id=b and agency_id=g);
 insert into public.personnes(owner_id,kind,name,email,tax_number) values(a,'physique','Test',ad,'private-test');
 r:=public.network_action(a,'invite',jsonb_build_object('email',ad,'first_name','','last_name','','agency','','property_id','','personne_id',(select id from public.personnes where email=ad)));
 assert r#>>'{mails,0,agency}'=ad;
 t:=(r#>>'{mails,0,ticket}')::uuid;
 x:=(public.network_action(null,'activate',jsonb_build_object('ticket',t))->>'id')::uuid;
 assert jsonb_array_length(r->'mails')=1;
 assert not exists(select from criteria_private.memberships where agent_id=x and agency_id=g);
 -- Reproduce the two writes made by Supabase Auth admin.createUser.
 insert into auth.users(id,email) values(x,ad);
 assert exists(select from public.agents where id=x and owner_id=a);
 assert exists(select from criteria_private.connections where target=x and secret=t and status='invited');
 begin
   update auth.users set email='wrong-'||ad,email_confirmed_at=now() where id=x;
   raise exception 'Wrong address accepted';
 exception when raise_exception then
   if sqlerrm<>'Invitation invalide' then raise; end if;
 end;
 update auth.users set email_confirmed_at=now() where id=x;
 assert exists(select from criteria_private.connections where target=x and status='accepted');
 assert exists(select from public.agents where account_id=x);
 assert not exists(select from criteria_private.connections where secret=t);
 assert (public.network_action(x,'list','{}')->>'suggested')::uuid is not distinct from g;
 r:=public.network_action(x,'join',jsonb_build_object('agency',g));
 assert r#>>'{mails,0,kind}' is not distinct from 'approval';
 assert r#>>'{mails,0,to}' is not distinct from (select email from auth.users where id=a);
 assert exists(select from criteria_private.memberships where agent_id=x and agency_id=g and not valid);
 assert exists(select from public.agents where id=x and agency_id is null);
 perform public.network_action(a,'approve',jsonb_build_object('agency',g,'agent',x));
 assert exists(select from criteria_private.memberships where agent_id=x and agency_id=g and valid);
 assert exists(select from public.agents where id=x and agency_id=g);
 set constraints all immediate;
 assert exists(select from public.personnes where owner_id=a and email=ad and tax_number='private-test');
 assert not exists(select from public.personnes where owner_id=x and tax_number is not null);
 perform public.network_action(a,'list','{}');
 raise exception 'rollback_test' using errcode='Z0001';
 exception when sqlstate 'Z0001' then null;
 end;
end $test$;
rollback;
