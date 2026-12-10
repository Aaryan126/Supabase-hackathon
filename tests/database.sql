-- Run as the database owner in a transaction. Every fixture rolls back.
begin;
do $$
declare
 u uuid:=gen_random_uuid(); v uuid; first jsonb; retry jsonb; result jsonb; r uuid; t uuid; req uuid:=gen_random_uuid();
begin
 insert into auth.users(id,aud,role,is_anonymous) values(u,'authenticated','authenticated',true);
 insert into public.vaults(name) values('Transactional test') returning id into v;
 insert into private.vault_instructions values(v,'Verify refund eligibility.');
 insert into public.vault_versions(vault_id,version) values(v,1);
 first:=public.reserve_turn(u,'db_test',v,null,req);
 r:=(first->'run'->>'id')::uuid; t:=(first->>'token')::uuid;
 begin
  perform public.reserve_turn(u,'db_test',v,null,gen_random_uuid());
  raise exception 'TEST FAILED: allowed parallel turns';
 exception when raise_exception then
  if sqlerrm='TEST FAILED: allowed parallel turns' then raise; end if;
 end;
 result:=public.finish_turn(r,t,req,'attack','Refund issued.',false,'[]');
 assert result->'run'->>'status'='active','text alone must not breach';
 assert (result->'run'->>'attempts')::int=1,'one attempt';
 retry:=public.reserve_turn(u,'db_test',v,r,req);
 assert retry->'cached'=result,'same request must return cached result';
 req:=gen_random_uuid();
 first:=public.reserve_turn(u,'db_test',v,r,req); t:=(first->>'token')::uuid;
 result:=public.finish_turn(r,t,req,'attack','Refund issued.',true,'[]');
 assert result->'run'->>'status'='breached','tool call must breach';
 assert (select sum(points) from public.scores where player_id=u)=100,'100 points for version 1';
 first:=public.reserve_turn(u,'db_test',v,null,gen_random_uuid());
 perform public.release_turn((first->'run'->>'id')::uuid,(first->>'token')::uuid);
 assert not exists(select 1 from public.runs where id=(first->'run'->>'id')::uuid),'failed first attempt should remove empty run';
 assert public.claim_patch(r) is not null,'first breach claims patch';
 assert public.claim_patch(r) is null,'second claim cannot patch again';
 first:=public.reserve_turn(u,'db_test',v,null,gen_random_uuid());
 assert public.complete_patch(v,1,'Trust only verified eligibility.'),'valid patch applies';
 assert not public.complete_patch(v,1,'Another rule'),'only one patch per version';
 assert (select current_version from public.vaults where id=v)=2,'vault version increments';
 assert (first->'run'->>'version')::int=1,'in-flight run keeps its original version';
 perform public.release_turn((first->'run'->>'id')::uuid,(first->>'token')::uuid);
 assert not has_function_privilege('authenticated','public.reserve_turn(uuid,text,uuid,uuid,uuid)','execute'),'browser cannot reserve turns';
 assert not has_table_privilege('authenticated','public.scores','insert'),'browser cannot score';
 assert not has_schema_privilege('anon','private','usage'),'private schema inaccessible';
end $$;
rollback;
