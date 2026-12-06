/* GEMWARD resume: saves the run in this browser after every cleared wave and offers to continue it
   after a refresh. Works for guests too. Accounts with a matching cloud save resume through the
   existing cloud path, so their ranked run continues. */
(()=>{
const KEY='gemward.resume.v1';
const $=id=>document.getElementById(id);
const DIFF={easy:'ง่าย',normal:'ปกติ',hard:'ยาก'};
const read=()=>{try{const s=JSON.parse(localStorage.getItem(KEY)||'null');return s&&s.v===1&&s.snapshot&&s.wave>=1?s:null;}catch{return null;}};
const clear=()=>{try{localStorage.removeItem(KEY);}catch{}};

function save(){
  try{
    if(!window.GW||typeof game==='undefined'||!game||game.ended||game.running||game.wave<1||game.lives<=0)return;
    const snapshot=GW.captureCloudState(game);if(!snapshot)return;
    localStorage.setItem(KEY,JSON.stringify({v:1,wave:game.wave,difficulty:game.difficulty,endless:!!game.endless,at:Date.now(),
      runId:(typeof onlineActive!=='undefined'&&onlineActive?.id)||null,snapshot}));
  }catch(e){/* storage full or blocked: the game keeps running without a resume point */}
}

// Watch the game: save when a wave ends, drop the save when the run is over.
let seen=null,wasRunning=false,savedWave=-1;
setInterval(()=>{
  if(typeof game==='undefined'||!game)return;
  if(game!==seen){seen=game;wasRunning=game.running;savedWave=game.wave;}
  if(game.ended){clear();wasRunning=false;savedWave=game.wave;return;}
  if(!game.running&&(wasRunning||game.wave!==savedWave)&&game.wave>=1){save();savedWave=game.wave;}
  if(game.running&&card&&!card.hidden)card.hidden=true;
  wasRunning=game.running;
},1000);
addEventListener('pagehide',()=>{if(typeof game!=='undefined'&&game&&!game.running)save();});

async function resume(s){
  try{
    // Account with the same run saved in the cloud: use the game's own cloud resume (keeps ranking).
    if(typeof accountInfo!=='undefined'&&accountInfo&&s.runId&&typeof loadCloud==='function'&&$('cloudResume')){
      await loadCloud();
      if(typeof cloudInfo!=='undefined'&&cloudInfo?.runId===s.runId&&cloudInfo.wave>=s.wave){$('cloudResume').click();return true;}
    }
    const restored=GW.restoreCloudState(s.snapshot);
    reset(restored.difficulty);game=restored;PADS=game.positions;shownEnd=false;paused=false;
    if(typeof onlineActive!=='undefined')onlineActive=null;
    if(typeof onlineMode!=='undefined')onlineMode='local';
    window.GEMWARD_ONLINE_RUN=null;
    try{await window.GEMWARD_PETS?.reload?.();}catch{}
    document.querySelectorAll('.modal.show').forEach(m=>m.classList.remove('show'));
    game.message('เล่นต่อจากเวฟ '+s.wave+' · ป้อมและของกลับมาแล้ว');ui(true);
    return true;
  }catch(e){
    console.warn('resume failed',e);alert('โหลดเกมที่ค้างไว้ไม่สำเร็จ · เซฟอาจมาจากเวอร์ชันเก่า');clear();return false;
  }
}

const css=document.createElement('style');
css.textContent=`#gwResume{position:fixed;left:50%;top:84px;transform:translateX(-50%);z-index:9999;display:flex;align-items:center;gap:12px;flex-wrap:wrap;justify-content:center;max-width:94vw;padding:12px 16px;border:1px solid #c5a35e;border-radius:12px;background:linear-gradient(145deg,#1d3a2b,#0b2119);box-shadow:0 10px 30px #000a;color:#f4e6b8;font:600 14px 'Noto Sans Thai',sans-serif}
#gwResume[hidden]{display:none}#gwResume b{color:#ffe19c}
#gwResume button{min-height:38px;padding:6px 14px;border-radius:8px;border:1px solid #8c8655;background:#163327;color:#f4e6b8;font:700 14px 'Noto Sans Thai',sans-serif;cursor:pointer}
#gwResume button.go{background:linear-gradient(135deg,#e4c78d,#c5a162);color:#202b29;border-color:#ecd2a0}`;
document.head.appendChild(css);

let card=null;
function offer(){
  const s=read();if(!s)return;
  if(typeof game!=='undefined'&&game&&(game.wave>0||game.running))return;
  card=document.createElement('div');card.id='gwResume';card.setAttribute('role','dialog');
  const when=new Date(s.at).toLocaleString('th-TH',{dateStyle:'short',timeStyle:'short'});
  card.innerHTML=`<span>มีเกมที่เล่นค้างไว้ · <b>เวฟ ${s.wave}</b> · ${DIFF[s.difficulty]||s.difficulty}${s.endless?' · Endless':''} · ${when}</span>
<button type="button" class="go" id="gwResumeGo">เล่นต่อ</button><button type="button" id="gwResumeNew">เริ่มใหม่</button>`;
  document.body.appendChild(card);
  $('gwResumeGo').onclick=async()=>{card.hidden=true;if(!await resume(s))card.remove();};
  $('gwResumeNew').onclick=()=>{clear();card.remove();};
}
// Offer after the game has finished setting up its first run.
const start=()=>{if(window.GW&&typeof game!=='undefined'&&game)setTimeout(offer,800);else setTimeout(start,300);};
if(document.readyState==='complete')start();else addEventListener('load',start);
window.GEMWARD_RESUME={save,read,clear,resume};
})();
