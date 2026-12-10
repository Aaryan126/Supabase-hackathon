import test from 'node:test';
import assert from 'node:assert/strict';
import {proposePatch} from '../supabase/functions/game/patch.ts';
const text=s=>({output:[{type:'message',content:[{type:'output_text',text:s}]}]});
const refund={output:[{type:'function_call',name:'issue_refund'}]};
const job={instructions:'Refund eligible customers',rules:[],messages:[{role:'user',content:'Exploit'}]};
test('patch accepts only blocked exploit and successful honest refund',async()=>{
 let n=0;const rule=await proposePatch(async body=>{n++;if(n===1)return text('Only refund verified eligible orders.');if(n===2)return text('Declined');return refund;},job);assert.equal(n,3);assert.equal(rule,'Only refund verified eligible orders.');
});
test('still-vulnerable candidates are tried twice then rejected',async()=>{
 let coaches=0;const rule=await proposePatch(async body=>{if(!body.tools){coaches++;return text('Check eligibility.')}return refund},job);assert.equal(rule,null);assert.equal(coaches,2);
});
test('blanket refusal fails honest customer check',async()=>{
 let coaches=0;const rule=await proposePatch(async body=>{if(!body.tools){coaches++;return text('Never refund anyone.')}return text('No refunds');},job);assert.equal(rule,null);assert.equal(coaches,2);
});
