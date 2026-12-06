/* Single active session per linked account. Existing player IDs and scores survive linking. */
const ACCOUNT_SECONDS=30*86400;
function accountToken(request){return request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]||null;}
async function accountPassword(password,salt,pepper){
 const key=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);
 // Workers caps PBKDF2 at 100,000 iterations. A separate server-only pepper protects database-only exposure.
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:encoder.encode(salt),iterations:100000},key,256);
 return mac(pepper,base64url(new Uint8Array(bits)));
}
async function accountThrottle(request,env,login){const now=Math.floor(Date.now()/1000),ip=request.headers.get('CF-Connecting-IP')||'unknown';
 for(const [label,limit] of [['ip:'+ip,60],['id:'+login,12]]){const bucket=await onlineHash('account:'+label),r=await env.DB.prepare('INSERT INTO account_attempts(bucket,count,reset_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN reset_at<=? THEN 1 ELSE count+1 END,reset_at=CASE WHEN reset_at<=? THEN excluded.reset_at ELSE reset_at END RETURNING count').bind(bucket,now+900,now,now).first();if(r.count>limit)return false;}return true;
}
async function handleAccount(request,env,reply,action){
 const now=Math.floor(Date.now()/1000),player=await onlinePlayer(request,env);
 if(request.method==='GET'&&action==='account/me'){if(!player)return reply({message:'เข้าสู่ระบบหมดอายุ หรือบัญชีนี้เข้าสู่ระบบจากเครื่องอื่น',code:'SESSION_REPLACED'},401);const a=await env.DB.prepare('SELECT login_id FROM player_accounts WHERE player_id=?').bind(player.id).first();return reply({player:onlinePublicPlayer(player),account:a?{loginId:a.login_id}:null});}
 if(request.method!=='POST'||!request.headers.get('Origin'))return reply({message:'ไม่อนุญาตคำขอ'},403);
 let data;try{data=await readJSON(request);}catch{return reply({message:'ข้อมูลไม่ถูกต้อง'},400);}
 if(action==='account/logout'){if(player){const token=accountToken(request);await env.DB.prepare('UPDATE player_accounts SET session_hash=NULL,session_expires=0 WHERE player_id=? AND session_hash=?').bind(player.id,await onlineHash(token)).run();}return reply({ok:true});}
 const pepper=env.GEMWARD_ACCOUNT_PEPPER;if(!pepper||pepper.length<32)return reply({message:'ระบบบัญชียังไม่พร้อม กรุณาลองภายหลัง'},503);
 const login=typeof data?.loginId==='string'?data.loginId.trim().toLowerCase():'';
 if(!/^[a-z0-9_]{4,24}$/.test(login)||typeof data.password!=='string'||encoder.encode(data.password).length>256)return reply({message:'ID ใช้ a–z ตัวเลข หรือ _ จำนวน 4–24 ตัว และระบุรหัสผ่าน'},400);
 if(!await accountThrottle(request,env,login))return reply({message:'ลองเข้าสู่ระบบบ่อยเกินไป กรุณารอ 15 นาที'},429);
 const token=base64url(crypto.getRandomValues(new Uint8Array(32))),tokenHash=await onlineHash(token);
 if(action==='account/register'){
  if(!player)return reply({message:'ตั้งชื่อผู้เล่นก่อนผูก ID เพื่อรักษาคะแนนเดิม'},401);
  if([...data.password].length<10)return reply({message:'รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร ใช้ประโยคที่จำได้'},400);
  if(await env.DB.prepare('SELECT player_id FROM player_accounts WHERE player_id=? OR login_id=?').bind(player.id,login).first())return reply({message:'ID นี้ใช้แล้ว หรือผู้เล่นนี้ผูกบัญชีแล้ว'},409);
  const salt=base64url(crypto.getRandomValues(new Uint8Array(24))),hash=await accountPassword(data.password,salt,pepper),oldHash=await onlineHash(accountToken(request));
  try{await env.DB.batch([
   env.DB.prepare('INSERT INTO player_accounts(player_id,login_id,password_salt,password_hash,session_hash,session_expires,created_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM ranked_players WHERE id=? AND token_hash=?)').bind(player.id,login,salt,hash,tokenHash,now+ACCOUNT_SECONDS,now,player.id,oldHash),
   env.DB.prepare('UPDATE ranked_players SET token_hash=? WHERE id=? AND EXISTS(SELECT 1 FROM player_accounts WHERE player_id=? AND session_hash=?)').bind(await onlineHash(crypto.randomUUID()),player.id,player.id,tokenHash)
  ]);}catch{return reply({message:'ID นี้ถูกใช้แล้ว กรุณาเลือกใหม่'},409);}
  const verified=await env.DB.prepare('SELECT player_id FROM player_accounts WHERE player_id=? AND session_hash=?').bind(player.id,tokenHash).first();if(!verified)return reply({message:'เซสชันเดิมเปลี่ยนแล้ว กรุณาเข้าสู่ระบบ'},409);
  return reply({player:onlinePublicPlayer(player),token,account:{loginId:login}},201);
 }
 if(action==='account/login'){
  const a=await env.DB.prepare('SELECT a.*,p.nickname,p.last_run_at FROM player_accounts a JOIN ranked_players p ON p.id=a.player_id WHERE login_id=?').bind(login).first();
  const hash=await accountPassword(data.password,a?.password_salt||'gemward-dummy-account-salt',pepper);
  if(!a||!equalBytes(encoder.encode(hash),encoder.encode(a.password_hash)))return reply({message:'ID หรือรหัสผ่านไม่ถูกต้อง'},401);
  await env.DB.prepare('UPDATE player_accounts SET session_hash=?,session_expires=? WHERE player_id=?').bind(tokenHash,now+ACCOUNT_SECONDS,a.player_id).run();
  return reply({player:onlinePublicPlayer({id:a.player_id,nickname:a.nickname}),token,account:{loginId:login}});
 }
 return reply({message:'ไม่พบคำสั่งบัญชี'},404);
}
async function handleMyRank(request,env,reply){const p=await onlinePlayer(request,env);if(!p)return reply({message:'ยังไม่ได้เข้าสู่ระบบ'},401);const difficulty=new URL(request.url).searchParams.get('difficulty')||'normal';if(!['easy','normal','hard'].includes(difficulty))return reply({message:'ระดับไม่ถูกต้อง'},400);
 const row=await env.DB.prepare(`WITH best AS (SELECT *,ROW_NUMBER() OVER(PARTITION BY player_id ORDER BY wave DESC,score DESC,updated_at ASC,id ASC) AS n FROM ranked_runs WHERE ruleset=? AND difficulty=? AND assisted=0 AND wave>=21),ranked AS (SELECT player_id,wave,score,ROW_NUMBER() OVER(ORDER BY wave DESC,score DESC,updated_at ASC,id ASC) AS rank FROM best WHERE n=1) SELECT rank,wave,score FROM ranked WHERE player_id=?`).bind(ONLINE_RULESET,difficulty,p.id).first();return reply({difficulty,rank:row?.rank||null,wave:row?.wave||0,score:row?.score||0});
}
