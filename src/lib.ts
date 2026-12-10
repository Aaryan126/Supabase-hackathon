import {createClient} from '@supabase/supabase-js';
export const SUPABASE_URL=import.meta.env.VITE_SUPABASE_URL||'https://klsjsnmxjjzgzdwkrdpp.supabase.co';
export const supabase=createClient(SUPABASE_URL,import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY||'sb_publishable_BjspN7zzstX_NYlNX5KeHg_I7bpAp56');
export type Vault={id:string;name:string;current_version:number;breaches:number;survived:number;is_house:boolean;owner_id:string|null};
export type Run={id:string;version:number;attempts:number;status:'active'|'held'|'breached'};
export type Message={role:string;content:string};
export async function attack(body:Record<string,unknown>){
 const {data:{session}}=await supabase.auth.getSession();
 let response:Response;
 try {response=await fetch(`${SUPABASE_URL}/functions/v1/game`,{method:'POST',headers:{'Content-Type':'application/json',apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY||'sb_publishable_BjspN7zzstX_NYlNX5KeHg_I7bpAp56',Authorization:`Bearer ${session?.access_token}`},body:JSON.stringify(body)});} catch {throw new Error('Could not reach the guard. Check your connection and try again; your attempt is safe.');}
 const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not reach the vault. Try again.');return result;
}
