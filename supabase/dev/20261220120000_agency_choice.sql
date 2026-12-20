-- DEV only. An invitation proposes an agency. The agent requests membership after activation.
do $migration$
declare
  original text := pg_get_functiondef('public.network_action(uuid,text,jsonb)'::regprocedure);
  early constant text := 'if not active then applicant:=other_id; end if;';
  previous constant text := $old$'current',me.agency_id,$old$;
  replacement constant text := $new$'current',me.agency_id,
    'suggested',(select k.agency_id from criteria_private.connections k
      where k.target=actor and k.status='accepted' and k.agency_id is not null
      order by k.sent desc limit 1),$new$;
begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
  if strpos(original,early)=0 or strpos(original,previous)=0 then
    raise exception 'Version network_action inattendue';
  end if;
  execute replace(replace(original,early,''),previous,replacement);
end $migration$;
