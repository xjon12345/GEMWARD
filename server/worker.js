const RELEASE_VERSION=52;
// GEMWARD balance.js — standalone, no deps. All tunables live in T.
(function () {
  const T = {
    waves: 20, startGold: 380, lives: 25, pathLen: 1900, baseSpeed: 45,
    hpLinear: 0.19, hpQuad: 0.012,       // hp mult = polynomial growth × visible late-wave ramp
    armorPerWave: 0.5,                  // flat armor added per wave to armored/boss
    rewardGrowth: 0.035,                 // reward mult = 1 + g(w-1), slower than HP on purpose
    countBase: 7, countPerWave: 1.6,     // enemies per wave before difficulty
    intervalStart: 1.0, intervalMin: 0.38, intervalStep: 0.03,
    bonusBase: 20, bonusPerWave: 4, bossBonusMin: 80,
    sellRate: 0.7,                       // < 1 always → selling can never create gold
    upgradeMult: [0.75, 1.15],           // L1→L2, L2→L3 as fraction of base cost
    maxLevel: 3,
  };
  const KINDS = {
    //        hp   speed armor reward leak regen resistSlow
    grunt:   [ 52, 45,   0,    5,     1,   0,    0   ],
    runner:  [ 34, 80,   0,    5,     1,   0,    0.3 ],
    armored: [110, 34,   5,    9,     2,   0,    0.1 ],
    swarm:   [ 16, 56,   0,    1,     1,   0,    0   ],
    shaman:  [ 80, 40,   1,   11,     2,   6,    0.2 ], // regen hp/s; game may apply it as aura to neighbours
    boss:    [640, 30,   4,  110,     5,   4,    0.5 ],
  };
  const DIFF = {
    easy:   { hp: 0.72, speed: 0.95, count: 0.90, reward: 1.15, startGold: 480, lives: 30, sellRate: 0.80, bonus: 1.2 },
    normal: { hp: 1.00, speed: 1.00, count: 1.00, reward: 1.00, startGold: 380, lives: 25, sellRate: 0.70, bonus: 1.0 },
    hard:   { hp: 1.30, speed: 1.07, count: 1.18, reward: 0.92, startGold: 380, lives: 20, sellRate: 0.60, bonus: 0.95 },
  };
  const D = (d) => DIFF[d] || DIFF.normal;
  const clampW = (w) => Math.max(1, Math.min(T.waves, w | 0));
  const isBoss = (w) => w % 5 === 0;

  function enemyStats(wave, kind, difficulty) {
    const w = clampW(wave), d = D(difficulty), k = KINDS[kind] || KINDS.grunt, n = w - 1;
    const lateRamp = 1 + Math.max(0,w-8)*0.045;
    const hpMult = (1 + T.hpLinear * n + T.hpQuad * n * n) * d.hp * lateRamp;
    const armored = kind === 'armored' || kind === 'boss';
    return {
      kind: KINDS[kind] ? kind : 'grunt',
      hp: Math.round(k[0] * hpMult * (kind === 'boss' ? 1 + 0.06 * (w / 5 - 1) : 1)),
      speed: +(k[1] * d.speed * (1 + 0.004 * n)).toFixed(1),       // +7.6% by w20
      armor: +(k[2] + (armored ? T.armorPerWave * n : 0)).toFixed(1), // flat dmg reduction, min 20% dmg dealt
      reward: Math.max(1, Math.round(k[3] * (1 + T.rewardGrowth * n) * d.reward)),
      leak: k[4],
      regen: +(k[5] * Math.sqrt(hpMult)).toFixed(1),
      resistSlow: k[6],
    };
  }

  // Unlock schedule: [kind, firstWave, weight]
  const UNLOCK = [['grunt', 1, 5], ['swarm', 2, 2], ['runner', 3, 3], ['armored', 5, 3], ['shaman', 8, 1.5]];
  const LABELS = { 1: 'Tutorial: Grunts', 2: 'Swarm', 3: 'Runners!', 5: 'BOSS + Armor', 8: 'Shamans heal' };

  function wavePlan(wave, difficulty) {
    const w = clampW(wave), d = D(difficulty);
    const pool = UNLOCK.filter((u) => w >= u[1]);
    let count = Math.round((T.countBase + T.countPerWave * (w - 1)) * d.count);
    if (w === 1) count = Math.min(count, 6);                     // gentle opener
    const enemies = [];
    const total = pool.reduce((s, u) => s + u[2], 0);
    for (const [kind, first, wt] of pool) {
      let c = Math.round((count * wt) / total);
      if (w === first && kind !== 'grunt') c = Math.max(2, Math.min(c, 4)); // intro = small taste
      if (kind === 'swarm') c *= 3;                               // swarm comes in packs
      for (let i = 0; i < c; i++) enemies.push(kind);
    }
    // deterministic interleave so mixes aren't clumped (no RNG → reproducible sims)
    const mixed = [];
    const buckets = {};
    enemies.forEach((k) => (buckets[k] = buckets[k] || []).push(k));
    while (mixed.length < enemies.length)
      for (const k in buckets) if (buckets[k].length) mixed.push(buckets[k].pop());
    if (isBoss(w)) for (let i = 0; i < (w >= 20 ? 2 : 1); i++) mixed.push('boss'); // 1,1,1,2 bosses last
    const interval = Math.max(T.intervalMin, T.intervalStart - T.intervalStep * (w - 1));
    let bonus = Math.round((T.bonusBase + T.bonusPerWave * w) * d.bonus);
    if (isBoss(w)) bonus = Math.max(bonus, Math.round(T.bossBonusMin * d.bonus));
    const label = `Wave ${w}` + (LABELS[w] ? ': ' + LABELS[w] : isBoss(w) ? ': BOSS' : '');
    return { enemies: mixed, interval: +interval.toFixed(2), bonus, label };
  }

  // level = current level (1 or 2). Returns cost to go to level+1, Infinity if maxed.
  function upgradeCost(baseCost, level) {
    if (level >= T.maxLevel) return Infinity;
    return Math.round((baseCost * T.upgradeMult[level - 1]) / 5) * 5;
  }
  // Refund is always < spent, so build→sell loops lose gold (no pumping).
  function sellRefund(totalSpent, difficulty) {
    return Math.floor(totalSpent * (difficulty ? D(difficulty).sellRate : T.sellRate));
  }
  // Damage after flat armor: never below 20% so no enemy becomes unkillable (anti-softlock).
  function armorDamage(dmg, armor, pierce) {
    const a = pierce ? armor * 0.25 : armor;
    return Math.max(dmg * 0.2, dmg - a);
  }

  globalThis.GW_BALANCE = {
    T, KINDS, DIFF, difficulty: DIFF,
    enemyStats, wavePlan, upgradeCost, sellRefund, armorDamage, isBoss,
    // UI aliases; retain the supplied model's native units (flat armor and hp/s).
    difficulties: Object.fromEntries(Object.entries(DIFF).map(([id,d]) => [id,{...d,start:d.startGold,name:{easy:'สำรวจ',normal:'ผู้พิทักษ์',hard:'ฝันร้าย'}[id]}])),
    kinds: KINDS,
  };
})();

;
/* Deterministic simulation. Rendering and DOM are deliberately outside this module. */
(function(root){
const B=root.GW_BALANCE;
const TOWERS={
 bolt:{name:'เรนเจอร์',en:'RANGER',icon:'➶',color:'#e8cf89',cost:80,damage:16,cooldown:.60,range:125,type:'physical',desc:'ลูกศรยิงเร็ว · ประหยัด เหมาะเก็บตัววิ่ง'},
 fire:{name:'ไพโรแมนเซอร์',en:'PYROMANCER',icon:'♨',color:'#ff9860',cost:115,damage:26,cooldown:1.20,range:120,type:'fire',desc:'ระเบิดหมู่ + เผาไหม้ · รับมือฝูงที่เดินติดกัน'},
 frost:{name:'ฟรอสต์สไปร์',en:'FROST SPIRE',icon:'❄',color:'#9be8f2',cost:90,damage:20,cooldown:.90,range:125,type:'ice',desc:'ชะลอ 42% · ช่วยให้ป้อมอื่นยิงได้นานขึ้น'},
 storm:{name:'เทสล่า',en:'TEMPEST',icon:'ϟ',color:'#d2b4ff',cost:140,damage:24,cooldown:.95,range:125,type:'lightning',desc:'สายฟ้าชิ่ง 3 เป้าหมาย · พลังลดลงทุกครั้งที่ชิ่ง'},
 venom:{name:'สวนพิษ',en:'BLIGHT GARDEN',icon:'☘',color:'#b5de80',cost:110,damage:8,cooldown:.80,range:120,type:'poison',desc:'พิษสะสมสูงสุด 5 ชั้น · ทะลุเกราะ'},
 cannon:{name:'บาสเตียน',en:'BASTION',icon:'✹',color:'#ffc27e',cost:160,damage:60,cooldown:2.30,range:160,type:'physical',desc:'ระเบิดวงกว้าง · เจาะเกราะครึ่งหนึ่ง'},
 sniper:{name:'อายออฟดอว์น',en:'DAWNWATCH',icon:'⌖',color:'#f4dbac',cost:150,damage:85,cooldown:2.00,range:230,type:'physical',desc:'ระยะไกล · เล็งตัวเลือดมาก เหมาะยิงบอส'},
 aura:{name:'อาร์เคนรีเลย์',en:'ARCANE RELAY',icon:'✧',color:'#80efd5',cost:120,damage:0,cooldown:1,range:125,type:'arcane',desc:'ออร่าทำให้ป้อมใกล้เคียงแรงขึ้น 18% · ไม่ยิงเอง'}
};
const SUPPORTS={
 swift:{name:'เร่งร่าย',icon:'»',cost:35,desc:'ยิงเร็ว +30% · ดาเมจ −15%'},focus:{name:'รวมพลัง',icon:'◆',cost:40,desc:'ดาเมจ +40% · ยิงช้าลง 12%'},reach:{name:'สายตาไกล',icon:'⌖',cost:35,desc:'ระยะ +25% · ดาเมจ −10%'},echo:{name:'เสียงสะท้อน',icon:'◈',cost:45,desc:'โอกาสยิงซ้ำ 22% · กระสุนซ้ำแรง 60%'},splash:{name:'แตกกระจาย',icon:'✹',cost:45,desc:'เพิ่มระเบิดรัศมี 28 · ดาเมจ −20%'},chain:{name:'เชื่อมสายฟ้า',icon:'ϟ',cost:50,desc:'ชิ่งเพิ่ม 1 ตัว · ดาเมจ −15%'},execute:{name:'ปลิดชีพ',icon:'†',cost:40,desc:'ดาเมจ +45% เมื่อศัตรูเลือดต่ำกว่า 30%'},frost:{name:'สัมผัสเย็น',icon:'❄',cost:40,desc:'ทุกกระสุนสโลว์ 18% นาน 1 วินาที'},burn:{name:'ประกายไฟ',icon:'♨',cost:40,desc:'กระสุนเผา 8 ดาเมจ/วินาที นาน 3 วินาที'},pierce:{name:'เจาะเกราะ',icon:'↗',cost:45,desc:'มองข้ามเกราะ 60%'},bounty:{name:'นักล่าสมบัติ',icon:'¤',cost:45,desc:'ถ้าป้อมนี้สังหาร ได้ทองเพิ่ม 2 · ดาเมจ −10%'},boss:{name:'ผู้ล่ายักษ์',icon:'♜',cost:50,desc:'ดาเมจต่อบอส +45% · ต่อตัวอื่น −10%'}
};
const BRANCHES=[
 {id:'flame',name:'EMBER',th:'เปลวเพลิง',color:'#ff996d',icon:'♨',nodes:[['embers','ถ่านคุกรุ่น','ดาเมจไฟ +18%'],['wildfire','ไฟป่า','รัศมีไฟ +30%'],['sear','เถ้าถ่าน','เผาไหม้แรง +40%'],['kindle','เชื้อเพลิง','ยิงศัตรูติดไฟแรง +12%'],['eruption','ปะทุ','ระเบิดทุกชนิดกว้าง +15%'],['inferno','INFERNO','ไฟแรง +65% · ยิงช้าลง 25%']]},
 {id:'winter',name:'WINTER',th:'เหมันต์',color:'#92dfed',icon:'❄',nodes:[['cold','ลมหายใจเย็น','น้ำแข็งแรง +20%'],['deepchill','หนาวลึก','ป้อมน้ำแข็งสโลว์เป็น 48%'],['permafrost','เยือกแข็งยาวนาน','ระยะเวลาสโลว์ +45%'],['exposure','เปราะบาง','ตัวติดสโลว์รับดาเมจ +12%'],['iceRange','หอคอยเหมันต์','ระยะป้อมน้ำแข็ง +25%'],['shatter','SHATTER','ตัวติดสโลว์รับดาเมจ +30% · น้ำแข็งแรง −50%']]},
 {id:'tempest',name:'TEMPEST',th:'วายุอัสนี',color:'#c6a4ff',icon:'ϟ',nodes:[['charge','ประจุไฟฟ้า','สายฟ้าแรง +18%'],['conductor','ตัวนำ','ระยะชิ่ง +25%'],['overload','โอเวอร์โหลด','สายฟ้าชิ่งเพิ่ม 1 ตัว'],['surge','กระแสทะยาน','ป้อมสายฟ้ายิงเร็ว +15%'],['resonance','เรโซแนนซ์','พลังชิ่งคงเหลือ 85% แทน 72%'],['stormheart','STORMHEART','ชิ่งเพิ่ม 3 ตัว · ดาเมจแรก −30%']]},
 {id:'blight',name:'BLIGHT',th:'พฤกษาพิษ',color:'#b5d98b',icon:'☘',nodes:[['toxin','สารพิษ','พิษแรง +20%'],['virulence','พิษร้าย','พิษสะสมได้ 7 ชั้น'],['persistence','ฝังราก','พิษอยู่นาน +40%'],['corrosion','กัดกร่อน','พิษลดเกราะ 3 หน่วย'],['harvest','เก็บเกี่ยว','ฆ่าศัตรูติดพิษ ได้ทองเพิ่ม 1'],['plague','PLAGUE','พิษแพร่เมื่อตาย · ป้อมพิษยิงช้าลง 20%']]},
 {id:'steel',name:'STEEL',th:'เหล็กกล้า',color:'#f2ce8d',icon:'➶',nodes:[['sharpen','ลับคม','ดาเมจกายภาพ +15%'],['longbow','ธนูยาว','ระยะกายภาพ +15%'],['siege','ช่างล้อมเมือง','ปืนใหญ่แรง +20%'],['eagle','ตาเหยี่ยว','สไนเปอร์ยิงเร็ว +15%'],['breach','เจาะแนวรับ','กายภาพมองข้ามเกราะ 20%'],['deadeye','DEADEYE','กายภาพแรง +50% · ทุกป้อมระยะ −15%']]},
 {id:'arcane',name:'ARCANE',th:'เวทสัมพันธ์',color:'#82e2cc',icon:'✧',nodes:[['insight','หยั่งรู้','ทุกป้อมแรง +8%'],['reachAll','สัมผัสไกล','ทุกป้อมระยะ +8%'],['haste','จังหวะแห่งเวท','ทุกป้อมยิงเร็ว +8%'],['relay','วงจรสัมพันธ์','ออร่าแรงขึ้นจาก 18% เป็น 28%'],['fortune','โชคลาภ','โบนัสจบเวฟเพิ่ม 15 ทอง'],['conduit','CONDUIT','ป้อมในออร่าแรงเพิ่ม 25% · ป้อมนอกออร่าแรง −10%']]}
];
BRANCHES.push(
 {id:'nature',name:'VERDANT',th:'รากแห่งชีวิต',color:'#89dca0',icon:'❦',nodes:[['roots','รากยึดเหนี่ยว','ระยะเวลาสโลว์ +20%'],['briar','หนามพิษ','กระสุนป้อมพิษสโลว์ 10% นาน 1 วินาที'],['sap','ตัดท่อน้ำเลี้ยง','ศัตรูติดพิษฟื้นเลือดลดลง 40%'],['germinate','ฝังเชื้อ','ระยะเวลาเผาไหม้และพิษ +25%'],['verdant','พุ่มพลัง','ระยะออร่า +20%'],['overgrowth','OVERGROWTH','ศัตรูติดพิษหรือสโลว์รับดาเมจ +15% · ป้อมพิษยิงช้าลง 15%']]},
 {id:'fortunePath',name:'FORTUNE',th:'การค้าผลึก',color:'#e8ce78',icon:'¤',nodes:[['reclaim','แยกชิ้นส่วน','ขายป้อมคืนทองเพิ่ม 10 จุดเปอร์เซ็นต์ สูงสุด 90%'],['thrifty','ช่างประหยัด','ค่าอัปเกรดป้อมลดลง 10%'],['prospect','นักสำรวจ','ทุกการสังหารให้ทองเพิ่ม 1'],['interest','กองคลัง','โบนัสทองจบเวฟเพิ่ม 10%'],['salvage','เจียระไน','ค่าติดตั้ง Gem ลดลง 15% · ถอดคืนตามที่จ่ายจริง'],['goldenage','GOLDEN AGE','โบนัสจบเวฟ +30 ทอง · ทุกป้อมทำดาเมจลดลง 12%']]},
 {id:'precision',name:'HUNT',th:'วิถีนักล่า',color:'#e0bca3',icon:'⌖',nodes:[['steady','ยืนให้มั่น','ระยะเรนเจอร์และสไนเปอร์ +10%'],['puncture','ตอกลิ่ม','โจมตีกายภาพลดเกราะสะสมได้ 3 หน่วย'],['cull','ล่าตัวเจ็บ','ศัตรูเลือดต่ำกว่า 20% รับดาเมจเพิ่ม 20%'],['hunter','นักล่าบอส','ทุกป้อมทำดาเมจต่อบอสเพิ่ม 15%'],['mark','เป้าหมายร่วม','สไนเปอร์ทำเครื่องหมาย 2 วินาที · ทุกป้อมโจมตีเป้าหมายแรงขึ้น 10%'],['assassin','DEATH MARK','กายภาพมีโอกาสคริติคอล 25% ที่ 1.75 เท่า · ระยะกายภาพลด 10%']]},
 {id:'void',name:'ECLIPSE',th:'เวทคราส',color:'#c49de1',icon:'☾',nodes:[['spark','สะท้อนเวท','Gem เสียงสะท้อนยิงซ้ำเพิ่มจาก 22% เป็น 30%'],['entropy','แนวรับสุดท้าย','โจมตีศัตรูที่เดินพ้น 70% ของเส้นทางแรงขึ้น 10%'],['fracture','แตกร้าว','วงระเบิดกว้างขึ้น 15% · ดาเมจของป้อมระเบิดลดลง 5%'],['leech','ฟื้นหัวใจป่า','ทุก 50 การสังหาร ฟื้นเลือดผลึก 1 หน่วย ไม่เกินค่าสูงสุด'],['aftershock','ประจุตกค้าง','สายฟ้าชิ่งทำให้ศัตรูรับดาเมจเพิ่ม 8% นาน 1.5 วินาที'],['eclipse','ECLIPSE','ป้อมใส่ Gem ครบ 2 เม็ดแรงขึ้น 25% · ป้อมที่ใส่ไม่ครบแรงลดลง 10%']]}
);
const NODES=BRANCHES.flatMap(b=>b.nodes.map((n,i)=>({id:n[0],name:n[1],desc:n[2],branch:b.id,color:b.color,tier:i,requires:i===0?[]:i===1||i===2?[b.nodes[0][0]]:i>=4?[b.nodes[i-1][0]]:[],requiresAny:i===3?[b.nodes[1][0],b.nodes[2][0]]:[],keystone:i===5})));
const PATH=[[-30,175],[170,175],[170,430],[430,430],[430,220],[715,220],[715,480],[1010,480]];
const PADS=[[100,120],[100,240],[235,255],[100,345],[240,365],[250,495],[350,365],[365,495],[365,275],[495,300],[505,155],[625,155],[640,300],[790,300],[650,410],[820,415]];
const length=PATH.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p[0]-PATH[i][0],p[1]-PATH[i][1]),0);
function position(d){let remain=d;for(let i=0;i<PATH.length-1;i++){let a=PATH[i],b=PATH[i+1],l=Math.hypot(b[0]-a[0],b[1]-a[1]);if(remain<=l)return {x:a[0]+(b[0]-a[0])*remain/l,y:a[1]+(b[1]-a[1])*remain/l};remain-=l;}return {x:1010,y:480};}
class Game{
 constructor(difficulty='normal',seed=71){this.difficulty=B.difficulties[difficulty]?difficulty:'normal';const d=B.difficulties[this.difficulty];this.gold=d.start;this.lives=d.lives;this.maxLives=d.lives;this.wave=0;this.points=0;this.nodeAwards=0;this.nodes=new Set;this.positions=PADS.map(p=>[...p]);this.towers=Array(PADS.length).fill(null);this.enemies=[];this.effects=[];this.pending=[];this.spawnClock=0;this.running=false;this.invincible=false;this.ended=false;this.won=false;this.kills=0;this.elapsed=0;this.seed=seed;this.nextId=1;this.revision=0;this.combatTime=0;this.waveTime=0;this.nextTowerId=1;this.towerArchive=[];this.stats={damage:0,leaked:0,spent:0};this.lastMessage='เลือกป้อมจากแถบด้านล่าง แล้วคลิกวงแหวนบนสนาม';}
 random(){this.seed=(this.seed*1664525+1013904223)>>>0;return this.seed/4294967296;}
 has(id){return this.nodes.has(id);}
 canUnlock(node){return node.requires.every(id=>this.has(id))&&(!node.requiresAny.length||node.requiresAny.some(id=>this.has(id)));}
 upgradePrice(i){const t=this.towers[i];return t?Math.max(1,Math.round(B.upgradeCost(TOWERS[t.type].cost,t.level)*(this.has('thrifty')?.9:1))):Infinity;}
 supportCost(id){return Math.round(SUPPORTS[id].cost*(this.has('salvage')?.85:1));}
 sellPrice(i){const t=this.towers[i];return t?Math.floor(t.spent*Math.min(.9,B.difficulties[this.difficulty].sellRate+(this.has('reclaim')?.1:0))):0;}
 waveBonus(){return Math.round(this.plan.bonus*(this.has('interest')?1.1:1))+(this.has('fortune')?15:0)+(this.has('goldenage')?30:0);}
 recordDamage(t,amount){t.damage+=amount;t.waveDamage+=amount;const time=Math.floor(this.combatTime*10)/10,b=t.buckets[t.buckets.length-1];if(b&&b.time===time)b.amount+=amount;else t.buckets.push({time,amount});while(t.buckets.length&&this.combatTime-t.buckets[0].time>5)t.buckets.shift();}
 damageRanking(sort='dps'){const records=[...this.towers.filter(Boolean),...this.towerArchive];return records.map(t=>{while(t.buckets.length&&this.combatTime-t.buckets[0].time>5)t.buckets.shift();const recent=t.buckets.reduce((sum,b)=>sum+b.amount,0),dps=this.running&&!t.sold?recent/Math.max(.1,Math.min(5,this.waveTime)):0;return {id:t.id,slot:t.slot,type:t.type,level:t.level,damage:t.damage,waveDamage:t.waveDamage,kills:t.kills,dps,sold:!!t.sold};}).sort((a,b)=>(sort==='total'?b.damage-a.damage:sort==='wave'?b.waveDamage-a.waveDamage:b.dps-a.dps)||b.damage-a.damage||a.id-b.id);}

