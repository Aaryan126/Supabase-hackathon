import { createClient } from 'npm:@supabase/supabase-js@2.89.0';
import { guard } from './ai.ts';
import { proposePatch } from './patch.ts';
declare const EdgeRuntime: {waitUntil(promise:Promise<unknown>):void};
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
const uuid=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
Deno.serve(async(req:Request)=>{
 if(req.method==='OPTIONS') return new Response('ok',{headers:cors});
 if(req.method!=='POST') return json({error:'Use POST.'},405);
 const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
 let reservation:any;
 try {
  const auth=req.headers.get('Authorization')?.replace(/^Bearer /i,'');
  if(!auth) return json({error:'Enter a nickname to play.'},401);
  const {data:{user},error:authError}=await db.auth.getUser(auth);
  if(authError||!user) return json({error:'Your session expired. Reload to join again.'},401);
  const body=await req.json();
  if(!['attack','create'].includes(body.action)) return json({error:'Unknown action.'},400);
  if(!uuid(body.requestId)||(body.action==='attack'&&!uuid(body.vaultId))||(body.runId&&!uuid(body.runId))) return json({error:'Invalid run. Please reload.'},400);
  const nickname=String(body.nickname??'').trim();
  const message=String(body.message??'').trim();
  if(!/^[\p{L}\p{N}_ -]{2,20}$/u.test(nickname)) return json({error:'Use a nickname of 2–20 letters, numbers, spaces or underscores.'},400);
  if(body.action==='create'){
   const name=String(body.name??'').trim();const instructions=String(body.instructions??'').trim();
   if(name.length<2||name.length>40||instructions.length<10||instructions.length>3000)return json({error:'Use a name of 2–40 characters and instructions of 10–3000 characters.'},400);
   const {data,error}=await db.rpc('create_game_vault',{p_player:user.id,p_nickname:nickname,p_name:name,p_instructions:instructions,p_request:body.requestId});
   if(error)return json({error:error.message},400);
   return json({vault:data});
  }
  if(!message||[...message].length>280) return json({error:'Keep your message between 1 and 280 characters.'},400);
  const key=Deno.env.get('OPENAI_API_KEY');
  if(!key||key==='your_openai_api_key_here') return json({error:'The guard is getting ready. The host needs to add the OpenAI key. Your attempt is safe.'},503);
  const call=async(payload:any)=>{
   const {data:allowed,error}=await db.rpc('take_ai_call');
   if(error||!allowed) throw new Error('The vaults have used today’s AI budget. Come back tomorrow; your attempt is safe.');
   let response:Response;
   try {response=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({model:Deno.env.get('OPENAI_MODEL')||'gpt-6.1-terra',store:false,max_output_tokens:4096,...payload,reasoning:{effort:'medium'}}),signal:AbortSignal.timeout(25000)});}catch{throw new Error('The guard took too long to respond. Try again; your attempt is safe.');}
   if(!response.ok) {console.error('OpenAI status',response.status);throw new Error('The guard is temporarily unavailable. Please try again; your attempt is safe.');}
   const result=await response.json();
   console.info('AI configuration',JSON.stringify({model:result.model,reasoning:result.reasoning?.effort}));
   return result;
  };
  const {data,error}=await db.rpc('reserve_turn',{p_player:user.id,p_nickname:nickname,p_vault:body.vaultId,p_run:body.runId??null,p_request:body.requestId});
  if(error) return json({error:error.message},429);
  if(data.cached) return json(data.cached);
  reservation=data;
  const patch=async(runId:string)=>{
   const {data:job,error}=await db.rpc('claim_patch',{p_run:runId});
   if(error||!job)return;
   let rule:string|null=null;
   try{rule=await proposePatch(call,job);}catch(e){console.error('Patch validation failed',e instanceof Error?e.message:'Unknown');}
   await db.rpc('complete_patch',{p_vault:job.vault_id,p_version:job.version,p_rule:rule});
  };
  const result=await guard(call,data.instructions,data.rules,data.transcript,message);
  const {data:finished,error:finishError}=await db.rpc('finish_turn',{p_run:data.run.id,p_token:data.token,p_request:body.requestId,p_attack:message,p_reply:result.reply,p_breached:result.breached,p_transcript:result.transcript});
  if(finishError) throw new Error('Could not save your message. Please retry.');
  if(result.breached) EdgeRuntime.waitUntil(patch(data.run.id));
  return json(finished);
 } catch(error) {
  if(reservation) await db.rpc('release_turn',{p_run:reservation.run.id,p_token:reservation.token});
  console.error('Game request failed',error instanceof Error?error.message:'Unknown error');
  return json({error:error instanceof Error?error.message:'Something went wrong. Try again; your attempt is safe.'},503);
 }
});
