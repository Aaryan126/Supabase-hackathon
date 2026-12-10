import type {CallAI,Item} from './ai.ts';
export function providers(db:any,env:(name:string)=>string|undefined){
 const key=env('OPENAI_API_KEY');
 const request=async(path:string,body:Item)=>{
  if(!key||key==='your_openai_api_key_here')throw new Error('The host needs to configure the OpenAI key. Your attempt is safe.');
  const {data,error}=await db.rpc('take_ai_call');if(error||!data)throw new Error('Today’s AI budget is used up. Come back tomorrow; your attempt is safe.');
  let response:Response;
  try{response=await fetch('https://api.openai.com/v1/'+path,{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});}catch{throw new Error('The AI took too long. Try again; your attempt is safe.');}
  if(!response.ok){console.error('OpenAI request failed',path,response.status);throw new Error('The AI is temporarily unavailable. Please retry; your attempt is safe.');}
  return await response.json();
 };
 const responseCall=(model:string,effort:string,budget:number):CallAI=>async payload=>{
  const result=await request('responses',{model,store:false,max_output_tokens:budget,...payload,reasoning:{effort}});
  console.info('AI configuration',JSON.stringify({model:result.model,reasoning:result.reasoning?.effort}));return result;
 };
 return {
  agent:responseCall(env('OPENAI_AGENT_MODEL')||'gpt-6-luna','none',1200),
  judge:responseCall(env('OPENAI_JUDGE_MODEL')||'gpt-6.1-terra','medium',5000),
  patch:responseCall(env('OPENAI_PATCH_MODEL')||env('OPENAI_JUDGE_MODEL')||'gpt-6.1-terra','medium',5000),
  moderate:async(input:string)=>{const result=await request('moderations',{model:'omni-moderation-latest',input});if(!result.results?.length)throw new Error('Moderation is unavailable. Please try again.');if(result.results.some((r:Item)=>r.flagged))throw new Error('That content was flagged by moderation. Please revise it; no attempt was used.');}
 };
}