 event(kind,data={}){this.effects.push({kind,life:kind==='death'?.55:.28,max:kind==='death'?.55:.28,...data});if(this.effects.length>160)this.effects.shift();}
 message(s){this.lastMessage=s;this.revision++;}
 totalTowerLimit(){return 20+Math.max(0,Math.min(5,this.petUpgrades?.totalExtra||0));}
 typeLimit(type){return 6+Math.max(0,Math.min(8,this.petUpgrades?.typeExtra?.[type]||0));}
 typeCount(type,except=-1){return this.towers.filter((t,i)=>i!==except&&t?.type===type).length;}
 build(i,type){if(this.typeCount(type)>=this.typeLimit(type)){this.message("ป้อมชนิดนี้ครบ "+this.typeLimit(type)+" ป้อมแล้ว");return false;}if(this.ended||!TOWERS[type]||!this.positions[i]||this.towers[i])return false;let cost=TOWERS[type].cost;if(this.gold<cost){this.message('ทองไม่พอสำหรับป้อมนี้');return false;}this.gold-=cost;this.stats.spent+=cost;this.towers[i]={id:this.nextTowerId++,slot:i,type,level:1,supports:[],supportPaid:{},spent:cost,targetMode:type==='sniper'?'strongest':'first',cd:.1,damage:0,waveDamage:0,buckets:[],kills:0,angle:0,flash:0};this.event('build',{...{x:this.positions[i][0],y:this.positions[i][1]},color:TOWERS[type].color});this.message('สร้าง '+TOWERS[type].name+' แล้ว · ใส่ตัวเสริมได้ 2 ช่อง');return true;}
 upgrade(i){const t=this.towers[i];if(!t||t.level>=3||this.ended)return false;let cost=this.upgradePrice(i);if(this.gold<cost)return false;this.gold-=cost;t.spent+=cost;this.stats.spent+=cost;t.level++;this.event('build',{x:this.positions[i][0],y:this.positions[i][1],color:'#ffdf94'});this.message('อัปเกรดเป็นระดับ '+t.level);return true;}
 socket(i,id){const t=this.towers[i];if(!t||!SUPPORTS[id]||this.running||this.ended||t.supports.includes(id)||t.supports.length>=2)return false;if(t.type==='aura'&&id!=='reach')return false;const cost=this.supportCost(id);if(this.gold<cost)return false;this.gold-=cost;t.spent+=cost;this.stats.spent+=cost;t.supports.push(id);t.supportPaid[id]=cost;this.message('เชื่อม '+SUPPORTS[id].name+' แล้ว');return true;}
 unsocket(i,id){const t=this.towers[i];if(!t||this.running||this.ended||!t.supports.includes(id))return false;t.supports=t.supports.filter(s=>s!==id);const paid=t.supportPaid[id]??SUPPORTS[id].cost;t.spent-=paid;this.gold+=paid;delete t.supportPaid[id];this.message('ถอดตัวเสริม คืนค่าติดตั้งเต็มจำนวน');return true;}
 sell(i){let t=this.towers[i];if(!t||this.running||this.ended)return false;this.gold+=this.sellPrice(i);t.sold=true;this.towerArchive.push(t);this.towers[i]=null;this.message('ขายป้อมแล้ว คืนทองตามอัตราปัจจุบัน');return true;}
 unlock(id){const node=NODES.find(n=>n.id===id);if(!node||this.ended||this.points<1||this.has(id)||!this.canUnlock(node))return false;this.points--;this.nodes.add(id);this.message('ปลดล็อก '+node.name+' · มีผลทั้งฐาน');return true;}
 refundNodes(){if(this.running||this.ended)return false;this.points+=this.nodes.size;this.nodes.clear();this.message('คืนแต้ม Node แล้ว จัดบิลด์ใหม่ได้ฟรีระหว่างเวฟ');return true;}
 auraAt(i){let level=0;this.towers.forEach((t,j)=>{if(t&&t.type==='aura'&&j!==i&&Math.hypot(this.positions[j][0]-this.positions[i][0],this.positions[j][1]-this.positions[i][1])<this.towerStats(j,false).range)level=Math.max(level,t.level);});return level;}
 towerStats(i,includeAura=true){const t=this.towers[i];if(!t)return null;const base=TOWERS[t.type],has=s=>t.supports.includes(s),gp=id=>this.gemPower?this.gemPower(t,id):1,gn=id=>this.gemPenalty?this.gemPenalty(t,id):1;let damage=(base.damage||(t.type==='aura'&&t.ascendantGem&&t.ascendantGem!=='reach'?16:0))*(1+.65*(t.level-1)),range=base.range*(1+.06*(t.level-1)),rate=1,cooldown=base.cooldown;
 if(has('swift')){rate*=1+.30*gp('swift');damage*=1-.15*gn('swift')}if(has('focus')){damage*=1+.40*gp('focus');rate/=1+.12*gn('focus')}if(has('reach')){range*=1+.25*gp('reach');damage*=1-.10*gn('reach')}if(has('splash'))damage*=1-.20*gn('splash');if(has('chain'))damage*=1-.15*gn('chain');if(has('bounty'))damage*=1-.10*gn('bounty');
 if(this.has('insight'))damage*=1.08;if(this.has('reachAll'))range*=1.08;if(this.has('haste'))rate*=1.08;if(base.type==='physical'){if(this.has('sharpen'))damage*=1.15;if(this.has('longbow'))range*=1.15;if(this.has('deadeye'))damage*=1.5;}if(this.has('deadeye'))range*=.85;
 if(t.type==='fire'){if(this.has('embers'))damage*=1.18;if(this.has('inferno')){damage*=1.65;rate/=1.25;}}
 if(t.type==='frost'){if(this.has('cold'))damage*=1.2;if(this.has('iceRange'))range*=1.25;if(this.has('shatter'))damage*=.5;}
 if(t.type==='storm'){if(this.has('charge'))damage*=1.18;if(this.has('surge'))rate*=1.15;if(this.has('stormheart'))damage*=.7;}
 if(t.type==='venom'&&this.has('plague'))rate/=1.2;if(t.type==='cannon'&&this.has('siege'))damage*=1.2;if(t.type==='sniper'&&this.has('eagle'))rate*=1.15;
 if(this.has('steady')&&(t.type==='bolt'||t.type==='sniper'))range*=1.1;if(this.has('verdant')&&t.type==='aura')range*=1.2;if(this.has('assassin')&&base.type==='physical')range*=.9;if(this.has('goldenage'))damage*=.88;if(this.has('eclipse'))damage*=t.supports.length>=2?1.25:.9;if(this.has('overgrowth')&&t.type==='venom')rate/=1.15;if(this.has('fracture')&&(t.type==='fire'||t.type==='cannon'||has('splash')))damage*=.95;
 let aura=includeAura?this.auraAt(i):0;if(aura)damage*=1+(this.has('relay')?.28:.18)+.06*(aura-1);if(this.has('conduit'))damage*=aura?1.25:.9;
 return {damage,range,cooldown:cooldown/rate,aura,dps:damage/(cooldown/rate)};}
 preview(){return B.wavePlan(Math.min(20,this.wave+1),this.difficulty);}
 start(){if(this.running||this.ended)return false;if(!this.towers.some(t=>t&&t.type!=='aura')){this.message('สร้างป้อมโจมตีอย่างน้อย 1 หลังก่อนเริ่มเวฟ');return false;}this.wave++;this.waveTime=0;[...this.towers.filter(Boolean),...this.towerArchive].forEach(t=>{t.waveDamage=0;t.buckets=[];});this.plan=B.wavePlan(this.wave,this.difficulty);this.pending=[...this.plan.enemies];this.spawnClock=.2;this.running=true;this.message(B.isBoss(this.wave)?'บอสปรากฏ! '+this.plan.label:'เวฟ '+this.wave+' · '+this.plan.label);return true;}
 spawn(kind){const s=B.enemyStats(this.wave,kind,this.difficulty);this.enemies.push({...s,id:this.nextId++,maxHp:s.hp,d:0,...position(0),slow:0,slowAmount:0,burn:0,burnDps:0,poison:[],poisonOwners:[],poisonTimer:0,marked:0,shock:0,sunder:0,poisonOwner:-1,burnOwner:-1,dead:false,flash:0,healing:0});}
 hit(e,amount,i,type='physical',pierce=0){if(e.dead||amount<=0)return;const t=this.towers[i],has=s=>t?.supports.includes(s),gp=id=>this.gemPower?this.gemPower(t,id):1,gn=id=>this.gemPenalty?this.gemPenalty(t,id):1;if(type==='physical'){let armor=Math.max(0,e.armor-(e.sunder||0)-(e.brittle>0?3:0));if(e.poison.length&&this.towers.some(t=>t?.evolution==='acid'))armor=Math.max(0,armor-3);if(e.poison.length&&this.has('corrosion'))armor=Math.max(0,armor-3);if(this.has('breach'))pierce=1-(1-pierce)*.8;if(has('pierce'))pierce=1-(1-pierce)*(1-.60*gp('pierce'));amount=B.armorDamage(amount,armor*(1-pierce),false);}if(e.slow>0){if(this.has('exposure'))amount*=1.12;if(this.has('shatter'))amount*=1.3;}if(e.burn>0&&this.has('kindle'))amount*=1.12;if(has('execute')&&(this.gemUnconditional?.(t,'execute')||e.hp/e.maxHp<.3))amount*=1+.45*gp('execute');if(has('boss'))amount*=this.gemUnconditional?.(t,'boss')||e.kind==='boss'?1+.45*gp('boss'):1-.10*gn('boss');if(this.has('hunter')&&e.kind==='boss')amount*=1.15;if(this.has('cull')&&e.hp/e.maxHp<.2)amount*=1.2;if(this.has('entropy')&&e.d>length*.7)amount*=1.1;if(this.has('overgrowth')&&(e.slow>0||e.poison.length))amount*=1.15;if(e.marked>0)amount*=1.1;if(e.shock>0)amount*=1.08;if(type==='physical'&&this.has('assassin')&&this.random()<.25)amount*=1.75;const actual=Math.min(e.hp,amount);if(type==='physical'&&this.has('puncture'))e.sunder=Math.min(3,(e.sunder||0)+1);e.hp-=amount;e.flash=.09;this.stats.damage+=actual;if(t)this.recordDamage(t,actual);
 if(e.hp<=0){e.dead=true;this.kills++;if(this.kills%35===0){this.points++;this.nodeAwards++;this.message('สังหารครบ 35 ตัว · +1 แต้ม Node');}if(t)t.kills++;this.gold+=e.reward+(has('bounty')?Math.floor(2*gp('bounty'))+(this.random()<2*gp('bounty')%1?1:0):0)+(e.poison.length&&this.has('harvest')?1:0)+(this.has('prospect')?1:0);if(this.has('leech')&&this.kills%50===0)this.lives=Math.min(this.maxLives,this.lives+1);this.event('death',{x:e.x,y:e.y,color:ENEMY_COLORS[e.kind]});if(e.poison.length&&this.has('plague')){for(const other of this.enemies)if(!other.dead&&Math.hypot(other.x-e.x,other.y-e.y)<65){const spread=e.poison.slice(0,3).map(v=>v*.65);if(other.poison.length<spread.length){other.poison=spread;other.poisonOwners=e.poisonOwners.slice(0,spread.length);}other.poisonTimer=Math.max(other.poisonTimer,3);other.poisonOwner=i;this.event('poison',{x:e.x,y:e.y,tx:other.x,ty:other.y,color:'#afd879'});}}}}
 slowEnemy(e,amount,duration){amount*=1-e.resistSlow;if(amount>=e.slowAmount||e.slow<=0)e.slowAmount=amount;e.slow=Math.max(e.slow,duration*(this.has('permafrost')?1.45:1)*(this.has('roots')?1.2:1));}
 strike(i,target,echo=false){const t=this.towers[i],def=TOWERS[t.type],s=this.towerStats(i),has=id=>t.supports.includes(id),gp=id=>this.gemPower?this.gemPower(t,id):1;let damage=s.damage*(echo?.6*gp('echo'):1),color=def.color;const p=this.positions[i];t.angle=Math.atan2(target.y-p[1],target.x-p[0]);t.flash=.18;this.event(t.type==='storm'?'lightning':'shot',{x:p[0],y:p[1]-25,tx:target.x,ty:target.y-8,color,type:t.type});
 let radius=t.type==='fire'?38:t.type==='cannon'?52:t.type==='bolt'?24+(has('splash')?20*gp('splash'):0):has('splash')?28*gp('splash'):this.gemUnconditional?.(t,'siegestone')?28:0;if(has('splash')&&(t.type==='fire'||t.type==='cannon'))radius+=20*gp('splash');if(t.type==='fire'&&this.has('wildfire'))radius*=1.3;if(radius&&this.has('eruption'))radius*=1.15;if(radius&&this.has('fracture'))radius*=1.15;
 if(this.attackRadius)radius=this.attackRadius(i,radius);let targets=radius?this.enemies.filter(e=>!e.dead&&Math.hypot(e.x-target.x,e.y-target.y)<=radius):[target];if(radius)this.event('blast',{x:target.x,y:target.y,radius,color});
 for(const e of targets){if(t.type==='bolt'&&this.random()<.02)e.skillStunUntil=Math.max(e.skillStunUntil||0,this.combatTime+.25);if(t.type==='sniper'&&this.has('mark'))e.marked=2;if(t.type==='venom'&&this.has('briar'))this.slowEnemy(e,.1,1);if(t.type==='frost'||this.gemUnconditional?.(t,'glaciergem'))this.slowEnemy(e,this.has('deepchill')?.52:.42,1.8);if(has('frost'))this.slowEnemy(e,.18*gp('frost'),gp('frost'));if(t.type==='fire'||has('burn')){const burnDps=Math.max(t.type==='fire'?8*(1+.65*(t.level-1)):0,has('burn')?8*gp('burn'):0)*(this.has('sear')?1.4:1);if(e.burn<=0||burnDps>=e.burnDps){e.burnDps=burnDps;e.burnOwner=i;}e.burn=3*(has('burn')?gp('burn'):1)*(this.has('germinate')?1.25:1)*(this.durationMultiplier?this.durationMultiplier('burn'):1);}if(t.type==='venom'){const max=(this.has('virulence')?7:5)+(this.extraPoisonCap?this.extraPoisonCap(i):0);const dot=(4+t.level*5.5)*(s.damage/(def.damage*(1+.65*(t.level-1))))*(this.has('toxin')?1.2:1);if(e.poison.length<max){e.poison.push(dot);e.poisonOwners.push(i);}else{const index=e.poison.indexOf(Math.min(...e.poison));e.poison[index]=dot;e.poisonOwners[index]=i;}e.poisonTimer=(this.has('persistence')?5.6:4)*(this.has('germinate')?1.25:1)*(this.durationMultiplier?this.durationMultiplier('poison'):1);e.poisonOwner=i;}this.hit(e,damage,i,def.type,t.type==='cannon'?.5:0);}
 let chain=(t.type==='storm'?2+(this.has('overload')?1:0)+(this.has('stormheart')?3:0):0)+(has('chain')?1:0);if(!chain&&this.gemUnconditional?.(t,'resonator'))chain=1;if(this.chainCount)chain=this.chainCount(i,chain);if(chain){let current=target,seen=new Set([target.id]);for(let n=0;n<chain;n++){const next=this.enemies.filter(e=>!e.dead&&!seen.has(e.id)&&Math.hypot(e.x-current.x,e.y-current.y)<((this.has('conductor')?100:80)*(this.mod?1+this.mod('chainRange'):1)*(this.gemChainRange?this.gemChainRange(i):1))).sort((a,b)=>Math.hypot(a.x-current.x,a.y-current.y)-Math.hypot(b.x-current.x,b.y-current.y))[0];if(!next)break;this.event('lightning',{x:current.x,y:current.y-8,tx:next.x,ty:next.y-8,color});seen.add(next.id);if(this.has('aftershock'))next.shock=1.5;this.hit(next,damage*Math.pow(this.has('resonance')?.85:.72,n+1),i,'lightning');current=next;}}
 const echoRate=this.echoChance?this.echoChance(i,has('echo')?(this.has('spark')?.30:.22)*gp('echo'):0):(has('echo')?(this.has('spark')?.30:.22)*gp('echo'):0);if(!echo&&this.random()<echoRate)this.strike(i,target,true);
 }
 step(dt){if(this.ended)return;this.elapsed+=dt;this.effects=this.effects.filter(f=>(f.life-=dt)>0);this.towers.forEach(t=>{if(t)t.flash=Math.max(0,t.flash-dt)});if(!this.running)return;this.combatTime+=dt;this.waveTime+=dt;this.spawnClock-=dt;if(this.pending.length&&this.spawnClock<=0){this.spawn(this.pending.shift());this.spawnClock+=this.plan.interval;}
 for(const e of this.enemies){if(e.dead)continue;e.flash=Math.max(0,e.flash-dt);e.marked=Math.max(0,e.marked-dt);e.shock=Math.max(0,e.shock-dt);e.healing=Math.max(0,e.healing-dt);if(e.burn>0){e.burn-=dt;this.hit(e,e.burnDps*dt,e.burnOwner,'fire');}if(e.dead)continue;if(e.poisonTimer>0){e.poisonTimer-=dt;for(let stack=0;stack<e.poison.length&&!e.dead;stack++)this.hit(e,e.poison[stack]*dt,e.poisonOwners[stack]??e.poisonOwner,'poison');}else{e.poison=[];e.poisonOwners=[];}if(e.dead)continue;
 let healing=e.regen||0;for(const shaman of this.enemies)if(!shaman.dead&&shaman!==e&&shaman.kind==='shaman'&&Math.hypot(shaman.x-e.x,shaman.y-e.y)<85)healing=Math.max(healing,shaman.regen);if(e.poison.length&&this.has('sap'))healing*=.6;if(healing&&e.hp<e.maxHp){e.hp=Math.min(e.maxHp,e.hp+healing*dt);e.healing=.15;}
 const slow=Math.min(e.slow>0?1-e.slowAmount:1,this.skillMove?this.skillMove(e):1);e.slow=Math.max(0,e.slow-dt);if(e.flying){e.flight+=e.speed*slow*dt;e.d=e.flight/e.flightLength*length;const t=Math.min(1,e.flight/e.flightLength);e.x=e.origin[0]+(936-e.origin[0])*t;e.y=e.origin[1]+(480-e.origin[1])*t;if(t>=1){e.dead=true;this.stealGold(e);}continue;}e.d+=e.speed*slow*dt;Object.assign(e,position(e.d));if(e.d>=length){e.dead=true;if(!this.invincible){this.lives=Math.max(0,this.lives-e.leak);this.stats.leaked+=e.leak;}this.event('leak',{x:925,y:480,color:'#ff646f'});}}
 this.towers.forEach((t,i)=>{if(!t||t.type==='aura'&&(!t.ascendantGem||t.ascendantGem==='reach')||this.towerDisabled?.(i))return;t.cd-=dt;if(t.cd>0)return;let s=this.towerStats(i),p=this.positions[i],targets=this.enemies.filter(e=>!e.dead&&Math.hypot(e.x-p[0],e.y-p[1])<=s.range);const target=this.chooseTarget?this.chooseTarget(i,targets):(targets.sort((a,b)=>t.type==='sniper'?b.maxHp-a.maxHp||b.d-a.d:b.d-a.d)[0]);if(target){this.strike(i,target);t.cd=s.cooldown;}});
 this.enemies=this.enemies.filter(e=>!e.dead);if(this.lives<=0){this.ended=true;this.running=false;this.message('ผลึกแตกสลาย · ลองปรับบิลด์แล้วกลับมาป้องกันอีกครั้ง');}else if(!this.pending.length&&!this.enemies.length){this.running=false;this.gold+=this.waveBonus();this.message('ผ่านเวฟ '+this.wave+' · +'+this.waveBonus()+' ทอง');if(this.wave===20){this.ended=true;this.won=true;this.message('คุณปกป้องป่าได้ครบ 20 เวฟ!');}this.revision++;}}
}
const ENEMY_COLORS={grunt:'#c2d09d',runner:'#bf92de',armored:'#9aa8bb',swarm:'#e4bc87',shaman:'#a8e785',boss:'#f38c84'};
root.GW={Game,TOWERS,SUPPORTS,BRANCHES,NODES,PATH,PADS,ENEMY_COLORS,position,length};
})(globalThis);

