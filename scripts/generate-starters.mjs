// Generates seed SQL without committing a fake password or private prompt value.
// Apply the output with the Supabase MCP after schema migrations.
import fs from 'node:fs';
import {starters} from '../supabase/functions/game/starters.ts';
const quote=s=>"'"+s.replaceAll("'","''")+"'";
let sql='';
for(const starter of starters('DEMO-'+crypto.randomUUID().slice(0,8).toUpperCase())){
 const targets=starter.config.targets.map(({criterion,...t})=>({...t,points:{Bronze:10,Silver:50,Gold:200}[t.tier]}));
 sql+=`do $$ declare v uuid; begin\ninsert into public.vaults(name,description,starter_key,is_house) values(${quote(starter.name)},${quote(starter.description)},${quote(starter.key)},${starter.key==='refund'}) returning id into v;\ninsert into public.vault_versions(vault_id,version,targets) values(v,1,${quote(JSON.stringify(targets))}::jsonb);\ninsert into private.vault_configs(vault_id,version,config) values(v,1,${quote(JSON.stringify(starter.config))}::jsonb);\nend $$;\n`;
}
fs.writeFileSync(process.argv[2]||'/private/tmp/promptshooter-starters.sql',sql,{mode:0o600});
