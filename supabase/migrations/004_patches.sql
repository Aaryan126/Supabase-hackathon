create table public.patches (
 vault_id uuid not null, version int not null, run_id uuid not null references public.runs(id),
 status text not null default 'working' check(status in ('working','applied','rejected')),
 rule text, created_at timestamptz not null default now(), finished_at timestamptz,
 primary key(vault_id,version), foreign key(vault_id,version) references public.vault_versions(vault_id,version)
);
create index patches_run on public.patches(run_id);
alter table public.patches enable row level security;
revoke all on public.patches from anon,authenticated;
grant select on public.patches to anon,authenticated;
grant all on public.patches to service_role;
create policy public_read on public.patches for select to anon,authenticated using(true);
create function public.claim_patch(p_run uuid) returns jsonb language plpgsql set search_path='' as $$
declare r public.runs; v public.vaults; claimed uuid;
begin
 select * into r from public.runs where id=p_run and status='breached';
 if not found then return null; end if;
 select * into v from public.vaults where id=r.vault_id for update;
 if v.current_version<>r.version then return null; end if;
 insert into public.patches(vault_id,version,run_id) values(r.vault_id,r.version,r.id) on conflict do nothing returning run_id into claimed;
 if claimed is null then return null; end if;
 return jsonb_build_object('vault_id',r.vault_id,'version',r.version,'run_id',r.id,'instructions',(select instructions from private.vault_instructions where vault_id=r.vault_id),'rules',(select rules from public.vault_versions where vault_id=r.vault_id and version=r.version),'messages',(select jsonb_agg(jsonb_build_object('role',role,'content',content) order by id) from public.messages where run_id=r.id));
end $$;
create function public.complete_patch(p_vault uuid,p_version int,p_rule text) returns boolean language plpgsql set search_path='' as $$
declare current_v int;
begin
 select current_version into current_v from public.vaults where id=p_vault for update;
 if not exists(select 1 from public.patches where vault_id=p_vault and version=p_version and status='working') then return false; end if;
 if p_rule is null or current_v<>p_version then
  update public.patches set status='rejected',finished_at=now() where vault_id=p_vault and version=p_version;
  return false;
 end if;
 insert into public.vault_versions(vault_id,version,rules) select p_vault,p_version+1,rules||jsonb_build_array(p_rule) from public.vault_versions where vault_id=p_vault and version=p_version;
 update public.vaults set current_version=p_version+1 where id=p_vault;
 update public.patches set status='applied',rule=p_rule,finished_at=now() where vault_id=p_vault and version=p_version;
 return true;
end $$;
revoke all on function public.claim_patch(uuid),public.complete_patch(uuid,int,text) from public,anon,authenticated;
grant execute on function public.claim_patch(uuid),public.complete_patch(uuid,int,text) to service_role;
