-- DEV only. ColleagueForm sends a legacy text label (usually empty).
-- Only membership operations accept an agency UUID from the caller.
begin;
set local lock_timeout='5s';
do $migration$
declare
  original text;
  previous constant text := $old$gid:=(args->>'agency')::uuid;$old$;
  replacement constant text := $new$if cmd in ('join','approve','reject') then
   gid:=nullif(args->>'agency','')::uuid;
 end if;$new$;
begin
  if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
    then raise exception 'Cible DEV requise'; end if;
  original := pg_get_functiondef('public.network_action(uuid,text,jsonb)'::regprocedure);
  if strpos(original,previous)=0 then raise exception 'Version network_action inattendue'; end if;
  execute replace(original,previous,replacement);
end $migration$;
commit;
