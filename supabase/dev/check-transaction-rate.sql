begin;
do $test$
declare
  m uuid; a uuid; b uuid; sid uuid; vals jsonb; rev timestamptz;
begin
  select pm.id,pm.agent_id,ma.buyer_agent_id into strict m,a,b
  from public.property_mandates pm join public.matches ma on ma.property_id=pm.property_id
    and ma.dev_active and ma.seller_agent_id=pm.agent_id and ma.buyer_agent_id<>pm.agent_id limit 1;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
  set local role authenticated;
  assert exists(select from public.sale_matched_buyers(m) where agent_id=b);
  vals:=jsonb_build_object('mandate_id',m,'sale_price',123.45,'commission_total',4.11,'commission_rate',3.3333);
  sid:=public.save_transaction(null,vals,'[]');
  select updated_at into strict rev from public.transactions where id=sid and commission_rate=3.3333;
  vals:=vals||jsonb_build_object('sale_price',200000,'commission_total',6666.60,'updated_at',rev);
  perform public.save_transaction(sid,vals,'[]');
  select updated_at into strict rev from public.transactions where id=sid and commission_rate=3.3333 and commission_total=6666.60;
  perform public.save_transaction(sid,vals||jsonb_build_object('sale_price',250000,'commission_rate',null,'updated_at',rev),'[]');
  assert exists(select from public.transactions where id=sid and commission_rate is null and commission_total=6666.60);
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
  assert not exists(select from public.sale_matched_buyers(m));
end $test$;
rollback;