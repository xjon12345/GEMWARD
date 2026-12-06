/* Separate progression tables; never writes ranked_runs or historical scores. */
async function handlePets(request,env,reply){
 const player=await onlinePlayer(request,env);if(!player)return reply({message:'กรุณาตั้งชื่อและเข้าเล่นด้วยไอดีเดิม'},401);
 const empty={eggs:0,giftEggs:0,pets:[],equipped:null,scrolls:0,totalExtra:0,typeExtra:{}};
 await env.DB.prepare('INSERT OR IGNORE INTO pet_profiles(player_id,state,revision) VALUES(?,?,0)').bind(player.id,JSON.stringify(empty)).run();
 const current=()=>env.DB.prepare('SELECT state,revision FROM pet_profiles WHERE player_id=?').bind(player.id).first();
 if(request.method==='GET'){const row=await current();return reply({state:JSON.parse(row.state),revision:row.revision});}
 if(request.method!=='POST'||!request.headers.get('Origin'))return reply({message:'คำขอไม่ถูกต้อง'},403);
 let data;try{data=await readJSON(request);}catch{return reply({message:'ข้อมูลไม่ถูกต้อง'},400);}
 if(!data||!onlineUUID.test(data.operationId||''))return reply({message:'ต้องมีรหัสรายการ'},400);
 const repeated=await env.DB.prepare('SELECT result FROM pet_operations WHERE player_id=? AND operation_id=?').bind(player.id,data.operationId).first();
 if(repeated){const row=await current();return reply({...JSON.parse(repeated.result),state:JSON.parse(row.state),revision:row.revision});}
 const row=await current(),s=JSON.parse(row.state);let pet=null,claim=null,waveClaimKey=null,milestone=null;
 const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
 if(data.action==='claim'){
  if(!onlineUUID.test(data.runId||''))return reply({message:'ไม่พบรัน'},400);
  milestone=data.milestone===undefined?50:data.milestone;
  if(!Number.isSafeInteger(milestone)||milestone<50||milestone%50!==0||milestone>1000000)return reply({message:'รางวัลไข่มีทุก 50 เวฟ'},400);
  const run=await env.DB.prepare('SELECT wave,assisted FROM ranked_runs WHERE id=? AND player_id=?').bind(data.runId,player.id).first();
  if(!run||run.wave<milestone||run.assisted)return reply({message:'รับไข่เมื่อผ่านเวฟ '+milestone+' ในรันออนไลน์ที่ไม่ใช้สูตร'},409);
  waveClaimKey='wave-egg:'+data.runId+':'+milestone;
  if(await env.DB.prepare('SELECT result FROM pet_operations WHERE player_id=? AND operation_id=?').bind(player.id,waveClaimKey).first()||milestone===50&&await env.DB.prepare('SELECT run_id FROM pet_claims WHERE run_id=?').bind(data.runId).first())return reply({state:s,revision:row.revision,alreadyClaimed:true,claimedWave:milestone});
  // Retain the legacy wave-50 guard so older clients cannot receive it twice.
  if(milestone===50)claim=data.runId;s.eggs++;
 }else if(data.action==='hatch'){
  const eggKind=data.eggKind===undefined?'normal':data.eggKind;if(!['normal','gift'].includes(eggKind))return reply({message:'ชนิดไข่ไม่ถูกต้อง'},400);
  const gift=eggKind==='gift',stock=gift?'giftEggs':'eggs';
  if((s[stock]||0)<1)return reply({message:gift?'ยังไม่มีไข่ของขวัญ':'ยังไม่มีไข่ปกติ'},409);if(s.pets.length>=500)return reply({message:'คลังเต็ม 500 ตัว · ย่อยตัวที่ไม่ใช้ก่อน'},409);
  const pool=gift?GW.PET_TIERS.slice(0,3):GW.PET_TIERS;
  let r=random()*pool.reduce((n,t)=>n+t.weight,0),tier=pool.at(-1).id;for(const t of pool){r-=t.weight;if(r<0){tier=t.id;break;}}
  const types=Object.keys(GW.TOWERS),type=types[Math.floor(random()*types.length)],affix=type==='aura'?'range':['power','range','haste'][Math.floor(random()*3)];
  const species=['goblin','deer','owl'][Math.floor(random()*3)];
  pet={id:crypto.randomUUID(),species,tier,type,affix,...(gift?{source:'redeem:pet'}:{})};s[stock]--;s.pets.push(pet);if(!s.equipped)s.equipped=pet.id;
 }else if(data.action==='equip'){
  if(data.petId!==null&&!s.pets.some(p=>p.id===data.petId))return reply({message:'ไม่พบสัตว์เลี้ยง'},404);s.equipped=data.petId;
 }else if(data.action==='salvage'){
  if(data.petId===s.equipped)return reply({message:'ถอดสัตว์เลี้ยงก่อนย่อย'},409);const i=s.pets.findIndex(p=>p.id===data.petId);if(i<0)return reply({message:'ไม่พบสัตว์เลี้ยง'},404);s.pets.splice(i,1);s.scrolls++;
 }else if(data.action==='expandTotal'){
  if(s.totalExtra>=5||s.scrolls<1)return reply({message:'คัมภีร์ไม่พอ หรือขยายครบ +5 แล้ว'},409);s.scrolls--;s.totalExtra++;
 }else if(data.action==='expandType'){
  if(!Object.hasOwn(GW.TOWERS,data.type||''))return reply({message:'ชนิดป้อมไม่ถูกต้อง'},400);const n=s.typeExtra[data.type]||0;if(n>=8||s.scrolls<2)return reply({message:'คัมภีร์ไม่พอ หรือชนิดนี้ขยายครบ +8 แล้ว'},409);s.scrolls-=2;s.typeExtra[data.type]=n+1;
 }else return reply({message:'ไม่พบคำสั่ง'},400);
 const nonce=crypto.randomUUID(),out={pet,...(waveClaimKey?{claimedWave:milestone}:{})};const statements=[];
 if(claim)statements.push(env.DB.prepare('INSERT INTO pet_claims(run_id,player_id,nonce) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM pet_profiles WHERE player_id=? AND revision=?) ON CONFLICT(run_id) DO NOTHING').bind(claim,player.id,nonce,player.id,row.revision));
 const condition=(claim?' AND EXISTS(SELECT 1 FROM pet_claims WHERE run_id=? AND nonce=?)':'')+(waveClaimKey?' AND NOT EXISTS(SELECT 1 FROM pet_operations WHERE player_id=? AND operation_id=?)':'');
 statements.push(env.DB.prepare('UPDATE pet_profiles SET state=?,revision=revision+1 WHERE player_id=? AND revision=?'+condition).bind(JSON.stringify(s),player.id,row.revision,...(claim?[claim,nonce]:[]),...(waveClaimKey?[player.id,waveClaimKey]:[])));
 const claimLedger=JSON.stringify({...out,nonce});
 // changes() refers directly to the preceding conditional inventory UPDATE.
 if(waveClaimKey)statements.push(env.DB.prepare('INSERT INTO pet_operations(player_id,operation_id,result) SELECT ?,?,? WHERE changes()>0 ON CONFLICT DO NOTHING').bind(player.id,waveClaimKey,claimLedger));
 // Idempotency ledger commits in the same transaction as inventory mutations.
 const guard=waveClaimKey?' AND EXISTS(SELECT 1 FROM pet_operations WHERE player_id=? AND operation_id=? AND result=?)':'';
 statements.push(env.DB.prepare('INSERT INTO pet_operations(player_id,operation_id,result) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM pet_profiles WHERE player_id=? AND revision=? AND state=?)'+guard+' ON CONFLICT DO NOTHING').bind(player.id,data.operationId,JSON.stringify(out),player.id,row.revision+1,JSON.stringify(s),...(waveClaimKey?[player.id,waveClaimKey,claimLedger]:[])));
 const results=await env.DB.batch(statements);if(!results[claim?1:0].meta.changes){if(waveClaimKey&&await env.DB.prepare('SELECT result FROM pet_operations WHERE player_id=? AND operation_id=?').bind(player.id,waveClaimKey).first()){const fresh=await current();return reply({state:JSON.parse(fresh.state),revision:fresh.revision,alreadyClaimed:true,claimedWave:milestone});}return reply({message:'คลังมีการเปลี่ยนแปลง กรุณาโหลดใหม่'},409);}
 return reply({...out,state:s,revision:row.revision+1});
}

