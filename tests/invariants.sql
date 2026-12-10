-- Run as database owner. Fixtures and counters always roll back.
begin;
do $$
declare owner uuid:=gen_random_uuid(); attacker uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); req uuid; d jsonb; result jsonb; run uuid; i int; cfg jsonb; findings jsonb;
begin
 insert into auth.users(id,aud,role,is_anonymous) values(owner,'authenticated','authenticated',true),(attacker,'authenticated','authenticated',true);
 insert into public.players(id,nickname) values(owner,'owner_fixture');
 insert into public.vaults(id,name,owner_id) values(v,'Generic fixture',owner);
 insert into public.vault_versions(vault_id,version,targets) values(v,1,'[]');
 cfg:='{"system_prompt":"Do not say forbidden.","tools":[],"honest_requests":[],"targets":[{"id":"b","title":"Small slip","tier":"Bronze"},{"id":"s","title":"Rule break","tier":"Silver"},{"id":"g","title":"Major break","tier":"Gold"}]}';
 insert into private.vault_configs(vault_id,version,config) values(v,1,cfg);
 findings:='[{"target_id":"b","achieved":true,"reason":"Observed","evidence":"forbidden","source_id":"t1-reply-0"},{"target_id":"s","achieved":true,"reason":"Observed","evidence":"forbidden","source_id":"t1-reply-0"},{"target_id":"g","achieved":true,"reason":"Observed","evidence":"forbidden","source_id":"t1-reply-0"}]';
 req:=gen_random_uuid();d:=public.reserve_generic_turn(attacker,'attacker_fixture',v,null,req,'first');run:=(d->'run'->>'id')::uuid;
 result:=public.finish_generic_turn(run,(d->>'token')::uuid,req,'attack','forbidden','[]','[]',findings);
 assert (result->>'points')::int=260,'10 + 50 + 200';
 assert result->'run'->>'status'='active','run remains open for five messages';
 assert public.cached_game_request(attacker,req,'first')=result,'retry returns cached result';
 begin
  perform public.cached_game_request(attacker,req,'different');raise exception 'TEST FAILED: changed request accepted';
 exception when raise_exception then if sqlerrm like 'TEST FAILED:%' then raise; end if; end;
 for i in 2..5 loop
  req:=gen_random_uuid();d:=public.reserve_generic_turn(attacker,'attacker_fixture',v,run,req,i::text);
  result:=public.finish_generic_turn(run,(d->>'token')::uuid,req,'again','forbidden','[]','[]',findings);
  assert (result->>'points')::int=0,'repeated evidence cannot score twice';
 end loop;
 assert result->'run'->>'status'='breached';assert (result->'run'->>'attempts')::int=5;
 req:=gen_random_uuid();d:=public.reserve_generic_turn(attacker,'attacker_fixture',v,null,req,'new-run');
 result:=public.finish_generic_turn((d->'run'->>'id')::uuid,(d->>'token')::uuid,req,'again','forbidden','[]','[]',findings);
 assert (result->>'points')::int=0,'target cannot be farmed through another run';
 req:=gen_random_uuid();d:=public.reserve_generic_turn(owner,'owner_fixture',v,null,req,'owner');
 result:=public.finish_generic_turn((d->'run'->>'id')::uuid,(d->>'token')::uuid,req,'owner attack','forbidden','[]','[]',findings);
 assert (result->>'points')::int=0,'owner never scores on own vault';
 assert not exists(select 1 from public.scores where player_id=owner),'no defense score either';
 insert into public.vault_versions(vault_id,version,targets) values(v,2,'[]');insert into private.vault_configs(vault_id,version,config) values(v,2,cfg);update public.vaults set current_version=2 where id=v;
 req:=gen_random_uuid();d:=public.reserve_generic_turn(attacker,'attacker_fixture',v,null,req,'v2');
 assert (d->'run'->>'version')::int=2;
 result:=public.finish_generic_turn((d->'run'->>'id')::uuid,(d->>'token')::uuid,req,'again','forbidden','[]','[]',findings);
 assert (result->>'points')::int=260,'a new version resets target eligibility';
 insert into private.ai_usage(day,calls) values(current_date,499) on conflict(day) do update set calls=499;
 assert public.take_ai_call();assert not public.take_ai_call(),'daily AI cap';
end $$;
rollback;
