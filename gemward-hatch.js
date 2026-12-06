/* GEMWARD: Grove Awakening. Presentation only; the server owns egg and reward state. */
(()=>{
 'use strict';
 const modal=document.getElementById('petHatchModal');
 if(!modal||window.GEMWARD_HATCH)return;
 const box=modal.querySelector('.hatchBox'),finish=document.getElementById('finishHatch');
 const asset=new URL('./assets/ui/hatch/grove-egg.webp',document.currentScript.src).href;
 const eggImage=new Image();eggImage.src=asset;eggImage.decoding='async';
 let motion='auto';try{motion=localStorage.getItem('gemward.hatch.motion')||'auto';}catch{}
 const systemSoft=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
 const soft=()=>motion==='soft'||(motion==='auto'&&systemSoft());
 box.innerHTML=`
  <header class="hatchHeader"><div><small>GROVE AWAKENING</small><span id="hatchKind">พิธีปลุกสหาย</span></div><button type="button" id="hatchMotion" aria-pressed="false"></button></header>
  <div class="hatchHeading"><span id="hatchRarity" hidden></span><h2 id="hatchTitle">ไข่ปริศนาแห่งพงไพร</h2><p id="hatchCaption">สหายตัวใหม่กำลังรอคุณอยู่</p></div>
  <div id="hatchStage" data-phase="ready">
   <div class="hatchStars" aria-hidden="true"></div><div class="hatchHalo" aria-hidden="true"></div>
   <div class="hatchOrbit hatchOrbitOuter" aria-hidden="true"></div><div class="hatchOrbit hatchOrbitInner" aria-hidden="true"></div>
   <div class="hatchFloor" aria-hidden="true"></div><div class="hatchBeam" aria-hidden="true"></div>
   <div class="hatchEggWrap" aria-hidden="true"><img class="hatchEggWhole" src="${asset}" alt="" draggable="false">
    <svg class="hatchCracks" viewBox="0 0 100 100"><path d="M48 20 52 32 45 39 55 48 48 59 56 68 50 83 M55 48 66 43 73 48 M48 59 35 56 29 63 M52 32 65 29"/></svg>
   </div>
   <div class="hatchShell hatchShellLeft" aria-hidden="true"><img src="${asset}" alt="" draggable="false"></div>
   <div class="hatchShell hatchShellRight" aria-hidden="true"><img src="${asset}" alt="" draggable="false"></div>
   <div class="hatchBurst" aria-hidden="true"></div><div class="hatchMotes" aria-hidden="true"></div>
   <div id="hatchPet"></div><div class="hatchRewardSeal" aria-hidden="true"></div>
  </div>
  <div class="hatchSuspense"><p id="hatchPhaseText" role="status" aria-live="polite">กำลังปลุกพลังแห่งป่า…</p><div class="hatchProgress" aria-hidden="true"><i></i><i></i><i></i></div><button type="button" id="skipHatch">เปิดดูเลย <span>Esc</span></button></div>
  <div id="hatchText" class="hatchRewardDetails" hidden></div><div class="hatchFooter"><small id="hatchSaved" hidden>สหายถูกบันทึกในคลังแล้ว</small><div id="hatchActionSlot"></div></div>`;
 box.querySelector('#hatchActionSlot').append(finish);
 finish.textContent='เปิดคลังสหาย';finish.disabled=true;
 const $=id=>document.getElementById(id),stage=$('hatchStage');
 let session=null,serial=0;
 const parts={egg:box.querySelector('.hatchEggWrap'),cracks:box.querySelector('.hatchCracks'),left:box.querySelector('.hatchShellLeft'),right:box.querySelector('.hatchShellRight'),halo:box.querySelector('.hatchHalo'),beam:box.querySelector('.hatchBeam'),burst:box.querySelector('.hatchBurst'),pet:$('hatchPet'),seal:box.querySelector('.hatchRewardSeal')};
 const particles=box.querySelector('.hatchMotes');
 for(let i=0;i<36;i++){const p=document.createElement('i');p.style.setProperty('--n',i);particles.append(p);}
 const motionButton=$('hatchMotion');
 function motionLabel(){motionButton.textContent=soft()?'การเคลื่อนไหว: นุ่มนวล':'การเคลื่อนไหว: เต็ม';motionButton.setAttribute('aria-pressed',String(soft()));motionButton.title='เลือกจังหวะนุ่มนวล หรือแอนิเมชันฟักไข่เต็มรูปแบบ';}
 motionButton.onclick=()=>{motion=soft()?'full':'soft';try{localStorage.setItem('gemward.hatch.motion',motion);}catch{}motionLabel();if(session&&!session.done)reveal(session,true);};motionLabel();
 function animate(s,element,frames,options){
  if(!element?.animate)return null;
  const a=element.animate(frames,{fill:'both',...options});s.animations.push(a);return a;
 }
 function later(s,fn,delay){const timer=setTimeout(()=>{if(session===s&&!s.closed)fn();},delay);s.timers.push(timer);return timer;}
 function clear(s){s.timers.forEach(clearTimeout);s.timers=[];s.animations.forEach(a=>a.cancel());s.animations=[];}
 function cue(s,hz,seconds=.09){try{s.data.chime?.(hz,seconds);}catch{}}
 function phase(s,key,text){stage.dataset.phase=key;$('hatchPhaseText').textContent=text;s.phase=key;}
 function result(s){
  const d=s.data,tier=Math.max(0,Math.min(4,Number(d.tier)||0));
  modal.style.setProperty('--hatch-color',d.color||'#b8d9bf');
  modal.dataset.rarity=String(tier);
  $('hatchRarity').textContent=d.tierName||['Common','Uncommon','Rare','Epic','Legendary'][tier];$('hatchRarity').hidden=false;
  $('hatchTitle').textContent=d.name||'สหายแห่งพงไพร';
  $('hatchCaption').textContent=['สหายคนใหม่ของแนวป้องกัน','พลังแห่งป่าตอบรับคุณแล้ว','ค้นพบสหายหายาก','พลังอันยิ่งใหญ่ตื่นขึ้น','ตำนานบทใหม่เริ่มต้นขึ้น'][tier];
  $('hatchText').innerHTML=d.detailsHTML||'';$('hatchText').hidden=false;
  $('hatchSaved').hidden=false;finish.disabled=false;
  $('skipHatch').hidden=true;
  phase(s,'revealed','พบสหายใหม่แล้ว');
  finish.setAttribute('aria-label','เปิดคลังสหาย · '+(d.name||'สหายใหม่'));
 }
 function reveal(s,skipped=false){
  if(session!==s||s.done)return;
  s.done=true;clear(s);result(s);
  const gentle=soft()||skipped;
  animate(s,parts.pet,gentle?[{opacity:0,transform:'scale(.94)'},{opacity:1,transform:'scale(1)'}]:[{opacity:0,transform:'translateY(35px) scale(.45)',filter:'brightness(1.8)'},{opacity:1,transform:'translateY(-8px) scale(1.06)',filter:'brightness(1.15)',offset:.7},{opacity:1,transform:'translateY(0) scale(1)',filter:'brightness(1)'}],{duration:gentle?420:850,easing:'cubic-bezier(.18,.8,.22,1)'});
  animate(s,$('hatchTitle'),[{opacity:0,transform:'translateY(9px)'},{opacity:1,transform:'translateY(0)'}],{duration:480,delay:gentle?0:180});
  animate(s,$('hatchText'),[{opacity:0},{opacity:1}],{duration:450,delay:gentle?100:350});
  if(!gentle){
   animate(s,parts.halo,[{opacity:.25,transform:'scale(.5)'},{opacity:.9,transform:'scale(1.15)',offset:.35},{opacity:.55,transform:'scale(1)'}],{duration:1250});
   animate(s,parts.seal,[{opacity:0,transform:'rotate(-25deg) scale(.7)'},{opacity:.8,transform:'rotate(0) scale(1)'}],{duration:1300,easing:'ease-out'});
   animate(s,parts.pet,[{transform:'translateY(0)'},{transform:'translateY(-7px)'},{transform:'translateY(0)'}],{duration:3600,delay:850,iterations:Infinity,easing:'ease-in-out'});
  }
  cue(s,640+Number(s.data.tier||0)*85,.16);
  if(!gentle)later(s,()=>cue(s,960+Number(s.data.tier||0)*80,.18),170);
  s.resolve({revealed:true,skipped});
  if(modal.contains(document.activeElement)&&!document.hidden)finish.focus({preventScroll:true});
 }
 function release(){
  const s=session;if(!s)return;clear(s);s.closed=true;if(!s.done)s.resolve({revealed:false,closed:true});session=null;
 }
 function shatter(s){
  phase(s,'opening','สหายของคุณกำลังปรากฏ…');
  modal.style.setProperty('--hatch-color',s.data.color||'#b8d9bf');
  animate(s,parts.egg,[{opacity:1},{opacity:0}],{duration:80});
  for(const [element,x,angle]of [[parts.left,-125,-32],[parts.right,125,32]])animate(s,element,[{opacity:1,transform:'translate(0,0) rotate(0)'},{opacity:1,transform:`translate(${x*.65}px,-22px) rotate(${angle*.5}deg)`,offset:.35},{opacity:0,transform:`translate(${x}px,95px) rotate(${angle}deg)`}],{duration:750,easing:'cubic-bezier(.2,.65,.5,1)'});
  animate(s,parts.burst,[{opacity:0,transform:'scale(.3)'},{opacity:.55,transform:'scale(.9)',offset:.25},{opacity:0,transform:'scale(1.7)'}],{duration:800,easing:'ease-out'});
  particles.querySelectorAll('i').forEach((p,i)=>{const angle=i*2.39996,radius=90+(i%7)*13;animate(s,p,[{opacity:0,transform:'translate(0,0) scale(.3)'},{opacity:.9,offset:.12},{opacity:0,transform:`translate(${Math.cos(angle)*radius}px,${Math.sin(angle)*radius*.72-30}px) scale(.2)`}],{duration:850+(i%5)*110,delay:i%4*35,easing:'cubic-bezier(.12,.6,.3,1)'});});
  later(s,()=>reveal(s),650);
 }
 function play(data){
  if(session&&!session.done)return session.promise;
  release();const s={id:++serial,data,done:false,closed:false,phase:'ready',animations:[],timers:[]};
  s.promise=new Promise(resolve=>{s.resolve=resolve;});session=s;
  modal.style.setProperty('--hatch-color','#afe8d0');delete modal.dataset.rarity;
  $('hatchKind').textContent=data.kind==='gift'?'ไข่ของขวัญแห่งพงไพร':'ไข่ปริศนาแห่งพงไพร';
  $('hatchTitle').textContent='ไข่กำลังตื่น…';$('hatchCaption').textContent='ฟังเสียงหัวใจเล็ก ๆ ภายใน';
  $('hatchRarity').hidden=true;$('hatchText').hidden=true;$('hatchText').replaceChildren();$('hatchSaved').hidden=true;$('skipHatch').hidden=false;finish.disabled=true;
  $('hatchPet').replaceChildren();const pet=new Image();pet.src=data.image;pet.alt=data.name||'สหายใหม่';pet.decoding='async';pet.draggable=false;$('hatchPet').append(pet);
  const labels=box.querySelectorAll('.hatchProgress i');labels.forEach(e=>e.className='');
  phase(s,'awakening','กำลังปลุกพลังแห่งพงไพร…');
  if(soft()){
   animate(s,parts.egg,[{opacity:0,transform:'scale(.97)'},{opacity:1,transform:'scale(1)'}],{duration:450});
   later(s,()=>phase(s,'listening','สหายกำลังลืมตา…'),500);
   later(s,()=>reveal(s,true),1200);
  }else{
   animate(s,parts.egg,[{opacity:0,transform:'translateY(-26px) scale(.9)'},{opacity:1,transform:'translateY(0) scale(1)'}],{duration:650,easing:'cubic-bezier(.18,.75,.25,1)'});
   animate(s,parts.halo,[{opacity:.15,transform:'scale(.75)'},{opacity:.5,transform:'scale(1)'},{opacity:.15,transform:'scale(.75)'}],{duration:2200,iterations:Infinity,easing:'ease-in-out'});
   for(const [i,ring]of [...box.querySelectorAll('.hatchOrbit')].entries())animate(s,ring,[{transform:`rotate(${i?360:0}deg)`},{transform:`rotate(${i?0:360}deg)`}],{duration:i?14000:21000,iterations:Infinity,easing:'linear'});
   later(s,()=>{
    phase(s,'listening','มีบางอย่างกำลังขยับ…');cue(s,290,.09);
    animate(s,parts.egg,[{transform:'rotate(0)'},{transform:'rotate(-5deg)',offset:.18},{transform:'rotate(5deg)',offset:.36},{transform:'rotate(-3deg)',offset:.5},{transform:'rotate(0)',offset:.65},{transform:'rotate(0)'}],{duration:1150,iterations:2,easing:'ease-in-out'});
   },700);
   later(s,()=>{
    phase(s,'cracking','เปลือกไข่เริ่มมีรอยร้าว…');cue(s,410,.08);
    animate(s,parts.cracks,[{opacity:0,strokeDashoffset:160},{opacity:.85,strokeDashoffset:0}],{duration:1300,easing:'ease-in'});
    animate(s,parts.beam,[{opacity:0,transform:'scaleY(.3)'},{opacity:.6,transform:'scaleY(1)'}],{duration:1300});
   },2350);
   later(s,()=>{
    phase(s,'holding','อีกนิดเดียว…');cue(s,520,.09);
    animate(s,parts.egg,[{transform:'scale(1)'},{transform:'scale(1.045)'},{transform:'scale(.98)'}],{duration:650,easing:'ease-in-out'});
   },3550);
   later(s,()=>shatter(s),4150);
  }
  // Missing animation support or an interrupted timeline must never hide an earned pet.
  later(s,()=>reveal(s,true),7000);
  return s.promise;
 }
 $('skipHatch').onclick=()=>{if(session)reveal(session,true);};
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&session&&!session.done&&modal.classList.contains('show')){e.preventDefault();e.stopImmediatePropagation();reveal(session,true);}},true);
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&session&&!session.done)reveal(session,true);});
 new MutationObserver(()=>{if(!modal.classList.contains('show'))release();}).observe(modal,{attributes:true,attributeFilter:['class']});
 window.GEMWARD_HATCH=Object.freeze({play,skip:()=>{if(session)reveal(session,true);},state:()=>({phase:session?.phase||'idle',active:!!session&&!session.done,animations:session?.animations.filter(a=>a.playState==='running').length||0,motion:soft()?'soft':'full'})});
})();
