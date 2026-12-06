/* Campaign receipts use the existing transactional pet ledger, one per player ID. */
const PET_REDEEM_RECEIPT='redeem:pet:v1';
async function handleRedeem(request,env,reply){
 const player=await onlinePlayer(request,env);if(!player)return reply({message:'เข้าสู่ระบบผู้เล่นก่อนแลกโค้ด'},401);
 const receipt=()=>env.DB.prepare('SELECT result FROM pet_operations WHERE player_id=? AND operation_id=?').bind(player.id,PET_REDEEM_RECEIPT).first();
 // A checkpoint proves play: a cleared wave or a defeat at any wave. Merely opening a run does not.
 const played=()=>env.DB.prepare('SELECT id FROM ranked_runs WHERE player_id=? AND sequence>0 LIMIT 1').bind(player.id).first();
 if(request.method==='GET'){
  const [claimed,eligible]=await Promise.all([receipt(),played()]);return reply({claimed:!!claimed,eligible:!!eligible,reward:{giftEggs:2,maxTier:3},claimedAt:claimed?JSON.parse(claimed.result).claimedAt:null});
 }
 if(request.method!=='POST')return reply({message:'ไม่พบคำสั่ง'},405);
 if(!request.headers.get('Origin'))return reply({message:'ไม่อนุญาตคำขอนี้'},403);
 let d;try{d=await readJSON(request);}catch{return reply({message:'ข้อมูลไม่ถูกต้อง'},400);}
 if(!d||typeof d.code!=='string'||d.code.length>64||!onlineUUID.test(d.operationId||''))return reply({message:'ระบุโค้ดและรหัสรายการให้ถูกต้อง'},400);
 const code=d.code.normalize('NFKC').trim().toLowerCase();if(code!=='pet')return redeemAdminEggs(env,reply,player,d);
 const previous=await receipt();
 if(previous){const saved=JSON.parse(previous.result);return saved.operationId===d.operationId?reply({...saved,alreadyClaimed:true}):reply({message:'ไอดีนี้รับโค้ด pet ไปแล้ว รับได้ 1 ครั้งต่อไอดี',claimed:true},409);}
 if(!await played())return reply({message:'ไอดีนี้ยังไม่มีประวัติเล่นออนไลน์ เริ่มเล่นแล้วผ่านเวฟแรกหรือจบเกม 1 ครั้ง กี่ด่านก็ได้',eligible:false},409);
 const empty={eggs:0,giftEggs:0,pets:[],equipped:null,scrolls:0,totalExtra:0,typeExtra:{}};
 await env.DB.prepare('INSERT OR IGNORE INTO pet_profiles(player_id,state,revision) VALUES(?,?,0)').bind(player.id,JSON.stringify(empty)).run();
 const row=await env.DB.prepare('SELECT state,revision FROM pet_profiles WHERE player_id=?').bind(player.id).first(),s=JSON.parse(row.state);
 s.giftEggs=(s.giftEggs||0)+2;
 const text=JSON.stringify(s),out={code:'pet',giftEggs:2,maxTier:3,claimedAt:Math.floor(Date.now()/1000),operationId:d.operationId};
 const results=await env.DB.batch([
  env.DB.prepare('UPDATE pet_profiles SET state=?,revision=revision+1 WHERE player_id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM pet_operations WHERE player_id=? AND operation_id=?)').bind(text,player.id,row.revision,player.id,PET_REDEEM_RECEIPT),
  env.DB.prepare('INSERT INTO pet_operations(player_id,operation_id,result) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM pet_profiles WHERE player_id=? AND revision=? AND state=?) ON CONFLICT DO NOTHING').bind(player.id,PET_REDEEM_RECEIPT,JSON.stringify(out),player.id,row.revision+1,text)
 ]);
 if(!results[0].meta.changes){
  const r=await receipt();if(r){const saved=JSON.parse(r.result);return saved.operationId===d.operationId?reply({...saved,alreadyClaimed:true}):reply({message:'ไอดีนี้รับโค้ด pet ไปแล้ว รับได้ 1 ครั้งต่อไอดี',claimed:true},409);}
  return reply({message:'คลังเปลี่ยนระหว่างแลกโค้ด กรุณากดรับอีกครั้ง'},409);
 }
 return reply({...out,alreadyClaimed:false});
}
