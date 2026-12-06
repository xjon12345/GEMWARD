/* Casual online ranking beta: authenticated anonymous players + bounded checkpoints.
 * Scores are derived on the server. This is NOT full authoritative combat replay.
 */
const ONLINE_RULESET='grove-v35',ONLINE_GITHUB_ORIGIN='https://xjon12345.github.io';
const ONLINE_ORIGINS=[ONLINE_GITHUB_ORIGIN,'http://127.0.0.1:8793','http://localhost:8793'];
const onlineUUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function onlineName(value){if(typeof value!=='string')return null;const name=value.normalize('NFKC').trim().replace(/\s+/gu,' ');return [...name].length>=2&&[...name].length<=20&&/^[\p{L}\p{M}\p{N} ._-]+$/u.test(name)?name:null;}
async function onlineHash(value){return Array.from(await digest(value),b=>b.toString(16).padStart(2,'0')).join('');}
async function onlinePlayer(request,env){const token=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];if(!token)return null;const hash=await onlineHash(token);return env.DB.prepare('SELECT p.id,p.nickname,p.last_run_at FROM ranked_players p LEFT JOIN player_accounts a ON a.player_id=p.id WHERE (a.player_id IS NULL AND p.token_hash=?) OR (a.session_hash=? AND a.session_expires>?)').bind(hash,hash,Math.floor(Date.now()/1000)).first();}
function onlinePublicPlayer(p){return{id:p.id,nickname:p.nickname,tag:p.id.slice(0,6)};}
function onlineResult(row){return{runId:row.id,wave:row.wave,kills:row.kills,score:row.score,assisted:!!row.assisted,finished:!!row.finished,sequence:row.sequence};}
export async function handleOnline(request,env){
 const url=new URL(request.url),origin=request.headers.get('Origin'),allowed=!origin||origin===url.origin||ONLINE_ORIGINS.includes(origin);
 const cors=origin&&allowed?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{};
 const reply=(data,status=200)=>json(data,status,cors);
 if(!allowed)return reply({message:'เว็บไซต์นี้ยังไม่ได้รับอนุญาต'},403);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...cors,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Max-Age':'3600'}});
 if(!env.DB)return reply({message:'ระบบอันดับออนไลน์ยังไม่พร้อม เล่นออฟไลน์ได้'},503);
 const action=url.pathname.slice('/api/online/'.length),now=Math.floor(Date.now()/1000);
 try{
 if(action.startsWith('account/'))return await handleAccount(request,env,reply,action);
 if(action==='my-rank'&&request.method==='GET')return await handleMyRank(request,env,reply);
 if(action==='cloud'||action==='cloud/save')return await handleCloud(request,env,reply,action);
 if(action==='pets')return await handlePets(request,env,reply);
 if(action==='redeem')return await handleRedeem(request,env,reply);
 if(request.method==='GET'&&action==='health'){await env.DB.prepare('SELECT id FROM ranked_players LIMIT 1').first();return reply({ok:true,ruleset:ONLINE_RULESET,verification:'checkpoint-beta'});}
 if(request.method==='GET'&&action==='leaderboard'){
   const difficulty=url.searchParams.get('difficulty')||'normal';if(!['easy','normal','hard'].includes(difficulty))return reply({message:'ระดับความยากไม่ถูกต้อง'},400);
   const result=await env.DB.prepare(`SELECT nickname, substr(player_id,1,6) AS tag, wave, score, kills, updated_at FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY wave DESC, score DESC, updated_at ASC, id ASC) AS player_rank FROM ranked_runs WHERE ruleset = ? AND difficulty = ? AND assisted = 0 AND wave >= 21) WHERE player_rank = 1 ORDER BY wave DESC, score DESC, updated_at ASC LIMIT 50`).bind(ONLINE_RULESET,difficulty).all();
   return reply({ruleset:ONLINE_RULESET,difficulty,verification:'checkpoint-beta',rows:result.results||[]});
 }
 if(request.method!=='POST')return reply({message:'ไม่พบรายการ'},404);
 // Browser writes require an explicit allowed Origin, not an absent Origin.
 if(!origin)return reply({message:'ไม่อนุญาตคำขอนี้'},403);
 let data;try{data=await readJSON(request);}catch{return reply({message:'ข้อมูลไม่ถูกต้องหรือใหญ่เกินไป'},400);}
 if(!data||typeof data!=='object'||Array.isArray(data))return reply({message:'ข้อมูลไม่ถูกต้อง'},400);
 if(action==='profile'){
   const nickname=onlineName(data.nickname);if(!nickname)return reply({message:'ชื่อ 2–20 ตัวอักษร ใช้ไทย อังกฤษ ตัวเลข ช่องว่าง . _ - ได้'},400);
   const auth=request.headers.has('Authorization'),player=await onlinePlayer(request,env);
   if(auth&&!player)return reply({message:'รหัสผู้เล่นหมดอายุ กรุณาสร้างผู้เล่นใหม่'},401);
   if(player){await env.DB.prepare('UPDATE ranked_players SET nickname = ?, updated_at = ? WHERE id = ?').bind(nickname,now,player.id).run();return reply({player:onlinePublicPlayer({...player,nickname})});}
   const bucket=await onlineHash('gemward-registration-v10:'+(request.headers.get('CF-Connecting-IP')||'unknown'));
   const recent=await env.DB.prepare('SELECT COUNT(*) AS count FROM ranked_players WHERE creation_bucket = ? AND created_at > ?').bind(bucket,now-86400).first();if(recent.count>=20)return reply({message:'สร้างผู้เล่นจากเครือข่ายนี้มากเกินไป ลองอีกครั้งภายหลัง'},429);
   const id=crypto.randomUUID(),token=base64url(crypto.getRandomValues(new Uint8Array(32)));
   await env.DB.prepare('INSERT INTO ranked_players (id, token_hash, nickname, creation_bucket, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id,await onlineHash(token),nickname,bucket,now,now).run();
   return reply({player:onlinePublicPlayer({id,nickname}),token},201);
 }
 const player=await onlinePlayer(request,env);if(!player)return reply({message:'กรุณาตั้งชื่อผู้เล่นก่อน'},401);
 if(action==='runs'){
   if(!['easy','normal','hard'].includes(data.difficulty))return reply({message:'ระดับความยากไม่ถูกต้อง'},400);
   if(now-player.last_run_at<5)return reply({message:'กรุณารอสักครู่ก่อนเริ่มรันใหม่'},429);
   const id=crypto.randomUUID();await env.DB.batch([
     env.DB.prepare('UPDATE ranked_runs SET finished = 1 WHERE player_id = ? AND finished = 0').bind(player.id),
     env.DB.prepare('INSERT INTO ranked_runs (id, player_id, nickname, ruleset, difficulty, started_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id,player.id,player.nickname,ONLINE_RULESET,data.difficulty,now,now),
     env.DB.prepare('UPDATE ranked_players SET last_run_at = ? WHERE id = ?').bind(now,player.id)
   ]);return reply({runId:id,ruleset:ONLINE_RULESET,sequence:0,player:onlinePublicPlayer(player)},201);
 }
 const match=action.match(/^runs\/([^/]+)\/checkpoint$/);if(!match||!onlineUUID.test(match[1]))return reply({message:'ไม่พบรัน'},404);
 const row=await env.DB.prepare('SELECT * FROM ranked_runs WHERE id = ? AND player_id = ?').bind(match[1],player.id).first();if(!row)return reply({message:'ไม่พบรันของผู้เล่นนี้'},404);
 if(row.ruleset!==ONLINE_RULESET)return reply({message:'เวอร์ชันเกมเปลี่ยนแล้ว กรุณาเริ่มรันใหม่'},409);
 const {wave,currentWave,kills,finished,assisted,sequence}=data;
 if(![wave,currentWave,kills,sequence].every(Number.isSafeInteger)||wave<0||wave>1000000||kills<0||typeof finished!=='boolean'||typeof assisted!=='boolean')return reply({message:'ข้อมูลเวฟไม่ถูกต้อง'},400);
 const payload=JSON.stringify({wave,currentWave,kills,finished,assisted,sequence});
 if(row.last_payload===payload)return reply(onlineResult(row));
 if(row.finished||sequence!==row.sequence+1)return reply({message:'รันนี้จบแล้วหรือลำดับข้อมูลไม่ตรง กรุณาเริ่มรันใหม่'},409);
 const clearedNext=wave===row.wave+1&&currentWave===wave&&!finished,failed=wave===row.wave&&currentWave===wave+1&&finished;
 if(!clearedNext&&!failed)return reply({message:'ต้องส่งผลเรียงทีละเวฟ'},422);
 const plan=GW_BALANCE.wavePlan(currentWave,row.difficulty),maxKills=plan.enemies.length+(currentWave>25?GW.THIEF_MAX_RAID:0)+(currentWave>40?2*plan.enemies.filter(k=>k!=='boss'&&k!=='swarm').length:2*plan.enemies.filter(k=>k==='brood').length);
 if(kills<row.total_kills||kills-row.total_kills>maxKills)return reply({message:'จำนวนสังหารไม่ตรงกับเวฟ'},422);
 const minSeconds=row.min_seconds+(clearedNext?Math.max(0,(plan.enemies.length-1)*plan.interval/4-.75):0);
 if(now-row.started_at+2<minSeconds)return reply({message:'เวลาผ่านเวฟเร็วผิดปกติ'},422);
 const campaignKills=clearedNext&&wave===20? kills:row.campaign_kills,endlessKills=wave>=21?Math.max(0,kills-campaignKills):0,score=wave>=21?(wave-20)*10000+endlessKills*25:0;
 const update=await env.DB.prepare('UPDATE ranked_runs SET wave = ?, total_kills = ?, campaign_kills = ?, kills = ?, score = ?, min_seconds = ?, sequence = ?, last_payload = ?, assisted = MAX(assisted, ?), finished = ?, updated_at = ? WHERE id = ? AND sequence = ? AND finished = 0 AND EXISTS(SELECT 1 FROM ranked_players p LEFT JOIN player_accounts a ON a.player_id=p.id WHERE p.id=? AND ((a.player_id IS NULL AND p.token_hash=?) OR (a.session_hash=? AND a.session_expires>?)))').bind(wave,kills,campaignKills,endlessKills,score,minSeconds,sequence,payload,assisted?1:0,finished?1:0,now,row.id,row.sequence,player.id,await onlineHash(accountToken(request)),await onlineHash(accountToken(request)),now).run();
 if(!update.meta.changes)return reply({message:'มีการส่งผลซ้ำพร้อมกัน กรุณาลองใหม่'},409);
 return reply(onlineResult({id:row.id,wave,kills:endlessKills,score,assisted:row.assisted||assisted,finished,sequence}));
 }catch(error){console.error('Online ranking request failed',error?.name||'Error');return reply({message:'เชื่อมต่ออันดับไม่ได้ กรุณาลองใหม่ คะแนนในเครื่องยังอยู่'},503);}
}
async function markOwnerAssisted(env,runId){if(env.DB&&onlineUUID.test(runId||''))await env.DB.prepare('UPDATE ranked_runs SET assisted = 1 WHERE id = ?').bind(runId).run();}


