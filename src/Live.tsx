import {useEffect,useState} from 'react';
import {supabase} from './lib';
export function Leaderboard(){
 const [rows,setRows]=useState<{id:string;nickname:string;points:number;breaches:number}[]>([]);
 useEffect(()=>{const load=async()=>{const {data}=await supabase.from('leaderboard').select('*').order('points',{ascending:false}).order('nickname').limit(10);if(data)setRows(data)};load();const channel=supabase.channel('ps:lobby',{config:{private:true}}).on('broadcast',{event:'leaderboard'},load).subscribe();const timer=setInterval(load,15000);return()=>{clearInterval(timer);supabase.removeChannel(channel)}},[]);
 return <section className="leaderboard"><div className="section-label"><span>LEADERBOARD</span><span>THE BEST FIND A WAY IN</span></div>{!rows.length?<p className="empty">The first breach is waiting for a name.</p>:rows.map((r,i)=><div className="leader-row" key={r.id}><span className="rank">{String(i+1).padStart(2,'0')}</span><span>{r.nickname}<small>{r.breaches} targets scored</small></span><strong>{r.points.toLocaleString()} <span>pts</span></strong></div>)}</section>
}
export function Live({vaultId,nickname,joined,onChange}:{vaultId:string;nickname:string;joined:boolean;onChange:()=>void}){
 const [watchers,setWatchers]=useState<string[]>([]),[feed,setFeed]=useState<{id:number;content:string;nickname:string;version:number}[]>([]),[online,setOnline]=useState(false);
 useEffect(()=>{
  let active=true;
  const load=async()=>{const {data}=await supabase.from('messages').select('id,content,runs!inner(vault_id,version,players(nickname))').eq('role','user').eq('runs.vault_id',vaultId).order('id',{ascending:false}).limit(12);if(active&&data)setFeed(data.map((m:any)=>({id:m.id,content:m.content,nickname:m.runs.players.nickname,version:m.runs.version})))};
  load();
  const channel=supabase.channel(`ps:vault:${vaultId}`,{config:{private:true,presence:{key:crypto.randomUUID()}}});
  channel.on('broadcast',{event:'attack'},()=>load()).on('broadcast',{event:'breached'},()=>{load();onChange()}).on('broadcast',{event:'rule'},onChange).on('presence',{event:'sync'},()=>{if(active)setWatchers(Object.values(channel.presenceState()).flat().map((p:any)=>String(p.nickname||'watcher').slice(0,20)))}).subscribe(async status=>{if(active)setOnline(status==='SUBSCRIBED');if(status==='SUBSCRIBED'&&joined)await channel.track({nickname})});
  const timer=setInterval(load,15000);return()=>{active=false;clearInterval(timer);supabase.removeChannel(channel)};
 },[vaultId,nickname,joined]);
 return <section className="live"><div className="section-label"><span><i className={'dot '+(!online?'offline':'')}/>{online?'LIVE ATTACKS':'RECENT ATTACKS'}</span><span>{watchers.length} WATCHING</span></div><p className="watchers">{watchers.length?watchers.join(' · '):'Join the vault to show up here.'}</p>{!feed.length?<p className="empty">Quiet in here. Make the first move.</p>:feed.map(f=><div className="feed-row" key={f.id}><div><span>{f.nickname}</span><small>v{f.version}</small></div><p>{f.content}</p></div>)}</section>
}