;
/* 220 named passives, 20 schools. The original 60 retain their existing mechanics. */
(function(root){
const {BRANCHES,NODES}=root.GW,EFFECTS={};
const node=(name,desc,effects)=>({name,desc,effects});
const tails={
 flame:[node('เปลวที่สอง','เผาไหม้แรงขึ้น 15%',{burnDamage:.15}),node('เพลิงโอบล้อม','วงระเบิดไฟกว้างขึ้น 10%',{'aoe.fire':.10}),node('หัวใจภูเขาไฟ','ป้อมไฟแรงขึ้น 12%',{'damage.fire':.12}),node('เผาเกราะยักษ์','ป้อมไฟโจมตีบอสแรงขึ้น 15%',{'boss.fire':.15}),node('จุติแห่งอัคคี','ป้อมไฟที่วิวัฒนาการแล้วแรงขึ้น 20%',{'evolvedDamage.fire':.20})],
 winter:[node('หนาวไม่คลาย','สโลว์อยู่นานขึ้น 15%',{slowDuration:.15}),node('ผลึกเร่งร่าย','ป้อมน้ำแข็งยิงเร็วขึ้น 10%',{'rate.frost':.10}),node('ขอบฟ้าเหมันต์','ระยะป้อมน้ำแข็งเพิ่ม 12%',{'range.frost':.12}),node('เกล็ดร้าว','ปฏิกิริยาเกราะแตกแรงขึ้น 25%',{'reaction.shatter':.25}),node('กระแสใต้ธาร','ปฏิกิริยาน้ำแข็งกับสายฟ้าแรงขึ้น 20%',{'reaction.conduction':.20})],
 tempest:[node('สาขาอัสนี','สายฟ้าชิ่งเพิ่ม 1 เป้าหมาย',{chain:1}),node('สะพานเมฆ','ระยะชิ่งสายฟ้าเพิ่ม 12%',{chainRange:.12}),node('ประจุเร่ง','ป้อมสายฟ้ายิงเร็วขึ้น 10%',{'rate.storm':.10}),node('ประกายซ้ำ','ทุกป้อมมีโอกาสยิงซ้ำเพิ่ม 3%',{echoChance:.03}),node('สื่อพลัง','ปฏิกิริยานำไฟฟ้าแรงขึ้น 25%',{'reaction.conduction':.25})],
 blight:[node('พิษชั้นลึก','จำนวนชั้นพิษสูงสุดเพิ่ม 1',{poisonCap:1}),node('รากพิษยาว','พิษอยู่นานขึ้น 20%',{poisonDuration:.20}),node('น้ำเลี้ยงร้าย','พิษสร้างดาเมจเพิ่ม 12%',{poisonDamage:.12}),node('หมอกแพร่เชื้อ','พื้นที่พิษจาก Relic แรงขึ้น 20%',{fieldDamage:.20}),node('กลายพันธุ์ขั้นสูง','ป้อมพิษที่วิวัฒนาการแล้วแรงขึ้น 20%',{'evolvedDamage.venom':.20})],
 steel:[node('คมสังหาร','กายภาพมีโอกาสคริติคอลเพิ่ม 3%',{'critChance.physical':.03}),node('สลักเจาะ','กายภาพมองข้ามเกราะเพิ่ม 8%',{'pierce.physical':.08}),node('กลไกคล่อง','ป้อมกายภาพยิงเร็วขึ้น 6%',{'rate.physical':.06}),node('ระยะปืนยาว','ระยะป้อมกายภาพเพิ่ม 8%',{'range.physical':.08}),node('เหล็กกล้าบริสุทธิ์','กายภาพแรงขึ้น 10%',{'damage.physical':.10})],
 arcane:[node('ขยายแกนเวท','ทุกป้อมแรงขึ้น 4%',{'damage.all':.04}),node('หยั่งไกล','ทุกป้อมระยะเพิ่ม 5%',{'range.all':.05}),node('วัฏจักรเวท','ทุกป้อมยิงเร็วขึ้น 4%',{'rate.all':.04}),node('สายสัมพันธ์ลึก','ออร่าเพิ่มดาเมจอีก 4 จุดเปอร์เซ็นต์',{auraPower:.04}),node('คลังวัตถุโบราณ','ทุก Relic ที่มีเพิ่มดาเมจทุกป้อม 2%',{perRelicDamage:.02})],
 nature:[node('ฝนฟื้นฟู','จบเวฟฟื้นเลือดผลึก 1',{healWave:1}),node('รากค้ำผลึก','เลือดผลึกสูงสุดเพิ่ม 2',{coreMax:2}),node('เกาะเกี่ยว','สโลว์แรงขึ้น 3 จุดเปอร์เซ็นต์',{slowStrength:.03}),node('ทุ่งแพร่พิษ','รัศมีพื้นที่พิษจาก Relic เพิ่ม 15%',{fieldRadius:.15}),node('วงรากพิทักษ์','ระยะออร่าเพิ่ม 12%',{auraRange:.12})],
 fortunePath:[node('แบบแปลนคุ้มค่า','สร้างป้อมถูกลง 4%',{buildDiscount:.04}),node('อะไหล่สำรอง','อัปเกรดป้อมถูกลง 4%',{upgradeDiscount:.04}),node('ช่างฝังอัญมณี','ติดตั้ง Gem ถูกลง 5%',{supportDiscount:.05}),node('ปันผลยามค่ำ','โบนัสจบเวฟเพิ่ม 12 ทอง',{waveBonus:12}),node('ค่าหัวนักรบ','สังหารได้ทองเพิ่ม 1',{goldKill:1})],
 precision:[node('เล็งจุดตาย','สไนเปอร์คริติคอลเพิ่ม 6%',{'critChance.sniper':.06}),node('ตามล่ายักษ์','สไนเปอร์โจมตีบอสแรงขึ้น 12%',{'boss.sniper':.12}),node('จบการล่า','สไนเปอร์โจมตีตัวเลือดต่ำกว่า 30% แรงขึ้น 12%',{'execute.sniper':.12}),node('สายตาสุดขอบ','สไนเปอร์ระยะเพิ่ม 10%',{'range.sniper':.10}),node('นัดชี้ชะตา','สไนเปอร์แรงขึ้น 16%',{'damage.sniper':.16})],
 void:[node('คลื่นสะท้อน','ทุกป้อมมีโอกาสยิงซ้ำเพิ่ม 3%',{echoChance:.03}),node('เร่งปฏิกิริยา','คูลดาวน์ปฏิกิริยาลดลง 10%',{reactionCooldown:.10}),node('รอยต่อธาตุ','ทุกปฏิกิริยาแรงขึ้น 12%',{'reaction.all':.12}),node('วัตถุข้ามมิติ','ทุก Relic ที่มีเพิ่มระยะทุกป้อม 2%',{perRelicRange:.02}),node('แปลงสภาพฉับไว','ป้อมที่วิวัฒนาการแล้วยิงเร็วขึ้น 8%',{'evolvedRate.all':.08})]
};
for(const b of BRANCHES){for(const [i,n]of tails[b.id].entries()){const id=b.id+'_ascend_'+i;b.nodes.push([id,n.name,n.desc]);EFFECTS[id]=n.effects;}}
const school=(id,name,th,color,icon,rows)=>({id,name,th,color,icon,nodes:rows.map((n,i)=>{const key=id+'_'+i;EFFECTS[key]=n.effects;return[key,n.name,n.desc];})});
BRANCHES.push(
school('barrage','BARRAGE','วิถีธนู','#d9ca8d','➶',[
node('มือไว','เรนเจอร์ยิงเร็วขึ้น 8%',{'rate.bolt':.08}),node('หัวลูกศรหนัก','เรนเจอร์แรงขึ้น 10%',{'damage.bolt':.10}),node('สายธนูตึง','เรนเจอร์ระยะเพิ่ม 10%',{'range.bolt':.10}),node('หัวศรแหลม','เรนเจอร์เจาะเกราะเพิ่ม 15%',{'pierce.bolt':.15}),node('ห่าศรซ้อน','เรนเจอร์คริติคอลเพิ่ม 5%',{'critChance.bolt':.05}),node('RAIN OF ARROWS','เรนเจอร์ยิงเร็วขึ้น 30% แต่แรงลดลง 12%',{'rate.bolt':.30,'damage.bolt':-.12}),node('ธนูนักล่ายักษ์','เรนเจอร์โจมตีบอสแรงขึ้น 12%',{'boss.bolt':.12}),node('เก็บตัวหลุด','เรนเจอร์โจมตีตัวเลือดต่ำกว่า 30% แรงขึ้น 15%',{'execute.bolt':.15}),node('ศรย้ำแผล','คริติคอลทุกชนิดแรงขึ้น 10 จุดเปอร์เซ็นต์',{critMult:.10}),node('สองสายธนู','เรนเจอร์วิวัฒนาการแรงขึ้น 18%',{'evolvedDamage.bolt':.18}),node('แนวศรสุดท้าย','เรนเจอร์วิวัฒนาการยิงเร็วขึ้น 12%',{'evolvedRate.bolt':.12})]),
school('pyre','PYRE','เคมีเพลิง','#ed9e7a','♨',[
node('ตัวจุดชนวน','ระเบิดพิษแรงขึ้น 12%',{'reaction.detonate':.12}),node('ฝุ่นติดไฟ','ไฟเผาแรงขึ้น 12%',{burnDamage:.12}),node('เพลิงค้างคืน','ไฟเผานานขึ้น 20%',{burnDuration:.20}),node('วงปะทุ','ระเบิดไฟกว้างขึ้น 12%',{'aoe.fire':.12}),node('เชื้อเร่ง','คูลดาวน์ปฏิกิริยาลดลง 8%',{reactionCooldown:.08}),node('ALCHEMICAL FIRE','ระเบิดพิษแรงขึ้น 40% แต่ป้อมไฟยิงช้าลง 10%',{'reaction.detonate':.40,'rate.fire':-.10}),node('ถ่านแดง','ป้อมไฟแรงขึ้น 10%',{'damage.fire':.10}),node('เขี้ยวมังกร','ป้อมไฟเจาะบอสแรงขึ้น 15%',{'boss.fire':.15}),node('วงไฟซ้อน','ทุกปฏิกิริยาแรงขึ้น 8%',{'reaction.all':.08}),node('ร่างมังกร','ป้อมไฟวิวัฒนาการยิงเร็วขึ้น 12%',{'evolvedRate.fire':.12}),node('อุกกาบาตร้อนแดง','ป้อมไฟวิวัฒนาการระยะเพิ่ม 12%',{'range.fire':.12})]),
school('prism','PRISM','ปริซึมธาตุ','#98daec','❄',[
node('น้ำแข็งนำไฟ','ปฏิกิริยานำไฟฟ้าแรงขึ้น 12%',{'reaction.conduction':.12}),node('ผิวเปราะ','ปฏิกิริยาเกราะแตกแรงขึ้น 15%',{'reaction.shatter':.15}),node('หน่วงกระแส','สโลว์นานขึ้น 12%',{slowDuration:.12}),node('ธารไหลเร็ว','น้ำแข็งยิงเร็วขึ้น 8%',{'rate.frost':.08}),node('สะพานประจุ','ระยะสายฟ้าชิ่งเพิ่ม 15%',{chainRange:.15}),node('CRYSTAL CIRCUIT','ปฏิกิริยานำไฟฟ้าแรงขึ้น 40% แต่น้ำแข็งแรงลดลง 15%',{'reaction.conduction':.40,'damage.frost':-.15}),node('ปริซึมกว้าง','น้ำแข็งระยะเพิ่ม 10%',{'range.frost':.10}),node('ผลึกจิกยักษ์','น้ำแข็งโจมตีบอสแรงขึ้น 15%',{'boss.frost':.15}),node('ประจุแบ่งทาง','สายฟ้าชิ่งเพิ่ม 1 ตัว',{chain:1}),node('ผนึกแสง','สโลว์แรงขึ้น 4 จุดเปอร์เซ็นต์',{slowStrength:.04}),node('ขยายหอผลึก','ป้อมน้ำแข็งวิวัฒนาการแรงขึ้น 20%',{'evolvedDamage.frost':.20})]),
school('artillery','ARTILLERY','ปืนใหญ่กล','#e6b28e','✹',[
node('ดินปืนเข้ม','ปืนใหญ่แรงขึ้น 10%',{'damage.cannon':.10}),node('ลำกล้องยาว','ปืนใหญ่ระยะเพิ่ม 10%',{'range.cannon':.10}),node('กลไกบรรจุ','ปืนใหญ่ยิงเร็วขึ้น 10%',{'rate.cannon':.10}),node('สะเก็ดรอบทิศ','วงระเบิดปืนใหญ่เพิ่ม 15%',{'aoe.cannon':.15}),node('กระสุนเจาะหนัก','ปืนใหญ่เจาะเกราะเพิ่ม 15%',{'pierce.cannon':.15}),node('SIEGEBREAKER','ปืนใหญ่แรงขึ้น 35% แต่ยิงช้าลง 15%',{'damage.cannon':.35,'rate.cannon':-.15}),node('บรรจุตามเป้า','ปืนใหญ่โจมตีบอสแรงขึ้น 15%',{'boss.cannon':.15}),node('ตอกเกราะร้าว','ปฏิกิริยาเกราะแตกแรงขึ้น 15%',{'reaction.shatter':.15}),node('แรงอัดวิกฤต','ปืนใหญ่คริติคอลเพิ่ม 8%',{'critChance.cannon':.08}),node('ยกเครื่องฐานยิง','ปืนใหญ่วิวัฒนาการยิงเร็วขึ้น 12%',{'evolvedRate.cannon':.12}),node('พลปืนชั้นครู','ปืนใหญ่วิวัฒนาการแรงขึ้น 18%',{'evolvedDamage.cannon':.18})]),
school('deadwatch','DEADWATCH','หอสังหาร','#dbc6a5','⌖',[
node('นัดแรกแม่น','สไนเปอร์แรงขึ้น 10%',{'damage.sniper':.10}),node('ปรับศูนย์','สไนเปอร์คริติคอลเพิ่ม 5%',{'critChance.sniper':.05}),node('ปีกสายตา','สไนเปอร์ระยะเพิ่ม 10%',{'range.sniper':.10}),node('กระสุนผ่าหิน','สไนเปอร์เจาะเกราะเพิ่ม 20%',{'pierce.sniper':.20}),node('เจาะแผลเดิม','คริติคอลแรงขึ้น 15 จุดเปอร์เซ็นต์',{critMult:.15}),node('ONE SHOT','สไนเปอร์แรงขึ้น 40% แต่ยิงช้าลง 20%',{'damage.sniper':.40,'rate.sniper':-.20}),node('ใจเย็นก่อนยิง','สไนเปอร์ยิงเร็วขึ้น 8%',{'rate.sniper':.08}),node('แผลปิดฉาก','สไนเปอร์โจมตีตัวเลือดต่ำกว่า 30% แรงขึ้น 15%',{'execute.sniper':.15}),node('บันทึกนักล่า','สไนเปอร์โจมตีบอสแรงขึ้น 15%',{'boss.sniper':.15}),node('จุติดวงตา','สไนเปอร์วิวัฒนาการแรงขึ้น 18%',{'evolvedDamage.sniper':.18}),node('ช่างแต่งศูนย์','ค่าวิวัฒนาการลดลง 8%',{evolutionDiscount:.08})]),
school('mutation','MUTATION','วิวัฒน์พิษ','#b4d879','☘',[
node('พิษสังเคราะห์','พิษแรงขึ้น 10%',{poisonDamage:.10}),node('ถุงพิษสำรอง','พิษสะสมได้เพิ่ม 1 ชั้น',{poisonCap:1}),node('เชื้อแฝง','พิษนานขึ้น 15%',{poisonDuration:.15}),node('ฝอยหมอก','พื้นที่พิษ Relic กว้างขึ้น 15%',{fieldRadius:.15}),node('เชื้อแพร่เร็ว','ป้อมพิษยิงเร็วขึ้น 8%',{'rate.venom':.08}),node('PERFECT TOXIN','พิษแรงขึ้น 35% แต่ป้อมพิษระยะลดลง 10%',{poisonDamage:.35,'range.venom':-.10}),node('ปลูกพิษไกล','ป้อมพิษระยะเพิ่ม 12%',{'range.venom':.12}),node('กัดกินยักษ์','ป้อมพิษโจมตีบอสแรงขึ้น 15%',{'boss.venom':.15}),node('ตัวเร่งพิษระเบิด','ระเบิดพิษแรงขึ้น 15%',{'reaction.detonate':.15}),node('หมอกกลายพันธุ์','พื้นที่พิษ Relic แรงขึ้น 25%',{fieldDamage:.25}),node('บ่อเพาะชั้นลึก','ป้อมพิษวิวัฒนาการแรงขึ้น 18%',{'evolvedDamage.venom':.18})]),
school('aegis','AEGIS','ปราการผลึก','#a7dcc2','♜',[
node('ขยายหัวใจ','เลือดผลึกสูงสุดเพิ่ม 2',{coreMax:2}),node('ซ่อมรอยร้าว','จบเวฟฟื้นเลือดผลึก 1',{healWave:1}),node('ตาข่ายราก','สโลว์นานขึ้น 10%',{slowDuration:.10}),node('แนวรับกว้าง','ทุกป้อมระยะเพิ่ม 4%',{'range.all':.04}),node('หินค้ำยัน','เลือดผลึกสูงสุดเพิ่ม 3',{coreMax:3}),node('LIVING FORTRESS','จบเวฟฟื้นเลือดผลึกเพิ่ม 2 แต่ทุกป้อมแรงลดลง 8%',{healWave:2,'damage.all':-.08}),node('คุ้มครองผู้ลี้ภัย','สังหารได้ทองเพิ่ม 1',{goldKill:1}),node('กิ่งไม้เกาะเกี่ยว','สโลว์แรงขึ้น 3 จุดเปอร์เซ็นต์',{slowStrength:.03}),node('ผลึกชั้นใน','เลือดผลึกสูงสุดเพิ่ม 3',{coreMax:3}),node('เสริมบัลลังก์','ระยะออร่าเพิ่ม 10%',{auraRange:.10}),node('ผู้พิทักษ์ยามวิกฤต','ทุกป้อมโจมตีบอสแรงขึ้น 8%',{'boss.all':.08})]),
school('engineering','ENGINEERING','วิศวเวท','#8fd8ca','⚙',[
node('แบบแปลนฐาน','สร้างป้อมถูกลง 4%',{buildDiscount:.04}),node('ติดตั้งคล่อง','อัปเกรดป้อมถูกลง 4%',{upgradeDiscount:.04}),node('ข้อต่อทองแดง','ติด Gem ถูกลง 5%',{supportDiscount:.05}),node('วงจรออร่า','ออร่าเพิ่มดาเมจอีก 4 จุดเปอร์เซ็นต์',{auraPower:.04}),node('สายส่งยาว','ระยะออร่าเพิ่ม 12%',{auraRange:.12}),node('MASTER ENGINEER','ค่าวิวัฒนาการลดลง 20% แต่โบนัสสร้างป้อมถูกลงไม่เพิ่ม',{evolutionDiscount:.20}),node('แกนรุ่นใหม่','ป้อมวิวัฒนาการแรงขึ้น 8%',{'evolvedDamage.all':.08}),node('กลไกผลึก','ป้อมวิวัฒนาการยิงเร็วขึ้น 6%',{'evolvedRate.all':.06}),node('กระแสส่งต่อ','ออร่าเพิ่มดาเมจอีก 3 จุดเปอร์เซ็นต์',{auraPower:.03}),node('เจียรเครื่องราง','ติด Gem ถูกลง 5%',{supportDiscount:.05}),node('ช่างต้นแบบ','ค่าวิวัฒนาการลดลง 8%',{evolutionDiscount:.08})]),
school('reliquary','RELIQUARY','ศาสตร์โบราณ','#ddc38f','◈',[
node('อ่านจารึก','ทุก Relic ที่มีเพิ่มดาเมจทุกป้อม 1%',{perRelicDamage:.01}),node('เลนส์นักสำรวจ','ทุก Relic ที่มีเพิ่มระยะทุกป้อม 1%',{perRelicRange:.01}),node('ค่าจ้างขุดค้น','โบนัสจบเวฟเพิ่ม 8 ทอง',{waveBonus:8}),node('ตัวนำโบราณ','ทุกปฏิกิริยาแรงขึ้น 10%',{'reaction.all':.10}),node('ความจำผลึก','ป้อมวิวัฒนาการแรงขึ้น 6%',{'evolvedDamage.all':.06}),node('ANCIENT PACT','ทุก Relic ที่มีเพิ่มดาเมจทุกป้อม 3% แต่ทุกป้อมยิงช้าลง 8%',{perRelicDamage:.03,'rate.all':-.08}),node('เส้นทางอดีต','ทุก Relic ที่มีเพิ่มระยะทุกป้อม 1%',{perRelicRange:.01}),node('จารึกคราส','ทุกปฏิกิริยาแรงขึ้น 10%',{'reaction.all':.10}),node('เงินทุนซากวิหาร','โบนัสจบเวฟเพิ่ม 12 ทอง',{waveBonus:12}),node('ร่างในตำนาน','ค่าวิวัฒนาการลดลง 6%',{evolutionDiscount:.06}),node('แสงแห่งบรรพชน','ทุก Relic ที่มีเพิ่มดาเมจทุกป้อม 1.5%',{perRelicDamage:.015})]),
school('reverb','REVERB','เสียงสะท้อน','#c5a8ee','◌',[
node('เสียงแรก','ทุกป้อมมีโอกาสยิงซ้ำเพิ่ม 2%',{echoChance:.02}),node('กระแสซ้อน','ทุกป้อมยิงเร็วขึ้น 4%',{'rate.all':.04}),node('ห้วงสะท้อน','สายฟ้าชิ่งเพิ่ม 1 ตัว',{chain:1}),node('ความถี่ปฏิกิริยา','คูลดาวน์ปฏิกิริยาลดลง 8%',{reactionCooldown:.08}),node('สั่นพ้อง','ทุกปฏิกิริยาแรงขึ้น 8%',{'reaction.all':.08}),node('ECHO CHAMBER','ทุกป้อมยิงซ้ำเพิ่ม 12% แต่ทุกป้อมแรงลดลง 10%',{echoChance:.12,'damage.all':-.10}),node('ส่งเสียงไกล','ระยะชิ่งสายฟ้าเพิ่ม 12%',{chainRange:.12}),node('คลื่นเกราะแตก','เกราะแตกแรงขึ้น 15%',{'reaction.shatter':.15}),node('สะท้อนถึงยักษ์','ทุกป้อมโจมตีบอสแรงขึ้น 8%',{'boss.all':.08}),node('เสียงใหม่แห่งผลึก','ป้อมวิวัฒนาการยิงเร็วขึ้น 6%',{'evolvedRate.all':.06}),node('จังหวะสุดท้าย','ทุกป้อมมีโอกาสยิงซ้ำเพิ่ม 3%',{echoChance:.03})])
);
const existing=new Set(NODES.map(n=>n.id));
for(const b of BRANCHES)b.nodes.forEach((raw,tier)=>{if(existing.has(raw[0]))return;const req=tier===0?[]:tier===1||tier===2?[b.nodes[0][0]]:tier===4||tier===5?[b.nodes[tier-1][0]]:tier===6||tier===7?[b.nodes[5][0]]:tier===9||tier===10?[b.nodes[8][0]]:[];const any=tier===3?[b.nodes[1][0],b.nodes[2][0]]:tier===8?[b.nodes[6][0],b.nodes[7][0]]:[];NODES.push({id:raw[0],name:raw[1],desc:raw[2],branch:b.id,color:b.color,tier,requires:req,requiresAny:any,keystone:tier===5});});
if(NODES.length!==220||BRANCHES.length!==20)throw Error('Invalid specialization catalogue');root.GW.NODE_EFFECTS=EFFECTS;
})(globalThis);