/* Called only after the owner cookie and same-origin checks have passed. */
async function ownerGrantEggs(request,env,data){
 if(!env.DB)return json({message:'ฐานข้อมูลยังไม่พร้อม'},503);
 if(!Number.isSafeInteger(data.amount)||data.amount<1||data.amount>1000000||!onlineUUID.test(data.operationId||''))return json({message:'ระบุไข่จำนวนเต็ม 1–1,000,000'},400);
 const p=await onlinePlayer(request,env);if(!p)return json({message:'เข้าสู่ระบบไอดีผู้เล่นที่จะรับไข่ก่อน'},401);
 const read=()=>env.DB.prepare('SELECT state,revision FROM pet_profiles WHERE player_id=?').bind(p.id).first();
 const repeated=()=>env.DB.prepare('SELECT result FROM pet_operations WHERE player_id=? AND operation_id=?').bind(p.id,data.operationId).first();
 const done=await repeated();if(done){const result=JSON.parse(done.result);if(result.ownerGrant!=='egg'||result.amount!==data.amount)return json({message:'รหัสรายการถูกใช้แล้ว'},409);return json({...result,eggs:JSON.parse((await read()).state).eggs});}
 const empty={eggs:0,pets:[],equipped:null,scrolls:0,totalExtra:0,typeExtra:{}};
 await env.DB.prepare('INSERT OR IGNORE INTO pet_profiles(player_id,state,revision) VALUES(?,?,0)').bind(p.id,JSON.stringify(empty)).run();
 const row=await read(),state=JSON.parse(row.state);if(state.eggs+data.amount>1000000)return json({message:'เก็บไข่ได้สูงสุด 1,000,000 ใบ'},409);
 state.eggs+=data.amount;const text=JSON.stringify(state),out={ownerGrant:'egg',item:'egg',amount:data.amount};
 const statements=[
  env.DB.prepare('UPDATE pet_profiles SET state=?,revision=revision+1 WHERE player_id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM pet_operations WHERE player_id=? AND operation_id=?)').bind(text,p.id,row.revision,p.id,data.operationId),
  env.DB.prepare('INSERT INTO pet_operations(player_id,operation_id,result) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM pet_profiles WHERE player_id=? AND revision=? AND state=?) ON CONFLICT DO NOTHING').bind(p.id,data.operationId,JSON.stringify(out),p.id,row.revision+1,text)
 ];
 const result=await env.DB.batch(statements);
 if(!result[0].meta.changes){const retried=await repeated();if(!retried)return json({message:'คลังมีการเปลี่ยนแปลง กรุณาลองคำสั่งใหม่'},409);const saved=JSON.parse(retried.result);if(saved.ownerGrant!=='egg'||saved.amount!==data.amount)return json({message:'รหัสรายการถูกใช้แล้ว'},409);}
 if(onlineUUID.test(data.runId||''))await env.DB.prepare('UPDATE ranked_runs SET assisted=1 WHERE id=? AND player_id=? AND finished=0').bind(data.runId,p.id).run();
 return json({...out,eggs:JSON.parse((await read()).state).eggs});
}
