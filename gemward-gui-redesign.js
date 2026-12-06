
/* DOM-preserving interface redesign. Original game actions and economy remain authoritative. */
(()=>{'use strict';
const scene=document.getElementById('gameScene');if(!scene||scene.classList.contains('gw5'))return;
scene.style.setProperty('--gw-original-scene',scene.style.backgroundImage);scene.classList.add('gw5');
const el=id=>document.getElementById(id);
const icons={
 account:'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 22v-3a8 8 0 0 1 16 0v3',
 tower:'M4 21h16M6 21V10h12v11M4 10h16l-2-5h-3V2H9v3H6zM10 21v-5h4v5M9 11v2m6-2v2',
 nodes:'M12 3v5m0 8v5M3 12h5m8 0h5M5.5 5.5l3.3 3.3m6.4 6.4 3.3 3.3m0-13-3.3 3.3m-6.4 6.4-3.3 3.3M12 8l4 4-4 4-4-4z',
 gem:'M12 2 3 8l9 14 9-14zM3 8h18M8 8l4 14 4-14M8 8l4-6 4 6',
 chart:'M4 3v18h17M8 17v-5h3v5m3 0V8h3v9m3 0V4',
 blueprint:'M5 3h14v18H5zM8 7h8M8 11h3v6h5v-6h-5M15 7v1',
 flag:'M5 22V3m0 0c5-4 9 4 15 0v10c-6 4-10-4-15 0',
 shop:'M4 9v12h16V9M2 9l3-6h14l3 6M2 9c0 4 5 4 5 0 0 4 5 4 5 0 0 4 5 4 5 0 0 4 5 4 5 0M9 21v-6h6v6',
 book:'M12 5v17M12 5C9 2 5 2 2 4v16c4-2 7-1 10 2 3-3 6-4 10-2V4c-3-2-7-2-10 1',
 settings:'M9 3h6l1 4 4 1 2 5-3 3v5l-5 2-3-3-5 1-3-5 2-4-1-5 5-1zM12 9a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
 music:'M8 18V5l12-3v13M8 8l12-3M8 18c0 2-6 4-6 1s6-5 6-1M20 15c0 2-6 4-6 1s6-5 6-1',
 sound:'M3 9h4l5-5v16l-5-5H3zM16 8c3 2 3 6 0 8m3-11c5 4 5 10 0 14',
 fullscreen:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
 monster:'M5 10 3 3l6 3h6l6-3-2 7v8l-7 4-7-4zM8 12h1m6 0h1m-7 5 3 2 3-2',
 auto:'M4 9a8 8 0 0 1 14-3l3 3M21 3v6h-6M20 15a8 8 0 0 1-14 3l-3-3m0 6v-6h6',
 pause:'M8 4v16M16 4v16',
};
function icon(key){const names={account:'build',tower:'tower',nodes:'nodes',gem:'gem',chart:'chart',blueprint:'blueprint',flag:'flag',shop:'build',book:'book',settings:'settings',music:'sound',sound:'sound',fullscreen:'fullscreen',monster:'flag',auto:'auto',pause:'pause'};return '<img class="gwIcon gwPainted" src="./assets/ui/painted-icons/'+(names[key]||'gem')+'.webp" width="40" height="40" alt="" aria-hidden="true" draggable="false">';}
const mappings={tower:'tower',tree:'nodes',relic:'gem',dps:'chart',blueprint:'blueprint',forecast:'flag'};
for(const b of el('cockpitDock').querySelectorAll('[data-dock]')){
 const old=b.querySelector('.hudArt')||b.querySelector('b');if(old){const wrap=document.createElement('span');wrap.className='gwIconWrap';wrap.innerHTML=icon(mappings[b.dataset.dock]);old.replaceWith(wrap);}
}
const shop=el('skillShopBtn');
const tools={helpBtn:'book',handbookBtn:'book',musicButton:'music',soundBtn:'sound',settingsBtn:'settings',fullscreenBtn:'fullscreen'};
for(const [id,key]of Object.entries(tools)){const b=el(id);if(b)b.innerHTML=icon(key);}
// One audio entry point; music and game effects still have independent controls.
const audioButton=el('musicButton'),effectsSource=el('soundBtn'),audioPanel=el('musicPanel');
if(audioButton&&effectsSource&&audioPanel){
 effectsSource.hidden=true;effectsSource.setAttribute('aria-hidden','true');effectsSource.tabIndex=-1;
 audioButton.title='เสียงและเพลง';audioButton.dataset.gwTip='เสียงและเพลง · ตั้งค่าเพลงประกอบและเสียงเอฟเฟกต์';audioButton.setAttribute('aria-controls','musicPanel');
 const heading=audioPanel.querySelector('header b');if(heading)heading.textContent='เสียงและเพลง';
 const effects=document.createElement('div');effects.className='gwAudioEffects';
 const effectsToggle=document.createElement('button');effectsToggle.id='gwEffectsToggle';effectsToggle.type='button';
 effects.append(effectsToggle);audioPanel.querySelector('.musicControls').after(effects);
 function syncEffects(){const enabled=!!sound;effectsToggle.textContent='เสียงเอฟเฟกต์: '+(enabled?'เปิด':'ปิด');effectsToggle.setAttribute('aria-pressed',String(enabled));}
 effectsToggle.onclick=()=>effectsSource.click();effectsSource.addEventListener('click',syncEffects);audioButton.addEventListener('click',syncEffects);syncEffects();
 function syncAudioLabel(){if(audioButton.getAttribute('aria-label')!=='เสียงและเพลง')audioButton.setAttribute('aria-label','เสียงและเพลง');audioButton.setAttribute('aria-expanded',String(!audioPanel.hidden));}
 new MutationObserver(syncAudioLabel).observe(audioButton,{attributes:true,attributeFilter:['aria-label']});
 new MutationObserver(syncAudioLabel).observe(audioPanel,{attributes:true,attributeFilter:['hidden']});syncAudioLabel();
 // Keep the mobile tray consistent with the single desktop audio button.
 scene.querySelectorAll('[data-phone="music"]').forEach(b=>b.textContent='เสียงและเพลง');
 scene.querySelectorAll('[data-phone="sound"]').forEach(b=>b.hidden=true);
}
const mast=scene.querySelector('.masthead');
// Keep the original embedded game logo intact, including its click handler.
const logo=mast.querySelector('.gameLogo');if(logo&&scene.querySelector('.gwLoginLogo'))scene.querySelector('.gwLoginLogo').src=logo.src;
scene.querySelectorAll('.resourcePlaque .resourceicon').forEach((e,i)=>{e.textContent='';const img=document.createElement('img');img.src='./assets/ui/painted-icons/'+['gold','crystal','wave'][i]+'.webp';img.alt='';img.width=40;img.height=40;img.setAttribute('aria-hidden','true');e.append(img);});
for(const [id,label,key,action]of [['gwAccountButton','บัญชีผู้พิทักษ์','account',()=>GEMWARD_ACCOUNT.open()],['gwRecordsButton','อันดับผู้พิทักษ์','chart',()=>el('scoresBtn').click()]]){const b=document.createElement('button');b.id=id;b.className='iconbtn';b.type='button';b.title=label;b.setAttribute('aria-label',label);b.innerHTML=icon(key);b.onclick=action;mast.querySelector('nav').append(b);}
for(const [id,cls,html] of [
 ['gwCommandBack','',''],['gwCommandTitle','','<strong>กองบัญชาการ</strong><small>WARDEN\'S CAMP</small>'],
 ['gwSkillLabel','gwSectionLabel','สกิลสนาม'],
 ['gwMapCaption','','<b>ป่าผลึกกระซิบ</b><span>WHISPERWOOD · CHAPTER I</span>'],['gwStageDivider','','']]){const e=document.createElement('div');e.id=id;e.className=cls;e.innerHTML=html;scene.append(e);}
const roles={bolt:'ยิงเร็ว · เป้าหมายเดี่ยว',fire:'โจมตีหมู่ · เผาไหม้',frost:'ควบคุม · ชะลอ',storm:'สายฟ้า · ชิ่งเป้า',venom:'พิษ · ทะลุเกราะ',cannon:'ระเบิด · เจาะเกราะ',sniper:'ระยะไกล · สู้บอส',aura:'สนับสนุน · บัฟป้อม'};
el('quickBuild').querySelectorAll('[data-quick]').forEach((b,i)=>{const k=document.createElement('kbd');k.className='gwShortcut';k.textContent=i+1;k.setAttribute('aria-hidden','true');b.append(k);const r=document.createElement('span');r.className='gwRole';r.textContent=roles[b.dataset.quick];b.append(r);b.dataset.gwTip=b.title;b.setAttribute('aria-keyshortcuts',String(i+1));});
el('skillBelt').querySelectorAll('button').forEach(b=>{const n=document.createElement('small');n.className='gwSkillName';n.textContent=({glue:'กาวรากไม้',spikes:'ลวดหนาม',portal:'ประตูมิติ'})[b.dataset.castSkill];b.querySelector('img')?.after(n);});
const pauseArt=el('pauseBtn').querySelector('.hudArt');if(pauseArt){pauseArt.style.display='none';}el('pauseBtn').insertAdjacentHTML('beforeend',icon('pause'));
const auto=el('autoWaveBtn');if(auto){const art=auto.querySelector('.hudArt');if(art){const w=document.createElement('span');w.innerHTML=icon('auto');art.replaceWith(w);} }
// A new camera gutter reserves the entire command rail and build strip.
// Keep the prior camera path on touch-sized windows, including all input mapping.
const previousFit=fitBattlefield;
fitBattlefield=function(){
 if(innerWidth<=1100||innerHeight<=600)return previousFit();
 const width=Math.min(innerWidth,innerHeight*1.6);
 scene.style.width='100vw';scene.style.height='100dvh';
 const c=el('map');c.style.width=width+'px';c.style.height=width/1.6+'px';c.style.left=innerWidth/2+'px';c.style.top=innerHeight/2+'px';
};
window.addEventListener('resize',()=>requestAnimationFrame(fitBattlefield));fitBattlefield();
// Online ranking belongs in the records window, outside the battle commands.
const records=el('scoresmodal')?.firstElementChild;if(records&&el('championHud'))records.insertBefore(el('championHud'),el('scoreList'));
// Keep secondary presentation settings available without dominating the restart flow.
const motion=el('towerMotionControls');if(motion){const details=document.createElement('details');details.className='gwDisplaySettings';details.innerHTML='<summary>การแสดงผลและการเคลื่อนไหว</summary>';el('resumeBtn').after(details);details.append(motion);}
const previousUI=ui;ui=function(...args){const result=previousUI(...args);const labels={"BUILD YOUR DEFENSE":"เตรียมแนวป้องกัน","DEFEND THE CRYSTAL":"กำลังปกป้องผลึก","TIME STANDS STILL":"พักการเดินทาง","THE GROVE ENDURES":"ปกป้องป่าสำเร็จ","THE CRYSTAL HAS FALLEN":"ผลึกถูกทำลาย"};const phase=el('phase');if(labels[phase.textContent])phase.textContent=labels[phase.textContent];if(game.running)el('startBtn').textContent='กำลังต่อสู้ · เวฟ '+game.wave;el('pauseBtn').setAttribute('aria-label',paused?'เล่นต่อ':'หยุดชั่วคราว');const img=el('pauseBtn').querySelector('img.gwPainted');if(img)img.src='./assets/ui/painted-icons/'+(paused?'play':'pause')+'.webp';return result;};ui();
const previousStart=startWave;startWave=function(...args){const before=game.wave,result=previousStart(...args);if(game.wave!==before)el('wavebanner').textContent='เวฟ '+String(game.wave).padStart(2,'0')+(GW_BALANCE.isBoss(game.wave)?' · บอสกำลังมา':' · ปกป้องหัวใจแห่งป่า');return result;};
// Replace pulsing decorations with contextual information and consistent tooltip behavior.
const tip=document.createElement('div');tip.id='gwTooltip';tip.hidden=true;tip.setAttribute('role','tooltip');scene.append(tip);
let target=null;
function showTip(b){if(!b||!b.title&&!b.dataset.gwTip)return;target=b;tip.textContent=b.title||b.dataset.gwTip;tip.hidden=false;const r=b.getBoundingClientRect(),t=tip.getBoundingClientRect();tip.style.left=Math.max(8,Math.min(innerWidth-t.width-8,r.left+r.width/2-t.width/2))+'px';tip.style.top=Math.max(8,(r.top>t.height+18?r.top-t.height-10:Math.min(innerHeight-t.height-8,r.bottom+10)))+'px';}
scene.addEventListener('pointerover',e=>{const b=e.target.closest('#quickBuild button,.masthead button,#cockpitDock button');if(b)showTip(b);});
scene.addEventListener('pointerout',e=>{if(target&&!target.contains(e.relatedTarget)){tip.hidden=true;target=null;}});
scene.addEventListener('focusin',e=>{if(e.target.matches('#quickBuild button,.masthead button,#cockpitDock button'))showTip(e.target);});
scene.addEventListener('focusout',()=>{tip.hidden=true;});
scene.addEventListener('pointerdown',()=>{tip.hidden=true;});
// Dialog focus management: opening a menu focuses its close/action control,
// Tab stays inside it, Escape returns to the previous triggering control.
let dialog=null,returnFocus=null;
function dialogChanged(){const next=[...scene.querySelectorAll('.modal.show')].filter(e=>!e.hidden).at(-1)||null;if(next===dialog)return;if(next){if(!dialog)returnFocus=document.activeElement;dialog=next;requestAnimationFrame(()=>{const focus=next.querySelector('button[id^=close],.closebtn,input:not([type=password]),button:not(:disabled)');focus?.focus({preventScroll:true});});}else{dialog=null;if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});returnFocus=null;}}
const observer=new MutationObserver(dialogChanged);scene.querySelectorAll('.modal').forEach(m=>observer.observe(m,{attributes:true,attributeFilter:['class','hidden']}));
document.addEventListener('keydown',e=>{if(e.key==='Tab'&&dialog){const all=[...dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')].filter(e=>e.getClientRects().length&&!e.closest('[hidden]'));if(!all.length)return;const first=all[0],last=all.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
// One normal-flow rail keeps commands, Node progress and an equipped companion apart.
// display:contents below the desktop breakpoint preserves the original touch layout.
const commandRail=document.createElement('aside');commandRail.id='gwCommandRail';commandRail.setAttribute('aria-label','กองบัญชาการและสหาย');
const commandPanel=document.createElement('div');commandPanel.id='gwCommandPanel';
scene.append(commandRail);commandRail.append(commandPanel);
for(const id of ['gwCommandBack','gwCommandTitle','nodeEarnHud']){const node=el(id);if(node)commandPanel.append(node);}
let commandLayoutFrame=0;
function syncCommandRail(){
 commandLayoutFrame=0;
 if(!matchMedia('(min-width:1101px) and (min-height:601px)').matches)return;
 const dock=el('cockpitDock'),pet=el('petCompanion');
 if(dock&&dock.parentElement!==commandPanel)commandPanel.insertBefore(dock,el('nodeEarnHud'));
 if(pet&&pet.parentElement!==commandRail)commandRail.append(pet);
}
function scheduleCommandRail(){if(!commandLayoutFrame)commandLayoutFrame=requestAnimationFrame(syncCommandRail);}
// The original mobile adapters restore these nodes to scene anchors on resize.
// Run after those adapters and leave their touch tray ownership unchanged.
window.addEventListener('resize',scheduleCommandRail);
document.addEventListener('fullscreenchange',scheduleCommandRail);
new MutationObserver(records=>{if(records.some(r=>[...r.addedNodes].some(n=>n.id==='cockpitDock'||n.id==='petCompanion')))scheduleCommandRail();}).observe(scene,{childList:true});
syncCommandRail();
// Public read-only diagnostics used by the QA checklist.
window.GEMWARD_GUI={name:'Moonlit Expedition',camera:()=>{const r=el('map').getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};}};
dialogChanged();
})();
