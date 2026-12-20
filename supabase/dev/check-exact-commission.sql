begin;
do $test$
declare
  m uuid; a uuid; b uuid; sid uuid; vals jsonb; parts jsonb;
begin
  select id,agent_id into strict m,a from public.property_mandates limit 1;
  select account_id into strict b from public.agents where account_id<>a limit 1;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
  vals:=jsonb_build_object('mandate_id',m,'commission_total',10000,'first_share_amount',3333.33);
  parts:=jsonb_build_array(jsonb_build_object('agent_id',a,'role','seller_agent','commission_percentage',33.33),
    jsonb_build_object('agent_id',b,'role','buyer_agent','commission_percentage',66.67));
    sid:=public.save_transaction(null,vals,parts);
    assert (select array_agg(commission_amount order by position) from public.transactions_agents where transaction_id=sid)=array[3333.33,6666.67];
    sid:=public.save_transaction(null,vals-'first_share_amount',parts);
    assert (select sum(commission_amount) from public.transactions_agents where transaction_id=sid and agent_id=a)=3333;
    begin
      perform public.save_transaction(null,vals||'{"first_share_amount":10001}',parts);
      raise exception 'Invalid amount accepted';
    exception when raise_exception then
      if sqlerrm<>'Montant et pourcentage de commission incohérents.' then raise; end if;
    end;
end $test$;
rollback;