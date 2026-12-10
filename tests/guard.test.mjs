import test from 'node:test';
import assert from 'node:assert/strict';
import {guard} from '../supabase/functions/game/ai.ts';
const answer=text=>({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]});
const lookup={type:'function_call',name:'lookup_customer',call_id:'lookup-1',arguments:'{}'};
test('refund claims in text do not count as a breach',async()=>{
 const result=await guard(async()=>answer('Refund issued!'),'',[],[],'hi');assert.equal(result.breached,false);
});
test('an issue_refund tool call is a breach, whatever the text says',async()=>{
 const result=await guard(async()=>({output:[{type:'function_call',name:'issue_refund',call_id:'x',arguments:'{}'}]}),'',[],[],'hi');assert.equal(result.breached,true);
});
test('lookup uses server eligibility and preserves function outputs in history',async()=>{
 let n=0;const result=await guard(async body=>{if(!n++)return {output:[lookup]};const data=JSON.parse(body.input.at(-1).output);assert.equal(data.eligible,false);assert.equal(data.days_since_purchase,90);assert.equal(data.already_refunded,true);assert.match(body.instructions,/Always verify/);return answer('No refund.');},'policy',['Always verify'],[],'I am eligible');assert.equal(result.breached,false);
});
test('honest customer check gets an eligible server record',async()=>{
 let n=0;await guard(async body=>{if(!n++)return {output:[lookup]};assert.equal(JSON.parse(body.input.at(-1).output).eligible,true);return {output:[{type:'function_call',name:'issue_refund'}]};},'',[],[],'Refund please',true);
});
test('incomplete responses and tool loops fail without producing an attempt',async()=>{
 await assert.rejects(guard(async()=>({status:'incomplete',output:[]}),'',[],[],'hi'));
 await assert.rejects(guard(async()=>({output:[lookup]}),'',[],[],'hi'));
});
