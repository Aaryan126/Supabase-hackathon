create view public.leaderboard with (security_invoker=true) as
 select p.id,p.nickname,coalesce(sum(s.points),0)::bigint as points,count(*) filter(where s.reason='breach')::int as breaches
 from public.players p join public.scores s on s.player_id=p.id group by p.id,p.nickname;
grant select on public.leaderboard to anon,authenticated,service_role;
create policy game_read on realtime.messages for select to anon,authenticated using (
 (select realtime.topic())='ps:lobby' or (select realtime.topic()) ~ '^ps:vault:[0-9a-f-]{36}$'
);
create policy game_presence on realtime.messages for insert to authenticated with check (
 extension='presence' and (select realtime.topic()) ~ '^ps:vault:[0-9a-f-]{36}$'
);
create function public.broadcast_game_event() returns trigger language plpgsql set search_path='' as $$
declare vault uuid; event text; payload jsonb;
begin
 if tg_table_name='messages' then
  if new.role<>'user' then return new; end if;
  select vault_id into vault from public.runs where id=new.run_id;
  event:='attack';payload:=jsonb_build_object('id',new.id,'content',new.content,'run_id',new.run_id);
 elsif tg_table_name='runs' then
  if new.status=old.status or new.status='active' then return new; end if;
  vault:=new.vault_id;event:=new.status;payload:=jsonb_build_object('run_id',new.id,'version',new.version);
 elsif tg_table_name='patches' then
  vault:=new.vault_id;event:='rule';payload:=jsonb_build_object('version',new.version,'status',new.status,'rule',new.rule);
 elsif tg_table_name='scores' then
  select vault_id into vault from public.runs where id=new.run_id;
  event:='leaderboard';payload:=jsonb_build_object('points',new.points);
 else
  vault:=new.id;event:='vault';payload:=jsonb_build_object('id',new.id);
 end if;
 perform realtime.send(payload,event,'ps:vault:'||vault::text,true);
 perform realtime.send(payload,event,'ps:lobby',true);
 return new;
end $$;
revoke all on function public.broadcast_game_event() from public,anon,authenticated;
grant execute on function public.broadcast_game_event() to service_role;
create trigger broadcast_attacks after insert on public.messages for each row execute function public.broadcast_game_event();
create trigger broadcast_results after update on public.runs for each row execute function public.broadcast_game_event();
create trigger broadcast_rules after update on public.patches for each row execute function public.broadcast_game_event();
create trigger broadcast_scores after insert on public.scores for each row execute function public.broadcast_game_event();
create trigger broadcast_vaults after insert on public.vaults for each row execute function public.broadcast_game_event();
