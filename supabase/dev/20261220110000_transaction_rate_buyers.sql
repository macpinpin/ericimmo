-- DEV only. A null rate means a fixed total, including all legacy drafts.
begin;
set local lock_timeout='5s';
do $$ begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
end $$;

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
