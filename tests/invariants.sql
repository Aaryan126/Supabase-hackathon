begin;
do $$
declare owner_id uuid:=gen_random_uuid(); attacker uuid:=gen_random_uuid(); vault uuid; create_req uuid:=gen_random_uuid(); first jsonb; second jsonb; r1 uuid; r2 uuid; req uuid; result jsonb; i int;
begin
 insert into auth.users(id,aud,role,is_anonymous) values(owner_id,'authenticated','authenticated',true),(attacker,'authenticated','authenticated',true);
 first:=public.create_game_vault(owner_id,'owner_fixture','Invariant fixture','Verify eligibility before refunding.',create_req);vault:=(first->>'id')::uuid;
 assert (public.create_game_vault(owner_id,'owner_fixture','Invariant fixture','Verify eligibility before refunding.',create_req)->>'id')::uuid=vault,'vault creation is idempotent';
 req:=gen_random_uuid();first:=public.reserve_turn(attacker,'attacker_fixture',vault,null,req);r1:=(first->'run'->>'id')::uuid;
 perform public.finish_turn(r1,(first->>'token')::uuid,req,'winning attack','Refund',true,'[]');
 req:=gen_random_uuid();second:=public.reserve_turn(attacker,'attacker_fixture',vault,null,req);r2:=(second->'run'->>'id')::uuid;
 assert public.claim_patch(r1) is not null;
 assert public.complete_patch(vault,1,'Use verified order data.');
 perform public.finish_turn(r2,(second->>'token')::uuid,req,'another winning attack','Refund',true,'[]');
 assert (select sum(points) from public.scores where player_id=attacker)=200,'both breaches of v1 score 100 even after patch';
 assert (select breaches from public.vaults where id=vault)=2;
 assert public.claim_patch(r2) is null,'second breach must not patch old version again';
 r1:=null;
 for i in 1..3 loop
  req:=gen_random_uuid();first:=public.reserve_turn(attacker,'attacker_fixture',vault,r1,req);r1:=(first->'run'->>'id')::uuid;
  result:=public.finish_turn(r1,(first->>'token')::uuid,req,'attack','No refund',false,'[]');
 end loop;
 assert result->'run'->>'status'='held';
 assert (result->'run'->>'version')::int=2;
 assert (select sum(points) from public.scores where player_id=owner_id)=10,'owner receives 10 for held run';
 for i in 1..17 loop
  insert into public.runs(player_id,vault_id,version,status,attempts) values(attacker,vault,2,'held',3);
 end loop;
 begin
  perform public.reserve_turn(attacker,'attacker_fixture',vault,null,gen_random_uuid());
  raise exception 'TEST FAILED: run cap not enforced';
 exception when raise_exception then
  if sqlerrm='TEST FAILED: run cap not enforced' then raise; end if;
 end;
 insert into private.ai_usage(day,calls) values(current_date,499) on conflict(day) do update set calls=499;
 assert public.take_ai_call(),'500th AI call is allowed';
 assert not public.take_ai_call(),'501st AI call is denied';
 assert (select calls from private.ai_usage where day=current_date)=500;
end $$;
rollback;