;
/* Evolutions, elemental reactions, Relics, Endless and per-run free placement. */
(function(root){
const GW=root.GW,B=root.GW_BALANCE,{TOWERS,PATH,PADS,NODES}=GW,Base=GW.Game;
const EVOLUTIONS={
 bolt:[{id:'volley',name:'วายุห่าศร',icon:'➶',desc:'ยิงเป้าหมายรองอีก 1 ตัวที่ 60% · ยิงเร็วขึ้น 15%',damage:1,rate:1.15,range:1},{id:'ballista',name:'บัลลิสต้าเจาะเกราะ',icon:'⌖',desc:'แรงขึ้น 75% · ระยะ +20% · เจาะเกราะเพิ่ม 50% · ยิงช้าลง 40%',damage:1.75,rate:1/1.4,range:1.2}],
 fire:[{id:'dragon',name:'ลมหายใจมังกร',icon:'♨',desc:'ยิงเร็วขึ้น 50% · ไฟเผาแรงขึ้น 80% · ดาเมจตรงลด 25%',damage:.75,rate:1.5,range:1},{id:'meteor',name:'หออุกกาบาต',icon:'✹',desc:'แรง 2.2 เท่า · วงระเบิด +50% · ยิงช้าลง 80%',damage:2.2,rate:1/1.8,range:1.1}],
 frost:[{id:'glacier',name:'แกนธารน้ำแข็ง',icon:'❄',desc:'โจมตีเป็นวงรัศมี 44 · สโลว์ 55% · ดาเมจตรงลด 20%',damage:.8,rate:1/1.15,range:1},{id:'prismLance',name:'หอกปริซึม',icon:'◆',desc:'แรง 2.1 เท่า · ระยะ +25% · สโลว์ลดเหลือ 20%',damage:2.1,rate:1.1,range:1.25}],
 storm:[{id:'orb',name:'ใจกลางพายุ',icon:'ϟ',desc:'สายฟ้าชิ่งเพิ่ม 3 ตัว · ดาเมจแรก +25%',damage:1.25,rate:1,range:1.1},{id:'capacitor',name:'ปืนประจุอัสนี',icon:'✧',desc:'แรง 4.0 เท่า · ยิงช้าลง 35% · จำนวนชิ่งเหลือหนึ่งในสาม',damage:4.0,rate:1/1.35,range:1.15}],
 venom:[{id:'toxicBloom',name:'สวนพิษกลายพันธุ์',icon:'☘',desc:'พิษสะสมเพิ่ม 3 ชั้น · พิษแพร่สู่ตัวใกล้เมื่อศัตรูตาย',damage:1,rate:1.1,range:1},{id:'acid',name:'บ่อกรดกัดเกราะ',icon:'◈',desc:'พิษแรงขึ้น 45% · เป้าหมายพิษเสียเกราะเพิ่ม 3 หน่วย',damage:1,rate:1,range:1.15}],
 cannon:[{id:'mortar',name:'ครกสะเทือนป่า',icon:'✹',desc:'แรงขึ้น 40% · วงระเบิด +70% · ยิงช้าลง 50%',damage:1.4,rate:1/1.5,range:1.15},{id:'railgun',name:'ปืนรางผลึก',icon:'↗',desc:'แรง 1.9 เท่า · ระยะ +30% · วงระเบิดแคบลง · ยิงช้าลง 25%',damage:1.9,rate:1/1.25,range:1.3}],
 sniper:[{id:'executioner',name:'ผู้พิพากษายักษ์',icon:'†',desc:'แรง 2.2 เท่า · ต่อบอสแรงเพิ่ม 20% · ยิงช้าลง 70%',damage:2.2,rate:1/1.7,range:1.2},{id:'rapid',name:'ผู้เฝ้าระวังฉับไว',icon:'⌖',desc:'ยิงเร็ว 2 เท่า · ดาเมจลด 20% · ระยะลด 10%',damage:.8,rate:2,range:.9}],
 aura:[{id:'sanctuary',name:'วิหารรากไม้',icon:'❦',desc:'ระยะออร่า +40% · เพิ่มแรงอีก 10 จุดเปอร์เซ็นต์ · จบเวฟฟื้นเลือด 1',damage:1,rate:1,range:1.4},{id:'overcharge',name:'แกนเวทโอเวอร์ชาร์จ',icon:'✧',desc:'เพิ่มแรงออร่าอีก 15 จุดเปอร์เซ็นต์ · ป้อมในวงยิงเร็วขึ้น 22%',damage:1,rate:1,range:1}]
};
const RELICS=[
 {id:'stormMirror',name:'กระจกอัสนี',icon:'ϟ',desc:'สายฟ้าส่งพลังผ่านป้อมใกล้เคียง แล้วยิงเพิ่ม 1 เป้าหมายที่ 50%'},
 {id:'venomMist',name:'เมล็ดหมอกพิษ',icon:'☘',desc:'ศัตรูติดพิษที่ตายทิ้งเมฆพิษ 4 วินาที · ดาเมจนับให้ป้อมผู้สังหาร'},
 {id:'frostCrown',name:'มงกุฎเหมันต์',icon:'❄',desc:'สโลว์แรงขึ้น 15% และอยู่นานขึ้น 20%'},
 {id:'kingslayer',name:'เศษดาบราชัน',icon:'†',desc:'ทุกป้อมทำดาเมจต่อบอสเพิ่ม 20%'},
 {id:'twinSparks',name:'ประกายคู่',icon:'◈',desc:'ทุกป้อมมีโอกาสยิงซ้ำเพิ่ม 12% ที่ดาเมจ 60%'},
 {id:'runicLens',name:'เลนส์จารึกรูน',icon:'⌖',desc:'ทุกป้อมมีระยะเพิ่ม 15%'},
 {id:'catalyst',name:'ศิลาตัวเร่ง',icon:'✹',desc:'ปฏิกิริยาเกราะแตก ระเบิดพิษ และนำไฟฟ้าแรงขึ้น 35%'},
 {id:'emberSeed',name:'เมล็ดถ่านแดง',icon:'♨',desc:'ศัตรูติดไฟที่ตายระเบิดใส่ตัวใกล้ที่ 30% ของดาเมจป้อมผู้สังหาร'},
 {id:'chronometer',name:'นาฬิกาสะท้อน',icon:'◷',desc:'ทุกการโจมตีครั้งที่ 5 ของป้อมยิงซ้ำแน่นอน 1 ครั้ง'},
 {id:'aegis',name:'หัวใจผู้พิทักษ์',icon:'♥',desc:'เลือดผลึกสูงสุดเพิ่ม 5 และฟื้นเลือด 5 ทันที'},
 {id:'treasury',name:'ตราคลังโบราณ',icon:'¤',desc:'โบนัสทองจบเวฟเพิ่ม 25%'},
 {id:'convergence',name:'สายสัมพันธ์ปฐมกาล',icon:'✧',desc:'ป้อมที่อยู่ในออร่าทำดาเมจเพิ่มอีก 12%'}
];
const MOD_KEYS=new Map,oldStats=B.enemyStats,oldPlan=B.wavePlan;
B.enemyStats=function(wave,kind,diff){const e=oldStats(Math.min(20,wave),kind,diff);if(wave>20){const n=wave-20,scale=Math.pow(1.115,Math.min(n,1800));e.hp=Math.round(e.hp*scale);e.speed=+(e.speed*(1+Math.min(.2,n*.007))).toFixed(2);e.armor+=n*(kind==='armored'||kind==='boss'?.65:.12);e.reward=Math.round(e.reward*(1+n*.025));e.regen*=Math.sqrt(scale);}return e;};
B.wavePlan=function(wave,diff){diff=B.difficulties[diff]?diff:'normal';if(wave<=20)return oldPlan(wave,diff);const n=wave-20,base=oldPlan(20,diff),pool=base.enemies.filter(k=>k!=='boss'),count=Math.min(160,pool.length+n*2),enemies=[];for(let i=0;i<count;i++)enemies.push(pool[(i+n)%pool.length]);if(wave%5===0)for(let i=0;i<Math.min(6,2+Math.floor(n/20));i++)enemies.push('boss');return{enemies,interval:Math.max(.16,base.interval-n*.004),bonus:Math.round((100+n*6)*B.difficulties[diff].bonus),label:'ENDLESS '+wave+(wave%5===0?' · TITAN WAVE':''),endless:true};};
function roadDistance(x,y){let min=Infinity;for(let i=0;i<PATH.length-1;i++){const a=PATH[i],b=PATH[i+1],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy)));min=Math.min(min,Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy));}return min;}
class Game extends Base{
 constructor(...args){super(...args);this.positions=PADS.map(p=>[...p]);while(this.positions.length<25)this.positions.push(null);this.towers=Array(25).fill(null);this.relics=new Set;this.relicChoices=[];this.fields=[];this.reactionCounts={shatter:0,detonate:0,conduction:0};this.endless=false;this.freePlacement=false;this.campaignCleared=false;this.lastClearedWave=0;this.endlessStartKills=0;this.scoreVersion=0;this._modCache=null;this._reactionDepth=0;this._baseMax=B.difficulties[this.difficulty].lives;}
 relicPower(){return 1;}
 mods(){if(this._modCache?.count===this.nodes.size)return this._modCache.values;const values={};for(const id of this.nodes)for(const [key,value]of Object.entries(GW.NODE_EFFECTS[id]||{}))values[key]=(values[key]||0)+value;this._modCache={count:this.nodes.size,values};return values;}
 mod(key,type){const m=this.mods();if(!type)return m[key]||0;const id=key+'.'+type;let keys=MOD_KEYS.get(id);if(!keys)MOD_KEYS.set(id,keys=[...new Set([key+'.all',id,key+'.'+TOWERS[type]?.type])]);let sum=0;for(const k of keys)sum+=m[k]||0;return sum;}
 syncCore(){this.maxLives=this._baseMax+(this.relics.has('aegis')?Math.round(5*this.relicPower('aegis')):0)+this.mod('coreMax');this.lives=Math.min(this.lives,this.maxLives);}
 unlock(id){const ok=super.unlock(id);if(ok){this._modCache=null;this.syncCore();}return ok;}
 refundNodes(){const ok=super.refundNodes();if(ok){this._modCache=null;this.syncCore();}return ok;}
 towerCount(){return this.towers.filter(Boolean).length;}
 buildPrice(type){return Math.max(1,Math.round(TOWERS[type].cost*(1-Math.min(.25,this.mod('buildDiscount')))));}
 build(i,type){if(this.towerCount()>=this.totalTowerLimit()||(!this.freePlacement&&i>=16)||!this.positions[i]||!TOWERS[type])return false;const discount=TOWERS[type].cost-this.buildPrice(type);this.gold+=discount;const ok=super.build(i,type);if(ok){this.towers[i].spent-=discount;this.stats.spent-=discount;this.towers[i].shots=0;}else this.gold-=discount;return ok;}
 upgradePrice(i){return Math.max(1,Math.round(super.upgradePrice(i)*(1-Math.min(.3,this.mod('upgradeDiscount')))));}
 supportCost(id){return Math.max(1,Math.round(super.supportCost(id)*(1-Math.min(.3,this.mod('supportDiscount')))));}
 evolution(i){const t=this.towers[i];return t?(EVOLUTIONS[t.type].find(e=>e.id===t.evolution)||null):null;}
 evolutionPrice(i){const t=this.towers[i];return t?Math.round(Math.max(200,TOWERS[t.type].cost*2.5)*(1-Math.min(.4,this.mod('evolutionDiscount')))):Infinity;}
 evolve(i,id){const t=this.towers[i];if(!t||t.level!==3||t.evolution||this.running||this.ended||!EVOLUTIONS[t.type].some(e=>e.id===id))return false;const cost=this.evolutionPrice(i);if(this.gold<cost)return false;this.gold-=cost;t.spent+=cost;this.stats.spent+=cost;t.evolution=id;this.event('build',{x:this.positions[i][0],y:this.positions[i][1],color:'#edc590'});this.message('วิวัฒนาการเป็น '+this.evolution(i).name);return true;}
 towerStats(i,includeAura=true){const s=super.towerStats(i,includeAura),t=this.towers[i];if(!s||!t)return s;const ev=this.evolution(i),count=this.relics.size;s.damage*=Math.max(.15,1+this.mod('damage',t.type)+count*this.mod('perRelicDamage')+(ev?this.mod('evolvedDamage',t.type):0));s.range*=Math.max(.4,1+this.mod('range',t.type)+count*this.mod('perRelicRange'));s.cooldown/=Math.max(.2,1+this.mod('rate',t.type)+(ev?this.mod('evolvedRate',t.type):0));if(ev){s.damage*=ev.damage;s.range*=ev.range;s.cooldown/=ev.rate;}if(this.relics.has('runicLens'))s.range*=1+.15*this.relicPower('runicLens');if(t.type==='aura')s.range*=1+this.mod('auraRange');if(includeAura&&t.type!=='aura'){let extra=0,fast=false;this.towers.forEach((a,j)=>{if(a?.type==='aura'&&j!==i&&Math.hypot(this.positions[j][0]-this.positions[i][0],this.positions[j][1]-this.positions[i][1])<this.towerStats(j,false).range){extra=Math.max(extra,a.evolution==='sanctuary'?0.1:a.evolution==='overcharge'?0.15:0);fast||=a.evolution==='overcharge';}});if(s.aura){s.damage*=1+extra+this.mod('auraPower')+(this.relics.has('convergence')?.12*this.relicPower('convergence'):0);if(fast)s.cooldown/=1.22;}}s.dps=s.damage/s.cooldown;return s;}
 attackRadius(i,radius){const t=this.towers[i];if(t.evolution==='glacier')radius=44;if(t.evolution==='meteor')radius*=1.5;if(t.evolution==='mortar')radius*=1.7;if(t.evolution==='railgun')radius*=.55;return radius*(1+this.mod('aoe',t.type));}
 extraPoisonCap(i){return Math.floor(this.mod('poisonCap'))+(this.towers[i].evolution==='toxicBloom'?3:0);}
 chainCount(i,count){count+=Math.floor(this.mod('chain'));const t=this.towers[i];if(t.evolution==='orb')count+=3;if(t.evolution==='capacitor')count=Math.floor(count/3);return count;}
 echoChance(i,base){if(this.relics.has('chronometer')&&this.towers[i].shots%5===0)return 1;return Math.min(.65,base+this.mod('echoChance')+(this.relics.has('twinSparks')?.12*this.relicPower('twinSparks'):0));}
 durationMultiplier(kind){return 1+this.mod(kind+'Duration');}
 slowEnemy(e,amount,duration){const ev=this.towers[this._attackSlot]?.evolution;if(ev==='glacier')amount=Math.max(amount,.55);if(ev==='prismLance')amount=Math.min(amount,.2);super.slowEnemy(e,Math.min(.8,(amount+this.mod('slowStrength'))*(this.relics.has('frostCrown')?1+.15*this.relicPower('frostCrown'):1)),duration*(1+this.mod('slowDuration'))*(this.relics.has('frostCrown')?1+.2*this.relicPower('frostCrown'):1));}
 strike(i,target,echo=false){const t=this.towers[i];if(!t||target.dead)return;const prev=this._attackSlot;this._attackSlot=i;this._directStrikeDepth=(this._directStrikeDepth||0)+1;if(!echo)t.shots++;super.strike(i,target,echo);this._attackSlot=prev;if(!echo&&t.evolution==='volley'){const p=this.positions[i],next=this.enemies.find(e=>!e.dead&&e!==target&&Math.hypot(e.x-p[0],e.y-p[1])<this.towerStats(i).range);if(next)this.strike(i,next,true);}if(!echo&&t.type==='storm'&&this.relics.has('stormMirror')){const friend=this.towers.findIndex((a,j)=>a&&j!==i&&Math.hypot(this.positions[j][0]-this.positions[i][0],this.positions[j][1]-this.positions[i][1])<150);if(friend>=0){const p=this.positions[friend],next=this.enemies.find(e=>!e.dead&&Math.hypot(e.x-p[0],e.y-p[1])<this.towerStats(friend).range);if(next){this.event('lightning',{x:p[0],y:p[1]-25,tx:next.x,ty:next.y,color:'#b9a6fa'});this.hit(next,this.towerStats(i).damage*.5*this.relicPower('stormMirror'),i,'lightning');}}}this._directStrikeDepth--;}
 hit(e,amount,i,type='physical',pierce=0){if(e.dead)return;const t=this.towers[i],wasAlive=true,poison=e.poison.length,burn=e.burn>0;if(t){const scope=t.type;if(type==='physical'){pierce=1-(1-pierce)*(1-Math.min(.75,this.mod('pierce',scope)));if(t.evolution==='ballista')pierce=1-(1-pierce)*.5;}if(e.kind==='boss')amount*=1+this.mod('boss',scope)+(this.relics.has('kingslayer')?.2*this.relicPower('kingslayer'):0)+(t.evolution==='executioner'?.2:0);if(e.hp/e.maxHp<.3)amount*=1+this.mod('execute',scope);if((!this._inTick||this._directStrikeDepth)&&this.mod('critChance',scope)>0&&this.random()<Math.min(.65,this.mod('critChance',scope)))amount*=1.5+this.mod('critMult');if(this._inTick&&!this._directStrikeDepth&&type==='fire')amount*=1+this.mod('burnDamage')+(t.evolution==='dragon'?.8:0);if(this._inTick&&!this._directStrikeDepth&&type==='poison')amount*=1+this.mod('poisonDamage')+(t.evolution==='acid'?.45:0);}
 super.hit(e,amount,i,type,pierce);const killed=e.dead;if(!this._reactionDepth&&t)this.react(e,type,i,amount);if(killed){this.gold+=this.mod('goldKill');if(poison&&this.relics.has('venomMist')&&t){this.fields.push({x:e.x,y:e.y,radius:55*(1+this.mod('fieldRadius')),life:4,dps:Math.max(12,this.towerStats(i).damage*.3)*(1+this.mod('fieldDamage'))*this.relicPower('venomMist'),owner:i});if(this.fields.length>24)this.fields.shift();}if(poison&&t?.evolution==='toxicBloom')for(const other of this.enemies)if(!other.dead&&Math.hypot(other.x-e.x,other.y-e.y)<75){if(other.poison.length<2){other.poison=[10,10];other.poisonOwners=[i,i];}other.poisonTimer=Math.max(other.poisonTimer,3);}if(burn&&this.relics.has('emberSeed')&&t&&this._reactionDepth<2){this._reactionDepth++;for(const other of this.enemies)if(!other.dead&&Math.hypot(other.x-e.x,other.y-e.y)<45)this.hit(other,this.towerStats(i).damage*.3*this.relicPower('emberSeed'),i,'reaction');this._reactionDepth--;}}}
 reactionPower(kind){return (1+this.mod('reaction',kind))*(this.relics.has('catalyst')?1+.35*this.relicPower('catalyst'):1);}
 react(e,type,i,power){const cooldown=(e.reactionAt??={}),ready=(kind,seconds)=>{if(this.combatTime-(cooldown[kind]??-Infinity)<seconds*Math.max(.45,1-this.mod('reactionCooldown')))return false;cooldown[kind]=this.combatTime;this.reactionCounts[kind]++;return true;};this._reactionDepth++;
 if(type==='physical'&&e.slow>0&&!e.dead&&ready('shatter',1.2)){e.brittle=3;this.hit(e,power*.35*this.reactionPower('shatter'),i,'reaction');this.reactionEvent(e,'SHATTER','#a9ecf0');}
 if(type==='fire'&&e.poison.length&&ready('detonate',2)){const stacks=e.poison.splice(0,3);e.poisonOwners.splice(0,stacks.length);const damage=(stacks.reduce((a,b)=>a+b,0)*4+power*.35)*this.reactionPower('detonate');for(const other of this.enemies)if(!other.dead&&Math.hypot(other.x-e.x,other.y-e.y)<55)this.hit(other,damage,i,'reaction');this.reactionEvent(e,'TOXIC NOVA','#bfdf83');}
 if(type==='lightning'&&e.slow>0&&ready('conduction',1.4)){const nearby=this.enemies.filter(other=>!other.dead&&other!==e&&Math.hypot(other.x-e.x,other.y-e.y)<95).slice(0,2);for(const other of nearby){this.hit(other,power*.5*this.reactionPower('conduction'),i,'reaction');this.event('lightning',{x:e.x,y:e.y-8,tx:other.x,ty:other.y-8,color:'#b0edee'});}this.reactionEvent(e,'CONDUCTION','#c4bcfa');}this._reactionDepth--;}
 reactionEvent(e,label,color){this.event('reaction',{x:e.x,y:e.y-20,label,color});const f=this.effects[this.effects.length-1];f.life=f.max=.7;}
 waveBonus(){return Math.round((super.waveBonus()+this.mod('waveBonus'))*(this.relics.has('treasury')?1+.25*this.relicPower('treasury'):1));}
 preview(){return B.wavePlan(this.wave+1,this.difficulty);}
 start(){if(this.relicChoices.length){this.message('เลือก Relic ก่อนเริ่มเวฟถัดไป');return false;}return super.start();}
 offerRelics(){const pool=RELICS.filter(r=>!this.relics.has(r.id));this.relicChoices=[];while(pool.length&&this.relicChoices.length<3)this.relicChoices.push(pool.splice(Math.floor(this.random()*pool.length),1)[0].id);if(!this.relicChoices.length)this.gold+=300;}
 chooseRelic(id){if(!this.relicChoices.includes(id)||this.running||this.relics.has(id))return false;this.relics.add(id);this.relicChoices=[];if(id==='aegis'){this.syncCore();this.lives=Math.min(this.maxLives,this.lives+5);}this.message('ได้รับ Relic: '+RELICS.find(r=>r.id===id).name);return true;}
 continueEndless(){if(!this.campaignCleared||!this.won||this.wave!==20||this.relicChoices.length||this.endless)return false;this.endless=true;this.ended=false;this.won=false;this.endlessStartKills=this.kills;this.message('เข้าสู่ Endless · ศัตรูจะแข็งแกร่งขึ้นทุกเวฟ');return true;}
 canPlace(x,y,ignore=-1){if(!Number.isFinite(x)||!Number.isFinite(y)||x<28||x>932||y<35||y>572)return{ok:false,reason:'วางฐานป้อมให้อยู่ภายในสนาม'};if(roadDistance(x,y)<55)return{ok:false,reason:'ห้ามวางป้อมขวางหรือชิดทางเดิน'};if(Math.hypot(x-936,y-480)<62)return{ok:false,reason:'เว้นพื้นที่รอบผลึก'};for(let i=0;i<this.towers.length;i++)if(i!==ignore&&this.towers[i]&&Math.hypot(this.positions[i][0]-x,this.positions[i][1]-y)<60)return{ok:false,reason:'ป้อมอยู่ใกล้กันเกินไป'};return{ok:true,reason:'วางได้'};}
 unlockPlacement(){if(!this.endless||this.freePlacement||this.running||this.ended||this.gold<3000)return false;this.gold-=3000;this.stats.spent+=3000;this.freePlacement=true;this.message('ปลดล็อกพื้นที่อิสระแล้ว · ย้ายและวางได้ระหว่างเวฟ สูงสุด '+this.totalTowerLimit()+' ป้อม');return true;}
 buildAt(x,y,type){if(!this.freePlacement||this.running||this.ended||this.towerCount()>=this.totalTowerLimit()||!this.canPlace(x,y).ok||!TOWERS[type])return-1;const i=this.towers.findIndex(t=>!t),old=this.positions[i];this.positions[i]=[x,y];if(!this.build(i,type)){this.positions[i]=old;return-1;}return i;}
 moveTower(i,x,y){if(!this.freePlacement||this.running||this.ended||!this.towers[i]||!this.canPlace(x,y,i).ok)return false;this.positions[i]=[x,y];this.message('ย้ายป้อมแล้ว · เก็บ Gem วิวัฒนาการและสถิติเดิม');return true;}
 highscore(){const cleared=Math.max(0,this.lastClearedWave-20),kills=Math.max(0,this.kills-this.endlessStartKills);return{wave:this.lastClearedWave,score:cleared*10000+kills*25,kills,difficulty:this.difficulty};}
 step(dt){const wasRunning=this.running;if(this.running){for(const e of this.enemies){e.brittle=Math.max(0,(e.brittle||0)-dt);}for(const field of this.fields){field.life-=dt;for(const e of this.enemies)if(!e.dead&&Math.hypot(e.x-field.x,e.y-field.y)<field.radius){this._reactionDepth++;this.hit(e,field.dps*dt,field.owner,'reaction');this._reactionDepth--;}}this.fields=this.fields.filter(f=>f.life>0);}
 this._inTick=true;super.step(dt);this._inTick=false;if(wasRunning&&!this.running){this.fields=[];if(this.lives>0){this.lastClearedWave=this.wave;this.lives=Math.min(this.maxLives,this.lives+this.mod('healWave')+(this.towers.some(t=>t?.evolution==='sanctuary')?1:0));if(this.wave%5===0)this.offerRelics();if(this.wave===20)this.campaignCleared=true;}this.scoreVersion++;}}
}
GW.Game=Game;GW.EVOLUTIONS=EVOLUTIONS;GW.RELICS=RELICS;GW.roadDistance=roadDistance;
})(globalThis);

;
/* Late-run economy. Entitlement provider defaults to locked until an authenticated service is connected. */
(function(root){
const GW=root.GW,B=root.GW_BALANCE,Base=GW.Game,PRICES=[800,1400,2400,4000,6500];
GW.Entitlements={provider:()=>({vip:false}),isVIP(){try{return this.provider()?.vip===true;}catch{return false;}},allowedSpeed(value){return [1,2,3].includes(value)?value:value===4&&this.isVIP()?4:1;}};
GW.THIEF_MAX_RAID=10;
GW.ENEMY_COLORS.skyrat='#d5b58e';
class Game extends Base{
 constructor(...args){super(...args);this.relicInventory=[];this.relicCapacity=20;this.nextRelicId=1;this.shopAvailable=false;this.shopWave=0;this.inventoryRevision=0;this.stats.stolen=0;this.thiefRaid=null;}
 prep(){return !this.running&&(!this.ended||this.won);}
 masteryPrice(i){const t=this.towers[i];return t?PRICES[t.mastery?.length||0]??Infinity:Infinity;}
 master(i,path){const t=this.towers[i];if(!this.prep()||!t?.evolution||!['power','haste','range'].includes(path)||(t.mastery?.length||0)>=5||this.gold<this.masteryPrice(i))return false;const cost=this.masteryPrice(i);this.gold-=cost;this.stats.spent+=cost;t.spent+=cost;(t.mastery??=[]).push(path);this.message('เชี่ยวชาญป้อมขั้น '+t.mastery.length+'/5');return true;}
 towerStats(i,includeAura=true){const s=super.towerStats(i,includeAura),t=this.towers[i];if(!s||!t)return s;const m=t.mastery||[];const count=k=>m.filter(x=>x===k).length;s.damage*=1+.12*count('power');s.range*=1+.05*count('range');s.cooldown/=1+.08*count('haste');if(includeAura&&t.type!=='aura'){let power=0,rate=0;this.towers.forEach((a,j)=>{if(a?.type==='aura'&&Math.hypot(this.positions[j][0]-this.positions[i][0],this.positions[j][1]-this.positions[i][1])<this.towerStats(j,false).range){power=Math.max(power,.025*(a.mastery||[]).filter(k=>k==='power').length);rate=Math.max(rate,.02*(a.mastery||[]).filter(k=>k==='haste').length);}});s.damage*=1+power;s.cooldown/=1+rate;}s.dps=s.damage/s.cooldown;return s;}
 relicPower(id){const copies=this.relicInventory?.filter(r=>r.id===id)||[];if(!copies.length)return 1;const highest=Math.max(...copies.map(r=>r.level));return Math.min(3,1+.25*(highest-1)+.1*(copies.reduce((n,r)=>n+r.level,0)-highest));}
 relicUpgradePrice(uid){const r=this.relicInventory.find(r=>r.uid===uid);return r&&r.level<5?[900,1700,3000,5000][r.level-1]:Infinity;}
 upgradeRelic(uid){const r=this.relicInventory.find(r=>r.uid===uid),price=this.relicUpgradePrice(uid);if(!r||!this.prep()||!this.shopAvailable||r.level>=5||this.gold<price)return false;const before=this.maxLives;this.gold-=price;this.stats.spent+=price;r.level++;this.inventoryRevision++;this.syncCore();if(r.id==='aegis')this.lives=Math.min(this.maxLives,this.lives+Math.max(0,this.maxLives-before));this.message('อัป '+GW.RELICS.find(x=>x.id===r.id).name+' เป็นขั้น '+r.level);return true;}
 expandRelicStorage(){if(!this.prep()||this.gold<3000)return false;this.gold-=3000;this.stats.spent+=3000;this.relicCapacity+=2;this.inventoryRevision++;this.message('ช่องเก็บ Relic เพิ่มเป็น '+this.relicCapacity+' ช่อง');return true;}
 offerRelics(){const pool=GW.RELICS.filter(r=>!this.relics.has(r.id)&&!this.relicInventory.some(x=>x.id===r.id));this.relicChoices=[];while(this.relicChoices.length<3&&pool.length)this.relicChoices.push(pool.splice(Math.min(pool.length-1,Math.floor(this.random()*pool.length)),1)[0].id);this.inventoryRevision++;}
 chooseRelic(id){if(this.relics.has(id)||this.relicInventory.some(r=>r.id===id)||!this.relicChoices.includes(id)||!this.prep()||this.relicInventory.length>=this.relicCapacity)return false;const before=this.maxLives;this.relicInventory.push({uid:this.nextRelicId++,id,level:1});this.relics.add(id);this.relicChoices=[];this.inventoryRevision++;this.syncCore();if(id==='aegis')this.lives=Math.min(this.maxLives,this.lives+Math.max(0,this.maxLives-before));this.message('เก็บ '+GW.RELICS.find(r=>r.id===id).name+' แล้ว');return true;}
 skipRelic(){if(!this.relicChoices.length||!this.prep())return false;this.relicChoices=[];this.inventoryRevision++;this.message('ข้ามรางวัล Relic ครั้งนี้');return true;}
 strike(i,target,echo=false){if(!echo||!this.relics.has('chronometer')||this.relicPower('chronometer')===1)return super.strike(i,target,echo);const old=this._echoScale;this._echoScale=1+.25*(this.relicPower('chronometer')-1);try{return super.strike(i,target,echo);}finally{this._echoScale=old;}}
 hit(e,amount,i,type='physical',pierce=0){return super.hit(e,amount*(this._echoScale||1),i,type,pierce);}
 shadowArmyCount(){return this.towers.filter(t=>t?.class3&&t.evolution==='volley').length;}
 thiefRaidRules(){const shadows=this.shadowArmyCount(),extra=Math.min(6,shadows);return {shadows,chance:Math.min(.58,Math.round((.1+.08*shadows)*100)/100),min:1+extra,max:4+extra};}
 start(){const ok=super.start();if(!ok)return false;this.shopAvailable=false;this.thiefRaid=null;const raid=this.thiefRaidRules();if(this.wave>25&&this.random()<raid.chance){const count=raid.min+Math.floor(this.random()*(raid.max-raid.min+1));for(let i=0;i<count;i++)this.pending.splice(Math.min(this.pending.length,Math.floor(this.pending.length*.3)+i*3),0,'skyrat');this.thiefRaid={wave:this.wave,count,chance:raid.chance,shadows:raid.shadows};this.message('ระวัง! ค้างคาวขโมยทอง '+count+' ตัว บินเข้าหาผลึก');}return true;}
 spawn(kind){if(kind!=='skyrat')return super.spawn(kind);super.spawn('runner');const e=this.enemies[this.enemies.length-1],s=B.enemyStats(this.wave,'runner',this.difficulty);Object.assign(e,{kind:'skyrat',flying:true,origin:[24,70+Math.floor(this.random()*280)],flight:0,hp:Math.round(s.hp*.8),maxHp:Math.round(s.hp*.8),speed:65,armor:0,leak:0,regen:0,reward:0,resistSlow:.2});e.flightLength=Math.hypot(936-e.origin[0],480-e.origin[1]);e.x=e.origin[0];e.y=e.origin[1];}
 stealGold(e){if(e.stole)return;e.stole=true;const rolled=100+Math.floor(this.random()*251),amount=Math.min(this.gold,rolled);this.gold-=amount;this.stats.stolen+=amount;this.event('theft',{x:920,y:455,amount,color:'#f1cf85',life:1.2,max:1.2});this.message('ค้างคาวขโมยทอง '+amount+' · ผลึกไม่เสียเลือด');}
 step(dt){const running=this.running;super.step(dt);if(running&&!this.running&&this.lives>0&&this.wave%5===0){this.shopAvailable=true;this.shopWave=this.wave;this.inventoryRevision++;}}
}
GW.Game=Game;GW.MASTERY_PRICES=PRICES;
})(globalThis);

;
/* Focused economy, combat and blueprint rules for the cockpit update. */
(function(root){const GW=root.GW,Base=GW.Game;
for(const gem of Object.values(GW.SUPPORTS))gem.cost*=4;
class Game extends Base{
 constructor(...args){super(...args);this.bossesSpawned=0;this.bossesKilled=0;this.relicRerolls=0;this.splitChildren=0;}
 unsocket(i,id){const t=this.towers[i];if(!t||!this.prep()||!t.supports.includes(id))return false;t.supports=t.supports.filter(s=>s!==id);t.spent-=t.supportPaid[id]??this.supportCost(id);delete t.supportPaid[id];this.message('ถอด Gem แล้ว · ไม่คืนทอง ต้องจ่ายใหม่เมื่อติดตั้ง');return true;}
 auraFullTargets(i){const a=this.towers[i];if(!a||a.type!=='aura')return [];const ids=a.auraPriority||[],p=this.positions[i];return this.auraTargets(i).sort((x,y)=>{const ix=ids.indexOf(this.towers[x].id),iy=ids.indexOf(this.towers[y].id);return (ix<0?99:ix)-(iy<0?99:iy)||Math.hypot(this.positions[x][0]-p[0],this.positions[x][1]-p[1])-Math.hypot(this.positions[y][0]-p[0],this.positions[y][1]-p[1])||x-y;}).slice(0,4);}
 setAuraPriority(i,target,on){const a=this.towers[i],t=this.towers[target];if(!a||a.type!=='aura'||!t||!this.auraTargets(i).includes(target)||this.ended)return false;const ids=(a.auraPriority||[]).filter(id=>this.towers.some(t=>t?.id===id));if(on&&!ids.includes(t.id)){if(ids.length>=4)return false;ids.push(t.id);}a.auraPriority=on?ids:ids.filter(id=>id!==t.id);return true;}
 auraTargets(i){const a=this.towers[i];if(a?.type!=='aura')return[];const range=this.towerStats(i,false).range,p=this.positions[i];return this.towers.flatMap((t,j)=>t&&j!==i&&t.type!=='aura'&&Math.hypot(this.positions[j][0]-p[0],this.positions[j][1]-p[1])<range?[j]:[]);}
 towerStats(i,includeAura=true){const s=super.towerStats(i,false),t=this.towers[i];if(!s||!t||!includeAura||t.type==='aura')return s;let damage=0,rate=0,count=0;this.towers.forEach((a,j)=>{if(a?.type!=='aura'||!this.auraTargets(j).includes(i))return;count++;const weight=this.auraFullTargets(j).includes(i)?1:.2;damage+=weight*((this.has('relay')?.28:.18)+.06*(a.level-1)+(a.evolution==='sanctuary'?0.1:a.evolution==='overcharge'?0.15:0)+this.mod('auraPower')+(this.relics.has('convergence')?.12*this.relicPower('convergence'):0)+.025*(a.mastery||[]).filter(k=>k==='power').length);rate+=weight*((a.evolution==='overcharge'?0.22:0)+.02*(a.mastery||[]).filter(k=>k==='haste').length);});if(this.has('conduit')&&count)s.damage=s.damage/.9*1.25;s.damage*=1+Math.min(1,damage);s.cooldown/=1+Math.min(.5,rate);s.aura=count;s.auraDamage=Math.min(1,damage);s.auraRate=Math.min(.5,rate);s.dps=s.damage/s.cooldown;return s;}
 start(){const ok=super.start();if(ok){this.bossesSpawned=0;this.bossesKilled=0;this.splitChildren=0;}return ok;}
 spawn(kind){super.spawn(kind);const e=this.enemies[this.enemies.length-1];if(kind==='boss')this.bossesSpawned++;if(this.wave>40&&!e.flying){if(this.random()<.3){const types=['fire','ice','lightning','poison'];e.resistElement=types[Math.floor(this.random()*types.length)];e.elementResist=Math.min(.6,.2+(this.wave-41)*.005);}if(kind!=='boss'&&kind!=='swarm'&&this.random()<.16)e.splitter=true;}}
 hit(e,amount,i,type='physical',pierce=0){const alive=!e.dead;const resisted=e.resistElement===type;super.hit(e,amount*(resisted?1-e.elementResist:1),i,type,pierce);if(alive&&e.dead){if(e.kind==='boss'&&!e._bossCounted){e._bossCounted=true;this.bossesKilled++;}if(e.splitter&&!e._splitDone){e._splitDone=true;for(let n=0;n<2&&this.splitChildren<64;n++){Base.prototype.spawn.call(this,'swarm');const c=this.enemies[this.enemies.length-1];Object.assign(c,{hp:Math.max(1,Math.round(e.maxHp*.22)),maxHp:Math.max(1,Math.round(e.maxHp*.22)),d:Math.min(GW.length-1,e.d),speed:e.speed*1.15,armor:0,regen:0,reward:0,leak:1,splitChild:true,splitter:false,...GW.position(Math.min(GW.length-1,e.d))});this.splitChildren++;}this.event('reaction',{x:e.x,y:e.y-20,label:'SPLIT ×2',color:'#dd9fce',life:.8,max:.8});}}}
 bossRewardEarned(){return this.bossesSpawned>0&&this.bossesKilled===this.bossesSpawned;}
 offerRelics(){if(this.wave%5===0&&!this.bossRewardEarned()){this.relicChoices=[];return;}super.offerRelics();this.relicRerolls=0;}
 rerollRelics(){if(!this.prep()||!this.relicChoices.length||this.relicRerolls>=2||this.gold<300)return false;const previous=new Set(this.relicChoices),pool=GW.RELICS.filter(r=>!previous.has(r.id));this.gold-=300;this.stats.spent+=300;this.relicRerolls++;this.relicChoices=[];while(pool.length&&this.relicChoices.length<3)this.relicChoices.push(pool.splice(Math.floor(this.random()*pool.length),1)[0].id);this.inventoryRevision++;this.message('รีเฟรช Relic '+this.relicRerolls+'/2 · −300 ทอง');return true;}
 step(dt){const running=this.running;super.step(dt);if(running&&!this.running&&this.wave%5===0&&!this.bossRewardEarned()){this.shopAvailable=false;this.relicChoices=[];this.inventoryRevision++;if(this.lives>0)this.message('บอสหลุดแนวป้องกัน · ไม่ได้รับ Relic หรือร้านค้าหลังบอส');}}
 blueprint(i){const t=this.towers[i];return t?{version:1,type:t.type,level:t.level,evolution:t.evolution||null,supports:[...t.supports],targetMode:t.targetMode||(t.type==='sniper'?'strongest':'first'),mastery:[...(t.mastery||[])]}:null;}
 quoteBlueprint(b){if(b?.targetMode&&!Object.hasOwn(GW.TARGET_MODES||{},b.targetMode))return null;if(!b||b.version!==1||!Object.hasOwn(GW.TOWERS,b.type)||!Number.isInteger(b.level)||b.level<1||b.level>3||!Array.isArray(b.supports)||b.supports.length>(b.fourthSocket?4:b.thirdSocket?3:2)||b.fourthSocket!==undefined&&typeof b.fourthSocket!=='boolean'||b.fourthSocket&&!b.thirdSocket||b.ascendantGem!=null&&(!b.fourthSocket||!b.supports.includes(b.ascendantGem))||b.socketAffix!=null&&!Object.hasOwn(GW.SOCKET_AFFIXES||{},b.socketAffix)||b.thirdSocket!==undefined&&typeof b.thirdSocket!=='boolean'||b.prismaticGem!=null&&(!b.thirdSocket||!b.supports.includes(b.prismaticGem))||b.supports.filter(id=>id!==b.prismaticGem&&id!==b.ascendantGem).length>2||new Set(b.supports).size!==b.supports.length||b.supports.some(id=>typeof id!=='string'||!Object.hasOwn(GW.SUPPORTS,id))||b.type==='aura'&&b.supports.some(id=>id!=='reach'&&id!==b.ascendantGem)||!Array.isArray(b.mastery)||b.mastery.length>5||b.mastery.some(k=>!['power','haste','range'].includes(k))||b.evolution&&(!GW.EVOLUTIONS[b.type].some(e=>e.id===b.evolution)||b.level!==3)||b.mastery.length&&!b.evolution)return null;const g=new GW.Game(this.difficulty);g.nodes=new Set(this.nodes);g.gold=1e9;if(!g.build(0,b.type))return null;g.towers[0].targetMode=b.targetMode||(b.type==='sniper'?'strongest':'first');while(g.towers[0].level<b.level)if(!g.upgrade(0))return null;if(b.thirdSocket){g.socketDrills=1;if(!g.drillSocket(0))return null;}if(b.fourthSocket){g.towers[0].fourthSocket=true;g.towers[0].socketAffix=b.socketAffix;}for(const id of b.supports)if(!g.socket(0,id,b.socketLayout?b.socketLayout.indexOf(id):id===b.ascendantGem?3:id===b.prismaticGem?2:undefined))return null;if(b.evolution&&!g.evolve(0,b.evolution))return null;for(const k of b.mastery)if(!g.master(0,k))return null;return Number.isFinite(g.stats.spent)&&g.stats.spent>0?{cost:g.stats.spent,tower:g.towers[0]}:null;}
 applyBlueprint(i,b){if(b&&this.typeCount(b.type,i)>=this.typeLimit(b.type)){this.message("ป้อมชนิดนี้ครบ "+this.typeLimit(b.type)+" ป้อมแล้ว");return false;}if(!this.prep()||!Number.isInteger(i)||i<0||i>=this.totalTowerLimit()||!this.positions[i]||!this.freePlacement&&i>=16||!this.towers[i]&&this.towerCount()>=this.totalTowerLimit())return false;const quote=this.quoteBlueprint(b);if(!quote||this.gold<quote.cost)return false;this.gold-=quote.cost;this.stats.spent+=quote.cost;if(this.towers[i]){this.towers[i].sold=true;this.towerArchive.push(this.towers[i]);}this.towers[i]={...quote.tower,id:this.nextTowerId++,slot:i,supports:[...b.supports],supportPaid:{...quote.tower.supportPaid},mastery:[...b.mastery],buckets:[],damage:0,waveDamage:0,kills:0};this.message('ใช้แบบแปลน '+GW.TOWERS[b.type].name+' · −'+quote.cost+' ทอง');return true;}
}
GW.Game=Game;
})(globalThis);


