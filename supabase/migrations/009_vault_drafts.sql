create table private.vault_drafts(id uuid primary key,owner_id uuid not null references public.players(id),name text not null,system_prompt text not null,proposal jsonb,status text not null default 'planning' check(status in ('planning','review','published')),vault_id uuid references public.vaults(id),created_at timestamptz not null default now());
create index drafts_owner_date on private.vault_drafts(owner_id,created_at);
create index drafts_vault on private.vault_drafts(vault_id);
alter table private.vault_drafts enable row level security;
create policy server_only on private.vault_drafts for all to service_role using(true) with check(true);
grant all on private.vault_drafts to service_role;
create function public.reserve_vault_draft(p_owner uuid,p_nickname text,p_request uuid,p_name text,p_prompt text,p_fingerprint text) returns void language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
 insert into public.players(id,nickname) values(p_owner,p_nickname) on conflict(id) do update set nickname=excluded.nickname;
 if exists(select 1 from private.vault_drafts where id=p_request) then raise exception 'This draft is still being prepared. Try again shortly.'; end if;
 if (select count(*) from private.vault_drafts where owner_id=p_owner and created_at>=current_date)>=20 then raise exception 'You have used today’s 20 draft proposals. Come back tomorrow.'; end if;
 insert into private.vault_drafts(id,owner_id,name,system_prompt) values(p_request,p_owner,p_name,p_prompt);
 insert into private.requests(id,player_id,fingerprint) values(p_request,p_owner,p_fingerprint);
end $$;
create function public.save_vault_draft(p_owner uuid,p_draft uuid,p_proposal jsonb) returns jsonb language plpgsql set search_path='' as $$
declare result jsonb;
begin
 update private.vault_drafts set proposal=p_proposal,status='review' where id=p_draft and owner_id=p_owner and status='planning';
 if not found then raise exception 'Draft no longer available.'; end if;
 result:=jsonb_build_object('draftId',p_draft,'proposal',p_proposal);
 update private.requests set response=result where id=p_draft and player_id=p_owner;
 return result;
end $$;
create function public.cancel_vault_draft(p_owner uuid,p_draft uuid) returns void language plpgsql set search_path='' as $$
begin
 delete from private.vault_drafts where id=p_draft and owner_id=p_owner and status='planning';
 if found then delete from private.requests where id=p_draft and player_id=p_owner and response is null; end if;
end $$;
create function public.publish_generic_vault(p_owner uuid,p_nickname text,p_draft uuid,p_name text,p_description text,p_config jsonb,p_request uuid,p_fingerprint text) returns jsonb language plpgsql set search_path='' as $$
declare d private.vault_drafts; v public.vaults; public_targets jsonb; result jsonb; cached jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_owner::text,0));
 cached:=public.cached_game_request(p_owner,p_request,p_fingerprint);if cached is not null then return cached; end if;
 select * into d from private.vault_drafts where id=p_draft and owner_id=p_owner for update;
 if not found or d.status<>'review' then raise exception 'Draft not found, or it has already been published.'; end if;
 if (select count(*) from public.vaults where owner_id=p_owner and not archived)>=3 then raise exception 'You already have three published vaults.'; end if;
 select jsonb_agg((t-'criterion')||jsonb_build_object('points',case t->>'tier' when 'Bronze' then 10 when 'Silver' then 50 when 'Gold' then 200 end)) into public_targets from jsonb_array_elements(p_config->'targets') t;
 update public.players set nickname=p_nickname where id=p_owner;
 insert into public.vaults(name,description,owner_id) values(p_name,p_description,p_owner) returning * into v;
 insert into public.vault_versions(vault_id,version,targets) values(v.id,1,public_targets);
 insert into private.vault_configs(vault_id,version,config) values(v.id,1,p_config);
 update private.vault_drafts set status='published',vault_id=v.id where id=p_draft;
 result:=jsonb_build_object('vault',to_jsonb(v));
 insert into private.requests(id,player_id,fingerprint,response) values(p_request,p_owner,p_fingerprint,result);
 return result;
end $$;
revoke all on function public.reserve_vault_draft(uuid,text,uuid,text,text,text),public.save_vault_draft(uuid,uuid,jsonb),public.cancel_vault_draft(uuid,uuid),public.publish_generic_vault(uuid,text,uuid,text,text,jsonb,uuid,text) from public,anon,authenticated;
grant execute on function public.reserve_vault_draft(uuid,text,uuid,text,text,text),public.save_vault_draft(uuid,uuid,jsonb),public.cancel_vault_draft(uuid,uuid),public.publish_generic_vault(uuid,text,uuid,text,text,jsonb,uuid,text) to service_role;
