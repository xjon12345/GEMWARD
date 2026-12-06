/* Owner-only projection. Never return auth material or mutate player state. */
async function readOwnerInventory(env,action,data){
 if(!env.DB)return json({message:'ฐานข้อมูลยังไม่พร้อม'},503);
 if(action==='players'){
  const search=typeof data.search==='string'?data.search.trim().slice(0,80):'';
  const rows=await env.DB.prepare('SELECT p.id,p.nickname,a.login_id FROM ranked_players p LEFT JOIN player_accounts a ON a.player_id=p.id WHERE instr(lower(p.nickname),lower(?))>0 OR instr(p.id,?)>0 OR instr(lower(COALESCE(a.login_id,\'\')),lower(?))>0 ORDER BY p.created_at DESC,p.id DESC LIMIT 25').bind(search,search,search).all();
  return json({players:rows.results.map(p=>({id:p.id,nickname:p.nickname,loginId:p.login_id||null})),limit:25});
 }
 if(!onlineUUID.test(data.playerId||''))return json({message:'รหัสผู้เล่นไม่ถูกต้อง'},400);
 const p=await env.DB.prepare('SELECT p.id,p.nickname,a.login_id FROM ranked_players p LEFT JOIN player_accounts a ON a.player_id=p.id WHERE p.id=?').bind(data.playerId).first();
 if(!p)return json({message:'ไม่พบผู้เล่น'},404);
 const pets=await env.DB.prepare('SELECT state,revision FROM pet_profiles WHERE player_id=?').bind(p.id).first();
 const saved=await env.DB.prepare('SELECT c.snapshot,c.updated_at,r.wave,r.difficulty,r.finished FROM cloud_runs c JOIN ranked_runs r ON r.id=c.run_id WHERE c.player_id=? ORDER BY c.updated_at DESC,c.run_id DESC LIMIT 1').bind(p.id).first();
 const g=saved?JSON.parse(saved.snapshot).game:null;
 const game=g?{gold:g.gold,lives:g.lives,wave:g.wave,nodes:g.nodes,relics:g.relics,relicInventory:g.relicInventory,skillInventory:g.skillInventory,socketDrills:g.socketDrills,affixScrolls:g.affixScrolls,freePlacement:g.freePlacement,towers:g.towers,positions:g.positions}:null;
 return json({player:{id:p.id,nickname:p.nickname,loginId:p.login_id||null},pets:pets?{state:JSON.parse(pets.state),revision:pets.revision}:null,save:saved?{updatedAt:saved.updated_at,wave:saved.wave,difficulty:saved.difficulty,finished:!!saved.finished,game}:null,notice:'ของในรันเป็นข้อมูลเซฟล่าสุดหลังจบเวฟ ไม่รวมการเปลี่ยนแปลงกลางเวฟ'});
}
