-- Hors migrations. Le lanceur doit contrôler la destination avant de définir le paramètre de session.
begin;
do $seed$
declare
  seller uuid;
  buyer_agent uuid;
  flat constant uuid := 'de000000-0000-4000-8000-000000000001';
  prospect constant uuid := 'de000000-0000-4000-8000-000000000005';
  mandate constant uuid := 'de000000-0000-4000-8000-000000000010';
begin
  if current_setting('ericimmo.seed_target', true) is distinct from 'zumzvmeewcdsihecwuck' then
    raise exception 'Cible DEV non confirmée';
  end if;
  select id into strict seller from public.agents where id not in (select id from public.colleagues) and email = 'vendeur@example.invalid';
  select id into strict buyer_agent from public.agents where id not in (select id from public.colleagues) and email = 'acheteur@example.invalid';
  if exists (select from public.agents where id not in (select id from public.colleagues) and id not in (seller, buyer_agent)) then
    raise exception 'Des agents externes au jeu de test existent';
  end if;

  insert into public.profiles(id) values (seller), (buyer_agent) on conflict (id) do nothing;
  update public.agents set name = 'Lina Démo', slug = 'lina-demo' where id = seller and name is null;
  update public.agents set name = 'Noé Test', slug = 'noe-test' where id = buyer_agent and name is null;

  insert into public.properties(id,agent_id,title,type,status,price,location,district,concelho,bedrooms,area_utile,images,is_offmarket)
  values
    (flat,seller,'TEST · Appartement avec terrasse','apartment','active',285000,'Faro','Faro','Faro',2,85,'{}',false),
    ('de000000-0000-4000-8000-000000000002',seller,'TEST · Villa confidentielle','villa','active',640000,'Lagos','Faro','Lagos',4,180,'{}',true),
    ('de000000-0000-4000-8000-000000000003',buyer_agent,'TEST · Terrain à étudier','land','draft',92000,'Braga','Braga','Braga',null,null,'{}',false),
    ('de000000-0000-4000-8000-000000000004',buyer_agent,'TEST · Boutique vendue','commercial','sold',220000,'Porto','Porto','Porto',null,70,'{}',false)
  on conflict (id) do nothing;

  insert into public.buyers(id,agent_id,name,email,property_type,budget_min,budget_max,bedrooms_min,district,concelho,status)
  values
    (prospect,buyer_agent,'Emma Démo','emma@example.invalid','apartment',240000,310000,2,'Faro','Faro','hot'),
    ('de000000-0000-4000-8000-000000000006',buyer_agent,'Leo Test','leo@example.invalid','villa',400000,500000,3,'Faro','Lagos','warm'),
    ('de000000-0000-4000-8000-000000000007',seller,'Inès Démo','ines@example.invalid','land',null,110000,null,'Braga','Braga','cold')
  on conflict (id) do nothing;

  insert into public.matches(id,buyer_id,property_id,buyer_agent_id,seller_agent_id,score,status)
  values ('de000000-0000-4000-8000-000000000008',prospect,flat,buyer_agent,seller,100,'new')
  on conflict (id) do nothing;
  insert into public.colleagues(id,agent_id,first_name,last_name,email,property_id)
  values ('de000000-0000-4000-8000-000000000009',seller,'Noé','Test','acheteur@example.invalid',flat)
  on conflict do nothing;
  insert into public.property_mandates(id,property_id,agent_id,contract_type,business_type,price,commission_type,commission_percentage,status,data)
  values (mandate,flat,seller,'exclusivo','compra',285000,'percentage',5,'draft','{}')
  on conflict (id) do nothing;
  insert into public.property_documents(id,agent_id,property_id,mandate_id,doc_type,file_name,file_url)
  values ('de000000-0000-4000-8000-000000000011',seller,flat,mandate,'planta','plan-test.pdf',seller::text || '/test/plan-test.pdf')
  on conflict (id) do nothing;
end;
$seed$;
commit;
