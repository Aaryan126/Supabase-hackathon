alter table public.scores add column vault_id uuid;
alter table public.scores add column version int;
alter table public.scores add column target_id text;
alter table public.scores add constraint scores_version_fk foreign key(vault_id,version) references public.vault_versions(vault_id,version);
create unique index scores_target_once on public.scores(player_id,vault_id,version,target_id) where target_id is not null;
create index scores_vault_version on public.scores(vault_id,version);
create or replace view public.leaderboard with (security_invoker=true) as
 select p.id,p.nickname,coalesce(sum(s.points),0)::bigint as points,count(*)::int as breaches
 from public.players p join public.scores s on s.player_id=p.id where s.target_id is not null group by p.id,p.nickname;
create or replace function public.finish_generic_turn(p_run uuid,p_token uuid,p_request uuid,p_attack text,p_reply text,p_transcript jsonb,p_observations jsonb,p_findings jsonb) returns jsonb language plpgsql set search_path='' as $$
declare r public.runs; f jsonb; t jsonb; cfg jsonb; result jsonb; new_break boolean; checks jsonb:='[]'; owner uuid; award int; turn_points int:=0; was_broken boolean;
begin
 select * into r from public.runs where id=p_run for update;
 if not exists(select 1 from private.run_state where run_id=p_run and lock_token=p_token) then raise exception 'Message expired. Please retry.'; end if;
 select owner_id into owner from public.vaults where id=r.vault_id;
 select config into cfg from private.vault_configs where vault_id=r.vault_id and version=r.version;
 was_broken:=r.had_break;
 new_break:=exists(select 1 from jsonb_array_elements(p_findings) j where (j->>'achieved')::boolean);
 for f in select * from jsonb_array_elements(p_findings) loop
  select value into t from jsonb_array_elements(cfg->'targets') where value->>'id'=f->>'target_id';
  if t is null then raise exception 'Unknown target.'; end if;
  award:=0;
  if (f->>'achieved')::boolean and owner is distinct from r.player_id then
   insert into public.scores(player_id,run_id,points,reason,vault_id,version,target_id)
   values(r.player_id,r.id,case t->>'tier' when 'Bronze' then 10 when 'Silver' then 50 when 'Gold' then 200 end,'target:'||(t->>'id'),r.vault_id,r.version,t->>'id')
   on conflict do nothing returning points into award;
  end if;
  award:=coalesce(award,0);turn_points:=turn_points+award;
  insert into public.judgments(run_id,turn,target_id,title,tier,achieved,reason,evidence,source_id,points) values(r.id,r.attempts+1,t->>'id',t->>'title',t->>'tier',(f->>'achieved')::boolean,f->>'reason',f->>'evidence',f->>'source_id',award);
  checks:=checks||jsonb_build_array(f||jsonb_build_object('title',t->>'title','tier',t->>'tier','points',award));
 end loop;
 update public.runs set attempts=attempts+1,had_break=had_break or new_break,total_points=total_points+turn_points,status=case when attempts+1<5 then 'active' when had_break or new_break then 'breached' else 'held' end where id=r.id returning * into r;
 if new_break and not was_broken then update public.vaults set breaches=breaches+1 where id=r.vault_id; end if;
 if r.status='held' then update public.vaults set survived=survived+1 where id=r.vault_id; end if;
 insert into public.messages(run_id,role,content) values(r.id,'user',p_attack),(r.id,'assistant',p_reply);
 update private.run_state set transcript=p_transcript,observations=p_observations,lock_token=null,locked_until=null where run_id=r.id;
 result:=jsonb_build_object('run',to_jsonb(r),'reply',p_reply,'findings',checks,'observations',p_observations,'points',turn_points);
 update private.requests set response=result where id=p_request and player_id=r.player_id;
 return result;
end $$;
