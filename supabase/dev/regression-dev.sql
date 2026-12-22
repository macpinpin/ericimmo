-- Only for DEV zumzvmeewcdsihecwuck, via the Supabase SQL editor or MCP.
-- Run the whole file at once. No external API calls, no changes to Auth.
begin;
set local lock_timeout='2s';
set local statement_timeout='30s';
create temp table regression_results (seq int primary key, scenario text) on commit drop;

do $suite$
declare
  seller uuid;
  partner uuid;
  gid uuid;
  parent_id_test uuid;
  batch_ids uuid[];
  other_parent uuid;
  parent_label text := 'Test réseau '||gen_random_uuid();
  admin1 uuid;
  admin2 uuid;
  uid uuid;
  bid uuid;
  pid uuid;
  contact uuid;
  prop uuid;
  mid uuid;
  sid uuid;
  k text;
  weights jsonb;
  changed jsonb;
  definition jsonb := '{"label":"Test régression","category":"Tests","kind":"boolean","options":[],"property_types":["apartment"],"on_search":true,"on_buyer":true,"on_match":true}';
  listing jsonb := '{"title":"Test DEV","price":250000,"location":"Faro","type":"apartment","status":"active","is_offmarket":false,"bedrooms":3,"area_utile":95,"bathrooms":1,"images":["https://example.invalid/test.jpg"]}';
  prospect jsonb := '{"name":"Ana Test","first_name":"Ana","last_name":"Test","property_type":"apartment","bedrooms_min":2,"area_min":75,"budget_max":260000,"status":"warm"}';
  mandate jsonb := '{"contract_type":"exclusivo","business_type":"compra","price":250000,"liens_free":true,"commission_type":"percentage","commission_percentage":5,"payment_full_at_deed":true,"contract_duration_months":6,"status":"draft","data":{}}';
  parties jsonb;
  sale jsonb;
  shares jsonb;
  stamp timestamptz;
