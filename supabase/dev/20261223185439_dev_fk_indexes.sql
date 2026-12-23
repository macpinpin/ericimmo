begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
do $$ begin
 if current_setting('ericimmo.criteria_target',true) is distinct from 'zumzvmeewcdsihecwuck'
 then raise exception 'Cible DEV requise'; end if;
end $$;
select pg_advisory_xact_lock(73017,1);

-- Full B-tree indexes for referencing rows, including inactive records.
create index matches_property_id_idx on public.matches(property_id);
create index properties_agent_id_idx on public.properties(agent_id);
create index property_documents_property_id_idx on public.property_documents(property_id);
create index property_documents_agent_id_idx on public.property_documents(agent_id);
create index property_mandates_property_id_idx on public.property_mandates(property_id);
create index transactions_agents_transaction_mandate_idx on public.transactions_agents(transaction_id, mandate_id);
create index connections_target_idx on criteria_private.connections(target);
create index connections_agency_id_idx on criteria_private.connections(agency_id);
create index memberships_agency_id_idx on criteria_private.memberships(agency_id);

analyze public.matches, public.properties, public.property_documents, public.property_mandates,
 public.transactions_agents, criteria_private.connections, criteria_private.memberships;
commit;
