-- Production release: transaction calculations, eligible buyers and agency network.
begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.release_target',true) is distinct from 'bznztsufkektfabevojb'
    then raise exception 'Cible de publication requise'; end if;
end $$;

create unique index agency_name_unique on public.agences_immo(criteria_private.identity_key(name));
revoke insert on public.agences_immo from authenticated;
create table criteria_private.memberships (
 agent_id uuid references public.agents(id) on delete cascade,
 agency_id uuid references public.agences_immo(id) on delete cascade,
 valid boolean not null default false,
 requested timestamptz not null default now(),
 primary key(agent_id,agency_id)
);
insert into criteria_private.memberships(agent_id,agency_id,valid)
 select owner_id,id,true from public.agences_immo
 union select id,agency_id,true from public.agents where agency_id is not null;
create table criteria_private.connections (
 sender uuid references public.agents(account_id) on delete cascade,
 target uuid references public.agents(id) on delete cascade,
 agency_id uuid references public.agences_immo on delete set null,
 status text not null check(status in ('pending','invited','accepted','declined')),
 address text not null, secret uuid unique, sent timestamptz not null default now(),
 details jsonb not null default '{}', primary key(sender,target), check(sender<>target)
);
create unique index connection_pair on criteria_private.connections(least(sender,target),greatest(sender,target));
alter table criteria_private.connections enable row level security;
alter table criteria_private.memberships enable row level security;
revoke all on criteria_private.connections,criteria_private.memberships from public,anon,authenticated;

-- Only an approved membership may supply the public agency label.
create or replace function public.link_agent_agency() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.agency_id is null then new.agency:=null;
 else
   select g.name into strict new.agency from public.agences_immo g
   join criteria_private.memberships m on m.agency_id=g.id
   where m.agent_id=new.id and m.valid and g.id=new.agency_id;
 end if;
 return new;
end $$;

create or replace function criteria_private.release_personne() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='agents' and tg_op='UPDATE' then
    if old.owner_id is not null and new.owner_id is null then return null; end if;
  end if;
  delete from public.personnes p where p.id=old.personne_id
    and not exists(select from public.agents where personne_id=p.id)
    and not exists(select from public.buyers where personne_id=p.id)
    and not exists(select from public.vendeurs where personne_id=p.id);
  return null;
end $$;
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path='' as $$
declare pid uuid; p public.personnes; a public.agents;
begin
 select * into a from public.agents where id=new.id for update;
 -- Auth admin.createUser inserts the user before writing email_confirmed_at.
 -- Only pending private contacts need work on the confirmation update.
 if tg_op='UPDATE' and (a.id is null or a.owner_id is null) then return new; end if;
 if a.id is not null then
   if a.owner_id is null or not exists(select from criteria_private.connections
      where target=new.id and status='invited' and secret is not null and sent>now()-interval '48 hours'
      and address=lower(new.email))
   then raise exception 'Invitation invalide'; end if;
   if new.email_confirmed_at is null then return new; end if;
   select * into strict p from public.personnes where id=a.personne_id for update;
   if lower(btrim(p.email)) is distinct from lower(new.email) then raise exception 'Adresse modifiée'; end if;
   -- Keep contractual records and sensitive fields in their original portfolio.
   if exists(select from public.buyers where personne_id=p.id) or exists(select from public.vendeurs where personne_id=p.id)
     or p.owner_id<>(select sender from criteria_private.connections where target=new.id and status='invited')
     or jsonb_strip_nulls(to_jsonb(p)-array['id','owner_id','kind','name','first_name','last_name','email','phone','created_at']) <> '{}' then
     insert into public.personnes(owner_id,kind,name,email) values(new.id,'physique','',new.email) returning id into pid;
   else
     update public.personnes set owner_id=new.id,phone=null where id=p.id returning id into pid;
   end if;
   update criteria_private.connections set secret=null,status='accepted',
     details=case when sender=a.owner_id then details || jsonb_strip_nulls(jsonb_build_object(
       'phone',p.phone,'title',a.title,'property_id',a.property_id,'notes',a.notes,'district',a.district,
       'concelho',a.concelho,'specialty',a.specialty)) else details end
     where target=new.id and status='invited' and address=lower(new.email);
   update public.agents set owner_id=null,personne_id=pid,title=null,district=null,specialty=null,
     property_id=null,notes=null,contact_synced_at=null,concelho=null,bio=null,bio_translations=null,
     contact_email=null,cmi_defaults=null,powered_by=null,network=null
     where id=new.id;
 else
   if exists(select from criteria_private.connections where address=lower(new.email) and status='invited' and sent>now()-interval '48 hours')
     then raise exception 'Utilisez votre invitation'; end if;
   insert into public.personnes(owner_id,kind,name,email) values(new.id,'physique','',new.email) returning id into pid;
   insert into public.agents(id,personne_id) values(new.id,pid);
 end if;
 return new;
