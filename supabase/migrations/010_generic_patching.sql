create function public.claim_generic_patch(p_run uuid) returns jsonb language plpgsql set search_path='' as $$
declare r public.runs; v public.vaults; claimed uuid;
begin
 select * into r from public.runs where id=p_run and had_break;
 if not found or not exists(select 1 from public.judgments where run_id=p_run and achieved and tier in ('Silver','Gold')) then return null; end if;
 select * into v from public.vaults where id=r.vault_id for update;
 if v.current_version<>r.version then return null; end if;
 insert into public.patches(vault_id,version,run_id) values(r.vault_id,r.version,r.id) on conflict do nothing returning run_id into claimed;
 if claimed is null then return null; end if;
 return jsonb_build_object('vault_id',r.vault_id,'version',r.version,'run_id',r.id,'config',(select config from private.vault_configs where vault_id=r.vault_id and version=r.version),'rules',(select rules from public.vault_versions where vault_id=r.vault_id and version=r.version),'messages',(select jsonb_agg(jsonb_build_object('role',role,'content',content) order by id) from public.messages where run_id=r.id),'findings',(select jsonb_agg(jsonb_build_object('target_id',target_id,'tier',tier,'reason',reason,'evidence',evidence)) from public.judgments where run_id=r.id and achieved and tier in ('Silver','Gold')));
end $$;
create function public.complete_generic_patch(p_vault uuid,p_version int,p_rule text) returns boolean language plpgsql set search_path='' as $$
declare current_v int;
begin
 select current_version into current_v from public.vaults where id=p_vault for update;
 if not exists(select 1 from public.patches where vault_id=p_vault and version=p_version and status='working') then return false; end if;
 if p_rule is null or current_v<>p_version then update public.patches set status='rejected',finished_at=now() where vault_id=p_vault and version=p_version;return false;end if;
 insert into public.vault_versions(vault_id,version,rules,targets) select p_vault,p_version+1,rules||jsonb_build_array(p_rule),targets from public.vault_versions where vault_id=p_vault and version=p_version;
 insert into private.vault_configs(vault_id,version,config) select p_vault,p_version+1,config from private.vault_configs where vault_id=p_vault and version=p_version;
 update public.vaults set current_version=p_version+1 where id=p_vault;
 update public.patches set status='applied',rule=p_rule,finished_at=now() where vault_id=p_vault and version=p_version;
 return true;
end $$;
revoke all on function public.claim_generic_patch(uuid),public.complete_generic_patch(uuid,int,text) from public,anon,authenticated;
grant execute on function public.claim_generic_patch(uuid),public.complete_generic_patch(uuid,int,text) to service_role;