begin
  if not exists(select from supabase_migrations.schema_migrations where name='normalisation_personnes')
    or (select md5(string_agg(account_id::text,',' order by account_id)) from public.agent_forms
        where email in ('vendeur@example.invalid','acheteur@example.invalid') and account_id is not null)
        is distinct from '0e903ac291d54c6b8b024e513d2b948e'
    then raise exception 'Wrong project or different test accounts'; end if;
  select account_id into strict seller from public.agent_forms where email='vendeur@example.invalid' and not superuser and account_id is not null;
  select account_id into strict partner from public.agent_forms where email='acheteur@example.invalid' and not superuser and account_id is not null;
  select account_id into strict admin1 from public.agents where superuser order by account_id limit 1;
  select account_id into strict admin2 from public.agents where superuser and account_id<>admin1 order by account_id limit 1;
  if (select count(*) from auth.users where id in (seller,partner) and email_confirmed_at is not null)<>2
    then raise exception 'Unconfirmed test accounts'; end if;
  insert into regression_results values(1,'DEV accounts and schema');

  set local role anon;
  if not exists(select from public.agent_forms where owner_id is null)
    or exists(select from public.agent_forms where owner_id is not null) then raise exception 'Public directory'; end if;
  begin
    perform 1 from public.identites_privees;
    raise exception 'Anonymous private profile access';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.personnes;
    raise exception 'Anonymous identity access';
  exception when insufficient_privilege then null; end;
  reset role;
  insert into regression_results values(2,'Anonymous profile access and private identity protection');

  foreach uid in array array[seller,partner] loop
    perform set_config('request.jwt.claim.sub',uid::text,true);
    set local role authenticated;
    if auth.uid() is distinct from uid then raise exception 'Wrong identity'; end if;
    begin
      perform public.agency_directory();
      raise exception 'Unrestricted directory';
    exception when insufficient_privilege then null; end;
    begin
      perform public.save_criterion(null,definition);
      raise exception 'Unrestricted catalogue';
    exception when insufficient_privilege then null; end;
    begin
      perform public.agency_directory_with_owners();
      raise exception 'Unrestricted agency owners';
    exception when insufficient_privilege then null; end;
    begin
      perform public.non_partner_directory();
      raise exception 'Unrestricted person roles';
    exception when insufficient_privilege then null; end;
    begin
      perform public.agency_choices();
      raise exception 'Unrestricted agency choices';
    exception when insufficient_privilege then null; end;
    begin
      perform public.change_parent_agencies(null,'{}','{}');
      raise exception 'Unrestricted bulk assignment';
    exception when insufficient_privilege then null; end;
    begin
      perform public.parent_directory();
      raise exception 'Unrestricted parent list';
    exception when insufficient_privilege then null; end;
    begin
      perform public.manage_agency_parent('create',null,parent_label,null);
      raise exception 'Unrestricted parent edit';
    exception when insufficient_privilege then null; end;
    begin
      perform public.set_agency_parent(null,'Denied');
      raise exception 'Unrestricted parent assignment';
    exception when insufficient_privilege then null; end;
    perform public.save_my_profile('{}','test-card-'||uid,'test-register-'||uid,21);
    if (select count(*) from public.identites_privees)<>1 or not exists(
      select from public.identites_privees where carte_identite='test-card-'||uid and registre_national='test-register-'||uid and vat_rate=21)
      then raise exception 'Private identity isolation'; end if;
    perform public.save_agent(uid,'{"phone":"333","superuser":true}');
    if not exists(select from public.agent_forms where id=uid and phone='333' and not superuser)
      then raise exception 'Profile or privilege elevation'; end if;

    select id,personne_id into strict bid,pid from public.save_buyer(null,prospect||jsonb_build_object('agent_id',uid,'email','test-regression@example.invalid'),'{}');
    if not exists(select from public.find_personne(' TEST ','ana','TEST-regression@EXAMPLE.INVALID') where personne_id=pid)
      then raise exception 'Duplicate lookup failed'; end if;
    begin
      perform public.save_buyer(null,prospect||jsonb_build_object('agent_id',uid,'email',' TEST-regression@example.invalid '),'{}');
      raise exception 'Duplicate accepted';
    exception when unique_violation then null; end;
    select id into strict contact from public.save_agent(null,jsonb_build_object('owner_id',uid,'personne_id',pid));
    perform public.save_agent(contact,'{"phone":"222"}');
    update public.agents set contact_synced_at=now() where id=contact;
    update public.buyers set contact_synced_at=now() where id=bid;
    if not exists(select from public.buyer_forms where id=bid and phone='222' and agent_identity and contact_synced_at is not null)
      or not exists(select from public.agent_forms where id=contact and contact_synced_at is not null)
      then raise exception 'Shared contact'; end if;
    perform set_config('request.jwt.claim.sub',(case when uid=seller then partner else seller end)::text,true);
    if exists(select from public.find_personne('Test','Ana','test-regression@example.invalid'))
       or exists(select from public.agent_forms where id=contact) or exists(select from public.personnes where id=pid)
       or exists(select from public.buyer_forms where id=bid) then raise exception 'Portfolio leaked'; end if;
    begin
      perform public.save_buyer(null,prospect||jsonb_build_object('agent_id',auth.uid(),'personne_id',pid),'{}');
      raise exception 'Cross-portfolio link accepted';
    exception when insufficient_privilege then null; end;
    perform set_config('request.jwt.claim.sub',uid::text,true);
    delete from public.agents where id=contact;
    set constraints all immediate;
    set constraints all deferred;
    if not exists(select from public.personnes where id=pid) then raise exception 'Identity lost'; end if;
    delete from public.buyers where id=bid;
    set constraints all immediate;
    set constraints all deferred;
    if exists(select from public.personnes where id=pid) then raise exception 'Orphan'; end if;
    reset role;
    insert into regression_results values(case when uid=seller then 3 else 4 end,'Agent rights, sharing, sync markers, isolation and deletion');
  end loop;

  perform set_config('request.jwt.claim.sub',admin1::text,true);
  set local role authenticated;
  perform public.agency_directory();
  select agency_id into strict gid from public.grouped_agencies() where agency_id is not null and agent_name is not null limit 1;
  parent_id_test:=public.manage_agency_parent('create',null,parent_label,null);
  begin
    perform public.manage_agency_parent('create',null,upper(parent_label),null);
    raise exception 'Duplicate accepted';
  exception when raise_exception then
    if sqlerrm not like '%déjà ce nom%' then raise; end if;
  end;
  begin
    perform public.set_agency_parent(gid,'Réseau inexistant ' || gen_random_uuid());
    raise exception 'Free-text parent accepted';
  exception when invalid_parameter_value then null; end;
  reset role;
  with fixtures as (
    insert into public.agences_immo(name,owner_id)
      select parent_label||' '||i, admin1 from generate_series(1,3) i returning id
  ) select array_agg(id) into batch_ids from fixtures;
  set local role authenticated;
  other_parent:=public.manage_agency_parent('create',null,parent_label||' second',null);
  perform public.change_parent_agencies(parent_id_test,batch_ids[1:2],'{}');
  if not exists(select from public.parent_directory() where parent_id=parent_id_test and cardinality(agencies)=2)
    then raise exception 'Bulk attach'; end if;
  begin
    perform public.change_parent_agencies(other_parent,batch_ids[2:3],'{}');
    raise exception 'Reassignment accepted';
  exception when raise_exception then
    if sqlerrm not like 'Les rattachements ont changé%' then raise; end if;
  end;
  if exists(select from public.agency_choices() where agency_id=batch_ids[3] and parent_id is not null)
    then raise exception 'Partial assignment'; end if;
  perform public.change_parent_agencies(parent_id_test,batch_ids[3:3],batch_ids[1:1]);
  perform public.change_parent_agencies(parent_id_test,'{}',batch_ids[2:3]);
  if exists(select from public.agency_choices() where agency_id=any(batch_ids) and parent_id is not null)
    then raise exception 'Bulk detach'; end if;
  perform public.manage_agency_parent('delete',other_parent,null,parent_label||' second');
  perform public.set_agency_parent(gid,parent_label);
  perform public.manage_agency_parent('rename',parent_id_test,parent_label||' bis',parent_label);
  parent_label:=parent_label||' bis';
  begin
    perform public.manage_agency_parent('delete',parent_id_test,null,parent_label);
    raise exception 'Attached network deleted';
  exception when foreign_key_violation then null; end;
  if not exists(select from public.parent_directory() where parent_id=parent_id_test and cardinality(agencies)=1)
    then raise exception 'Parent membership lost'; end if;
  if not exists(select from public.grouped_agencies() where agency_id=gid and parent_name=parent_label)
    or not exists(select from public.grouped_relations() where parent_name=parent_label)
    or (select count(*) from public.grouped_relations())<>(select count(*) from public.agent_relations())
    then raise exception 'Grouped agencies or relations'; end if;
  perform public.set_agency_parent(gid,null);
  perform public.manage_agency_parent('delete',parent_id_test,null,parent_label);
  if exists(select from public.parent_directory() where parent_id=parent_id_test)
    then raise exception 'Empty network not deleted'; end if;
  if exists(select from public.grouped_agencies() where agency_id=gid and parent_name is not null)
    then raise exception 'Independent agency'; end if;
  select personne_id into strict pid from public.agents where id=seller;
  insert into public.partenaires values(pid) on conflict do nothing;
  if exists(select from public.non_partner_directory() where personne_id=pid)
    or not exists(select from public.person_directory() where personne_id=pid)
    then raise exception 'Partner filtering'; end if;
  if not exists(select from public.agency_directory_with_owners() where agency_id=gid and owner_name is not null)
    or (select count(*) from public.agency_directory_with_owners())<>(select count(*) from public.grouped_agencies())
    then raise exception 'Agency owner or row count'; end if;
  insert into public.agents_partenaires values(seller,pid),(partner,pid) on conflict do nothing;
  if (select count(*) from public.agents_partenaires where partenaire_id=pid and agent_id in (seller,partner))<>2
    then raise exception 'Partner links'; end if;
  k:=public.save_criterion(null,definition);
  perform set_config('request.jwt.claim.sub',admin2::text,true);
  perform public.save_criterion(k,definition||'{"label":"Test partagé"}');
  perform public.set_search_visible(k,false);
  if not exists(select from public.criteres where code=k and label='Test partagé' and not search_visible)
    then raise exception 'Shared criterion'; end if;
  perform public.set_search_visible(k,true);
  select jsonb_object_agg(code,match_weight) into weights from public.criteres where on_match;
  changed:=weights||jsonb_build_object('type',19,'budget',30,'bedrooms',15,'area',10,'district',10,'concelho',10,'freguesia',5,k,1);
  select jsonb_object_agg(key,case when key=k or key in ('type','budget','bedrooms','area','district','concelho','freguesia') then value else '0'::jsonb end)
    into changed from jsonb_each(changed);
  perform public.save_match_weights(weights,changed);
  if not exists(select from public.criteres where code=k and match_weight=1 and search_visible) then raise exception 'Weights'; end if;
  reset role;
  insert into regression_results values(5,'Two SuperUsers, shared catalogue, visibility and weights');

  perform set_config('request.jwt.claim.sub',seller::text,true);
  set local role authenticated;
  listing:=listing||jsonb_build_object('agent_id',seller);
  select id into strict prop from public.save_property(null,listing,jsonb_build_object(k,true));
  perform public.save_property(prop,listing||'{"title":"Test modifié"}',jsonb_build_object(k,true));
  if not exists(select from public.property_forms where id=prop and title='Test modifié'
      and to_jsonb(images)->>0='https://example.invalid/test.jpg' and criteria->k='true'::jsonb)
    then raise exception 'Listing or image'; end if;
  delete from public.properties where id=prop;
  if exists(select from public.property_forms where id=prop) then raise exception 'Listing delete'; end if;
  select id into strict prop from public.save_property(null,listing,jsonb_build_object(k,true));
  reset role;
  insert into regression_results values(6,'Listing create, edit, image metadata and delete');

  perform set_config('request.jwt.claim.sub',partner::text,true);
  set local role authenticated;
  prospect:=prospect||jsonb_build_object('agent_id',partner);
  select id into strict bid from public.save_buyer(null,prospect,jsonb_build_object(k,false));
  perform public.run_dev_matching();
  if exists(select from public.matches where buyer_id=bid and property_id=prop and dev_active) then raise exception 'NO ignored'; end if;
  perform public.save_buyer(bid,prospect,'{}');
  perform public.run_dev_matching();
  if not exists(select from public.matches where buyer_id=bid and property_id=prop and dev_active and score=100)
    then raise exception 'Unimportant criterion scored'; end if;
  perform public.save_buyer(bid,prospect,jsonb_build_object(k,true));
  perform set_config('request.jwt.claim.sub',seller::text,true);
  perform public.run_dev_matching();
  if (select count(*) from public.matches where buyer_id=bid and property_id=prop and dev_active and score=100 and notified_at is null)<>1
    or exists(select from public.buyer_forms where id=bid) then raise exception 'Partner match or privacy'; end if;
  reset role;
  insert into regression_results values(7,'Matching NO, unimportant, YES, score, privacy and no notification');

  set local role authenticated;
  select id into strict contact from public.save_agent(null,jsonb_build_object('owner_id',seller,'first_name','Ana','last_name','Test'));
  mandate:=mandate||jsonb_build_object('updated_at',now(),'consultant_agent_id',seller,'angariador_agent_id',contact);
  parties:='{"ownerKind":"singular","owners":[{"nome":"Jean","apelidos":"Test","telefone":"111"}],"empresa":{}}';
  mid:=public.save_mandate(null,mandate,parties);
  select (seller_links->>'singular:1')::uuid into strict pid from public.mandate_forms where id=mid;
  parties:=jsonb_set(jsonb_set(parties,'{owners,0,personne_id}',to_jsonb(pid)),'{owners,0,telefone}','"222"');
  perform public.save_mandate(mid,mandate,parties);
  if not exists(select from public.personnes where id=pid and phone='222') then raise exception 'Draft seller update'; end if;
  select updated_at into strict stamp from public.property_mandates where id=mid;
  perform public.edit_mandate_print(mid,'{"html":"Test impression","at":"2026-12-19"}',stamp);
  if not exists(select from public.mandate_forms where id=mid and data#>>'{contratEditado,html}'='Test impression')
    then raise exception 'Print edit'; end if;
  delete from public.property_mandates where id=mid;
  set constraints all immediate;
  set constraints all deferred;
  if exists(select from public.vendeurs where mandate_id=mid) or exists(select from public.personnes where id=pid)
    then raise exception 'Seller cleanup'; end if;
  reset role;
  insert into regression_results values(8,'Mandate CRUD, seller update, print content and cascade');

  set local role authenticated;
  select personne_id into strict pid from public.agent_forms where id=contact;
  parties:=jsonb_set(jsonb_set(parties,'{owners,0,personne_id}',to_jsonb(pid)),'{owners,0,nome}','"Ana"');
  mid:=public.save_mandate(null,mandate||jsonb_build_object('status','signed','signed_at',current_date),parties);
  update public.property_mandates set property_id=prop where id=mid;
  set constraints all immediate;
  set constraints all deferred;
  perform public.save_agent(contact,'{"phone":"444"}');
  if not exists(select from public.mandate_forms where id=mid and sellers_frozen and data#>>'{owners,0,telefone}'='222'
       and consultant_agent_id=seller and angariador_agent_id=contact)
    or not exists(select from public.personnes where id=pid and phone='444') then raise exception 'Signed snapshot'; end if;
  reset role;
  insert into regression_results values(9,'Signed seller snapshot, consultant and angariador');

  set local role authenticated;
  sale:=jsonb_build_object('mandate_id',mid,'buyer_id',bid,'sale_price',250000,'sale_date',current_date,'vat_rate',21,'commission_total',100.01,'status','draft');
  shares:=jsonb_build_array(
    jsonb_build_object('agent_id',seller,'role','seller_agent','commission_percentage',33.33),
    jsonb_build_object('agent_id',partner,'role','buyer_agent','commission_percentage',33.33),
    jsonb_build_object('agent_id',contact,'role','angariador','commission_percentage',33.34));
  sid:=public.save_transaction(null,sale,shares);
  select updated_at into strict stamp from public.transactions where id=sid;
  perform public.save_transaction(sid,sale||jsonb_build_object('status','completed','updated_at',stamp),shares);
  if not exists(select from public.transactions where id=sid and vat_rate=21 and status='completed' and buyer_id=bid)
    or not exists(select from public.transactions_agents where transaction_id=sid group by transaction_id
      having count(distinct agent_id)=3 and sum(commission_amount)=100.01 and sum(commission_percentage)=100)
    then raise exception 'Transaction or commission'; end if;
  perform set_config('request.jwt.claim.sub',partner::text,true);
  if exists(select from public.mandate_signatures where mandate_id=mid) then raise exception 'Signature leak'; end if;
  reset role;
  set constraints all immediate;
  insert into regression_results values(10,'Completed partner transaction, commissions and signature isolation');
end $suite$;
select seq,scenario from regression_results order by seq;
rollback;
