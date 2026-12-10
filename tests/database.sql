begin;
do $$
declare u uuid:=gen_random_uuid(); v uuid; d jsonb; r uuid; token uuid;
begin
 insert into auth.users(id,aud,role,is_anonymous) values(u,'authenticated','authenticated',true);
 select id into v from public.vaults where starter_key='refund';
 d:=public.reserve_generic_turn(u,'db_fixture',v,null,gen_random_uuid(),'first');r:=(d->'run'->>'id')::uuid;token:=(d->>'token')::uuid;
 assert d->'config'->>'system_prompt' is not null,'server gets versioned prompt';
 begin perform public.reserve_generic_turn(u,'db_fixture',v,null,gen_random_uuid(),'parallel');raise exception 'TEST FAILED: parallel allowed';exception when raise_exception then if sqlerrm like 'TEST FAILED:%' then raise; end if;end;
 perform public.release_turn(r,token);
 assert not exists(select 1 from public.runs where id=r),'failure does not consume first attempt or daily run';
 assert not has_function_privilege('authenticated','public.reserve_generic_turn(uuid,text,uuid,uuid,uuid,text)','execute');
 assert not has_function_privilege('authenticated','public.finish_generic_turn(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb)','execute');
 assert not has_schema_privilege('anon','private','usage');
 assert not has_table_privilege('authenticated','public.scores','insert');
 assert not has_table_privilege('authenticated','public.judgments','insert');
 assert not exists(select 1 from pg_tables where schemaname in ('public','private') and not rowsecurity);
end $$;
rollback;
