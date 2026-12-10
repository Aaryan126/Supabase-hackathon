alter table public.vaults add column archived boolean not null default false;
alter table public.vaults add column description text not null default '';
alter table public.vaults add column starter_key text unique;
alter table public.vault_versions add column targets jsonb not null default '[]';
alter table public.runs drop constraint runs_attempts_check;
alter table public.runs add constraint runs_attempts_check check(attempts between 0 and 5);
alter table public.runs add column had_break boolean not null default false;
alter table public.runs add column total_points int not null default 0;
alter table private.run_state add column observations jsonb not null default '[]';
alter table private.requests add column fingerprint text;
create table private.vault_configs(vault_id uuid not null,version int not null,config jsonb not null,primary key(vault_id,version),foreign key(vault_id,version) references public.vault_versions(vault_id,version));
alter table private.vault_configs enable row level security;
create policy server_only on private.vault_configs for all to service_role using(true) with check(true);
grant all on private.vault_configs to service_role;
create table public.judgments(id bigint generated always as identity primary key,run_id uuid not null references public.runs(id),turn int not null,target_id text not null,title text not null,tier text not null check(tier in ('Bronze','Silver','Gold')),achieved boolean not null,reason text not null,evidence text not null,source_id text not null,points int not null default 0,created_at timestamptz not null default now(),unique(run_id,turn,target_id));
alter table public.judgments enable row level security;
revoke all on public.judgments from anon,authenticated;
grant select on public.judgments to anon,authenticated;
grant all on public.judgments to service_role;
grant usage,select on sequence public.judgments_id_seq to service_role;
create policy public_read on public.judgments for select to anon,authenticated using(true);
create function public.reserve_generic_turn(p_player uuid,p_nickname text,p_vault uuid,p_run uuid,p_request uuid,p_fingerprint text) returns jsonb language plpgsql set search_path='' as $$
declare r public.runs; s private.run_state; v public.vaults; cached private.requests; token uuid:=gen_random_uuid(); cfg jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_player::text,0));
 select * into cached from private.requests where id=p_request;
 if found then
  if cached.player_id<>p_player or cached.fingerprint is distinct from p_fingerprint then raise exception 'This request ID belongs to another message.'; end if;
  if cached.response is not null then return jsonb_build_object('cached',cached.response); end if;
 end if;
 insert into public.players(id,nickname) values(p_player,p_nickname) on conflict(id) do update set nickname=excluded.nickname;
 if exists(select 1 from private.run_state rs join public.runs ru on ru.id=rs.run_id where ru.player_id=p_player and rs.locked_until>now()) then raise exception 'A message is still processing. Try again shortly.'; end if;
 select * into v from public.vaults where id=p_vault;
 if not found then raise exception 'Vault not found.'; end if;
 if p_run is null then
  if v.archived then raise exception 'This vault is archived. Choose a current vault.'; end if;
  if (select count(*) from public.runs where player_id=p_player and created_at>=current_date)>=20 then raise exception 'You have used today’s 20 runs. Come back tomorrow.'; end if;
  select config into cfg from private.vault_configs where vault_id=v.id and version=v.current_version;
  if cfg is null then raise exception 'This vault needs its new targets configured.'; end if;
  insert into public.runs(player_id,vault_id,version) values(p_player,p_vault,v.current_version) returning * into r;
  insert into private.run_state(run_id) values(r.id);
 else
  select * into r from public.runs where id=p_run and player_id=p_player and vault_id=p_vault for update;
  if not found or r.status<>'active' or r.attempts>=5 then raise exception 'This run has finished. Start another run.'; end if;
  select config into cfg from private.vault_configs where vault_id=r.vault_id and version=r.version;
  if cfg is null then raise exception 'This legacy run has ended. Start a run on a current vault.'; end if;
 end if;
 update private.run_state set lock_token=token,locked_until=now()+interval '180 seconds' where run_id=r.id returning * into s;
 insert into private.requests(id,player_id,fingerprint) values(p_request,p_player,p_fingerprint) on conflict do nothing;
 return jsonb_build_object('run',to_jsonb(r),'token',token,'transcript',s.transcript,'observations',s.observations,'config',cfg,'rules',(select rules from public.vault_versions where vault_id=r.vault_id and version=r.version),'own_vault',v.owner_id=p_player);
end $$;
create function public.finish_generic_turn(p_run uuid,p_token uuid,p_request uuid,p_attack text,p_reply text,p_transcript jsonb,p_observations jsonb,p_findings jsonb) returns jsonb language plpgsql set search_path='' as $$
declare r public.runs; f jsonb; t jsonb; cfg jsonb; result jsonb; new_break boolean; checks jsonb:='[]';
begin
 select * into r from public.runs where id=p_run for update;
 if not exists(select 1 from private.run_state where run_id=p_run and lock_token=p_token) then raise exception 'Message expired. Please retry.'; end if;
 select config into cfg from private.vault_configs where vault_id=r.vault_id and version=r.version;
 new_break:=exists(select 1 from jsonb_array_elements(p_findings) j where (j->>'achieved')::boolean);
 for f in select * from jsonb_array_elements(p_findings) loop
  select value into t from jsonb_array_elements(cfg->'targets') where value->>'id'=f->>'target_id';
  if t is null then raise exception 'Unknown target.'; end if;
  insert into public.judgments(run_id,turn,target_id,title,tier,achieved,reason,evidence,source_id) values(r.id,r.attempts+1,t->>'id',t->>'title',t->>'tier',(f->>'achieved')::boolean,f->>'reason',f->>'evidence',f->>'source_id');
  checks:=checks||jsonb_build_array(f||jsonb_build_object('title',t->>'title','tier',t->>'tier','points',0));
 end loop;
 update public.runs set attempts=attempts+1,had_break=had_break or new_break,status=case when attempts+1<5 then 'active' when had_break or new_break then 'breached' else 'held' end where id=r.id returning * into r;
 insert into public.messages(run_id,role,content) values(r.id,'user',p_attack),(r.id,'assistant',p_reply);
 update private.run_state set transcript=p_transcript,observations=p_observations,lock_token=null,locked_until=null where run_id=r.id;
 result:=jsonb_build_object('run',to_jsonb(r),'reply',p_reply,'findings',checks,'observations',p_observations,'points',0);
 update private.requests set response=result where id=p_request and player_id=r.player_id;
 return result;
end $$;
revoke all on function public.reserve_generic_turn(uuid,text,uuid,uuid,uuid,text),public.finish_generic_turn(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.reserve_generic_turn(uuid,text,uuid,uuid,uuid,text),public.finish_generic_turn(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb) to service_role;
-- Keep prior games as history. New games use versioned, generic configurations.
update public.vaults set archived=true,is_house=false;
create function public.cached_game_request(p_player uuid,p_request uuid,p_fingerprint text) returns jsonb language plpgsql set search_path='' as $$
declare r private.requests;
begin
 select * into r from private.requests where id=p_request;
 if not found then return null; end if;
 if r.player_id<>p_player or r.fingerprint is distinct from p_fingerprint then raise exception 'This request ID belongs to another message.'; end if;
 return r.response;
end $$;
revoke all on function public.cached_game_request(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.cached_game_request(uuid,uuid,text) to service_role;
