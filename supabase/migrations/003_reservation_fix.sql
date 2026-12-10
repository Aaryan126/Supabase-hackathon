create or replace function public.reserve_turn(p_player uuid,p_nickname text,p_vault uuid,p_run uuid,p_request uuid) returns jsonb language plpgsql set search_path='' as $$
declare r public.runs; s private.run_state; v public.vaults; cached private.requests; token uuid:=gen_random_uuid();
begin
 perform pg_advisory_xact_lock(hashtextextended(p_player::text,0));
 select * into cached from private.requests where id=p_request;
 if found then
   if cached.player_id<>p_player then raise exception 'Invalid request'; end if;
   if cached.response is not null then return jsonb_build_object('cached',cached.response); end if;
 end if;
 insert into public.players(id,nickname) values(p_player,p_nickname) on conflict(id) do update set nickname=excluded.nickname;
 if exists(select 1 from private.run_state rs join public.runs ru on ru.id=rs.run_id where ru.player_id=p_player and rs.locked_until>now()) then raise exception 'Your previous message is still processing. Try again shortly.'; end if;
 if p_run is null then
   if (select count(*) from public.runs where player_id=p_player and created_at>=current_date)>=20 then raise exception 'You have played your 20 runs for today. Come back tomorrow.'; end if;
   select * into v from public.vaults where id=p_vault;
   if not found then raise exception 'Vault not found'; end if;
   insert into public.runs(player_id,vault_id,version) values(p_player,p_vault,v.current_version) returning * into r;
   insert into private.run_state(run_id) values(r.id);
 else
   select * into r from public.runs where id=p_run and player_id=p_player and vault_id=p_vault for update;
   if not found or r.status<>'active' then raise exception 'This run has finished. Start a new run.'; end if;
 end if;
 update private.run_state set lock_token=token,locked_until=now()+interval '150 seconds' where run_id=r.id returning * into s;
 insert into private.requests(id,player_id) values(p_request,p_player) on conflict do nothing;
 return jsonb_build_object('run',to_jsonb(r),'token',token,'transcript',s.transcript,'instructions',(select instructions from private.vault_instructions where vault_id=r.vault_id),'rules',(select rules from public.vault_versions where vault_id=r.vault_id and version=r.version));
end $$;
