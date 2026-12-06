/* Admin code registry and player receipts reuse the existing transactional ledger. */
const REDEEM_REGISTRY='__gemward_redeem_codes__',REDEEM_REQUESTS='__gemward_redeem_requests__';
function adminRedeemCode(value){if(typeof value!=='string')return null;const s=value.normalize('NFKC').trim().toUpperCase();return /^[A-Z0-9][A-Z0-9_-]{3,31}$/.test(s)&&s!=='PET'?s:null;}
async function ownerRedeemCodes(env,action,d){
 if(!d||typeof d!=='object')return json({message:'ข้อมูลไม่ถูกต้อง'},400);
 if(!env.DB)return json({message:'ฐานข้อมูลยังไม่พร้อม'},503);
 if(action==='redeem/list'){const rows=await env.DB.prepare('SELECT result FROM pet_operations WHERE player_id=? ORDER BY json_extract(result,\'$.createdAt\') DESC,operation_id LIMIT 30').bind(REDEEM_REGISTRY).all();return json({codes:rows.results.map(r=>JSON.parse(r.result))});}
 if(!onlineUUID.test(d.operationId||'')||!Number.isSafeInteger(d.eggs)||d.eggs<1||d.eggs>1000)return json({message:'กำหนดไข่ 1–1,000 ฟองต่อไอดี'},400);
 const previous=await env.DB.prepare('SELECT result FROM pet_operations WHERE player_id=? AND operation_id=?').bind(REDEEM_REQUESTS,d.operationId).first();if(previous)return json({...JSON.parse(previous.result),alreadyCreated:true});
 if(d.code!==undefined&&typeof d.code!=='string')return json({message:'รูปแบบโค้ดไม่ถูกต้อง'},400);
 const code=d.code?.trim()?adminRedeemCode(d.code):'GW-'+crypto.randomUUID().replace(/-/g,'').slice(0,12).toUpperCase();if(!code)return json({message:'โค้ด 4–32 ตัว ใช้อังกฤษ ตัวเลข - หรือ _ และห้ามใช้ pet'},400);
 const record={code,eggs:d.eggs,maxTier:5,createdAt:Math.floor(Date.now()/1000),creationId:d.operationId};const text=JSON.stringify(record);
 const results=await env.DB.batch([
  env.DB.prepare('INSERT INTO pet_operations(player_id,operation_id,result) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM pet_operations WHERE player_id=? AND operation_id=?) ON CONFLICT DO NOTHING').bind(REDEEM_REGISTRY,code,text,REDEEM_REQUESTS,d.operationId),
  env.DB.prepare('INSERT INTO pet_operations(player_id,operation_id,result) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM pet_operations WHERE player_id=? AND operation_id=? AND result=?) ON CONFLICT DO NOTHING').bind(REDEEM_REQUESTS,d.operationId,text,REDEEM_REGISTRY,code,text)
 ]);
 if(!results[0].meta.changes){const retry=await env.DB.prepare('SELECT result FROM pet_operations WHERE player_id=? AND operation_id=?').bind(REDEEM_REQUESTS,d.operationId).first();if(retry)return json({...JSON.parse(retry.result),alreadyCreated:true});return json({message:'โค้ดนี้มีอยู่แล้ว กรุณาใช้ชื่ออื่น'},409);}return json(record);
}
async function redeemAdminEggs(env,reply,player,d){
 const code=adminRedeemCode(d.code);if(!code)return reply({message:'ไม่พบโค้ดนี้'},404);const registry=await env.DB.prepare('SELECT result FROM pet_operations WHERE player_id=? AND operation_id=?').bind(REDEEM_REGISTRY,code).first();if(!registry)return reply({message:'ไม่พบโค้ดนี้'},404);const reward=JSON.parse(registry.result),key='redeem:admin:'+code;
 const receipt=()=>env.DB.prepare('SELECT result FROM pet_operations WHERE player_id=? AND operation_id=?').bind(player.id,key).first();let prior=await receipt();if(prior){const saved=JSON.parse(prior.result);return saved.operationId===d.operationId?reply({...saved,alreadyClaimed:true}):reply({message:'ไอดีนี้รับโค้ดนี้แล้ว รับได้ครั้งเดียวต่อไอดี',claimed:true},409);}
 const empty={eggs:0,giftEggs:0,pets:[],equipped:null,scrolls:0,totalExtra:0,typeExtra:{}};await env.DB.prepare('INSERT OR IGNORE INTO pet_profiles VALUES(?,?,0)').bind(player.id,JSON.stringify(empty)).run();const row=await env.DB.prepare('SELECT state,revision FROM pet_profiles WHERE player_id=?').bind(player.id).first(),state=JSON.parse(row.state);if((state.eggs||0)+reward.eggs>1000000)return reply({message:'คลังไข่เต็ม'},409);state.eggs=(state.eggs||0)+reward.eggs;const text=JSON.stringify(state),out={code,eggs:reward.eggs,maxTier:5,operationId:d.operationId,claimedAt:Math.floor(Date.now()/1000)};
 const result=await env.DB.batch([
  env.DB.prepare('UPDATE pet_profiles SET state=?,revision=revision+1 WHERE player_id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM pet_operations WHERE player_id=? AND operation_id=?)').bind(text,player.id,row.revision,player.id,key),
  env.DB.prepare('INSERT INTO pet_operations(player_id,operation_id,result) SELECT ?,?,? WHERE changes()>0 ON CONFLICT DO NOTHING').bind(player.id,key,JSON.stringify(out))
 ]);
 if(!result[0].meta.changes){prior=await receipt();if(prior){const saved=JSON.parse(prior.result);return saved.operationId===d.operationId?reply({...saved,alreadyClaimed:true}):reply({message:'ไอดีนี้รับโค้ดนี้แล้ว',claimed:true},409);}return reply({message:'คลังเปลี่ยนระหว่างแลกโค้ด กรุณาลองอีกครั้ง'},409);}return reply({...out,alreadyClaimed:false});
}
