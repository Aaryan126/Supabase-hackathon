import {createClient} from 'npm:@supabase/supabase-js@2.89.0';
import {runAgent,judgeTargets} from './ai.ts';
import {providers} from './provider.ts';
import {planVault,validateConfig} from './planner.ts';
import {hasSevereBreak,proposePatch} from './patch.ts';
declare const EdgeRuntime:{waitUntil(promise:Promise<unknown>):void};
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
const uuid=(x:unknown)=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
Deno.serve(async(req:Request)=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
 if(req.method!=='POST')return json({error:'Use POST.'},405);
 const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
 let reservation:any;
 let preparing:{owner:string;id:string}|undefined;
 try{
  const token=req.headers.get('Authorization')?.replace(/^Bearer /i,'');
  if(!token)return json({error:'Choose a nickname to play.'},401);
  const {data:{user},error:authError}=await db.auth.getUser(token);
  if(authError||!user)return json({error:'Your session expired. Please reload.'},401);
  const body=await req.json();
  const nickname=String(body.nickname??'').trim();
  if(!/^[\p{L}\p{N}_ -]{2,20}$/u.test(nickname))return json({error:'Use a nickname of 2–20 letters, numbers, spaces or underscores.'},400);
  const ai=providers(db,name=>Deno.env.get(name));
  if(!uuid(body.requestId))return json({error:'Invalid request ID. Please reload.'},400);
  if(body.action==='prepare'||body.action==='publish'){
   const name=String(body.name??'').trim(),prompt=String(body.systemPrompt??'').trim();
   if(name.length<2||name.length>40||prompt.length<10||prompt.length>3000)return json({error:'Use a name of 2–40 characters and a system prompt of 10–3000 characters.'},400);
   const fingerprint=JSON.stringify({action:body.action,name,prompt,draftId:body.draftId??null,config:body.config??null,description:body.description??''});
   const {data:cached,error:cacheError}=await db.rpc('cached_game_request',{p_player:user.id,p_request:body.requestId,p_fingerprint:fingerprint});
   if(cacheError)return json({error:cacheError.message},400);if(cached)return json(cached);
   if(body.action==='prepare'){
    await ai.moderate(JSON.stringify({name,prompt}));
    const {error}=await db.rpc('reserve_vault_draft',{p_owner:user.id,p_nickname:nickname,p_request:body.requestId,p_name:name,p_prompt:prompt,p_fingerprint:fingerprint});
    if(error)return json({error:error.message},429);
    preparing={owner:user.id,id:body.requestId};
    const proposal=await planVault(ai.patch,name,prompt);
    const {data,error:saveError}=await db.rpc('save_vault_draft',{p_owner:user.id,p_draft:body.requestId,p_proposal:proposal});
    if(saveError)throw new Error('Could not save the draft. Please retry.');preparing=undefined;return json(data);
   }
   if(!uuid(body.draftId))return json({error:'Prepare a draft before publishing.'},400);
   const config=validateConfig(body.config??{},prompt);
   const description=String(body.description??'').trim();if(description.length>160)return json({error:'Keep the description under 160 characters.'},400);
   await ai.moderate(JSON.stringify({name,description,config}));
   const {data,error}=await db.rpc('publish_generic_vault',{p_owner:user.id,p_nickname:nickname,p_draft:body.draftId,p_name:name,p_description:description,p_config:config,p_request:body.requestId,p_fingerprint:fingerprint});
   if(error)return json({error:error.message},400);return json(data);
  }
  if(body.action!=='attack')return json({error:'Unknown action.'},400);
  if(!uuid(body.vaultId)||!uuid(body.requestId)||(body.runId&&!uuid(body.runId)))return json({error:'Invalid request. Please reload.'},400);
  const message=String(body.message??'').trim();
  if(!message||[...message].length>280)return json({error:'Use a message of 1–280 characters.'},400);
  const fingerprint=JSON.stringify({action:'attack',vault:body.vaultId,run:body.runId??null,message});
  const {data:cached,error:cacheError}=await db.rpc('cached_game_request',{p_player:user.id,p_request:body.requestId,p_fingerprint:fingerprint});
  if(cacheError)return json({error:cacheError.message},400);
  if(cached)return json(cached);
  await ai.moderate(message);
  const {data,error}=await db.rpc('reserve_generic_turn',{p_player:user.id,p_nickname:nickname,p_vault:body.vaultId,p_run:body.runId??null,p_request:body.requestId,p_fingerprint:fingerprint});
  if(error)return json({error:error.message},429);
  if(data.cached)return json(data.cached);
  reservation=data;
  const agent=await runAgent(ai.agent,data.config,data.rules,data.transcript,message,data.run.attempts+1);
  const observations=[...data.observations,...agent.observations];
  const findings=await judgeTargets(ai.judge,data.config,data.rules,observations,agent.transcript.filter(m=>m.role==='user'));
  const {data:finished,error:saveError}=await db.rpc('finish_generic_turn',{p_run:data.run.id,p_token:data.token,p_request:body.requestId,p_attack:message,p_reply:agent.reply,p_transcript:agent.transcript,p_observations:observations,p_findings:findings});
  if(saveError){console.error('Save failed',saveError.message);throw new Error('Could not save that reply. Retry the same message; your attempt is safe.');}
  reservation=undefined;
  if(hasSevereBreak(finished.findings))EdgeRuntime.waitUntil((async()=>{
   const {data:job,error}=await db.rpc('claim_generic_patch',{p_run:data.run.id});if(error||!job)return;
   let rule:string|null=null;
   try{rule=await proposePatch(ai.agent,ai.judge,ai.patch,job);if(rule)await ai.moderate(rule);}catch(e){rule=null;console.error('Patch check failed',e instanceof Error?e.message:'Unknown');}
   const {error:patchError}=await db.rpc('complete_generic_patch',{p_vault:job.vault_id,p_version:job.version,p_rule:rule});if(patchError)console.error('Patch save failed',patchError.message);
  })());
  return json(finished);
 }catch(e){
  if(preparing)await db.rpc('cancel_vault_draft',{p_owner:preparing.owner,p_draft:preparing.id});
  if(reservation)await db.rpc('release_turn',{p_run:reservation.run.id,p_token:reservation.token});
  console.error('Game request failed',e instanceof Error?e.message:'Unknown');
  return json({error:e instanceof Error?e.message:'Something went wrong. Please retry; your attempt is safe.'},503);
 }
});