end $$;

create trigger network_confirm_invited_agent
after update of email_confirmed_at on auth.users
for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
execute function public.handle_new_user();
create or replace function public.network_action(actor uuid, cmd text, args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 me public.agents; g public.agences_immo; p public.personnes; c criteria_private.connections;
 other_id uuid; gid uuid; address_in text:=lower(btrim(args->>'email'));
 label text:=btrim(args->>'name'); active boolean; mails jsonb:='[]'; applicant uuid;
 source_name text; answer boolean:=cmd='accept'; ids uuid[]; ticket uuid;
begin
 if cmd='activate' then
   select * into strict c from criteria_private.connections where secret=(args->>'ticket')::uuid
     and status='invited' and sent>now()-interval '48 hours';
   return jsonb_build_object('id',c.target,'email',c.address);
 end if;
 select * into strict me from public.agents where account_id=actor for update;
 select coalesce(nullif(name,''),email) into source_name from public.personnes where id=me.personne_id;
 if cmd='list' then
   return jsonb_build_object('current',me.agency_id,
    'agencies',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'owner',a.owner_id=actor,'valid',m.valid) order by a.name)
      from public.agences_immo a left join criteria_private.memberships m on m.agent_id=actor and m.agency_id=a.id),'[]'),
    'requests',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'agent',m.agent_id,'person',case when u.owner_id is null or u.owner_id=actor then coalesce(nullif(pp.name,''),pp.email) else 'Agent invité' end,'email',case when u.owner_id is null or u.owner_id=actor then pp.email end))
      from criteria_private.memberships m join public.agences_immo a on a.id=m.agency_id
      join public.agents u on u.id=m.agent_id join public.personnes pp on pp.id=u.personne_id
      where not m.valid and a.owner_id=actor),'[]'),
    'links',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',case when u.owner_id is not null and u.owner_id<>actor then k.address else coalesce(nullif(pp.name,''),pp.email) end,
      'incoming',k.target=actor,'status',k.status,'agency',a.name,'email',case when k.sender=actor then k.address else pp.email end,
      'details',case when k.sender=actor then k.details end,'local',u.owner_id=actor) order by k.sent desc)
      from criteria_private.connections k join public.agents u on u.id=case when k.sender=actor then k.target else k.sender end
      join public.personnes pp on pp.id=u.personne_id left join public.agences_immo a on a.id=k.agency_id
      where (actor=k.sender or (actor=k.target and k.status<>'declined'))),'[]'));
 end if;
 if cmd in ('join','approve','reject') then gid:=nullif(args->>'agency','')::uuid; end if;
 other_id:=(args->>'agent')::uuid;
 if cmd='create' then
   if coalesce(length(label),0) not between 2 and 100 or criteria_private.identity_key(label)='pas d''agence' then raise exception 'Nom invalide'; end if;
   insert into public.agences_immo(owner_id,name) values(actor,label) returning id into gid;
   insert into criteria_private.memberships(agent_id,agency_id,valid) values(actor,gid,true);
   update public.agents set agency_id=gid where id=actor;
 elsif cmd='join' then
   if gid is null or exists(select from criteria_private.memberships where agency_id=gid and agent_id=actor and valid)
   then update public.agents set agency_id=gid where id=actor;
   else applicant:=actor; end if;
 elsif cmd in ('approve','reject') then
   select * into strict g from public.agences_immo where id=gid and owner_id=actor;
   if cmd='approve' then
     update criteria_private.memberships set valid=true where agent_id=other_id and agency_id=gid and not valid;
     if not found then raise exception 'Demande introuvable'; end if;
     update public.agents set agency_id=gid where id=other_id;
   else delete from criteria_private.memberships where agent_id=other_id and agency_id=gid and not valid;
   end if;
 elsif cmd in ('accept','decline') then
   update criteria_private.connections set status=case when answer then 'accepted' else 'declined' end
     where target=actor and sender=other_id and status='pending' returning agency_id into strict gid;
   if answer then applicant:=actor; end if;
 elsif cmd in ('invite','resend') then
   if (select count(*) from criteria_private.connections where sender=actor and sent>now()-interval '1 hour')>=20 then raise exception 'Limite horaire'; end if;
   if cmd='resend' then
     select * into strict c from criteria_private.connections where sender=actor and target=other_id and status in ('pending','invited') for update;
     if c.sent>now()-interval '90 seconds' then raise exception 'Patientez 90 secondes'; end if;
     address_in:=c.address;
     gid:=c.agency_id;
   else
     gid:=me.agency_id;
     if args->>'personne_id' is not null then
       select * into strict p from public.personnes where id=(args->>'personne_id')::uuid and owner_id=actor and kind='physique';
       address_in:=lower(btrim(p.email));
     end if;
     if coalesce(address_in,'') !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][a-z]+$' or length(address_in)>254 then raise exception 'Adresse e-mail requise'; end if;
     perform pg_advisory_xact_lock(hashtextextended(address_in,0));
     select id into other_id from auth.users where lower(email)=address_in and email_confirmed_at is not null;
     active:=found;
     if not active then
       if exists(select from auth.users where lower(email)=address_in) then raise exception 'Compte en attente de confirmation'; end if;
       select array_agg(pp.id) into ids from public.personnes pp where lower(btrim(pp.email))=address_in and pp.kind='physique';
       if cardinality(ids)>1 then raise exception 'Plusieurs fiches correspondent'; end if;
       if p.id is null and ids is not null then select * into p from public.personnes where id=ids[1]; end if;
       select id into other_id from public.agents where personne_id=p.id;
       if other_id is null then
         if p.id is null then
           if nullif(btrim(args->>'first_name'),'') is null or nullif(btrim(args->>'last_name'),'') is null then raise exception 'Nom et prénom requis'; end if;
           insert into public.personnes(owner_id,kind,name,first_name,last_name,email,phone)
            values(actor,'physique',btrim(concat_ws(' ',args->>'first_name',args->>'last_name')),args->>'first_name',args->>'last_name',address_in,args->>'phone') returning * into p;
         end if;
         insert into public.agents(owner_id,personne_id) values(p.owner_id,p.id) returning id into other_id;
       elsif exists(select from public.agents where id=other_id and account_id is not null) then raise exception 'Adresse de connexion requise';
       end if;
     end if;
     if other_id=actor then raise exception 'Vous ne pouvez pas vous inviter'; end if;
     if exists(select from criteria_private.connections where target=other_id and status='invited' and sent>now()-interval '48 hours') then raise exception 'Activation déjà en attente'; end if;
     if not active and exists(select from criteria_private.connections where target=other_id and status='invited') then
       raise exception 'Demandez le renvoi de votre invitation.';
     end if;
     insert into criteria_private.connections(sender,target,agency_id,address,status,details)
      values(actor,other_id,gid,address_in,case when active then 'pending' else 'invited' end,
      jsonb_build_object('title',args->>'title','notes',args->>'notes','phone',args->>'phone',
         'specialty',args->>'specialty','district',args->>'district','concelho',args->>'concelho','property_id',args->>'property_id')) returning * into c;
     if not active then applicant:=other_id; end if;
   end if;
   if c.status='invited' then
     if exists(select from public.agents u join public.personnes pp on pp.id=u.personne_id
       where u.id=other_id and lower(btrim(pp.email)) is distinct from address_in) then raise exception 'Adresse modifiée'; end if;
     ticket:=gen_random_uuid();
   end if;
   update criteria_private.connections set secret=ticket,sent=now() where sender=actor and target=other_id;
   mails:=jsonb_build_array(jsonb_build_object('to',address_in,'kind',c.status,'ticket',ticket,'person',source_name,
     'agency',(select name from public.agences_immo where id=gid)));
 else raise exception 'Action inconnue';
 end if;
 if applicant is not null and gid is not null then
   select * into strict g from public.agences_immo where id=gid;
   insert into criteria_private.memberships(agent_id,agency_id) values(applicant,gid)
     on conflict(agent_id,agency_id) do update set requested=now()
       where not memberships.valid and memberships.requested<now()-interval '90 seconds';
   if found then
     mails:=mails||jsonb_build_array(jsonb_build_object('kind','approval','to',(select email from auth.users where id=g.owner_id),
       'person',(select case when a.owner_id is null or a.owner_id=g.owner_id then coalesce(nullif(pp.name,''),pp.email) else 'Un agent invité' end from public.personnes pp join public.agents a on a.personne_id=pp.id where a.id=applicant),
       'agency',g.name));
   elsif exists(select from criteria_private.memberships where agent_id=applicant and agency_id=gid and valid) then
     update public.agents set agency_id=gid where id=applicant;
   end if;
 end if;
 return jsonb_build_object('mails',mails);