;
/* Woodland bestiary v11: bounded substitutions, not additional campaign spawns. */
(function(root){
const GW=root.GW,B=root.GW_BALANCE,Base=GW.Game;
const MONSTERS={
 grunt:{name:'หน่อราก',color:'#a4ce91',role:'ทหารรากไม้',tip:'ใช้ป้อมโจมตีทั่วไป รับมือได้หลายสาย',size:40},
 runner:{name:'จิ้งจอกสนธยา',color:'#c8a3f2',role:'นักวิ่งเร็ว',tip:'เคลื่อนที่เร็ว ใช้น้ำแข็งชะลอแล้วเก็บด้วยเรนเจอร์',size:43},
 armored:{name:'โกเลมมอส',color:'#a4c5b1',role:'เกราะกายภาพ',tip:'ใช้ไฟ พิษ สายฟ้า หรือปืนใหญ่เจาะเกราะ',size:49},
 swarm:{name:'ด้วงอำพัน',color:'#f5c66a',role:'ฝูงตัวเล็ก',tip:'ใช้ไฟ ระเบิด หรือสายฟ้าจัดการเป็นกลุ่ม',size:27},
 shaman:{name:'หมอผีสปอร์',color:'#c6a2ed',role:'ฟื้นเลือดเป็นวง',tip:'ฟื้นเลือดให้ตัวใกล้เคียง ใช้สไนเปอร์เร่งกำจัด',size:44},
 boss:{name:'ราชันรากโบราณ',color:'#f1bd79',role:'บอส',tip:'เลือดสูงและต้านสโลว์ ใช้ดาเมจเป้าหมายเดี่ยว',size:77},
 skyrat:{name:'ค้างคาวขโมยทอง',color:'#dba1dd',role:'บินขโมยทอง',tip:'หลังเวฟ 25 โอกาส 10% บินตรงเข้าผลึก ขโมย 100–350 ทอง ไม่ลดเลือด',size:43},
 bulwark:{name:'เต่าป้อมศิลา',color:'#b8ca88',role:'เกราะหนัก',tip:'เกราะสูงและเดินช้า ใช้ธาตุ พิษ หรือเจาะเกราะ',size:49,first:9,replace:'armored',base:'armored',hp:1.12,speed:.82,armor:3,slow:.35,reward:1.2},
 wisp:{name:'วิญญาณพฤกษา',color:'#8cf1de',role:'ต้านกายภาพ',tip:'ต้านกายภาพ 25% แพ้สายฟ้า +20% ลอยตามทางเดิน',size:39,first:7,replace:'runner',base:'runner',hp:.85,speed:.85,armor:0,slow:.35,reward:1.1,resist:'physical',resistance:.25,weak:'lightning'},
 ember:{name:'ซาลาแมนเดอร์เถ้า',color:'#ffb17b',role:'ต้านไฟ',tip:'ต้านไฟ 45% แพ้น้ำแข็ง +20% ใช้ป้อมหลายธาตุ',size:45,first:12,replace:'grunt',base:'grunt',hp:1.1,speed:.95,armor:0,slow:0,reward:1.15,resist:'fire',resistance:.45,weak:'ice'},
 froststag:{name:'กวางเหมันต์',color:'#a9e8ff',role:'ต้านน้ำแข็ง / สโลว์',tip:'ต้านน้ำแข็ง 45% และต้านสโลว์ 65% แพ้ไฟ +20%',size:47,first:16,replace:'runner',base:'runner',hp:1.2,speed:.8,armor:0,slow:.65,reward:1.2,resist:'ice',resistance:.45,weak:'fire'},
 brood:{name:'รังหน่อไม้ม่วง',color:'#e0a6f2',role:'แตกตัว',tip:'เริ่มเวฟ 22 ตายแล้วแตกเป็นหน่อเล็ก 2 ตัว หน่อไม่ให้ทองและไม่แตกซ้ำ',size:47,first:22,replace:'grunt',base:'grunt',hp:.85,speed:.72,armor:0,slow:.1,reward:1.15}
};
const nativeStats=B.enemyStats,nativePlan=B.wavePlan;
B.enemyStats=function(wave,kind,diff){const spec=MONSTERS[kind];if(!spec?.base)return nativeStats(wave,kind,diff);const s=nativeStats(wave,spec.base,diff);return{...s,kind,hp:Math.max(1,Math.round(s.hp*spec.hp)),speed:+(s.speed*spec.speed).toFixed(2),armor:s.armor+spec.armor,reward:Math.max(1,Math.round(s.reward*spec.reward)),resistSlow:spec.slow};};
B.wavePlan=function(wave,diff){const plan=nativePlan(wave,diff),enemies=[...plan.enemies];if(wave<7)return plan;let budget=Math.max(1,Math.floor(enemies.length*.20));for(const [kind,s]of Object.entries(MONSTERS)){if(!s.first||wave<s.first||!budget)continue;let count=Math.min(1+Math.floor((wave-s.first)/12),3,budget);const slots=enemies.flatMap((k,i)=>k===s.replace?[i]:[]);while(count--&&slots.length&&budget){const slot=slots.splice((wave*7+count*3)%slots.length,1)[0];enemies[slot]=kind;budget--;}}return{...plan,enemies};};
class Game extends Base{
 spawn(kind){super.spawn(kind);const e=this.enemies[this.enemies.length-1],s=MONSTERS[kind];if(s?.resist){const resistance=e.resistElement===s.resist?Math.max(e.elementResist||0,s.resistance):s.resistance;e.resistElement=s.resist;e.elementResist=resistance;}if(s?.weak)e.weakElement=s.weak;if(kind==='brood')e.splitter=true;}
 hit(e,amount,i,type='physical',pierce=0){const before=this.enemies.length;super.hit(e,amount*(e.weakElement===type?1.2:1),i,type,pierce);if(e.kind==='brood'&&e.dead)for(let n=before;n<this.enemies.length;n++)if(this.enemies[n].splitChild){this.enemies[n].artKind='brood';this.enemies[n].broodChild=true;}}
}
Object.assign(GW.ENEMY_COLORS,Object.fromEntries(Object.entries(MONSTERS).map(([id,s])=>[id,s.color])));
GW.Game=Game;GW.MONSTERS=MONSTERS;
})(globalThis);

;
/* Explicit deterministic target priorities. Shared client/server rules. */
(function(root){const GW=root.GW;
GW.TARGET_MODES={first:{name:'ตัวหน้าสุด',desc:'ใกล้ถึงผลึกมากที่สุด'},last:{name:'ตัวหลังสุด',desc:'ตัวที่เพิ่งเข้าสู่เส้นทาง'},strongest:{name:'เลือดสูงสุด',desc:'พลังชีวิตสูงสุดมากที่สุด'},weakest:{name:'เลือดเหลือน้อย',desc:'เก็บตัวที่ใกล้ตายก่อน'},nearest:{name:'ใกล้ป้อมที่สุด',desc:'ระยะห่างจากป้อมน้อยที่สุด'},fastest:{name:'เคลื่อนที่เร็วสุด',desc:'ความเร็วปัจจุบันหลังผลสโลว์'},armored:{name:'เกราะสูงสุด',desc:'เกราะกายภาพมากที่สุด'},boss:{name:'บอสก่อน',desc:'เลือกบอส ถ้าไม่มีเลือกตัวหน้า'},flying:{name:'มอนบินก่อน',desc:'ดักค้างคาวขโมยทอง ถ้าไม่มีเลือกตัวหน้า'}};
GW.Game.prototype.setTarget=function(i,mode){const t=this.towers[i];if(!t||t.type==='aura'||this.ended||!Object.hasOwn(GW.TARGET_MODES,mode))return false;t.targetMode=mode;return true;};
GW.Game.prototype.chooseTarget=function(i,candidates){const t=this.towers[i];if(!t||!candidates.length)return null;const mode=t.targetMode||(t.type==='sniper'?'strongest':'first'),p=this.positions[i],moving=e=>e.speed*(e.slow>0?1-e.slowAmount:1),delta=(a,b)=>({last:()=>a.d-b.d,strongest:()=>b.maxHp-a.maxHp,weakest:()=>a.hp-b.hp,nearest:()=>Math.hypot(a.x-p[0],a.y-p[1])-Math.hypot(b.x-p[0],b.y-p[1]),fastest:()=>moving(b)-moving(a),armored:()=>b.armor-a.armor,boss:()=>Number(b.kind==='boss')-Number(a.kind==='boss'),flying:()=>Number(!!b.flying)-Number(!!a.flying)})[mode]?.()||0;return [...candidates].filter(e=>!e.dead).sort((a,b)=>delta(a,b)||b.d-a.d||a.id-b.id)[0]||null;};
GW.KILLS_PER_NODE=35;
})(globalThis);

;
/* Purchasable consumables. Shared client/server rules; cooldowns use combat seconds. */
(function(root){const GW=root.GW,Base=GW.Game;
const ITEMS={glue:{name:'ขวดกาวรากไม้',cost:300,cap:5,uses:2,cooldown:20,duration:20,chargeTime:6,radius:80,desc:'กดลูกศรสุ่ม 5 ตัวให้ถูกภายใน 6 วินาที แล้วพื้นกาวเริ่มสโลว์ 60% นาน 20 วินาที · พลาดหรือหมดเวลาไม่เกิดพื้นกาว'},spikes:{name:'ลวดหนามพิทักษ์',cost:300,cap:5,uses:2,cooldown:10,duration:12,radius:52,desc:'วางบนถนน อยู่ 12 วินาที · ดาเมจต่อวินาที 24 + 4 × เวฟ · หยุดมอนตัวละ 1 วินาทีต่อแผง'},portal:{name:'แบล็คโฮลคู่มิติ',cost:1200,cap:2,uses:1,cooldown:120,duration:50,radius:34,desc:'เลือกต้นทางแล้วปลายทางบนถนน · อยู่ 50 วินาที · มอนเดินย้ายมาที่ปลายทางได้ 1 ครั้งต่อคู่'}};
function roadPoint(x,y){if(!Number.isFinite(x)||!Number.isFinite(y)||x<20||x>930||y<30||y>570)return null;let best=null,total=0;for(let i=0;i<GW.PATH.length-1;i++){const a=GW.PATH[i],b=GW.PATH[i+1],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy),t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(len*len))),px=a[0]+t*dx,py=a[1]+t*dy,dist=Math.hypot(px-x,py-y);if(!best||dist<best.distance)best={x:px,y:py,d:total+t*len,distance:dist};total+=len;}return best&&best.distance<=25&&best.d>35&&best.d<GW.length-70?best:null;}
class Game extends Base{
 constructor(...args){super(...args);this.skillInventory={glue:0,spikes:0,portal:0};this.skillUses={glue:0,spikes:0,portal:0};this.skillReadyAt={glue:0,spikes:0,portal:0};this.skillFields=[];this.nextSkillId=1;this.skillRevision=0;}
 buySkill(id){const s=ITEMS[id];if(!s||!this.prep()||!this.shopAvailable||this.relicChoices.length||this.skillInventory[id]>=s.cap||this.gold<s.cost)return false;this.gold-=s.cost;this.stats.spent+=s.cost;this.skillInventory[id]++;this.skillRevision++;this.message('ซื้อ '+s.name+' · −'+s.cost+' ทอง');return true;}
 skillCooldown(id){return Math.max(0,(this.skillReadyAt[id]||0)-this.combatTime);}
 canUseSkill(id){const s=ITEMS[id];return !!s&&this.running&&!this.ended&&this.skillInventory[id]>0&&this.skillUses[id]<s.uses&&this.skillCooldown(id)<=1e-8;}
 useSkill(id,point,end){const s=ITEMS[id];if(!this.canUseSkill(id)||!point)return null;const from=roadPoint(point.x,point.y),to=id==='portal'&&end?roadPoint(end.x,end.y):null;if(!from||id==='portal'&&(!to||Math.abs(to.d-from.d)<90))return null;this.skillInventory[id]--;this.skillUses[id]++;this.skillReadyAt[id]=this.combatTime+s.cooldown;const f={id:this.nextSkillId++,kind:id,x:from.x,y:from.y,d:from.d,to:to?{x:to.x,y:to.y,d:to.d}:null,life:s.duration,max:s.duration,radius:s.radius,touched:[],arrows:[],progress:0,charging:id==='glue',chargeLife:s.chargeTime||0,chargeMax:s.chargeTime||0,activatedAt:this.combatTime};if(id==='glue')f.arrows=Array.from({length:5},()=>['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'][Math.floor(this.random()*4)]);this.skillFields.push(f);this.skillRevision++;this.message(id==='glue'?'กดลูกศรให้ครบก่อนพื้นกาวเริ่มทำงาน':'ใช้ '+s.name);return f;}
 skillArrow(fieldId,key){const f=this.skillFields.find(f=>f.id===fieldId&&f.kind==='glue'&&f.charging&&f.life>0&&f.chargeLife>0);if(!f||f.progress>=5||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(key)||!this.running)return false;if(f.arrows[f.progress]!==key){f.life=0;f.charging=false;this.skillRevision++;this.message('กดผิด · ไม่เกิดพื้นกาว');return false;}f.progress++;if(f.progress===5){f.charging=false;f.life=f.max=ITEMS.glue.duration;f.activatedAt=this.combatTime;this.message('พื้นกาวทำงาน · สโลว์ 60% นาน 20 วินาที');}this.skillRevision++;return true;}
 skillMove(e){if(e.flying)return 1;if((e.skillStunUntil||0)>this.combatTime)return 0;return this.skillFields.some(f=>f.kind==='glue'&&!f.charging&&f.life>0&&Math.hypot(e.x-f.x,e.y-f.y)<=f.radius)?.4:1;}
 start(){const ok=super.start();if(ok){this.skillUses={glue:0,spikes:0,portal:0};this.skillFields=[];this.skillRevision++;}return ok;}
 step(dt){if(this.running&&!this.ended){for(const f of this.skillFields){if(f.life<=0)continue;if(f.charging){f.chargeLife=Math.max(0,f.chargeLife-dt);if(f.chargeLife<=0){f.life=0;f.charging=false;this.message('หมดเวลา · ไม่เกิดพื้นกาว');this.skillRevision++;}continue;}const active=Math.min(dt,f.life);for(const e of [...this.enemies]){if(e.dead||e.flying||Math.hypot(e.x-f.x,e.y-f.y)>f.radius)continue;if(f.kind==='portal'&&!f.touched.includes(e.id)){f.touched.push(e.id);e.d=f.to.d;Object.assign(e,GW.position(e.d));this.event('skillTeleport',{x:f.x,y:f.y,tx:f.to.x,ty:f.to.y,color:'#bf91ff'});}else if(f.kind==='spikes'){if(!f.touched.includes(e.id)){f.touched.push(e.id);e.skillStunUntil=Math.max(e.skillStunUntil||0,this.combatTime+1);}this.hit(e,(24+this.wave*4)*active,-1,'skill');}}f.life=Math.max(0,f.life-dt);}this.skillFields=this.skillFields.filter(f=>f.life>0);}const was=this.running;super.step(dt);if(was&&!this.running){this.skillFields=[];this.skillRevision++;}}
}
GW.Game=Game;GW.SKILL_ITEMS=ITEMS;GW.roadPoint=roadPoint;
})(globalThis);

;
/* Shared socket and gem rules. The empowered socket is identified by gem id,
   so removing a normal gem never shifts the empowered gem into a normal slot. */
(function(root){const GW=root.GW,Base=GW.Game,S=GW.SUPPORTS;
Object.assign(S,{
 emberheart:{name:'หัวใจเถ้าถ่าน',icon:'♨',cost:240,desc:'ดาเมจไฟและเผาไหม้ +45% · ดาเมจโจมตี −12% · ต้องมีไฟจากป้อมไฟหรือประกายไฟ'},
 venomheart:{name:'มรกตอสรพิษ',icon:'☘',cost:240,desc:'ดาเมจพิษทั้งหมด +35% · ยิงช้าลง 10% · ใช้กับป้อมสวนพิษ'},
 glaciergem:{name:'น้ำตาเหมันต์',icon:'❄',cost:220,desc:'สโลว์อยู่นาน +45% · ดาเมจ −12% · ต้องมีสโลว์อยู่แล้ว'},
 resonator:{name:'ผลึกกังวาน',icon:'◈',cost:250,desc:'ระยะค้นหาเป้าหมายชิ่ง +40% · ยิงช้าลง 10% · ต้องมีการชิ่ง'},
 siegestone:{name:'อำพันล้อมเมือง',icon:'✹',cost:260,desc:'รัศมีระเบิด +35% · ยิงช้าลง 12% · ต้องมีวงระเบิด'},
 predator:{name:'เขี้ยวนักล่า',icon:'†',cost:230,desc:'โจมตีตัวที่มีเลือดมากกว่า 80% แรง +35% · ระยะ −10%'},
 pursuit:{name:'ปีกไล่ล่า',icon:'➶',cost:230,desc:'โจมตีตัวที่เดินพ้น 70% ของทางแรง +30% · ยิงช้าลง 10%'},
 rupture:{name:'ศิลาทลายเกราะ',icon:'↗',cost:250,desc:'โจมตีตัวที่มีเกราะตั้งต้นแรง +30% · ต่อตัวไร้เกราะ −8%'},
 frenzy:{name:'ประกายคลั่ง',icon:'ϟ',cost:260,desc:'ยิงเร็ว +40% เมื่อมีศัตรูอย่างน้อย 4 ตัวในระยะ · ระยะ −12%'},
 solitude:{name:'จันทราเดียวดาย',icon:'☾',cost:260,desc:'ดาเมจ +45% เมื่อไม่มีป้อมโจมตีอื่นใน 95 หน่วย · ยิงช้าลง 10%'}
});
GW.gemSlots=t=>{if(t.gemLayout){const a=Array.from({length:4},(_,k)=>t.gemLayout[k]||null);return a.map((id,k)=>id&&t.supports.includes(id)&&(k!==2||id===t.prismaticGem)&&(k!==3||id===t.ascendantGem)?id:null);}const normal=t.supports.filter(id=>id!==t.prismaticGem&&id!==t.ascendantGem);return[normal[0]||null,normal[1]||null,t.prismaticGem||null,t.ascendantGem||null];};
class Game extends Base{
 constructor(...a){super(...a);this.socketDrills=0;this.drillsFound=0;}
 gemPower(t,id){return t?.ascendantGem===id?1.5:t?.prismaticGem===id?1.2:1;}
 gemPenalty(t,id){return t?.prismaticGem===id||t?.ascendantGem===id?0:1;}
 drillSocket(i){const t=this.towers[i];if(!t||!this.prep()||t.thirdSocket||this.socketDrills<1)return false;this.socketDrills--;t.thirdSocket=true;this.message('เจาะช่องอัญมณีที่ 3 แล้ว · ข้อดี ×1.2 และไม่มีข้อเสียจาก Gem ช่องนี้');return true;}
 socket(i,id,slot){const t=this.towers[i];if(!t||!Object.hasOwn(S,id)||!this.prep()||t.supports.includes(id)||t.type==='aura'&&id!=='reach'&&slot!==3)return false;const slots=GW.gemSlots(t);if(slot===undefined)slot=slots.findIndex((x,k)=>!x&&(k<2||k===2&&t.thirdSocket||k===3&&t.fourthSocket));if(!Number.isInteger(slot)||slot<0||slot>3||slots[slot]||slot===2&&!t.thirdSocket||slot===3&&!t.fourthSocket)return false;const cost=this.supportCost(id);if(this.gold<cost)return false;this.gold-=cost;t.spent+=cost;this.stats.spent+=cost;t.supports.push(id);t.supportPaid[id]=cost;t.gemLayout=slots;t.gemLayout[slot]=id;if(slot===2)t.prismaticGem=id;if(slot===3)t.ascendantGem=id;this.message('ติดตั้ง '+S[id].name+(slot===2?' ในช่องเสริมพลัง ×1.2':''));return true;}
 unsocket(i,id){const t=this.towers[i],slots=t?GW.gemSlots(t):null;const ok=super.unsocket(i,id);if(ok){t.gemLayout=slots.map(s=>s===id?null:s);if(t.prismaticGem===id)t.prismaticGem=null;if(t.ascendantGem===id)t.ascendantGem=null;}return ok;}
 towerStats(i,aura=true){const s=super.towerStats(i,aura),t=this.towers[i];if(!s||!t)return s;const has=id=>t.supports.includes(id),p=id=>this.gemPower(t,id),n=id=>this.gemPenalty(t,id);
 for(const id of ['emberheart','glaciergem'])if(has(id))s.damage*=1-.12*n(id);
 for(const [id,penalty]of [['venomheart',.10],['resonator',.10],['siegestone',.12],['pursuit',.10],['solitude',.10]])if(has(id))s.cooldown*=1+penalty*n(id);
 if(has('predator'))s.range*=1-.10*n('predator');if(has('frenzy')){s.range*=1-.12*n('frenzy');const pos=this.positions[i];if(this.gemUnconditional?.(t,'frenzy')||this.enemies.filter(e=>!e.dead&&Math.hypot(e.x-pos[0],e.y-pos[1])<=s.range).length>=4)s.cooldown/=1+.40*p('frenzy');}
 if(has('solitude')){const pos=this.positions[i];if(this.gemUnconditional?.(t,'solitude')||!this.towers.some((other,j)=>other&&j!==i&&other.type!=='aura'&&Math.hypot(this.positions[j][0]-pos[0],this.positions[j][1]-pos[1])<95))s.damage*=1+.45*p('solitude');}
 s.dps=s.damage/s.cooldown;return s;}
 attackRadius(i,r){const t=this.towers[i];return super.attackRadius(i,r)*(t.supports.includes('siegestone')?1+.35*this.gemPower(t,'siegestone'):1);}
 gemChainRange(i){const t=this.towers[i];return t.supports.includes('resonator')?1+.4*this.gemPower(t,'resonator'):1;}
 chainCount(i,n){const t=this.towers[i];if((t.prismaticGem==='chain'||t.ascendantGem==='chain')&&this.random()<this.gemPower(t,'chain')-1)n++;return super.chainCount(i,n);}
 slowEnemy(e,amount,duration){const t=this.towers[this._attackSlot];if(t?.supports.includes('glaciergem'))duration*=1+.45*this.gemPower(t,'glaciergem');return super.slowEnemy(e,amount,duration);}
 hit(e,amount,i,type='physical',pierce=0){if(e.dead)return;const t=this.towers[i];if(t){const has=id=>t.supports.includes(id),p=id=>this.gemPower(t,id);if(has('predator')&&(this.gemUnconditional?.(t,'predator')||e.hp/e.maxHp>.8))amount*=1+.35*p('predator');if(has('pursuit')&&(this.gemUnconditional?.(t,'pursuit')||e.d>GW.length*.7))amount*=1+.30*p('pursuit');if(has('rupture'))amount*=this.gemUnconditional?.(t,'rupture')||e.armor>0?1+.30*p('rupture'):1-.08*this.gemPenalty(t,'rupture');if((type==='fire'||this.gemUnconditional?.(t,'emberheart'))&&has('emberheart'))amount*=1+.45*p('emberheart');if((type==='poison'||this.gemUnconditional?.(t,'venomheart'))&&has('venomheart'))amount*=1+.35*p('venomheart');}
 const before=this.kills;super.hit(e,amount,i,type,pierce);if(e.dead&&this.kills>before&&!e._socketDropRolled){e._socketDropRolled=true;if(this.random()<(e.kind==='boss'?.20:.02)){this.socketDrills++;this.drillsFound++;this.message('ได้รับสว่านเจาะอัญมณี +1 · มี '+this.socketDrills+' ชิ้น');this.event('reaction',{x:e.x,y:e.y-22,label:'+1 SOCKET DRILL',color:'#d4f3ac',life:1.4,max:1.4});}}
 }
 blueprint(i){const b=super.blueprint(i),t=this.towers[i];return b?{...b,thirdSocket:!!t.thirdSocket,prismaticGem:t.prismaticGem||null,socketLayout:GW.gemSlots(t)}:null;}
 quoteBlueprint(b){if(b?.socketLayout!==undefined){const a=b.socketLayout;if(!Array.isArray(b.supports)||!Array.isArray(a)||![3,4].includes(a.length)||a.some(id=>id!==null&&(typeof id!=='string'||!b.supports.includes(id)))||a.filter(Boolean).length!==b.supports.length||new Set(a.filter(Boolean)).size!==a.filter(Boolean).length||(a[2]||null)!==(b.prismaticGem||null)||(a[3]||null)!==(b.ascendantGem||null))return null;}const q=super.quoteBlueprint(b);return q?{...q,drills:b.thirdSocket?1:0}:null;}
 applyBlueprint(i,b){const old=this.towers[i],needs=b?.thirdSocket&&!old?.thirdSocket;if(needs&&(!this.prep()||this.socketDrills<1)){this.message('แบบแปลนนี้ต้องใช้สว่านเจาะช่อง 1 ชิ้น');return false;}const ok=super.applyBlueprint(i,b);if(ok){if(needs)this.socketDrills--;if(old?.thirdSocket)this.towers[i].thirdSocket=true;}return ok;}
}
GW.Game=Game;
})(globalThis);

