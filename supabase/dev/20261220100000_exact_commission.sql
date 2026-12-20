-- DEV only. The optional first amount is authoritative for a two-agent split.
begin;
set local lock_timeout='5s';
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
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
  source := pg_get_functiondef('criteria_private.save_transaction(uuid,jsonb,jsonb)'::regprocedure);
  if strpos(source,previous)=0 or strpos(source,'first_share_amount')>0 then raise exception 'Version save_transaction inattendue'; end if;
  execute replace(source,previous,replacement);
end $migration$;
commit;
