-- Catalogue DEV. Aucun changement de valeur, de visibilité ou de poids existant.
begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;

create temporary table residential_seed (
  code text primary key, label text, category text, types text[], options text[]
) on commit drop;
insert into residential_seed values
 ('apt_style','Type d’appartement','Logement','{apartment}',array['Appartement','Penthouse','Duplex']),
 ('house_style','Type de maison','Logement','{villa}',array['Indépendante','Jumelée','Mitoyenne','Maison de campagne']),
 ('designation','Autres dénominations','Logement','{villa,apartment}',array['Quinta','Maison de plain-pied','Villa','Maison en pierre','Manoir','Monte alentejano','Loft','Mansion','Mansarde']),
 ('occupancy','Occupation','Logement','{villa,apartment}',array['Loué avec locataires','Disponible sans locataires']),
 ('condition','État du logement','Logement','{villa,apartment}',array['Neuf','En bon état','À rénover']),
 ('floor','Étage','Logement','{apartment}',array['Rez-de-chaussée','Étage intermédiaire','Dernier étage']),
 ('energy','Performance énergétique','Logement','{villa,apartment}',array['Haute (A+, A, B, B-)','Moyenne (C, D)','Faible (E, F)']),
 ('business','Type de local commercial','Logement','{commercial}',array['Bureau','Local ou entrepôt','Fonds de commerce']),
 ('other','Autre type de bien','Logement','{other}',array['Parking','Box de stockage','Immeuble']);

insert into residential_seed
 select code,label,category,'{villa,apartment}',null from (values
 ('ac','Climatisation','Équipements'),
 ('wardrobes','Armoires encastrées','Équipements'),
 ('lift','Ascenseur','Équipements'),
 ('parking','Parking','Équipements'),
 ('cellar','Cave','Équipements'),
 ('accessible','Logement accessible','Équipements'),
 ('luxury','Logement de luxe','Équipements'),
 ('balcony','Balcon','Extérieurs'),
 ('terrace','Terrasse','Extérieurs'),
 ('garden','Jardin','Extérieurs'),
 ('pool','Piscine','Extérieurs'),
 ('sea','Vue sur mer','Extérieurs'),
 ('bank','Sous saisie bancaire','Vente')
 ) as flags(code,label,category);

insert into public.categories_criteres(name)
 select distinct category from residential_seed on conflict do nothing;

-- Ne jamais publier un champ privé homonyme ni compléter ses options.
with added as (
 insert into public.criteres(code,label,category,kind,property_types,on_search,on_buyer,on_match)
 select 'res_'||code,label,category,
   case when options is null then 'boolean' when code='designation' then 'multiple' else 'single' end,
   types,true,true,false
 from residential_seed on conflict do nothing returning code
)
insert into public.criteres_options(code,label,position)
 select a.code,o.label,o.pos from added a join residential_seed s on a.code='res_'||s.code
 cross join lateral unnest(s.options) with ordinality as o(label,pos);

create or replace view public.search_filters with (security_invoker=true) as
 select code,label,search_visible from public.criteres
 where (builtin and code in ('type','district','concelho','freguesia','bedrooms','area','budget','bathrooms'))
    or (not builtin and on_search);
commit;