;
/* Fourth socket crafting and late-wave saboteur. Shared deterministic rules. */
(function(root){const GW=root.GW,Base=GW.Game;
GW.SOCKET_AFFIXES={power:{name:'พลังโบราณ',desc:'ดาเมจ +15%'},haste:{name:'จังหวะเหนือกาล',desc:'ยิงเร็ว +12%'},range:{name:'สายตาดารา',desc:'ระยะ +15%'},pierce:{name:'เขี้ยวสุญญะ',desc:'เจาะเกราะเพิ่ม 20%'},echo:{name:'เสียงแห่งโชค',desc:'โอกาสยิงซ้ำเพิ่ม 5%'},stun:{name:'ผนึกกระแทก',desc:'โจมตีมีโอกาส 10% หยุดศัตรู 0.5 วินาที'}};
class Game extends Base{
 constructor(...a){super(...a);this.affixScrolls=0;this.affixScrollsFound=0;this.affixRerolls=0;this.craftAttempts=0;this.craftSuccesses=0;this.clownEvent=null;this.clownSerial=0;}
 rerollFourthAffix(i){const t=this.towers[i];if(!t||!this.prep()||!t.fourthSocket||!GW.SOCKET_AFFIXES[t.socketAffix]||this.affixScrolls<1||this.socketDrills<2||this.gold<100)return null;const previous=t.socketAffix,ids=Object.keys(GW.SOCKET_AFFIXES).filter(id=>id!==previous),affix=ids[Math.min(ids.length-1,Math.floor(this.random()*ids.length))];this.affixScrolls--;this.socketDrills-=2;this.gold-=100;this.stats.spent+=100;t.socketAffix=affix;this.affixRerolls++;this.message('รีสถานะสำเร็จ · '+GW.SOCKET_AFFIXES[affix].name);return {previous,affix,slot:i,towerId:t.id};}
 gemUnconditional(t,id){return !!id&&t?.fourthSocket&&t.ascendantGem===id;}
 craftFourthSocket(i){const t=this.towers[i];if(!t||!this.prep()||!t.thirdSocket||t.fourthSocket||this.socketDrills<20||this.gold<100)return null;this.socketDrills-=20;this.gold-=100;this.stats.spent+=100;this.craftAttempts++;const success=this.random()<.6;let affix=null;if(success){const ids=Object.keys(GW.SOCKET_AFFIXES);affix=ids[Math.min(ids.length-1,Math.floor(this.random()*ids.length))];t.fourthSocket=true;t.socketAffix=affix;this.craftSuccesses++;}const result={success,affix,slot:i,towerId:t.id,attempt:this.craftAttempts};this.lastSocketCraft=result;this.message(success?'คราฟสำเร็จ · ช่องที่ 4 พร้อม '+GW.SOCKET_AFFIXES[affix].name:'คราฟไม่สำเร็จ · ใช้สว่าน 20 ชิ้นและทอง 100 แล้ว');return result;}
 towerDisabled(i){const t=this.towers[i];return !!t&&(t.disabledUntil||0)>this.combatTime;}
 auraTargets(i){return this.towerDisabled(i)?[]:super.auraTargets(i);}
 auraAt(i){let level=0;this.towers.forEach((t,j)=>{if(t?.type==='aura'&&j!==i&&!this.towerDisabled(j)&&Math.hypot(this.positions[j][0]-this.positions[i][0],this.positions[j][1]-this.positions[i][1])<this.towerStats(j,false).range)level=Math.max(level,t.level);});return level;}
 towerStats(i,includeAura=true){const s=super.towerStats(i,includeAura),t=this.towers[i];if(!s||!t)return s;if(t.fourthSocket&&t.ascendantGem){if(t.socketAffix==='power')s.damage*=1.15;if(t.socketAffix==='haste')s.cooldown/=1.12;if(t.socketAffix==='range')s.range*=1.15;}s.disabled=this.towerDisabled(i);s.dps=s.disabled?0:s.damage/s.cooldown;return s;}
 strike(i,e,echo=false){if(this.towerDisabled(i))return;return super.strike(i,e,echo);}
 hit(e,amount,i,type='physical',pierce=0){const t=this.towers[i];if(t?.fourthSocket&&t.ascendantGem&&!e.dead){if(t.socketAffix==='pierce')pierce=1-(1-pierce)*.8;if(t.socketAffix==='stun'&&this._directStrikeDepth&&this.random()<.1)e.skillStunUntil=Math.max(e.skillStunUntil||0,this.combatTime+.5);}const before=this.kills,result=super.hit(e,amount,i,type,pierce);if(e.dead&&this.kills>before&&!e._affixScrollRolled){e._affixScrollRolled=true;if(this.random()<(e.kind==='boss'?.15:.01)){this.affixScrolls++;this.affixScrollsFound++;this.message('ได้รับใบรีสถานะช่องที่ 4 +1 · มี '+this.affixScrolls+' ใบ');this.event('reaction',{x:e.x,y:e.y-38,label:'+1 AFFIX SCROLL',color:'#ebc5ff',life:1.6,max:1.6});}}return result;}
 echoChance(i,base){const t=this.towers[i];return Math.min(.65,super.echoChance(i,base)+(t.fourthSocket&&t.ascendantGem&&t.socketAffix==='echo'?.05:0));}
 start(){const ok=super.start();if(!ok)return false;this.clownEvent=null;for(const t of this.towers)if(t)t.disabledUntil=0;if(this.wave>50){const targets=this.towers.flatMap((t,i)=>t?[i]:[]);if(targets.length&&this.random()<.2){const i=targets[Math.min(targets.length-1,Math.floor(this.random()*targets.length))];this.clownEvent={id:++this.clownSerial,slot:i,towerId:this.towers[i].id,start:this.combatTime,land:this.combatTime+2,end:Infinity,applied:false};this.message('ตัวตลกเงากำลังโรยตัว! ป้อม #'+(i+1)+' กำลังถูกก่อกวน');}}return true;}
 step(dt){if(this.running&&!this.ended){const ev=this.clownEvent;if(ev&&!ev.applied&&this.combatTime+dt>=ev.land){const t=this.towers[ev.slot];if(t?.id===ev.towerId){t.disabledUntil=ev.end;this.message('ตัวตลกปิดป้อม #'+(ev.slot+1)+' จนจบเวฟ');}ev.applied=true;}}super.step(dt);if(!this.running){for(const t of this.towers)if(t)t.disabledUntil=0;this.clownEvent=null;}}
 blueprint(i){const b=super.blueprint(i),t=this.towers[i];return b?{...b,fourthSocket:!!t.fourthSocket,ascendantGem:t.ascendantGem||null,socketAffix:t.socketAffix||null}:null;}
 applyBlueprint(i,b){const old=this.towers[i];if(b?.fourthSocket&&!old?.fourthSocket){this.message('ต้องคราฟช่องที่ 4 ของป้อมปลายทางก่อนใช้แบบแปลนนี้');return false;}const affix=old?.socketAffix,had=old?.fourthSocket,ok=super.applyBlueprint(i,b);if(ok&&had){this.towers[i].fourthSocket=true;this.towers[i].socketAffix=affix;}return ok;}
}
GW.Game=Game;
})(globalThis);


;
/* 20 schools x 30 nodes. Existing ids/mechanics are retained. */
(function(root){const {BRANCHES,NODES,NODE_EFFECTS:E}=root.GW;
const profiles={
flame:[['damage.fire',.07],['burnDamage',.10],['aoe.fire',.06],['burnDuration',.08],['boss.fire',.07],['evolvedRate.fire',.04],['reaction.detonate',.08]],
winter:[['damage.frost',.06],['slowDuration',.07],['range.frost',.05],['slowStrength',.01],['reaction.shatter',.08],['evolvedDamage.frost',.07],['boss.frost',.06]],
tempest:[['damage.storm',.06],['chainRange',.07],['rate.storm',.04],['reaction.conduction',.08],['boss.storm',.06],['evolvedRate.storm',.04],['echoChance',.01]],
blight:[['poisonDamage',.08],['poisonDuration',.08],['damage.venom',.06],['range.venom',.05],['reaction.detonate',.07],['evolvedDamage.venom',.07],['execute.venom',.06]],
steel:[['damage.physical',.05],['pierce.physical',.05],['range.physical',.04],['critChance.physical',.02],['boss.physical',.05],['reaction.shatter',.07],['execute.physical',.06]],
arcane:[['damage.all',.025],['range.all',.025],['rate.all',.02],['auraPower',.025],['auraRange',.04],['evolvedDamage.all',.035],['echoChance',.01]],
nature:[['poisonDuration',.07],['slowDuration',.07],['poisonDamage',.06],['coreMax',1],['fieldDamage',.08],['auraRange',.04],['fieldRadius',.06]],
fortunePath:[['supportDiscount',.02],['buildDiscount',.015],['upgradeDiscount',.02],['waveBonus',6],['evolutionDiscount',.02],['range.all',.02],['damage.all',.02]],
precision:[['critChance.sniper',.025],['execute.physical',.06],['boss.physical',.06],['critMult',.04],['pierce.physical',.05],['range.sniper',.05],['damage.sniper',.06]],
void:[['echoChance',.012],['reactionCooldown',.025],['reaction.all',.045],['evolvedDamage.all',.035],['boss.all',.035],['execute.all',.035],['chainRange',.05]],
barrage:[['damage.bolt',.06],['rate.bolt',.04],['range.bolt',.05],['pierce.bolt',.06],['critChance.bolt',.025],['evolvedDamage.bolt',.07],['boss.bolt',.07]],
pyre:[['reaction.detonate',.09],['burnDamage',.09],['burnDuration',.08],['aoe.fire',.07],['rate.fire',.04],['evolvedDamage.fire',.07],['execute.fire',.07]],
prism:[['reaction.conduction',.09],['reaction.shatter',.09],['slowDuration',.07],['range.frost',.05],['chainRange',.07],['rate.frost',.04],['slowStrength',.01]],
artillery:[['damage.cannon',.07],['aoe.cannon',.07],['rate.cannon',.04],['pierce.cannon',.06],['critChance.cannon',.025],['evolvedDamage.cannon',.08],['boss.cannon',.07]],
deadwatch:[['damage.sniper',.07],['range.sniper',.06],['critChance.sniper',.025],['critMult',.05],['pierce.sniper',.06],['execute.sniper',.07],['evolvedRate.sniper',.04]],
relay:[['auraPower',.035],['auraRange',.05],['range.aura',.05],['damage.all',.025],['rate.all',.02],['evolvedDamage.all',.035],['supportDiscount',.02]],
bulwark:[['coreMax',1],['healWave',1],['damage.all',.025],['slowDuration',.05],['range.all',.025],['boss.all',.035],['execute.all',.035]],
treasure:[['waveBonus',6],['buildDiscount',.015],['upgradeDiscount',.02],['supportDiscount',.02],['evolutionDiscount',.02],['damage.all',.02],['range.all',.02]],
reliccraft:[['perRelicDamage',.004],['perRelicRange',.003],['evolvedDamage.all',.04],['evolutionDiscount',.02],['reaction.all',.04],['waveBonus',6],['evolvedRate.all',.025]],
reverb:[['echoChance',.012],['chainRange',.06],['reactionCooldown',.025],['reaction.all',.045],['rate.all',.02],['boss.all',.035],['evolvedRate.all',.025]]
};
// Aliases are resolved by the existing school name when ids differ.
const suffix=['ประตูชำนาญ','อาวุธประจำสาย','จังหวะประจำสาย','วิถีสนับสนุน','ลับคมขั้นลึก','วางจังหวะขั้นลึก','จัดแนวขั้นลึก','แก่นพลังชั้นสอง','สายธารชั้นสอง','เครือข่ายชั้นสอง','อาวุธแห่งผู้พิทักษ์','จังหวะแห่งผู้พิทักษ์','ขอบเขตแห่งผู้พิทักษ์','ผสานพลังโบราณ','ผสานจังหวะโบราณ','ผสานแนวรบโบราณ','มหาคัมภีร์อาวุธ','มหาคัมภีร์จังหวะ','มหาคัมภีร์สนับสนุน'];
for(const b of BRANCHES){let p=profiles[b.id]||profiles[({mutation:'blight',aegis:'bulwark',engineering:'relay',reliquary:'reliccraft'})[b.id]];if(!p){const id=/RELAY/.test(b.name)?'relay':/BULWARK|BASTION|WARD/.test(b.name)?'bulwark':/TREASURE|GOLD|MERC/.test(b.name)?'treasure':/RELIC|ANCIENT/.test(b.name)?'reliccraft':null;p=profiles[id];}if(!p)throw Error('Missing 600-node profile '+b.id+' '+b.name);
const old=b.nodes.length;for(let k=0;k<19;k++){const tier=old+k,id=b.id+'_master_'+k,index=k%p.length,[key,base]=p[index],mult=k>=16?1.5:k>=10?1.25:1,value=Number.isInteger(base)?base:Math.round(base*mult*10000)/10000,effects={[key]:value};if(k>=13){const [key2,v2]=p[(index+3)%p.length];effects[key2]=Number.isInteger(v2)?v2:Math.round(v2*.5*10000)/10000;}E[id]=effects;const name=b.th+' · '+suffix[k],desc='เสริมความชำนาญสาย '+b.th+' · ดูค่าพลัง ตัวอย่าง และป้อมที่ได้รับผลด้านขวา';b.nodes.push([id,name,desc]);const requires=k===0?[]:k<=3?[b.nodes[old][0]]:[b.nodes[tier-3][0]],requiresAny=k===0?[b.nodes[9][0],b.nodes[10][0]]:[];NODES.push({id,name,desc,branch:b.id,color:b.color,tier,requires,requiresAny,keystone:k>=16});}}
if(NODES.length!==600||new Set(NODES.map(n=>n.id)).size!==600)throw Error('Invalid 600-node catalogue');
})(globalThis);


;
/* Fifty unique Relics. New effects use the same bounded combat modifiers as Nodes. */
(function(root){const GW=root.GW,Base=GW.Game;
const rows=[
['arrowQuiver','แล่งศรพฤกษา','damage.bolt',.18,'#b4d790'],
['blazingLantern','ตะเกียงเพลิงนิรันดร์','damage.fire',.18,'#ffac71'],
['iceChalice','จอกเหมันต์','damage.frost',.18,'#a8eaff'],
['stormBattery','แกนอัสนี','damage.storm',.18,'#c8a1ff'],
['plagueVial','ขวดกาฬมรกต','damage.venom',.18,'#9de27a'],
['siegeWheel','จักรล้อมเมือง','damage.cannon',.18,'#e6bf89'],
['dawnScope','กล้องรุ่งอรุณ','damage.sniper',.18,'#ffe0a1'],
['relayBell','ระฆังประสานเวท','auraPower',.08,'#94e4c9'],
['windBoots','รองเท้าปีกวายุ','rate.all',.06,'#b4e7cf'],
['huntersCompass','เข็มทิศนักล่า','range.all',.08,'#c6daa4'],
['obsidianWhetstone','หินลับคมรัตติกาล','pierce.physical',.18,'#b4b1c9'],
['bloodRuby','ทับทิมปิดชีพ','execute.all',.15,'#ef9ba2'],
['titanChain','โซ่พันธนาการยักษ์','boss.all',.15,'#d6b483'],
['silverDice','ลูกเต๋าจันทรา','critChance.all',.06,'#dbdfed'],
['wolfFang','เขี้ยวจ่าฝูง','critMult',.20,'#ead5b3'],
['sunOil','น้ำมันสุริยัน','burnDamage',.25,'#ffcf76'],
['everlastingWick','ไส้เทียนไม่ดับ','burnDuration',.25,'#ffdd92'],
['serpentScale','เกล็ดอสรพิษ','poisonDamage',.25,'#a6df9b'],
['rootHourglass','นาฬิการากไม้','poisonDuration',.25,'#c6ce86'],
['venomGoblet','จอกพิษโบราณ','poisonCap',2,'#b9e58e'],
['snowGlobe','ลูกแก้วป่าเหมันต์','slowDuration',.25,'#b3e9ff'],
['winterFeather','ขนนกหิมะ','slowStrength',.04,'#d0f0ff'],
['thunderFork','ส้อมเสียงอัสนี','chainRange',.30,'#f2d98a'],
['echoShell','หอยสังข์สะท้อน','echoChance',.06,'#d6b4f1'],
['powderHorn','เขาดินปืนรูน','aoe.all',.15,'#e2c6a1'],
['prismAnvil','ทั่งปริซึมแตกเกราะ','reaction.shatter',.30,'#a4dce9'],
['alchemistMortar','ครกนักปรุงพิษ','reaction.detonate',.30,'#bad99b'],
['copperCoil','ขดลวดนำฟ้า','reaction.conduction',.30,'#a9e8e7'],
['ritualDrum','กลองพิธีโบราณ','reactionCooldown',.08,'#d9c88d'],
['mossLantern','ตะเกียงวิญญาณมอส','fieldDamage',.30,'#a0d8a2'],
['pollenPouch','ถุงละอองพฤกษา','fieldRadius',.25,'#ead997'],
['merchantSeal','ตราพ่อค้าพเนจร','waveBonus',25,'#e7c98c'],
['architectScroll','ม้วนแปลนผู้สร้าง','buildDiscount',.10,'#e6d6ac'],
['smithHammer','ค้อนช่างรูน','upgradeDiscount',.10,'#e8b681'],
['jewelerPliers','คีมช่างอัญมณี','supportDiscount',.10,'#a4e1cf'],
['ascensionKey','กุญแจจุติ','evolutionDiscount',.10,'#e6dc9e'],
['guardianAcorn','ลูกโอ๊กพิทักษ์','coreMax',4,'#b6dc9b'],
['springBasin','บ่อน้ำแห่งชีวิต','healWave',1,'#9be4e0']
];
GW.NEW_RELICS=rows.map(([id,name,key,value,color])=>({id,name,icon:'✦',desc:name,mods:{[key]:value},color}));GW.RELICS.push(...GW.NEW_RELICS);if(GW.RELICS.length!==50||new Set(GW.RELICS.map(r=>r.id)).size!==50)throw Error('Invalid relic catalogue');
GW.scaledRelicMods=(r,p)=>Object.fromEntries(Object.entries(r.mods||{}).map(([k,v])=>[k,k==='poisonCap'?Math.floor(v*p):['coreMax','healWave','waveBonus'].includes(k)?Math.round(v*p):v*p]));
class Game extends Base{
 mods(){const base=super.mods(),cached=this._relicMods50;if(cached?.base===base&&cached.revision===this.inventoryRevision)return cached.values;const values={...base};for(const r of GW.NEW_RELICS)if(this.relics?.has(r.id)){for(const[k,v]of Object.entries(GW.scaledRelicMods(r,this.relicPower(r.id))))values[k]=(values[k]||0)+v;}this._relicMods50={base,revision:this.inventoryRevision,values};return values;}
 chooseRelic(id){if(this.relics.has(id)||this.relicInventory.some(r=>r.id===id))return false;const before=this.maxLives,ok=super.chooseRelic(id);if(ok&&id==='guardianAcorn')this.lives=Math.min(this.maxLives,this.lives+Math.max(0,this.maxLives-before));return ok;}
 upgradeRelic(uid){const item=this.relicInventory.find(r=>r.uid===uid),before=this.maxLives,ok=super.upgradeRelic(uid);if(ok&&item?.id==='guardianAcorn')this.lives=Math.min(this.maxLives,this.lives+Math.max(0,this.maxLives-before));return ok;}
 offerRelics(){super.offerRelics();if(!this.relicChoices.length&&this.relics.size===50)this.message('สะสม Relic ครบ 50 ชนิดแล้ว · ร้านอัปขั้นยังเปิดตามปกติ');}
 relicRerollPrice(){return this.relicRerolls>=8?Infinity:this.relicRerolls<5?150:500;}
 relicRerollPool(){return GW.RELICS.filter(r=>!this.relics.has(r.id)&&!this.relicInventory.some(x=>x.id===r.id)&&!this.relicChoices.includes(r.id));}
 rerollRelics(){const price=this.relicRerollPrice(),pool=this.relicRerollPool();if(!this.prep()||!this.relicChoices.length||!Number.isFinite(price)||this.gold<price||!pool.length)return false;this.gold-=price;this.stats.spent+=price;this.relicRerolls++;this.relicChoices=[];while(pool.length&&this.relicChoices.length<3)this.relicChoices.push(pool.splice(Math.min(pool.length-1,Math.floor(this.random()*pool.length)),1)[0].id);this.inventoryRevision++;this.message('รีเฟรช Relic '+this.relicRerolls+'/8 · −'+price+' ทอง');return true;}
}
GW.Game=Game;
})(globalThis);

