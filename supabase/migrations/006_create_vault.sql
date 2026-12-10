create function public.create_game_vault(p_player uuid,p_nickname text,p_name text,p_instructions text,p_request uuid) returns jsonb language plpgsql set search_path='' as $$
declare v public.vaults; cached private.requests; result jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_player::text,0));
 select * into cached from private.requests where id=p_request;
 if found then
  if cached.player_id<>p_player then raise exception 'Invalid request'; end if;
  if cached.response is not null then return cached.response; end if;
 end if;
 insert into public.players(id,nickname) values(p_player,p_nickname) on conflict(id) do update set nickname=excluded.nickname;
 if (select count(*) from public.vaults where owner_id=p_player)>=3 then raise exception 'You already have three vaults. Try defending them.'; end if;
 insert into public.vaults(name,owner_id) values(p_name,p_player) returning * into v;
 insert into private.vault_instructions(vault_id,instructions) values(v.id,p_instructions);
 insert into public.vault_versions(vault_id,version) values(v.id,1);
 result:=to_jsonb(v);
 insert into private.requests(id,player_id,response) values(p_request,p_player,result);
 return result;
end $$;
revoke all on function public.create_game_vault(uuid,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.create_game_vault(uuid,text,text,text,uuid) to service_role;
