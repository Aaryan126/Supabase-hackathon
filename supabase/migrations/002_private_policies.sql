create policy server_only on private.vault_instructions for all to service_role using(true) with check(true);
create policy server_only on private.run_state for all to service_role using(true) with check(true);
create policy server_only on private.ai_usage for all to service_role using(true) with check(true);
create policy server_only on private.requests for all to service_role using(true) with check(true);
