-- DEV only. The gateway is the only caller of network_action.
begin;
set local lock_timeout='5s';
do $$ begin
 if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
 then raise exception 'Cible DEV requise'; end if;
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

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path='' as $$
declare pid uuid; p public.personnes; a public.agents;
begin
 select * into a from public.agents where id=new.id for update;
 if found then
   if a.owner_id is null or not exists(select from criteria_private.connections
      where target=new.id and status='invited' and secret is not null and sent>now()-interval '48 hours'
      and address=lower(new.email) and new.email_confirmed_at is not null)
   then raise exception 'Invitation invalide'; end if;
   select * into strict p from public.personnes where id=a.personne_id for update;
   if lower(btrim(p.email)) is distinct from lower(new.email) then raise exception 'Adresse modifiée'; end if;
   -- Keep contractual records and sensitive fields in their original portfolio.
   if exists(select from public.buyers where personne_id=p.id) or exists(select from public.vendeurs where personne_id=p.id)
     or jsonb_strip_nulls(to_jsonb(p)-array['id','owner_id','kind','name','first_name','last_name','email','phone','created_at']) <> '{}' then
     insert into public.personnes(owner_id,kind,name,email) values(new.id,'physique',p.name,new.email) returning id into pid;
   else
     update public.personnes set owner_id=new.id,phone=null where id=p.id returning id into pid;
   end if;
   update criteria_private.connections set secret=null,status='accepted'
     where target=new.id and status='invited' and address=lower(new.email);
   update public.agents set owner_id=null,personne_id=pid,title=null,district=null,specialty=null,
     property_id=null,notes=null,contact_synced_at=null,concelho=null,bio=null,bio_translations=null,
     contact_email=null,cmi_defaults=null,powered_by=null,network=null
     where id=new.id;
 else
   if exists(select from criteria_private.connections where address=lower(new.email) and status='invited')
     then raise exception 'Utilisez votre invitation'; end if;
   insert into public.personnes(owner_id,kind,name,email) values(new.id,'physique','',new.email) returning id into pid;
   insert into public.agents(id,personne_id) values(new.id,pid);
 end if;
 return new;
end $$;

create function public.network_action(actor uuid, cmd text, args jsonb) returns jsonb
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
    'requests',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'agent',m.agent_id,'person',coalesce(nullif(pp.name,''),pp.email),'email',pp.email))
      from criteria_private.memberships m join public.agences_immo a on a.id=m.agency_id
      join public.agents u on u.id=m.agent_id join public.personnes pp on pp.id=u.personne_id
      where not m.valid and a.owner_id=actor),'[]'),
    'links',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',coalesce(nullif(pp.name,''),pp.email),
      'incoming',k.target=actor,'status',k.status,'agency',a.name,'email',case when k.sender=actor then k.address else pp.email end,
      'details',case when k.sender=actor then k.details end,'local',u.owner_id=actor) order by k.sent desc)
      from criteria_private.connections k join public.agents u on u.id=case when k.sender=actor then k.target else k.sender end
      join public.personnes pp on pp.id=u.personne_id left join public.agences_immo a on a.id=k.agency_id
      where (actor=k.sender or (actor=k.target and k.status<>'declined'))),'[]'));
 end if;
 gid:=(args->>'agency')::uuid;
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
       if cardinality(ids)>1 and p.id is null then raise exception 'Plusieurs fiches correspondent'; end if;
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
     if exists(select from criteria_private.connections where target=other_id and status='invited') then raise exception 'Activation déjà en attente'; end if;
     insert into criteria_private.connections(sender,target,agency_id,address,status,details)
      values(actor,other_id,gid,address_in,case when active then 'pending' else 'invited' end,
      args-'ticket'-'personne_id'-'email') returning * into c;
     if not active then applicant:=other_id; end if;
   end if;
   if c.status='invited' then ticket:=gen_random_uuid(); end if;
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
       'person',(select coalesce(nullif(pp.name,''),pp.email) from public.personnes pp join public.agents a on a.personne_id=pp.id where a.id=applicant),
       'agency',g.name));
   elsif exists(select from criteria_private.memberships where agent_id=applicant and agency_id=gid and valid) then
     update public.agents set agency_id=gid where id=applicant;
   end if;
 end if;
 return jsonb_build_object('mails',mails);
end $$;
revoke all on function public.network_action(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.network_action(uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
