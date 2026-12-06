/* GEMWARD admin panel: buttons for every owner command, so nothing has to be typed after login.
   Each button sends the same command as the text console, through the existing form handler. */
(()=>{
const $=id=>document.getElementById(id);
const TOKEN='gemward.ownerToken';
const loggedIn=()=>!!sessionStorage.getItem(TOKEN);
const css=document.createElement('style');
css.textContent=`
#ownerConsole .smallbox{width:min(560px,96vw)}
#gwAdmin{display:grid;gap:12px;margin:12px 0 4px}
#gwAdmin section{padding:11px 12px;border:1px solid #c5a35e44;border-radius:10px;background:#0d221acc}
#gwAdmin h3{margin:0 0 8px;font:700 13px/1.2 'Chakra Petch','Noto Sans Thai',sans-serif;letter-spacing:.04em;color:#f0d79e}
#gwAdmin .row{display:flex;flex-wrap:wrap;gap:7px;align-items:center}
#gwAdmin button,#gwAdmin select,#gwAdmin input{min-height:36px;padding:6px 11px;border:1px solid #8c8655;border-radius:8px;background:#163327;color:#f4e6b8;font:600 13px 'Noto Sans Thai',sans-serif;cursor:pointer}
#gwAdmin button:hover:not(:disabled){border-color:#ffe19c;background:#1f4634}
#gwAdmin button:disabled{opacity:.5;cursor:wait}
#gwAdmin button.gold{background:linear-gradient(135deg,#e4c78d,#c5a162);color:#202b29;border-color:#ecd2a0}
#gwAdmin button.danger{border-color:#a5584a;color:#ffc9b8}
#gwAdmin input{cursor:text;width:110px}#gwAdmin input.wide{flex:1;min-width:180px}
#gwAdmin select{flex:1;min-width:200px}
#gwAdmin .on{border-color:#8fe0a0;color:#c8ffd2}
#ownerConsole.gwPanel #ownerCommand,#ownerConsole.gwPanel #sendOwnerCommand{display:none}
#ownerConsole.gwPanel #openOwnerAudit,#ownerConsole.gwPanel #openAdminCodes,#ownerConsole.gwPanel .gwInventoryEntry{display:none}
#gwAdmin details summary{cursor:pointer;color:#c9b98a;font-size:12px}
#gwAdmin details[open] summary{margin-bottom:8px}
`;
document.head.appendChild(css);

let busy=false;
function run(command){
  const form=$('ownerCommandForm'),input=$('ownerCommand');
  if(!form||!input||busy)return;
  busy=true;setDisabled(true);
  input.value=command;form.requestSubmit();
  // The form handler is async; wait until it re-enables its own send button.
  const started=Date.now();
  const wait=setInterval(()=>{const send=$('sendOwnerCommand');if((send&&!send.disabled)||Date.now()-started>15000){clearInterval(wait);busy=false;render();}},150);
}
function setDisabled(v){document.querySelectorAll('#gwAdmin button').forEach(b=>b.disabled=v);}
const btn=(label,command,cls='')=>`<button type="button" class="${cls}" data-cmd="${command}">${label}</button>`;

function relicOptions(){
  const list=(window.GW&&GW.RELICS)||[];
  return list.map(r=>`<option value="${r.id}">${r.icon||'◆'} ${r.name}</option>`).join('');
}

function panelHTML(){
  if(!loggedIn())return `
<section><h3>เข้าสู่โหมดแอดมิน</h3>
 <div class="row"><input id="gwAdminKey" class="wide" type="password" autocomplete="off" placeholder="วางกุญแจแอดมิน">
 <button type="button" class="gold" id="gwAdminLogin">เข้าสู่ระบบ</button></div></section>`;
  const god=window.ownerGodMode||game?.ownerGod||game?.godMode;
  return `
<section><h3>◈ ทอง</h3><div class="row">
 ${btn('+1,000','/gold 1000')}${btn('+10,000','/gold 10000')}${btn('+100,000','/gold 100000')}${btn('+1,000,000','/gold 1000000')}
 <input id="gwGold" type="number" min="1" max="10000000" placeholder="จำนวน"><button type="button" data-from="gwGold" data-prefix="/gold ">เพิ่ม</button></div></section>
<section><h3>♥ อมตะ (ผลึกไม่เสียเลือด)</h3><div class="row">
 ${btn('เปิดอมตะ','/god on',god?'on':'')}${btn('ปิดอมตะ','/god off')}</div></section>
<section><h3>⚑ ข้ามไปเวฟ</h3><div class="row">
 ${btn('10','/wave 10')}${btn('20','/wave 20')}${btn('30','/wave 30')}${btn('50','/wave 50')}${btn('100','/wave 100')}
 <input id="gwWave" type="number" min="1" max="10000" placeholder="เวฟ"><button type="button" data-from="gwWave" data-prefix="/wave ">ไป</button></div></section>
<section><h3>✦ ไอเทม</h3><div class="row">
 ${btn('สว่านเจาะช่อง +5','/item drill 5')}${btn('กาวรากไม้ +5','/item glue 5')}${btn('ลวดหนาม +5','/item spikes 5')}${btn('ประตูมิติ +5','/item portal 5')}
 ${btn('ไข่สัตว์เลี้ยง +1','/item egg 1')}${btn('ไข่สัตว์เลี้ยง +10','/item egg 10')}${btn('รับทุกอย่าง','/item all','gold')}</div></section>
<section><h3>◆ Relic</h3><div class="row">
 <select id="gwRelic">${relicOptions()}</select><button type="button" id="gwRelicGive">ให้ Relic นี้</button></div></section>
<section><h3>☰ จัดการระบบ</h3><div class="row">
 <button type="button" data-click="openOwnerAudit">ดู Log คะแนน</button>
 <button type="button" data-click="inventory">ตรวจคลังผู้เล่น</button>
 <button type="button" data-click="openAdminCodes">สร้างโค้ดแจกไข่</button>
 ${btn('ออกจากแอดมิน','/logout','danger')}</div>
 <details><summary>พิมพ์คำสั่งเอง</summary><div class="row"><input id="gwRaw" class="wide" type="text" placeholder="/help"><button type="button" data-from="gwRaw" data-prefix="">ส่ง</button></div></details></section>`;
}

function render(){
  const form=$('ownerCommandForm');if(!form)return;
  let host=$('gwAdmin');
  if(!host){host=document.createElement('div');host.id='gwAdmin';($('ownerReply')||form.firstChild).after(host);}
  // Tag the inventory entry (it has no id) so the panel can call it and hide the duplicate.
  [...form.querySelectorAll('button')].forEach(b=>{if(/ตรวจคลัง/.test(b.textContent)&&!b.closest('#gwAdmin'))b.classList.add('gwInventoryEntry');});
  host.innerHTML=panelHTML();
  if(busy)setDisabled(true);
}

document.addEventListener('click',e=>{
  const b=e.target.closest('#gwAdmin button');if(!b||busy)return;
  if(b.id==='gwAdminLogin'){const k=$('gwAdminKey').value.trim();if(k)run('/login '+k);return;}
  if(b.id==='gwRelicGive'){const id=$('gwRelic').value;if(id)run('/item relic '+id);return;}
  if(b.dataset.cmd){run(b.dataset.cmd);return;}
  if(b.dataset.from){const v=$(b.dataset.from).value.trim();if(v)run(b.dataset.prefix+v);return;}
  if(b.dataset.click==='inventory'){document.querySelector('.gwInventoryEntry')?.click();return;}
  if(b.dataset.click){$(b.dataset.click)?.click();}
});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='gwAdminKey'){e.preventDefault();$('gwAdminLogin')?.click();}});

// Render each time the console opens.
const watch=()=>{const m=$('ownerConsole');if(!m)return setTimeout(watch,500);
  m.classList.add('gwPanel');let open=false;new MutationObserver(()=>{const now=m.classList.contains('show');if(now&&!open)render();open=now;}).observe(m,{attributes:true,attributeFilter:['class']});
  if(m.classList.contains('show')){open=true;render();}};
watch();
})();