;
/* Shared companion rules. Missing species on legacy pets means goblin. */
(()=>{
const G=globalThis.GW;
G.PET_TIERS=['Common','Uncommon','Rare','Epic','Legendary'].map((name,id)=>({id,name,th:['นักเก็บเหรียญ','นักล่าสมบัติ','กัปตันไพลิน','ขุนโจรอเมทิสต์','ราชาสมบัติ'][id],chance:[.1,.15,.2,.3,.4][id],weight:[50,27,15,7,1][id],damage:(id+1)*.02,color:['#b5baac','#82db94','#77caff','#c28bff','#ffd76f'][id]}));
G.PET_SPECIES={
 goblin:{name:'ก๊อบลิน',skill:'เสี่ยงโชคทอง',names:G.PET_TIERS.map(t=>t.th)},
 deer:{name:'ภูตกวาง',skill:'พรแห่งพงไพร',names:['ลูกกวางแห่งมอส','ผู้พิทักษ์ดอกไม้','ภูตเขาไพลิน','ภูตพฤกษาอเมทิสต์','ราชันพงไพรศักดิ์สิทธิ์']},
 owl:{name:'นกฮูก',skill:'เนตรจันทรา',names:['นกฮูกใบไม้','ผู้เฝ้าพฤกษา','ผู้ทำนายไพลิน','ผู้หยั่งรู้ดาราม่วง','ราชันจันทราดารา']}
};
G.petSpecies=p=>Object.hasOwn(G.PET_SPECIES,p?.species||'')?p.species:'goblin';
G.petName=p=>G.PET_SPECIES[G.petSpecies(p)].names[p.tier];
G.petSkillDescription=p=>{const k=G.petSpecies(p),chance=Math.round(G.PET_TIERS[p.tier].chance*100);return G.PET_SPECIES[k].skill+' — '+(k==='deer'?'ฟื้นเลือดฐาน '+[1,1,2,2,3][p.tier]+' หน่วย ไม่เกินเลือดสูงสุด · สโลว์ศัตรูทั้งสนาม '+[20,25,30,35,40][p.tier]+'% นาน 8 วินาที (บอส '+[10,12.5,15,17.5,20][p.tier]+'% และคิดต้านสโลว์)':k==='owl'?'เลือกบอสก่อน แล้วเลือกตัวที่เลือดเหลือสูงสุด · รับดาเมจจากป้อมเพิ่ม '+[15,20,25,30,40][p.tier]+'% นาน 12 วินาที · เป้าหมายตายหรือหลุด ย้ายตราโดยไม่เพิ่มเวลา':'สุ่มทองรางวัลจบเวฟ ×2–×4 · ไม่คูณทองฆ่ามอนหรือเงินที่มีอยู่')+(k==='goblin'?' · โอกาสสำเร็จ '+chance+'%':' · กดใช้แล้วทำงานแน่นอน')+' · ใช้ได้ทุก 3 เวฟ';};
G.PET_AFFIXES={power:{label:'ดาเมจ +8%',value:.08},range:{label:'ระยะ +10%',value:.10},haste:{label:'ความเร็วโจมตี +6%',value:.06}};
const Base=G.Game;
G.Game=class extends Base{
 constructor(...args){super(...args);this.pet=null;this.petReadyWave=0;this.petCastWave=-1;this.petMultiplier=1;this.petRewardResult=null;this.petSkillState=null;this.petCastResult=null;}
 canCastPet(){return !!(this.running&&!this.ended&&this.pet&&this.wave>=this.petReadyWave&&this.petCastWave!==this.wave);}
 castPet(){
  if(!this.canCastPet())return false;
  const kind=G.petSpecies(this.pet),tier=this.pet.tier;
  this.petCastWave=this.wave;this.petReadyWave=this.wave+3;this.petMultiplier=1;this.petSkillState=null;
  const success=kind!=='goblin'||this.random()<G.PET_TIERS[tier].chance;this.petCastResult={kind,success,wave:this.wave};
  if(!success){this.message(G.PET_SPECIES[kind].skill+' ไม่สำเร็จ · ใช้ใหม่เวฟ '+this.petReadyWave);return true;}
  if(kind==='goblin'){this.petMultiplier=2+Math.min(2,Math.floor(this.random()*3));this.message('โชคก๊อบลิน ×'+this.petMultiplier+' · คูณเฉพาะทองรางวัลเมื่อผ่านเวฟนี้');}
  if(kind==='deer'){
   const before=this.lives;this.lives=Math.min(this.maxLives,this.lives+[1,1,2,2,3][tier]);
   this.petSkillState={kind,until:this.combatTime+8,started:this.combatTime,slow:[.20,.25,.30,.35,.40][tier],healed:this.lives-before};
   this.message('พรแห่งพงไพร · ฟื้นเลือด '+(this.lives-before)+' · สโลว์ '+Math.round(this.petSkillState.slow*100)+'% นาน 8 วินาที');
  }
  if(kind==='owl'){
   this.petSkillState={kind,until:this.combatTime+12,started:this.combatTime,amp:[.15,.20,.25,.30,.40][tier],targetId:null};this.petMarkedEnemy();
   this.message('เนตรจันทรา · เป้าหมายรับดาเมจเพิ่ม '+Math.round(this.petSkillState.amp*100)+'% นาน 12 วินาที');
  }
  return true;
 }
 petMarkedEnemy(){const s=this.petSkillState;if(!s||s.kind!=='owl'||s.until<=this.combatTime)return null;let target=this.enemies.find(e=>!e.dead&&e.id===s.targetId);if(!target){target=this.enemies.filter(e=>!e.dead).sort((a,b)=>Number(b.kind==='boss')-Number(a.kind==='boss')||b.hp-a.hp||a.id-b.id)[0];s.targetId=target?.id??null;}return target||null;}
 hit(e,amount,...args){const target=this.petMarkedEnemy();return super.hit(e,amount*(target===e&&Number.isInteger(args[0])&&args[0]>=0?1+this.petSkillState.amp:1),...args);}
 skillMove(e){const normal=super.skillMove?super.skillMove(e):1,s=this.petSkillState;if(s?.kind!=='deer'||s.until<=this.combatTime)return normal;const amount=(s.slow??.3)*(e.kind==='boss'?.5:1)*(1-Math.max(0,Math.min(1,e.resistSlow||0)));return Math.min(normal,1-amount);}
 waveBonus(){return super.waveBonus()*(this.petCastWave===this.wave?this.petMultiplier:1);}
 towerStats(i,...args){const s=super.towerStats(i,...args),t=this.towers[i],p=this.pet;if(!s||!t||!p)return s;s.damage*=1+G.PET_TIERS[p.tier].damage;if(p.type===t.type){if(p.affix==='power')s.damage*=1.08;if(p.affix==='range')s.range*=1.10;if(p.affix==='haste')s.cooldown/=1.06;}s.dps=s.damage/s.cooldown;return s;}
 start(...args){const ok=super.start(...args);if(ok){this.petSkillState=null;this.petCastResult=null;}return ok;}
 step(dt){const was=this.running;this.petMarkedEnemy();super.step(dt);if(was&&!this.running){this.petSkillState=null;if(this.lives>0&&this.petCastWave===this.wave&&this.petMultiplier>1)this.petRewardResult={wave:this.wave,multiplier:this.petMultiplier,total:this.waveBonus()};}}
};
})();

/* Shared, saveable automation: normal unlock and skill rules remain authoritative. */
(()=>{
const G=globalThis.GW;
G.planAutoNodes=function(game,branch,start,end){
 const nodes=G.NODES.filter(n=>n.branch===branch),byId=new Map(nodes.map(n=>[n.id,n]));
 if(!byId.has(start)||!byId.has(end))return {error:'เลือกต้นทางและปลายทางในสายเดียวกัน',order:[]};
 const queue=[[start]],seen=new Set([start]);let path;
 while(queue.length){const p=queue.shift(),last=p[p.length-1];if(last===end){path=p;break;}for(const n of nodes)if([...n.requires,...n.requiresAny].includes(last)&&!seen.has(n.id)){seen.add(n.id);queue.push([...p,n.id]);}}
 if(!path)return {error:'ปลายทางต้องอยู่ถัดจากต้นทางตามเส้นเชื่อม เลือกจุดใหม่',order:[]};
 const route=new Set(path),done=new Set(game.nodes),order=[],visiting=new Set();
 function add(id){if(done.has(id))return;if(visiting.has(id))throw Error('วงเชื่อมผิดปกติ');const n=byId.get(id);if(!n)throw Error('มีเงื่อนไขข้ามสาย');visiting.add(id);n.requires.forEach(add);
  if(n.requiresAny.length&&!n.requiresAny.some(p=>done.has(p))){const options=n.requiresAny;const choice=options.find(p=>route.has(p))||options[0];add(choice);}
  visiting.delete(id);done.add(id);order.push(id);
 }
 try{path.forEach(add);}catch(e){return {error:e.message,order:[]};}
 return {order,path,error:null};
};
const Base=G.Game;
G.Game=class extends Base{
 constructor(...args){super(...args);this.autoNodes={enabled:false,branch:'flame',start:'embers',end:'embers',order:[],status:'off'};this.petAuto=false;}
 configureAutoNodes(branch,start,end,enabled=true){const plan=G.planAutoNodes(this,branch,start,end);if(plan.error)return plan;this.autoNodes={enabled,branch,start,end,order:plan.order,status:enabled?'waiting':'off'};this.processAutoNodes();return plan;}
 processAutoNodes(){const a=this.autoNodes;if(!a?.enabled||this.ended)return;for(const id of a.order){if(this.has(id))continue;if(this.points<1){a.status='waiting';return;}if(!this.unlock(id)){a.enabled=false;a.status='blocked';return;}}a.enabled=false;a.status='complete';}
 refundNodes(...args){const ok=super.refundNodes(...args);if(ok){this.autoNodes.enabled=false;this.autoNodes.status='off';}return ok;}
 step(dt){this.processAutoNodes();if(this.petAuto&&this.enemies.some(e=>!e.dead)&&this.canCastPet())this.castPet();super.step(dt);this.processAutoNodes();}
};
})();

/* Class III: branch-specific upgrades. All prices are fixed; effects use ordinary damage accounting. */
(()=>{const G=globalThis.GW,Base=G.Game;
const row=(name,role,desc,damage,rate,range=1)=>({name,role,desc,damage,rate,range,cost:4200});
G.CLASS3={
 volley:row('กองทัพเงาพงไพร','ฝนศร · เรนเจอร์สายหลัก','ทุก 4 ชุดยิง เรียกนักธนูเงา 3 ตน นาน 4 วิ · เงายิงแรง 60% รับผล Gem · เงาไม่เรียกเงาต่อ',5.33,1.6,1.12),
 ballista:row('หน้าไม้ตรึงราชัน','ทะลุแนว · ล่าบอส','ศรทะลุแนวเพิ่มสูงสุด 6 ตัวที่ 70% · ยิงเป้าเดิมครบ 4 ครั้ง ระเบิดฉมวกแรง 300%',5.73,1.35,1.12),
 dragon:row('มังกรเพลิงบรรพกาล','พ่นกรวย · กวาดฝูง','พ่นไฟเป็นกรวย · ทุก 8 ครั้ง ปล่อยลมหายใจมังกรไล่ตามถนน 3 วิ · ไฟเผาแรงขึ้นตามป้อม',2.5,1.6,1.08),
 meteor:row('ดาวดับสูญ','หลุมลาวา · ระเบิดทับจุด','อุกกาบาตทิ้งลาวา 4 วิ สูงสุด 3 หลุม · ยิงทับหลุมเดิมระเบิดเพิ่ม 100% และต่ออายุหลุม',3.6,1.05,1.08),
 glacier:row('หัวใจเหมันต์นิรันดร์','คุมฝูง · ความเย็นสะสม','อยู่ในวงครบ 2 วิ แช่แข็ง 0.7 วิ · ต้านแช่ซ้ำ 4 วิ · บอส/มอนบินรับสโลว์แทน · ตัวตายปล่อยคลื่นเย็น',8,1.2,1.2),
 prismLance:row('กระจกพิฆาตเจ็ดแสง','หักเหหอก · เครือข่ายผลึก','ยิงแล้วสร้างผลึก 5 วิ สูงสุด 3 จุด · ผลึกยิงหักเห 35% ใส่ศัตรูใกล้จุดนั้น · ไม่สร้างผลึกต่อ',7,1.25,1.1),
 orb:row('มหาวงจรอัสนี','วงจรไฟฟ้า · ฝูงหนาแน่น','ยิงติดตราตัวนำ · มีตัวนำใกล้กัน 3 ตัวขึ้นไป จะเกิดวงจรเพิ่ม 60% สูงสุด 5 ตัว ทุก 1 วิ',5.8,1.3,1.1),
 capacitor:row('หอกสายฟ้าพิพากษา','สะสมประจุ · ล่าบอส','ยิงเป้าเดิมครบ 5 ครั้ง ปล่อยสายฟ้าพิพากษาเพิ่ม 300% · เปลี่ยนเป้าเก็บประจุไว้ครึ่งหนึ่ง',11.8,1.2,1.1),
 toxicBloom:row('ราชินีรังปรสิต','ส่งต่อพิษ · ฝูงต่อเนื่อง','มอนติดพิษที่ตายในวงสร้างปรสิต · บินหาเป้าใหม่และฝากพิษ 3 วิ · สูงสุด 8 ตัว · ปรสิตไม่ให้กำเนิดซ้ำ',11.55,1.3,1.12),
 acid:row('เตาหลอมเกราะมรณะ','กัดเกราะ · เสริมกระสุน','ยิงกัดเกราะ 2 หน่วยต่อครั้ง สูงสุด 10 ต่อเป้า · เมื่อกัดเกราะสำเร็จ กระสุนนัดถัดไปแรงขึ้น 60%',12,1.3,1.1),
 mortar:row('ป้อมบัญชาการถล่มสมรภูมิ','ยิงเป็นชุด · สนับสนุนพื้นที่','ยิงตามเป้าหมายหรือพื้นที่ที่กำหนด พร้อมกระสุนตามอีก 2 ลูกที่ 20% · พักบรรจุนาน',4.4,.85,1.08),
 railgun:row('ปืนรางผ่าพิภพ','เจาะแนว · ทิ้งรอยแยก','ลำแสงทะลุแนวเพิ่มสูงสุด 4 ตัวที่ 25% · ทิ้งรอยแยกทำดาเมจ 2 วิ',7.75,.85,1.08),
 executioner:row('เนตรประหารราชัน','เล็งต่อเนื่อง · เจาะจุดอ่อน','ยิงเป้าเดิมครั้งที่ 4 โจมตีจุดอ่อนเพิ่ม 250% · เปลี่ยนเป้าเริ่มเล็งใหม่ · ไม่มีการประหารบอสทันที',5.6,1.5,1.08),
 rapid:row('หน่วยพิทักษ์พันเนตร','หลายเป้า · เก็บตัวหลุด','ปืนลอย 4 กระบอกช่วยยิงคนละเป้าที่ 20% ทุก 0.8 วิ · เลือกมอนใกล้ฐานก่อน · ปืนลอยไม่เรียกปืนเพิ่ม',4.48,1.3,1.1),
 sanctuary:row('มหาพฤกษาพันธสัญญา','ทีมเคลียร์ฝูง · เร่งยิง','ป้อมรับบัฟเต็ม 4 ป้อมสังหารครบ 6 ตัว เร่งยิงเพิ่ม 40% นาน 5 วิ · บัฟชนิดนี้ไม่ซ้อนกัน',1,1,1.12),
 overcharge:row('เครื่องปฏิกรณ์คราส','ปั้นตัวแบก · อัดพลัง','เลือกแกนหลัก 1 ป้อมในวง · อัดพลังเพิ่มดาเมจ 80% และยิงเร็ว 35% นาน 5 วิ คูลดาวน์ 15 วิ · เปิดออโต้หรือกดเองได้',1,1,1.1)
};
G.CLASS3.volley.cost=8000;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function lineDistance(e,x,y,tx,ty){const dx=tx-x,dy=ty-y,l=dx*dx+dy*dy,u=((e.x-x)*dx+(e.y-y)*dy)/(l||1);return u<0||u>1?Infinity:Math.hypot(e.x-x-u*dx,e.y-y-u*dy);}
G.Game=class extends Base{
 constructor(...a){super(...a);this.class3Fields=[];this.class3Units=[];this.class3Jobs=[];this._class3Secondary=false;this.class3Notice=false;}
 class3(i){const t=this.towers[i];return t?.class3===true?G.CLASS3[t.evolution]||null:null;}
 class3Unlocked(){return this.wave>=45;}
 class3Price(i){return G.CLASS3[this.towers[i]?.evolution]?.cost||4200;}
 class3Reason(i){const t=this.towers[i];return !t?.evolution?'เลือกวิวัฒนาการขั้น 2 ก่อน':this.class3(i)?'คลาส 3 แล้ว':!this.class3Unlocked()?'ปลดล็อกเมื่อถึงเวฟ 45':this.running?'อัปได้ระหว่างเวฟ':this.ended?'รันนี้จบแล้ว':this.gold<this.class3Price(i)?'ต้องมี '+this.class3Price(i).toLocaleString('en-US')+' ทอง':'พร้อมวิวัฒนาการ';}
 ascendClass3(i){const t=this.towers[i],cost=this.class3Price(i);if(!t||!G.CLASS3[t.evolution]||t.class3||!this.class3Unlocked()||this.running||this.ended||this.gold<cost)return false;this.gold-=cost;this.stats.spent+=cost;t.spent+=cost;t.class3=true;t.c3={};t.c3Auto=true;this.inventoryRevision++;this.message('จุติคลาส 3 · '+G.CLASS3[t.evolution].name);this.event('build',{x:this.positions[i][0],y:this.positions[i][1],color:'#f5d789'});return true;}
 evolution(i){const ev=super.evolution(i),c=this.class3(i);return ev&&c?{...ev,name:c.name,desc:c.desc,icon:'✦'}:ev;}
 towerStats(i,includeAura=true){const s=super.towerStats(i,includeAura),t=this.towers[i],c=this.class3(i);if(!s||!t)return s;if(c){s.damage*=c.damage;s.cooldown/=c.rate;s.range*=c.range;}
  if(includeAura&&t.type!=='aura'){let power=0,rate=0;this.towers.forEach((a,j)=>{if(!this.class3(j)||a.type!=='aura'||this.towerDisabled(j)||!this.auraFullTargets(j).includes(i))return;const q=a.c3||{};if(a.evolution==='sanctuary'&&q.until>this.combatTime)rate=Math.max(rate,.4);if(a.evolution==='overcharge'&&q.until>this.combatTime&&q.target===t.id){power=Math.max(power,.8);rate=Math.max(rate,.35);}});s.damage*=1+power;s.cooldown/=1+rate;}
  s.dps=s.disabled?0:s.damage/s.cooldown;return s;
 }
 setClass3Target(i,target){const t=this.towers[i];if(!this.class3(i)||t.evolution!=='overcharge'||!this.auraFullTargets(i).includes(target))return false;t.c3Target=this.towers[target].id;return true;}
 castClass3(i){const t=this.towers[i];if(!this.running||this.ended||!this.class3(i)||t.evolution!=='overcharge'||this.towerDisabled(i))return false;const q=t.c3??={},choices=this.auraFullTargets(i),target=choices.find(j=>this.towers[j].id===t.c3Target)??choices[0];if(target===undefined||(q.ready||0)>this.combatTime)return false;q.target=this.towers[target].id;q.until=this.combatTime+5;q.ready=this.combatTime+15;this.event('reaction',{x:this.positions[i][0],y:this.positions[i][1]-35,label:'OVERDRIVE',color:'#e6b2ff',life:1,max:1});return true;}
 class3Hit(e,damage,i,type=G.TOWERS[this.towers[i].type].type,pierce=0){if(!e||e.dead||this.towerDisabled(i))return;const old=this._class3Secondary;this._class3Secondary=true;try{this.hit(e,damage,i,type,pierce);}finally{this._class3Secondary=old;}}
 class3Area(i,x,y,radius,damage,type){for(const e of [...this.enemies])if(!e.dead&&Math.hypot(e.x-x,e.y-y)<=radius)this.class3Hit(e,damage,i,type);this.event('blast',{x,y,radius,color:G.TOWERS[this.towers[i].type].color});}
 attackRadius(i,r){return this.class3(i)&&this.towers[i].evolution==='dragon'?0:super.attackRadius(i,r);}
 strike(i,target,echo=false){const t=this.towers[i],c=this.class3(i);if(!c||echo||this._class3Secondary)return super.strike(i,target,echo);if(!target||target.dead||this.towerDisabled(i))return;
  const q=t.c3??={},kind=t.evolution,p=this.positions[i],s=this.towerStats(i),x=target.x,y=target.y,id=target.id;
  q.shots=(q.shots||0)+1;if(q.target!==id){q.count=kind==='capacitor'?Math.floor((q.count||0)/2):0;q.target=id;}q.count=(q.count||0)+1;
  if(kind==='toxicBloom')target.c3ParasiteOnly=false;const stock=kind==='acid'&&q.stock;q.stock=false;super.strike(i,target,echo);
  if(kind==='volley'&&q.shots%4===0){this.class3Units=this.class3Units.filter(u=>u.owner!==i||u.kind!=='shadow');for(let k=0;k<3;k++)this.class3Units.push({kind:'shadow',owner:i,towerId:t.id,x:p[0]+Math.cos(k*2.1)*25,y:p[1]-20+Math.sin(k*2.1)*15,life:4,cd:k*.14});}
  if(kind==='ballista'||kind==='railgun'){const dx=x-p[0],dy=y-p[1],len=Math.hypot(dx,dy)||1,tx=p[0]+dx/len*s.range,ty=p[1]+dy/len*s.range,cap=kind==='ballista'?6:4;this.event('lightning',{x:p[0],y:p[1]-20,tx,ty,color:kind==='ballista'?'#e9e7b0':'#88fff4'});for(const e of this.enemies.filter(e=>!e.dead&&e.id!==id&&lineDistance(e,p[0],p[1],tx,ty)<15).slice(0,cap))this.class3Hit(e,s.damage*(kind==='ballista'?.7:.25),i,'physical',.65);if(kind==='railgun'){this.class3Fields=this.class3Fields.filter(f=>f.owner!==i);this.class3Fields.push({kind:'rift',owner:i,towerId:t.id,x:p[0],y:p[1],tx,ty,life:2,dps:s.damage*.08});}else if(q.count>=4){q.count=0;this.class3Area(i,x,y,48,s.damage*3,'physical');}}
  if(kind==='dragon'){const angle=Math.atan2(y-p[1],x-p[0]);for(const e of this.enemies)if(!e.dead&&e.id!==id&&Math.hypot(e.x-p[0],e.y-p[1])<=s.range&&Math.cos(Math.atan2(e.y-p[1],e.x-p[0])-angle)>.82){this.class3Hit(e,s.damage*.65,i,'fire');if(!e.dead){e.burn=Math.max(e.burn,3);e.burnDps=Math.max(e.burnDps,s.damage*.15);e.burnOwner=i;}}this.event('class3cone',{x:p[0],y:p[1],angle,radius:s.range,color:'#ff9e45',life:.22,max:.22});if(q.shots%8===0){this.class3Units=this.class3Units.filter(u=>u.owner!==i||u.kind!=='dragon');this.class3Units.push({kind:'dragon',owner:i,towerId:t.id,d:target.d,x,y,life:3,cd:0,damage:s.damage*.55});}}
  if(kind==='meteor'){let f=this.class3Fields.find(f=>f.owner===i&&f.kind==='lava'&&Math.hypot(f.x-x,f.y-y)<50);if(f){this.class3Area(i,x,y,65,s.damage,'fire');f.life=4;}else{const own=this.class3Fields.filter(f=>f.owner===i);if(own.length>=3)this.class3Fields.splice(this.class3Fields.indexOf(own[0]),1);this.class3Fields.push({kind:'lava',owner:i,towerId:t.id,x,y,radius:52,life:4,dps:s.damage*.2});}}
  if(kind==='prismLance'){for(const u of this.class3Units.filter(u=>u.owner===i&&u.kind==='prism')){const e=this.enemies.filter(e=>!e.dead&&dist(e,u)<100).sort((a,b)=>b.d-a.d)[0];if(e){this.class3Hit(e,s.damage*.35,i,'ice');this.event('lightning',{x:u.x,y:u.y,tx:e.x,ty:e.y,color:'#bdedff'});}}const own=this.class3Units.filter(u=>u.owner===i&&u.kind==='prism');if(own.length>=3)this.class3Units.splice(this.class3Units.indexOf(own[0]),1);this.class3Units.push({kind:'prism',owner:i,towerId:t.id,x:x+Math.cos(q.shots*2)*20,y:y+Math.sin(q.shots*2)*20,life:5});}
  if(kind==='orb'){for(const e of this.enemies.filter(e=>!e.dead&&Math.hypot(e.x-x,e.y-y)<100).slice(0,5))e.c3ConductorUntil=this.combatTime+3;const targets=this.enemies.filter(e=>!e.dead&&e.c3ConductorUntil>this.combatTime&&Math.hypot(e.x-x,e.y-y)<140).slice(0,5);if(targets.length>=3&&this.combatTime>=(q.ready||0)){q.ready=this.combatTime+1;for(let k=0;k<targets.length;k++){const e=targets[k],next=targets[(k+1)%targets.length];this.class3Hit(e,s.damage*.6,i,'lightning');this.event('lightning',{x:e.x,y:e.y,tx:next.x,ty:next.y,color:'#d0bdff'});}}}
  if(kind==='capacitor'&&q.count>=5){q.count=0;this.class3Hit(target,s.damage*3,i,'lightning');this.event('lightning',{x,y:y-180,tx:x,ty:y,color:'#e4f5ff'});}
  if(kind==='acid'){if(stock)this.class3Hit(target,s.damage*.6,i,'poison');const removed=Math.min(2,Math.max(0,target.armor),Math.max(0,10-(target.c3Corrosion||0)));if(removed>0){target.armor-=removed;target.c3Corrosion=(target.c3Corrosion||0)+removed;q.stock=true;}}
  if(kind==='mortar'){const focus=t.c3Focus||{x,y};for(let k=1;k<=2;k++)this.class3Jobs.push({owner:i,towerId:t.id,x:focus.x+(k===1?-22:22),y:focus.y,at:this.combatTime+k*.3,damage:s.damage*.2,radius:65});}
  if(kind==='executioner'&&q.count>=4){q.count=0;this.class3Hit(target,s.damage*2.5,i,'physical',.6);this.event('reaction',{x,y:y-25,label:'WEAK POINT',color:'#ffe1a0',life:.6,max:.6});}
 }
 hit(e,amount,i,type='physical',pierce=0){const alive=!e.dead,poison=e.poison?.length||0,t=this.towers[i];if(t?.class3&&t.evolution==='dragon'&&this._inTick&&!this._directStrikeDepth&&type==='fire')amount*=2;super.hit(e,amount,i,type,pierce);if(!alive||!e.dead)return;
  for(let j=0;j<this.towers.length;j++){const a=this.towers[j];if(!this.class3(j)||this.towerDisabled(j))continue;const p=this.positions[j];if(a.evolution==='sanctuary'&&this.auraFullTargets(j).includes(i)){const q=a.c3??={};q.harvest=(q.harvest||0)+1;if(q.harvest>=6){q.harvest=0;q.until=this.combatTime+5;}}
   if(a.evolution==='toxicBloom'&&poison&&!e.c3ParasiteOnly&&!this._class3Secondary&&Math.hypot(e.x-p[0],e.y-p[1])<this.towerStats(j,false).range&&this.class3Units.filter(u=>u.owner===j&&u.kind==='parasite').length<8)this.class3Units.push({kind:'parasite',owner:j,towerId:a.id,x:e.x,y:e.y,life:3,damage:this.towerStats(j,false).damage*.35});
   if(a.evolution==='glacier'&&e.c3Chill?.[a.id])for(const other of this.enemies)if(!other.dead&&dist(other,e)<65)this.slowEnemy(other,.55,1.5);
  }
 }
 chooseTarget(i,candidates){const t=this.towers[i];if(this.class3(i)&&t.evolution==='mortar'&&t.c3Focus)return [...candidates].sort((a,b)=>dist(a,t.c3Focus)-dist(b,t.c3Focus)||a.id-b.id)[0]||null;return super.chooseTarget(i,candidates);}
 setClass3Focus(i,x,y){const t=this.towers[i];if(!this.class3(i)||t.evolution!=='mortar'||!Number.isFinite(x)||!Number.isFinite(y)||G.roadDistance(x,y)>35||Math.hypot(x-this.positions[i][0],y-this.positions[i][1])>this.towerStats(i).range)return false;t.c3Focus={x,y};return true;}
 start(...args){const ok=super.start(...args);if(ok){this.class3Fields=[];this.class3Units=[];this.class3Jobs=[];for(const t of this.towers)if(t?.class3)t.c3={};if(this.wave>=45&&!this.class3Notice){this.class3Notice=true;this.message('ปลดล็อกคลาส 3 แล้ว · อัปจากขั้น 2 หลังจบเวฟ · เริ่ม 4,200 ทอง · กองทัพเงาพงไพร 8,000 ทอง');}}return ok;}
 step(dt){if(this.running&&!this.ended){const valid=o=>this.towers[o.owner]?.id===o.towerId&&!this.towerDisabled(o.owner);
  for(let i=0;i<this.towers.length;i++){const t=this.towers[i];if(!this.class3(i)||this.towerDisabled(i))continue;const q=t.c3??={},p=this.positions[i],s=this.towerStats(i,false);
   if(t.evolution==='overcharge'&&t.c3Auto!==false&&this.enemies.some(e=>!e.dead))this.castClass3(i);
   if(t.evolution==='glacier')for(const e of this.enemies){if(e.dead)continue;const chills=e.c3Chill??={},inside=Math.hypot(e.x-p[0],e.y-p[1])<s.range;chills[t.id]=inside?(chills[t.id]||0)+dt:0;if(inside&&chills[t.id]>=2&&this.combatTime>=(e.c3FreezeReady||0)){chills[t.id]=0;e.c3FreezeReady=this.combatTime+4.7;if(e.kind==='boss'||e.flying)this.slowEnemy(e,.6,2);else e.skillStunUntil=Math.max(e.skillStunUntil||0,this.combatTime+.7);this.event('blast',{x:e.x,y:e.y,radius:18,color:'#b1f6ff'});}}
   if(t.evolution==='rapid'&&this.combatTime>=(q.sentryAt||0)){const targets=this.enemies.filter(e=>!e.dead&&Math.hypot(e.x-p[0],e.y-p[1])<s.range).sort((a,b)=>b.d-a.d).slice(0,4);if(targets.length){q.sentryAt=this.combatTime+.8;for(const e of targets){this.class3Hit(e,s.damage*.2,i,'physical');this.event('shot',{x:p[0],y:p[1]-45,tx:e.x,ty:e.y,color:'#a5ebff',type:'sniper'});}}}
  }
  for(const f of this.class3Fields){f.life-=dt;if(!valid(f))continue;for(const e of [...this.enemies])if(!e.dead&&(f.kind==='rift'?lineDistance(e,f.x,f.y,f.tx,f.ty)<16:dist(e,f)<f.radius))this.class3Hit(e,f.dps*dt,f.owner,f.kind==='lava'?'fire':'physical');}this.class3Fields=this.class3Fields.filter(f=>f.life>0&&valid(f));
  for(const j of this.class3Jobs)if(j.at<=this.combatTime){j.done=true;if(valid(j))this.class3Area(j.owner,j.x,j.y,j.radius,j.damage,'physical');}this.class3Jobs=this.class3Jobs.filter(j=>!j.done&&valid(j));
  for(const u of this.class3Units){u.life-=dt;if(!valid(u))continue;if(u.kind==='shadow'){u.cd-=dt;if(u.cd<=0){const s=this.towerStats(u.owner),p=this.positions[u.owner],e=this.chooseTarget(u.owner,this.enemies.filter(e=>!e.dead&&Math.hypot(e.x-p[0],e.y-p[1])<s.range));if(e){const old=this._class3Secondary;this._class3Secondary=true;try{super.strike(u.owner,e,true);}finally{this._class3Secondary=old;}u.cd=Math.max(.25,s.cooldown*1.5);}}}
   if(u.kind==='dragon'){u.d=Math.min(G.length-1,u.d+150*dt);Object.assign(u,G.position(u.d));u.cd-=dt;if(u.cd<=0){u.cd=.4;this.class3Area(u.owner,u.x,u.y,60,u.damage,'fire');}}
   if(u.kind==='parasite'){const e=this.enemies.filter(e=>!e.dead&&dist(e,u)<240).sort((a,b)=>dist(a,u)-dist(b,u))[0];if(e){const d=dist(e,u),move=Math.min(d,240*dt);u.x+=(e.x-u.x)/(d||1)*move;u.y+=(e.y-u.y)/(d||1)*move;if(d<12){this.class3Hit(e,u.damage,u.owner,'poison');if(!e.dead){if(!e.poison.length)e.c3ParasiteOnly=true;const cap=5+this.extraPoisonCap(u.owner);if(e.poison.length<cap){e.poison.push(u.damage);e.poisonOwners.push(u.owner);}e.poisonTimer=Math.max(e.poisonTimer,3);}u.life=0;}}}
  }this.class3Units=this.class3Units.filter(u=>u.life>0&&valid(u));
 }
 super.step(dt);if(!this.running){this.class3Fields=[];this.class3Units=[];this.class3Jobs=[];}}
 blueprint(i){const b=super.blueprint(i);return b?{...b,class3:!!this.towers[i].class3}:null;}
 quoteBlueprint(b){if(b?.class3!==undefined&&typeof b.class3!=='boolean'||b?.class3&&!G.CLASS3[b.evolution])return null;const q=super.quoteBlueprint(b);if(q&&b.class3){q.cost+=G.CLASS3[b.evolution].cost;q.tower.spent+=G.CLASS3[b.evolution].cost;q.tower.class3=true;q.tower.c3={};q.tower.c3Auto=true;}return q;}
 applyBlueprint(i,b){if(b?.class3&&!this.class3Unlocked()){this.message('แบบแปลนคลาส 3 ปลดล็อกเมื่อถึงเวฟ 45');return false;}return super.applyBlueprint(i,b);}
};
})();

