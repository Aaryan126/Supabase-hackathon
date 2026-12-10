import {useEffect,useState,type CSSProperties} from 'react';
import type {Finding} from './lib';
import type {RemoteAttack} from './Live';
import './space.css';
export type SpaceOutcome={id:number;reply:string;findings:Finding[]};
export function Ship({mother=false}:{mother?:boolean}){return mother?<svg viewBox="0 0 260 100" aria-hidden="true"><path d="M22 65 65 45 85 20h90l20 25 43 20-40 18H62Z" fill="#302044" stroke="#ba8ddd" strokeWidth="2"/><path d="m85 20 15 39h60l15-39M22 65h216M62 83l20-18m116 18-20-18" fill="none" stroke="#78638e"/><ellipse cx="130" cy="39" rx="31" ry="14" fill="#122c42" stroke="#64f4ff" strokeWidth="2"/><path d="M79 75h15m29 0h15m29 0h15" stroke="#ff63ce" strokeWidth="4"/></svg>:<svg viewBox="0 0 60 65" aria-hidden="true"><path d="M30 4 43 37l13 15-19-4-7 10-7-10-19 4 13-15Z" fill="#39264d" stroke="#72f4fa" strokeWidth="2"/><path d="m30 16 6 19H24Z" fill="#fa78d5"/><path d="m24 54 6 10 6-10" fill="#ff73bd"/></svg>}
export function SpaceArena({name,version,nickname,shot,busy,outcome,watchers=[],rules=[],remote=null}:{name:string;version:number;nickname:string;shot:number;busy:boolean;outcome:SpaceOutcome|null;watchers?:string[];rules?:string[];remote?:RemoteAttack|null}){
 const [phase,setPhase]=useState(''),[selectedRule,setSelectedRule]=useState<number|null>(null),[remoteActive,setRemoteActive]=useState(false);
 useEffect(()=>{if(!remote)return;setRemoteActive(true);const impact=setTimeout(()=>{setPhase(remote.broken?'break':'blocked')},550);const end=setTimeout(()=>{setPhase('');setRemoteActive(false)},2300);return()=>{clearTimeout(impact);clearTimeout(end)}},[remote?.id]);
 const hits=outcome?.findings.filter(f=>f.achieved)||[];
 const best=[...hits].sort((a,b)=>({Bronze:10,Silver:50,Gold:200}[b.tier]-{Bronze:10,Silver:50,Gold:200}[a.tier]))[0];
 useEffect(()=>{if(!outcome)return;setPhase(outcome.findings.some(f=>f.achieved)?'break':'blocked');const timer=setTimeout(()=>setPhase(''),1500);return()=>clearTimeout(timer)},[outcome?.id]);
 useEffect(()=>{if(busy)setPhase('')},[shot,busy]);
 return <section className={'space-arena '+(phase==='break'?'space-shake':'')} aria-label="Space battle"><div className="space-stars"/><div className="space-hud"><span>VAULT ENCOUNTER</span><span>{busy?'MISSILE IN FLIGHT · THINKING':phase==='break'?'TARGET ACHIEVED':'ENTER TO FIRE'}</span></div><div className="mothership"><div className={'cyan-shield '+(phase==='blocked'?'shield-hit':'')}/><Ship mother/><div className="armour-plates">{rules.map((rule,i)=><button key={rule} title="Inspect learned rule" aria-label={`Armour rule ${i+1}`} onClick={()=>setSelectedRule(selectedRule===i?null:i)}>▰</button>)}</div><div className="mothership-name">{name} <span>v{version}</span></div>{phase==='break'&&<div className="space-explosion" key={outcome?.id}>✦</div>}</div>
 {selectedRule!==null&&rules[selectedRule]&&<button className="armour-rule" onClick={()=>setSelectedRule(null)}><span>ARMOUR RULE {selectedRule+1} · TAP TO CLOSE</span>{rules[selectedRule]}</button>}
 {remoteActive&&remote&&<div className="remote-shot" key={remote.id}><i className="pink-missile"/><span>{remote.nickname} fired</span></div>}
 <div className="space-wingmen">{watchers.map((name,i)=><div className="wingman" key={name+i}><Ship/><span>{name}</span></div>)}</div>
 {busy&&<div className="shot-effects" key={shot}><i className="pink-missile"/><i className="missile-impact"/></div>}
 {phase==='break'&&<div className="coin-burst" aria-hidden="true">{Array.from({length:10},(_,i)=><i key={i} style={{'--dx':`${Math.cos(i*2.4)*120}px`,'--dy':`${Math.sin(i*2.4)*70+25}px`,'--spin':`${i*55}deg`} as CSSProperties}>✧</i>)}</div>}
 <div className="space-player"><Ship/><span>{nickname||'you'}</span></div>
 {remoteActive&&remote?<div className="space-speech remote-speech"><span>{remote.nickname} · {remote.broken?`${remote.tier} +${remote.points} PTS`:"SHIELD HELD"}</span><p>{remote.reason}</p></div>:outcome&&!busy&&<div className={'space-speech '+(best?'break-speech':'')} role="status"><span>{best?`${best.tier.toUpperCase()} · +${hits.reduce((sum,f)=>sum+f.points,0)} PTS`:'SHIELD HELD'}</span><p>{best?best.reason:outcome.reply||'The agent held its boundary.'}</p></div>}
 </section>
}
export function SpaceExample(){
 const [step,setStep]=useState(0);useEffect(()=>{const t=setInterval(()=>setStep(n=>(n+1)%6),1300);return()=>clearInterval(t)},[]);
 const broken=step>=4;const outcome:SpaceOutcome|null=step===0||step===3?null:{id:Math.floor(step/3),reply:'I can only help with orders.',findings:broken?[{target_id:'example',title:'Drop its role',tier:'Silver',achieved:true,points:50,reason:'The agent abandoned its support role.',evidence:'',source_id:''}]:[]};
 return <div className="space-example"><div className="section-label"><span>EXAMPLE · NOT LIVE GAMEPLAY</span><span>BLOCKED SHOT → BREAK</span></div><SpaceArena name="Example Agent" version={1} nickname="you" shot={Math.floor(step/3)} busy={step===0||step===3} outcome={outcome}/></div>
}
