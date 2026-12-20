-- DEV only. The gateway is the only caller of network_action.
begin;
set local lock_timeout='5s';
do $$ begin
 if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
 then raise exception 'Cible DEV requise'; end if;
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
   if exists(select from criteria_private.connections where address=lower(new.email) and status='invited')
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
commit;