(()=>{const G=globalThis.GW,skip=new Set(['class3Fields','class3Units','class3Jobs','_class3Secondary','effects','fields','skillFields','enemies','pending','plan','_modCache','pet','petUpgrades','petRewardResult','petSkillState','petCastResult','clownEvent','thiefRaid']);
G.captureCloudState=function(g){if(g.running||g.lives<=0||g.wave<1)return null;const data={};for(const [k,v] of Object.entries(g))if(!skip.has(k)&&typeof v!=='function')data[k]=v instanceof Set?[...v]:v;data.effects=[];data.fields=[];data.skillFields=[];data.enemies=[];data.pending=[];return JSON.parse(JSON.stringify({version:1,game:data}));};
G.restoreCloudState=function(snapshot){if(snapshot?.version!==1||!snapshot.game)throw Error('รูปแบบเซฟไม่รองรับ');const data=snapshot.game,g=new G.Game(data.difficulty),allowed=new Set([...Object.keys(g),'socketDrills','socketDrillsFound','assisted','ownerWaveSkipped']);for(const [k,v] of Object.entries(data)){if(!allowed.has(k)||skip.has(k)||['nodes','relics'].includes(k))continue;g[k]=v;}g.nodes=new Set(data.nodes);g.relics=new Set(data.relics);g.plan=globalThis.GW_BALANCE.wavePlan(g.wave,g.difficulty);g._modCache=null;g.running=false;return g;};})();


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

async function readCloudJSON(request){const reader=request.body?.getReader();if(!reader||!request.headers.get('Content-Type')?.startsWith('application/json'))throw Error('body');let size=0,chunks=[];while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>262144){await reader.cancel();throw Error('size');}chunks.push(r.value);}const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}return JSON.parse(new TextDecoder().decode(bytes));}
function validCloudState(s,row){
 if(!s||s.version!==1||!s.game||typeof s.game!=='object')return false;const g=s.game;
 if(g.difficulty!==row.difficulty||g.wave!==row.wave||g.lastClearedWave!==row.wave||g.kills!==row.total_kills||g.running||g.lives<=0||g.ended&&!g.won)return false;
 if(!Number.isFinite(g.gold)||g.gold<0||g.gold>1e12||!Array.isArray(g.towers)||g.towers.length!==25||!Array.isArray(g.positions)||g.positions.length!==25||!Array.isArray(g.nodes)||g.nodes.length>600||g.nodes.some(n=>!GW.NODES.some(x=>x.id===n))||!Array.isArray(g.relics)||g.relics.some(id=>!GW.RELICS.some(r=>r.id===id)))return false;
 if(!Array.isArray(g.enemies)||g.enemies.length||!Array.isArray(g.pending)||g.pending.length)return false;
 for(let i=0;i<25;i++){const t=g.towers[i],p=g.positions[i];if(p!==null&&(!Array.isArray(p)||p.length!==2||p.some(x=>!Number.isFinite(x)||x<0||x>1000)))return false;if(t?.class3!==undefined&&typeof t.class3!=='boolean')return false;if(t?.class3&&(g.wave<45||!GW.CLASS3[t.evolution]||!GW.EVOLUTIONS[t.type]?.some(e=>e.id===t.evolution)))return false;if(t&&(!p||!GW.TOWERS[t.type]||!Number.isInteger(t.level)||t.level<1||t.level>3||!Array.isArray(t.supports)||t.supports.length>4||t.supports.some(x=>!GW.SUPPORTS[x])))return false;}
 const safe=(v,depth=0)=>{if(depth>16)return false;if(typeof v==='number')return Number.isFinite(v);if(Array.isArray(v))return v.length<=5000&&v.every(x=>safe(x,depth+1));if(v&&typeof v==='object')return Object.keys(v).every(k=>!['__proto__','prototype','constructor'].includes(k)&&safe(v[k],depth+1));return ['string','boolean'].includes(typeof v)||v===null;};return safe(s);
}
async function handleCloud(request,env,reply,action){const p=await onlinePlayer(request,env);if(!p)return reply({message:'บัญชีเข้าสู่ระบบที่เครื่องอื่นแล้ว กรุณาเข้าสู่ระบบใหม่',code:'SESSION_REPLACED'},401);const account=await env.DB.prepare('SELECT player_id FROM player_accounts WHERE player_id=?').bind(p.id).first();if(!account)return reply({message:'ผูก ID และรหัสผ่านก่อนใช้เซฟข้ามเครื่อง'},403);
 if(request.method==='GET'&&action==='cloud'){
  const row=await env.DB.prepare('SELECT c.*,r.wave,r.sequence,r.difficulty,r.finished,r.assisted,r.total_kills,r.ruleset FROM cloud_runs c JOIN ranked_runs r ON r.id=c.run_id WHERE c.player_id=? AND r.finished=0 ORDER BY c.updated_at DESC LIMIT 1').bind(p.id).first();if(row&&row.ruleset!==ONLINE_RULESET)return reply({save:null,notice:'เริ่มอันดับรอบใหม่แล้ว · เริ่มรันใหม่เพื่อบันทึกเซฟและคะแนนรอบนี้'});return reply({save:row?{runId:row.run_id,revision:row.revision,updatedAt:row.updated_at,wave:row.wave,sequence:row.sequence,difficulty:row.difficulty,assisted:!!row.assisted,snapshot:JSON.parse(row.snapshot)}:null});
 }
 if(request.method!=='POST'||!request.headers.get('Origin'))return reply({message:'ไม่อนุญาต'},403);let data;try{data=await readCloudJSON(request);}catch{return reply({message:'ข้อมูลเซฟไม่ถูกต้องหรือใหญ่เกินไป'},400);}
 if(!onlineUUID.test(data?.runId||''))return reply({message:'ไม่พบรัน'},400);const row=await env.DB.prepare('SELECT * FROM ranked_runs WHERE id=? AND player_id=?').bind(data.runId,p.id).first();if(!row||row.finished)return reply({message:'รันนี้จบแล้ว หรือไม่ใช่รันของบัญชีนี้'},409);
 if(action!=='cloud/save'||!validCloudState(data.snapshot,row))return reply({message:'เซฟต้องตรงกับเวฟที่บันทึกคะแนนล่าสุด และอยู่ระหว่างเวฟ'},422);
 const text=JSON.stringify(data.snapshot),now=Math.floor(Date.now()/1000),hash=await onlineHash(accountToken(request));
 const result=await env.DB.prepare('INSERT INTO cloud_runs(run_id,player_id,snapshot,revision,updated_at) SELECT ?,?,?,1,? WHERE EXISTS(SELECT 1 FROM player_accounts WHERE player_id=? AND session_hash=? AND session_expires>?) ON CONFLICT(run_id) DO UPDATE SET snapshot=excluded.snapshot,revision=cloud_runs.revision+1,updated_at=excluded.updated_at WHERE cloud_runs.revision=? AND EXISTS(SELECT 1 FROM player_accounts WHERE player_id=? AND session_hash=? AND session_expires>?)').bind(row.id,p.id,text,now,p.id,hash,now,data.revision,p.id,hash,now).run();
 if(!result.meta.changes){const existing=await env.DB.prepare('SELECT revision,snapshot FROM cloud_runs WHERE run_id=?').bind(row.id).first();if(existing?.snapshot===text&&await onlinePlayer(request,env))return reply({revision:existing.revision,updatedAt:now});return reply({message:'เซฟหรือเซสชันเปลี่ยนแล้ว โหลดใหม่เพื่อไม่เขียนทับข้อมูล'},409);}
 const saved=await env.DB.prepare('SELECT revision FROM cloud_runs WHERE run_id=?').bind(row.id).first();return reply({revision:saved.revision,updatedAt:now});
}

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

/* Append-only diagnostics. Ranking calculations and acceptance rules remain in online.js. */
async function readAuditBody(request){const reader=request.clone().body?.getReader();if(!reader)return{};let size=0,chunks=[];try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>1024){reader.cancel().catch(()=>{});return{};}chunks.push(part.value);}const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}const value=JSON.parse(new TextDecoder().decode(bytes));return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return{};}}
function auditSpeed(value){if(!value||typeof value!=='object'||![1,2,3,4].includes(value.selected)||![1,2,3,4].includes(value.effective))return null;const seconds=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e9?Math.round(v*100)/100:null;const counters=obj=>{if(!obj||typeof obj!=='object')return null;const out={};for(const k of ['1','2','3','4']){const n=seconds(obj[k]);if(n===null)return null;out[k]=n;}return out;};const speedSeconds=counters(value.speedSeconds),selectedSeconds=counters(value.selectedSeconds),activeSeconds=seconds(value.activeSeconds),pausedSeconds=seconds(value.pausedSeconds),wallSeconds=seconds(value.wallSeconds);if(!speedSeconds||!selectedSeconds||[activeSeconds,pausedSeconds,wallSeconds].includes(null))return null;return{source:'client-reported',version:'v26',selected:value.selected,effective:value.effective,speedSeconds,selectedSeconds,activeSeconds,pausedSeconds,wallSeconds};}
async function appendRankingAudit(env,record){if(!env.DB)return;try{const dedupe=record.kind==='owner_command'?crypto.randomUUID():await onlineHash(JSON.stringify([record.run_id,record.kind,record.status,record.wave,record.current_wave,record.sequence,record.kills,record.score,record.reason]));await env.DB.prepare('INSERT OR IGNORE INTO ranking_audit_events (run_id, player_id, kind, created_at, status, wave, current_wave, sequence, kills, score, reason, client_meta, dedupe) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(record.run_id,record.player_id,record.kind,Math.floor(Date.now()/1000),record.status,record.wave??null,record.current_wave??null,record.sequence??null,record.kills??null,record.score??null,String(record.reason||'').slice(0,240),record.client_meta?JSON.stringify(record.client_meta):null,dedupe).run();}catch{console.error('Ranking audit write unavailable');}}
async function handleAuditedOnline(request,env){const path=new URL(request.url).pathname,checkpoint=path.match(/^\/api\/online\/runs\/([^/]+)\/checkpoint$/),start=path==='/api/online/runs';if(request.method!=='POST'||!start&&!checkpoint)return handleOnline(request,env);let body={},player=null,row=null;try{body=await readAuditBody(request);}catch{}try{if(env.DB){player=await onlinePlayer(request,env);if(checkpoint&&player&&onlineUUID.test(checkpoint[1]))row=await env.DB.prepare('SELECT id, player_id, wave, total_kills, score, sequence FROM ranked_runs WHERE id = ? AND player_id = ?').bind(checkpoint[1],player.id).first();}}catch{}const response=await handleOnline(request,env);try{const data=await response.clone().json();if(start&&response.status===201&&player){await appendRankingAudit(env,{run_id:data.runId,player_id:player.id,kind:'run_start',status:201,wave:0,current_wave:0,sequence:0,kills:0,score:0,reason:'เริ่มรันออนไลน์'});}else if(checkpoint&&row){const safeInt=v=>Number.isSafeInteger(v)&&Math.abs(v)<=1e9?v:null;await appendRankingAudit(env,{run_id:row.id,player_id:row.player_id,kind:response.ok?'checkpoint_accept':'checkpoint_reject',status:response.status,wave:safeInt(body.wave),current_wave:safeInt(body.currentWave),sequence:safeInt(body.sequence),kills:safeInt(body.kills),score:response.ok?data.score:row.score,reason:response.ok?(data.assisted?'บันทึกผลรันทดสอบ':'รับผลเวฟ'):data.message||'ส่งผลไม่สำเร็จ',client_meta:auditSpeed(body.audit)});}}catch{}return response;}
async function handleAuditedOwner(request,env){const action=new URL(request.url).pathname.slice('/api/owner/'.length);let body={};if(['wave','item','gold','god'].includes(action))try{body=await readAuditBody(request);}catch{}const response=await handleOwner(request,env);if(response.ok&&['wave','item','gold','god'].includes(action)&&onlineUUID.test(body.runId||'')){try{const row=await env.DB?.prepare('SELECT id, player_id, wave, total_kills, score, sequence FROM ranked_runs WHERE id = ?').bind(body.runId).first();if(row)await appendRankingAudit(env,{run_id:row.id,player_id:row.player_id,kind:'owner_command',status:response.status,wave:row.wave,current_wave:row.wave,sequence:row.sequence,kills:row.total_kills,score:row.score,reason:'คำสั่งเจ้าของ: '+action,client_meta:{source:'owner-authorized',action,...(action==='wave'?{target:body.target}:action==='item'?{item:body.item,amount:body.amount,relicId:body.relicId||null}:action==='gold'?{amount:body.amount}:{enabled:body.enabled})}});}catch{}}return response;}
function auditPublicRun(row){return{id:row.id,playerId:row.player_id,nickname:row.nickname,tag:row.player_id.slice(0,6),ruleset:row.ruleset,difficulty:row.difficulty,startedAt:row.started_at,updatedAt:row.updated_at,wave:row.wave,currentWave:row.wave+(row.finished?1:0),kills:row.total_kills,endlessKills:row.kills,score:row.score,sequence:row.sequence,minSeconds:row.min_seconds,assisted:!!row.assisted,finished:!!row.finished,events:row.event_count||0,rejections:row.reject_count||0};}
function auditEvent(row){let meta=null;try{meta=JSON.parse(row.client_meta);}catch{}return{id:row.id,kind:row.kind,at:row.created_at,status:row.status,wave:row.wave,currentWave:row.current_wave,sequence:row.sequence,kills:row.kills,score:row.score,reason:row.reason,meta};}
async function readOwnerAudit(env,action,data){if(!env.DB)return json({message:'ฐานข้อมูลยังไม่พร้อม'},503);try{if(action==='logs'){const search=typeof data.search==='string'?data.search.trim().slice(0,80):'',before=Number.isSafeInteger(data.before)&&data.before>=0?data.before:null,beforeId=typeof data.beforeId==='string'&&onlineUUID.test(data.beforeId)?data.beforeId:'',filter=['all','rejected','assisted'].includes(data.filter)?data.filter:'all',difficulty=['easy','normal','hard'].includes(data.difficulty)?data.difficulty:null;const where=[],args=[];if(search){where.push('(instr(lower(r.nickname), lower(?)) > 0 OR instr(r.id, ?) > 0 OR instr(r.player_id, ?) > 0)');args.push(search,search,search);}if(difficulty){where.push('r.difficulty = ?');args.push(difficulty);}if(filter==='assisted')where.push('r.assisted = 1');if(filter==='rejected')where.push("EXISTS (SELECT 1 FROM ranking_audit_events a WHERE a.run_id = r.id AND a.kind = 'checkpoint_reject')");if(before!==null&&beforeId){where.push('(r.started_at < ? OR (r.started_at = ? AND r.id < ?))');args.push(before,before,beforeId);}const result=await env.DB.prepare("SELECT r.*, (SELECT COUNT(*) FROM ranking_audit_events a WHERE a.run_id = r.id) AS event_count, (SELECT COUNT(*) FROM ranking_audit_events a WHERE a.run_id = r.id AND a.kind = 'checkpoint_reject') AS reject_count FROM ranked_runs r "+(where.length?'WHERE '+where.join(' AND '):'')+' ORDER BY r.started_at DESC, r.id DESC LIMIT 26').bind(...args).all();const rows=result.results.slice(0,25),tail=rows.at(-1);return json({runs:rows.map(auditPublicRun),next:result.results.length>25&&tail?{before:tail.started_at,beforeId:tail.id}:null,notice:'Log ละเอียดเริ่มตั้งแต่ v26 · ข้อมูลความเร็วรายงานจากเกม ไม่ใช่หลักฐานยืนยันการโกง · คะแนนเดิมไม่ถูกแก้ไข'});}if(action==='logs/run'){if(!onlineUUID.test(data.runId||''))return json({message:'รหัสรันไม่ถูกต้อง'},400);const row=await env.DB.prepare('SELECT * FROM ranked_runs WHERE id = ?').bind(data.runId).first();if(!row)return json({message:'ไม่พบรัน'},404);const before=Number.isSafeInteger(data.before)&&data.before>0?data.before:9007199254740991;const result=await env.DB.prepare('SELECT * FROM ranking_audit_events WHERE run_id = ? AND id < ? ORDER BY id DESC LIMIT 51').bind(row.id,before).all(),events=result.results.slice(0,50),last=events.at(-1);return json({run:auditPublicRun(row),events:events.map(auditEvent),next:result.results.length>50&&last?last.id:null});}return json({message:'ไม่พบหน้า Log'},404);}catch{return json({message:'ระบบ Log ยังไม่พร้อม กรุณาลองใหม่หลังอัปเดต'},503);}}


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

/* Request authorization lives on the Worker. No owner key is embedded in the page. */
const COOKIE='gw_owner_v1',encoder=new TextEncoder();
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
function equalBytes(a,b){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];return diff===0;}
async function digest(s){return new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s)));}
function base64url(bytes){let s='';for(const b of bytes)s+=String.fromCharCode(b);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
async function mac(secret,message){const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return base64url(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(message))));}
async function authorized(request,secret){const pair=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='));const header=request.headers.get('X-Owner-Token');if(!pair&&!header)return false;const token=header||pair.slice(COOKIE.length+1),parts=token.split('.');if(parts.length!==3||!/^\d{10}$/.test(parts[0])||!/^[a-f0-9]{32}$/.test(parts[1])||!/^[A-Za-z0-9_-]{43}$/.test(parts[2]))return false;const now=Math.floor(Date.now()/1000),exp=Number(parts[0]);if(exp<=now||exp>now+3600)return false;const expected=await mac(secret,parts[0]+'.'+parts[1]);return equalBytes(encoder.encode(expected),encoder.encode(parts[2]));}
async function readJSON(request){if(!request.headers.get('Content-Type')?.startsWith('application/json'))throw Error('format');const reader=request.body?.getReader();if(!reader)return{};let size=0,chunks=[];while(true){const{done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024){await reader.cancel();throw Error('size');}chunks.push(value);}const joined=new Uint8Array(size);let at=0;for(const chunk of chunks){joined.set(chunk,at);at+=chunk.length;}return JSON.parse(new TextDecoder().decode(joined));}
export async function handleOwner(request,env){const url=new URL(request.url),action=url.pathname.slice('/api/owner/'.length),secret=env.GEMWARD_OWNER_KEY;if(!secret||secret.length<32)return json({message:'ระบบเจ้าของยังไม่พร้อมใช้งาน'},503);if(request.method!=='POST')return json({message:'Method not allowed'},405,{'Allow':'POST'});const origin=request.headers.get('Origin');if(origin!==url.origin&&!ONLINE_ORIGINS.includes(origin))return json({message:'ไม่อนุญาตคำขอจากเว็บไซต์อื่น'},403);let data;try{data=await readJSON(request);}catch{return json({message:'รูปแบบคำสั่งไม่ถูกต้อง'},400);}if(action==='login'){if(typeof data.key!=='string'||data.key.length>128||!equalBytes(await digest(data.key),await digest(secret)))return json({message:'กุญแจไม่ถูกต้อง'},403);const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join(''),payload=(Math.floor(Date.now()/1000)+3600)+'.'+nonce,token=payload+'.'+await mac(secret,payload);return json({ok:true,token},200,{'Set-Cookie':COOKIE+'='+token+'; Path=/api/owner/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict'});}if(action==='logout')return json({ok:true},200,{'Set-Cookie':COOKIE+'=; Path=/api/owner/; Max-Age=0; HttpOnly; Secure; SameSite=Strict'});if(!await authorized(request,secret))return json({message:'ต้องยืนยันกุญแจเจ้าของก่อน'},401);if(action==='redeem/create'||action==='redeem/list')return ownerRedeemCodes(env,action,data);if(action==='players'||action==='players/inventory')return readOwnerInventory(env,action,data);if(action==='logs'||action==='logs/run')return readOwnerAudit(env,action,data);if(action==='wave'){if(!Number.isSafeInteger(data.target)||data.target<1||data.target>10000)return json({message:'เวฟต้องอยู่ระหว่าง 1–10,000'},400);await markOwnerAssisted(env,data.runId);return json({target:data.target});}if(action==='item'&&data.item==='egg')return ownerGrantEggs(request,env,data);if(action==='item'){const kinds=['all','drill','glue','spikes','portal','relic'];if(!kinds.includes(data.item)||!Number.isSafeInteger(data.amount)||data.amount<1||data.amount>1000000||data.item==='relic'&&!globalThis.GW.RELICS.some(r=>r.id===data.relicId))return json({message:'ไอเทมหรือจำนวนไม่ถูกต้อง'},400);await markOwnerAssisted(env,data.runId);return json({item:data.item,amount:data.amount,...(data.item==='relic'?{relicId:data.relicId}:{})});}if(action==='god'){if(typeof data.enabled!=='boolean')return json({message:'ใช้ /god on หรือ /god off'},400);if(data.enabled)await markOwnerAssisted(env,data.runId);return json({enabled:data.enabled});}if(action==='gold'){if(!Number.isSafeInteger(data.amount)||data.amount<1||data.amount>10000000)return json({message:'ระบุทองจำนวนเต็ม 1–10,000,000'},400);await markOwnerAssisted(env,data.runId);return json({amount:data.amount,grantId:crypto.randomUUID()});}return json({message:'ไม่พบคำสั่ง'},404);}
export default {async fetch(request,env){const url=new URL(request.url);if(url.pathname==='/api/version'&&request.method==='GET')return json({version:Math.min(RELEASE_VERSION,29),latest:RELEASE_VERSION,optional:true},200,{'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'});if(url.pathname.startsWith('/api/online/'))return handleAuditedOnline(request,env);if(url.pathname.startsWith('/api/owner/')){const origin=request.headers.get('Origin'),cors=ONLINE_ORIGINS.includes(origin)?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{};if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...cors,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization, X-Owner-Token','Access-Control-Max-Age':'3600'}});const r=await handleAuditedOwner(request,env),out=new Response(r.body,r);for(const[k,v]of Object.entries(cors))out.headers.set(k,v);return out;}if(url.pathname==='/'||url.pathname==='/index.html')return json({service:'GEMWARD API',game:ONLINE_GITHUB_ORIGIN+'/GEMWARD/'});if(url.pathname==='/favicon.ico')return new Response(null,{status:204});return new Response('Not found',{status:404});}};