end $$;
revoke all on function public.network_action(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.network_action(uuid,text,jsonb) to service_role;
do $migration$
declare
  source text;
  previous constant text := $old$next_amount := round(total*allocated/100,2);$old$;
  replacement constant text := $new$if p_values->>'first_share_amount' is not null then
      if jsonb_array_length(p_participants)<>2 or total<=0 or
         (p_participants->0->>'agent_id')::uuid=(p_participants->1->>'agent_id')::uuid then
        raise exception 'Deux agents distincts et une commission positive sont requis.';
      end if;
      if pos=1 then
        next_amount := (p_values->>'first_share_amount')::numeric;
        if next_amount not between 0 and total or next_amount<>round(next_amount,2)
           or pct<>div(next_amount*20000+total,2*total)/100 then
          raise exception 'Montant et pourcentage de commission incohérents.';
        end if;
      else
        if allocated<>100 then raise exception 'Répartissez la totalité de la commission.'; end if;
        next_amount := total;
      end if;
    else
      next_amount := round(total*allocated/100,2);
    end if;$new$;
begin
  source := pg_get_functiondef('criteria_private.save_transaction(uuid,jsonb,jsonb)'::regprocedure);
  if strpos(source,previous)=0 or strpos(source,'first_share_amount')>0 then raise exception 'Version save_transaction inattendue'; end if;
  execute replace(source,previous,replacement);
end $migration$;
alter table public.transactions add column commission_rate numeric(18,4),
  add constraint transaction_rate_matches_total check (commission_rate is null or
    (commission_rate >= 0 and sale_price is not null and sale_price > 0
     and commission_total = round(sale_price * commission_rate / 100,2)));
comment on column public.transactions.commission_rate is 'Pourcentage exact du prix de vente. NULL pour un montant fixe en euros.';

-- Keep the existing RPC, ownership checks, concurrency checks and exact amount logic.
do $migration$
declare
  source text := pg_get_functiondef('criteria_private.save_transaction(uuid,jsonb,jsonb)'::regprocedure);
  before_insert constant text := 'sale_date,commission_total,status)';
  before_update constant text := 'sale_date=sold,commission_total=total,';
begin
  if strpos(source,before_insert)=0 or strpos(source,before_update)=0 or strpos(source,'values(mid,bid,price,sold,total,state)')=0
    then raise exception 'Version save_transaction inattendue'; end if;
  source:=replace(source,before_insert,'sale_date,commission_total,status,commission_rate)');
  source:=replace(source,'values(mid,bid,price,sold,total,state)',
    $sql$values(mid,bid,price,sold,total,state,(p_values->>'commission_rate')::numeric)$sql$);
  source:=replace(source,before_update,before_update||$sql$commission_rate=(p_values->>'commission_rate')::numeric,$sql$);
  execute source;
end $migration$;

-- Other agents' buyers only for active matches on the caller's own mandate.
create function criteria_private.sale_matched_buyers(p_mandate uuid)
returns table(id uuid,agent_id uuid,score numeric,first_name text,last_name text,name text,email text)
language sql stable security definer set search_path='' as $$
  select b.id,b.agent_id,m.score::numeric,p.first_name,p.last_name,p.name,p.email
  from public.property_mandates pm
  join public.properties pr on pr.id=pm.property_id and pr.agent_id=pm.agent_id
  join public.matches m on m.property_id=pr.id and m.seller_agent_id=pm.agent_id and m.dev_active
  join public.buyers b on b.id=m.buyer_id and b.agent_id=m.buyer_agent_id
  join public.personnes p on p.id=b.personne_id and p.owner_id=b.agent_id
  where pm.id=p_mandate and pm.agent_id=auth.uid() and b.agent_id<>pm.agent_id
  order by m.score desc,b.id
$$;
create function public.sale_matched_buyers(p_mandate uuid)
returns table(id uuid,agent_id uuid,score numeric,first_name text,last_name text,name text,email text)
language sql stable security invoker set search_path='' as $$
  select * from criteria_private.sale_matched_buyers(p_mandate)
$$;
revoke all on function criteria_private.sale_matched_buyers(uuid),public.sale_matched_buyers(uuid) from public,anon;
grant execute on function criteria_private.sale_matched_buyers(uuid),public.sale_matched_buyers(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
