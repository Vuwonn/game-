'use strict';
(() => {
  const {canvas,draw,obstacles,add,sub,mul,unit,rotation}=Scene;
  const $=id=>document.getElementById(id);
  const {sin,cos,PI,abs,hypot,min,max,random}=Math;
  const clamp=(v,a,b)=>min(b,max(a,v));
  const fx=$('fx').getContext('2d');
  let width,height,quality=1,needsRedraw=true;
  function resize(){
    width=innerWidth;height=innerHeight;needsRedraw=true;
    const dpi=min(devicePixelRatio,Math.sqrt(2200000/(width*height)));
    canvas.width=Math.round(width*dpi*quality);canvas.height=Math.round(height*dpi*quality);
    fx.canvas.width=width;fx.canvas.height=height;
  }
  addEventListener('resize',resize);resize();
  canvas.addEventListener('webglcontextrestored',()=>location.reload());
  let marks='';
  for(let i=0;i<1160;i++){
    const size=.22+random()**6*1.35;
    marks+=`M${(random()*670).toFixed(1)} ${(random()*128).toFixed(1)}l${(size*2.3).toFixed(1)} -.6 l-.8 ${size.toFixed(1)}z`;
  }
  $('scratches').setAttribute('d',marks);

  // Sound effects are synthesized locally after the first click.
  let audio,noiseBuffer,muted=false;
  function soundOn(){
    if(muted||!window.AudioContext)return;
    if(!audio){
      audio=new AudioContext();noiseBuffer=audio.createBuffer(1,audio.sampleRate,audio.sampleRate);
      const samples=noiseBuffer.getChannelData(0);
      for(let i=0;i<samples.length;i++)samples[i]=random()*2-1;
    }
    if(audio.state==='suspended')audio.resume();
  }
  function sfx(start,end,length,level,type='sine',delay=0){
    if(muted||!audio)return;
    const t=audio.currentTime+delay,volume=audio.createGain();let source;
    if(type==='noise'){
      source=audio.createBufferSource();source.buffer=noiseBuffer;
      const filter=audio.createBiquadFilter();filter.type='lowpass';
      filter.frequency.setValueAtTime(start,t);filter.frequency.exponentialRampToValueAtTime(end,t+length);
      source.connect(filter);filter.connect(volume);
    }else{
      source=audio.createOscillator();source.type=type;
      source.frequency.setValueAtTime(start,t);source.frequency.exponentialRampToValueAtTime(end,t+length);
      source.connect(volume);
    }
    volume.gain.setValueAtTime(level,t);volume.gain.exponentialRampToValueAtTime(.0001,t+length);
    volume.connect(audio.destination);source.start(t);source.stop(t+length+.01);
  }
  $('sound').onclick=()=>{
    muted=!muted;$('sound').classList.toggle('muted',muted);
    $('sound').title=muted?'Turn on sound':'Mute sound';$('sound').setAttribute('aria-label',$('sound').title);
    soundOn();sfx(560,820,.14,.07);
  };
  $('full').onclick=async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
    catch{$('full').title='Press F11 to toggle fullscreen';}
  };
  if(!document.fullscreenEnabled)$('full').hidden=true;

  const keys=new Set();
  const waves=5,chainWindow=4;
  const upgrades=[
    ['Overclock','Fire 40% faster with the AR-7.',p=>p.fireDelay=.072],
    ['Drum mag','Carry 45 rounds and reload in 0.9 seconds.',p=>{p.capacity=45;p.reloadTime=.9;}],
    ['Plating','Gain 40 HP and raise maximum health to 140.',p=>{p.maxHp+=40;p.hp+=40;}],
    ['Salvage','Repair 6 HP for every drone destroyed.',p=>p.repair=6],
    ['Capacitor','Recharge EMP in 8 seconds and stun for 3 seconds.',p=>{p.empDelay=8;p.stun=3;}],
    ['Core breach','Deal triple damage to glowing eyes instead of double.',p=>p.critical=3]
  ];
  const cam={p:[0,1.6,-12],pitch:0,yaw:0,fov:.59};
  const gun={bobX:0,bobY:0,kick:0,reload:0,flash:0};
  let state='menu',player,bots=[],shots=[],pieces=[],wave=0,score=0,clock=0,menuTime=0;
  let firing=false,lock=false,requesting=false,drag=null,step=0,roundDelay=0;
  let hurt=0,hit=0,kill=false,noticeTime=0,tipTime=0;
  let offers=[],streak=0,chainTime=0,feedbackTime=0,pulse=0,best=0;
  try{best=Number(localStorage.getItem('dustRaid.best'))||0;}catch{}
  function showRecord(){text('mode',best?`SINGLE PLAYER  //  BEST ${best}`:'SINGLE PLAYER');}
  showRecord();
  function text(id,value){if($(id).textContent!==String(value))$(id).textContent=value;}
  function meter(id,fraction){$(id).querySelector('.track div').style.transform=`scaleX(${fraction})`;}
  function timers(){
    const charging=player.emp>0;
    $('emp').classList.toggle('charging',charging);
    text('charge',charging?`${Math.ceil(player.emp)}s`:'READY');
    meter('emp',1-player.emp/player.empDelay);
    $('combo').hidden=chainTime<=0;
    if(chainTime>0)meter('combo',chainTime/chainWindow);
  }
  function hud(){
    text('waveText',`WAVE ${wave} / ${waves}`);text('remaining',`${bots.length} ${bots.length===1?'DRONE':'DRONES'} LEFT`);
    text('hp',player.hp);text('score',String(score).padStart(5,'0'));text('rounds',player.ammo);
    text('capacity',player.capacity);
    $('bar').firstElementChild.style.width=100*player.hp/player.maxHp+'%';
    $('bar').firstElementChild.style.background=player.hp<31?'#ff5237':'';
    $('ammo').classList.toggle('low',player.ammo<=6);
    text('reload',player.reload?'RELOADING…':player.ammo<=6?'R  ·  RELOAD':'');
    const boss=bots.find(b=>b.boss);
    $('boss').hidden=!boss;
    if(boss){
      text('bossName',boss.enraged?'WARDEN  //  OVERDRIVE':'WARDEN');
      meter('boss',boss.hp/boss.maxHp);
    }
    text('chain',`×${streak}  //  COMBO`);
  }
  function announce(message,t){text('notice',message);noticeTime=t;}
  function release(){
    drag=null;keys.clear();firing=false;canvas.style.cursor='';
    if(document.pointerLockElement)document.exitPointerLock();
  }
  function menu(next){
    state=next;release();$('menu').hidden=false;$('hud').hidden=true;
    $('title').hidden=next!=='menu';$('stateTitle').hidden=next==='menu';$('back').hidden=next==='menu';
    const finished=next==='won'||next==='lost';
    const record=finished&&score>best;
    if(record){best=score;try{localStorage.setItem('dustRaid.best',String(best));}catch{}}
    if(next==='menu')showRecord();else text('mode',`WAVE ${wave} / ${waves}`);
    text('stateTitle',next==='paused'?'Paused':next==='won'?'Victory':'Game Over');
    text('description',next==='menu'?'Survive 5 waves and destroy the Warden.':
      `${next==='won'?'Outpost secured.':next==='lost'?'Outpost overrun.':'Mission on hold.'}   Score: ${score}`);
    $('stats').hidden=next==='menu';
    if(finished){
      const accuracy=Math.round(100*player.hits/(player.fired||1));
      text('stats',`${record?'NEW BEST':'BEST'} ${best}  ·  ${accuracy}% ACCURACY  ·  ${player.cores} CORE HITS  ·  ×${player.longest} MAX COMBO`);
    }else if(next==='paused')text('stats',player.mods.map(m=>m[0]).join('  /  ')||'Q  ·  Clear projectiles and stun drones');
    $('play').querySelector('span').textContent=next==='paused'?'RESUME':next==='menu'?'START GAME':'PLAY AGAIN';
    if(next==='won')for(let i=0;i<4;i++)sfx(330+i*110,330+i*110,.45,.09,'triangle',i*.14);
    if(next==='lost')sfx(210,44,.83,.12,'triangle');
  }
  function fallback(){
    requesting=false;
    if(state!=='playing'||lock)return;
    canvas.style.cursor='crosshair';tipTime=7;
    text('tip','Drag or use arrow keys to aim  ·  Click or F to fire');
  }
  function capture(){
    if(!canvas.requestPointerLock){fallback();return;}
    requesting=true;
    try{canvas.requestPointerLock()?.catch(fallback);}catch{fallback();}
  }
  document.addEventListener('pointerlockchange',()=>{
    const hadLock=lock;lock=document.pointerLockElement===canvas;requesting=false;
    if(lock){text('tip','');if(state!=='playing')document.exitPointerLock();}
    else if(hadLock&&state==='playing')menu('paused');
  });
  document.addEventListener('pointerlockerror',fallback);
  function play(){
    if(state==='playing'||state==='upgrade')return;
    soundOn();sfx(250,510,.17,.08,'triangle');
    if(state!=='paused'){
      clock=0;score=0;wave=0;hit=hurt=roundDelay=step=0;shots=[];pieces=[];
      pulse=0;
      player={x:0,z:-12,y:0,vy:0,hp:100,maxHp:100,capacity:30,reload:0,reloadTime:1.33,
        fireDelay:.101,cooldown:0,invulnerable:0,empDelay:14,stun:2.2,critical:2,repair:0,
        mods:[],fired:0,hits:0,cores:0,longest:0};
      Object.assign(cam,{p:[0,1.62,-12],pitch:.032,yaw:0,fov:.59});
      Object.assign(gun,{bobX:0,bobY:0,kick:0,flash:0,reload:0});
      spawn();
    }
    resume();
  }
  function resume(){
    state='playing';$('menu').hidden=true;$('armory').hidden=true;$('hud').hidden=false;
    text('tip','');capture();hud();timers();
  }
  function armory(){
    state='upgrade';release();$('hud').hidden=true;$('armory').hidden=false;
    text('briefing',`WAVE ${wave} CLEAR  //  ${player.hp} HP  //  ${score} PTS`);
    text('intel',[
      'Hit glowing eyes for double damage. Chain kills within 4 seconds to score up to ×5.',
      'Press Q to destroy incoming shots and stun drones. EMP resets every wave.',
      'Keep moving between bursts. Each cleared wave repairs up to 25 HP.',
      'Warden incoming. Watch for wider volleys at half health. EMP stuns it for half as long.'
    ][wave-1]);
    const pool=upgrades.filter(m=>!player.mods.includes(m));
    $('offers').replaceChildren();offers=[];
    for(let i=0;i<3;i++){
      const [mod]=pool.splice(Math.floor(random()*pool.length),1);
      offers.push(mod);
      const button=document.createElement('button');
      button.innerHTML=`<kbd>${i+1}</kbd><strong>${mod[0]}</strong><span>${mod[1]}</span>`;
      button.onclick=()=>equip(i);$('offers').append(button);
    }
  }
  function equip(i){
    if(state!=='upgrade'||!offers[i])return;
    const mod=offers[i];player.mods.push(mod);mod[2](player);
    sfx(370,820,.25,.09,'triangle');spawn();resume();
  }
  function pause(){if(state==='playing')menu('paused');}
  $('play').onclick=play;$('back').onclick=()=>menu('menu');$('pause').onclick=pause;
  addEventListener('blur',pause);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
  addEventListener('keydown',e=>{
    if(state==='upgrade'){
      if(!e.repeat&&/^Digit[123]$/.test(e.code))equip(Number(e.code[5])-1);
      return;
    }
    if(e.code==='Escape'){pause();return;}
    if(state!=='playing'){
      if(e.code==='Enter'&&!e.repeat&&document.activeElement.tagName!=='BUTTON')play();
      return;
    }
    if(e.ctrlKey||e.altKey||e.metaKey)return;
    if(e.code==='Space'||e.code.startsWith('Arrow'))e.preventDefault();
    keys.add(e.code);
    if(!e.repeat&&e.code==='Space'&&player.y===0)player.vy=6.8;
    if(e.code==='KeyR')reload();
    if(!e.repeat&&e.code==='KeyQ')emp();
  });
  addEventListener('keyup',e=>keys.delete(e.code));
  canvas.addEventListener('mousedown',e=>{
    if(state!=='playing')return;
    if(e.button===0){firing=true;fire();}
    if(!lock){drag=[e.clientX,e.clientY];if(!requesting)capture();}
  });
  addEventListener('mouseup',e=>{if(e.button===0)firing=false;drag=null;});
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  addEventListener('mousemove',e=>{
    if(state!=='playing'||(!lock&&!drag))return;
    const dx=lock?e.movementX:e.clientX-drag[0],dy=lock?e.movementY:e.clientY-drag[1];
    if(!lock)drag=[e.clientX,e.clientY];
    cam.yaw+=dx*.00225;cam.pitch=clamp(cam.pitch-dy*.00225,-1.24,1.24);
  });

  // Ray vs. axis-aligned box. Distances also limit shots to the first wall.
  function rayBox(p,d,c,r){
    let lo=0,hi=Infinity;
    for(let i=0;i<3;i++){
      const n=c[i]-p[i];
      if(abs(d[i])<.000001){if(abs(n)>r[i])return Infinity;continue;}
      let a=(n-r[i])/d[i],b=(n+r[i])/d[i];
      lo=max(lo,min(a,b));hi=min(hi,max(a,b));if(lo>hi)return Infinity;
    }
    return lo;
  }
  function coverDistance(p,d){
    let distance=Infinity;
    for(const b of obstacles)distance=min(distance,rayBox(p,d,[b.x,b.h/2,b.z],[b.w,b.h/2,b.d]));
    return distance;
  }
  function blocked(x,z,pad){
    return obstacles.some(b=>abs(x-b.x)<b.w+pad&&abs(z-b.z)<b.d+pad);
  }
  function spawn(){
    wave++;bots=[];roundDelay=0;
    player.ammo=player.capacity;player.emp=0;
    streak=chainTime=feedbackTime=0;text('feedback','');
    const count=wave===waves?5:wave+2;
    for(let i=0;i<count;i++){
      const boss=wave===waves&&i===0;
      let p;
      if(wave===1)p=[[0,2,-1],[-5.8,3.3,4.3],[4.1,2.6,5]][i];
      else{
        for(let j=0;j<120;j++){
          const a=cam.yaw+i*PI*2/count+(random()-.5)*.64+j*.19,d=10+random()*10;
          p=[player.x+sin(a)*d,2+random()*1.2,player.z+cos(a)*d];
          if(abs(p[0])>19||abs(p[2])>19||blocked(p[0],p[2],1.6)||bots.some(b=>hypot(...sub(b.p,p))<3))continue;
          break;
        }
        if(abs(p[0])>20||abs(p[2])>20||blocked(p[0],p[2],1))p=[i*3-9,4,7];
      }
      if(boss)p[1]=4.2;
      const hp=boss?36:3+Math.floor(wave/3);
      bots.push({p,yaw:0,pitch:0,bank:0,size:boss?1.32:.67,base:p[1],phase:i*4.3,hit:0,charge:0,
        hp,maxHp:hp,boss,enraged:false,stun:0,cooldown:2+i*.53});
    }
    $('progress').innerHTML=Array.from({length:waves},(_,i)=>`<i class="${i<wave?'lit':''}"></i>`).join('');
    announce(wave===waves?'FINAL WAVE  ·  WARDEN':`WAVE ${wave}`,1.5);
  }
  function emp(){
    if(player.emp||roundDelay>0)return;
    shots=[];player.emp=player.empDelay;pulse=.65;
    for(const b of bots){
      b.stun=player.stun*(b.boss?.5:1);
      b.charge=0;b.cooldown=max(b.cooldown,.55);
    }
    sfx(1200,55,.62,.15,'triangle');sfx(4600,180,.38,.18,'noise');
    announce('EMP  ·  SYSTEMS JAMMED',1);
  }
  function reload(){
    if(roundDelay>0||player.reload||player.ammo===player.capacity)return;
    player.reload=player.reloadTime;sfx(2400,700,.22,.19,'noise');hud();
  }
  function burst(p,count){
    for(let i=0;i<count;i++)pieces.push({p:[...p],v:[random()*7-3.5,random()*6,random()*7-3.5],size:.023+random()*.082,age:0});
  }
  function destroy(target,core){
    burst(target.p,target.boss?60:29);sfx(950,88,.48,.57,'noise');sfx(130,33,.5,.2);
    bots.splice(bots.indexOf(target),1);
    streak=chainTime>0?min(5,streak+1):1;chainTime=chainWindow;
    player.longest=max(player.longest,streak);
    const points=((target.boss?500:100)+(core?25:0))*streak;
    score+=points;player.hp=min(player.maxHp,player.hp+player.repair);
    text('feedback',`${core?'CORE  ·  ':''}+${points}`);feedbackTime=.85;
    if(!bots.length){
      shots=[];roundDelay=1.8;player.reload=0;
      const gain=wave===waves?0:min(25,player.maxHp-player.hp);
      player.hp+=gain;
      announce(wave===waves?'AREA CLEAR':`WAVE CLEAR${gain?'  ·  +'+gain+' HP':''}`,1.8);
    }
  }
  function fire(){
    if(player.cooldown>0||player.reload||!player.ammo||roundDelay>0)return;
    player.cooldown=player.fireDelay;player.ammo--;player.fired++;gun.kick=1;gun.flash=1;
    sfx(3100,80,.16,.35,'noise');sfx(155,39,.21,.19,'triangle');
    const dir=rotation(cam.yaw,cam.pitch).slice(6);
    let nearest=coverDistance(cam.p,dir),target=null,core=false;
    for(const b of bots){
      // Convert to the drone's local frame to match its body and side pods.
      const m=rotation(b.yaw,b.pitch,b.bank);
      const inverse=v=>[0,3,6].map(k=>(v[0]*m[k]+v[1]*m[k+1]+v[2]*m[k+2])/b.size);
      const origin=inverse(sub(cam.p,b.p)),ray=inverse(dir);
      const dist=rayBox(origin,ray,[0,0,0],[1.8,.73,.79]);
      if(dist<nearest){
        nearest=dist;target=b;
        const [x,y,z]=add(origin,mul(ray,dist));
        core=z<-.78&&hypot(x,y-.05)<.30;
      }
    }
    if(isFinite(nearest))burst(add(cam.p,mul(dir,nearest)),4);
    if(target){
      player.hits++;
      if(core){player.cores++;text('feedback','CORE HIT');feedbackTime=.4;}
      target.hp-=core?player.critical:1;
      hit=.16;kill=target.hp<=0;target.hit=.76;
      sfx(kill?930:580,kill?1400:830,.11,.067,'triangle');
      if(kill)destroy(target,core);
      else if(target.boss&&!target.enraged&&target.hp<=target.maxHp/2){
        target.enraged=true;target.cooldown=.9;
        announce('WARDEN  ·  OVERDRIVE',1.6);sfx(100,420,.6,.09,'sawtooth');
      }
    }
    if(!player.ammo&&!roundDelay)reload();hud();
  }
  function move(dt){
    const down=key=>Number(keys.has(key));
    cam.yaw+=(down('ArrowRight')-down('ArrowLeft'))*1.78*dt;
    cam.pitch=clamp(cam.pitch+(down('ArrowUp')-down('ArrowDown'))*1.27*dt,-1.24,1.24);
    let f=down('KeyW')-down('KeyS'),r=down('KeyD')-down('KeyA');
    const moving=f||r,sprint=keys.has('ShiftLeft')||keys.has('ShiftRight');
    const speed=(sprint?8.9:5.5)*dt/(hypot(f,r)||1),c=cos(cam.yaw),s=sin(cam.yaw);
    const x=clamp(player.x+(c*r+s*f)*speed,-21.18,21.18),z=clamp(player.z+(c*f-s*r)*speed,-21.18,21.18);
    if(!blocked(x,player.z,.43))player.x=x;
    if(!blocked(player.x,z,.43))player.z=z;
    player.vy-=19*dt;player.y=max(0,player.y+player.vy*dt);
    if(!player.y)player.vy=0;
    if(moving&&!player.y)step+=speed*2.2;
    const bob=moving&&!player.y?.016:.002;
    gun.bobX+=(sin(step)*bob-gun.bobX)*dt*10;
    gun.bobY+=(cos(step*2)*bob*.6+sin(clock*2)*.003-gun.bobY)*dt*10;
    cam.p=[player.x,player.y+1.62+gun.bobY,player.z];
    gun.flash=max(0,gun.flash-dt*23);gun.kick=max(0,gun.kick-dt*9);
    player.cooldown=max(0,player.cooldown-dt);player.invulnerable=max(0,player.invulnerable-dt);
    if(player.reload){
      player.reload=max(0,player.reload-dt);
      if(!player.reload){player.ammo=player.capacity;sfx(1900,910,.16,.2,'noise');hud();}
    }
    gun.reload=sin(PI*player.reload/player.reloadTime);
    if(firing||keys.has('KeyF'))fire();
  }
  function enemies(dt){
    for(const b of bots){
      b.hit=max(0,b.hit-6*dt);
      if(b.stun>0){b.stun=max(0,b.stun-dt);continue;}
      const [dx,,dz]=sub(b.p,cam.p),distance=hypot(dx,dz)||.01;
      b.yaw=Math.atan2(dx,dz);b.pitch=Math.atan2(b.p[1]-cam.p[1],distance);
      const strafe=sin(clock*1.16+b.phase)*(b.enraged?3:.81+wave*.16);
      const blockedView=coverDistance(b.p,unit(sub(cam.p,b.p)))<hypot(...sub(b.p,cam.p));
      const approach=blockedView?2.8:clamp((distance-(b.boss?11:8))*.56,-3,1.1+wave*.29);
      let vx=(dz*strafe-dx*approach)/distance,vz=(-dx*strafe-dz*approach)/distance;
      for(const other of bots){
        if(other===b)continue;
        const a=b.p[0]-other.p[0],c=b.p[2]-other.p[2],d=hypot(a,c);
        if(d<3.35){const spread=(3.35-d)*1.7/(d||1);vx+=a*spread;vz+=c*spread;}
      }
      let desired=b.base+sin(clock*1.9+b.phase)*.29;
      for(const o of obstacles){
        if(abs(b.p[0]-o.x)<o.w+2.2&&abs(b.p[2]-o.z)<o.d+2.2){
          if(o.h>6){
            if(abs(b.p[0]-o.x)>abs(b.p[2]-o.z))vx=4*Math.sign(b.p[0]-o.x);
            else vz=4*Math.sign(b.p[2]-o.z);
          }else desired=max(desired,o.h+1.12);
        }
      }
      b.p[0]=clamp(b.p[0]+vx*dt,-20,20);b.p[2]=clamp(b.p[2]+vz*dt,-20,20);
      b.p[1]+=(desired-b.p[1])*min(1,dt*4);b.bank=-strafe*.095;
      b.cooldown-=dt;b.charge=clamp(1-b.cooldown*2,0,1);
      if(b.cooldown<=0&&!blockedView){
        const aim=add(cam.p,[random()*.5-.25,-.25,random()*.5-.25]);
        const dir=unit(sub(aim,b.p));
        const spread=b.boss?(b.enraged?2:1):0;
        for(let i=-spread;i<=spread;i++){
          const c=cos(i*.16),s=sin(i*.16);
          const v=[dir[0]*c+dir[2]*s,dir[1],dir[2]*c-dir[0]*s];
          shots.push({p:add(b.p,mul(v,b.size*.8)),v:mul(v,6.2+wave*.85),age:0,boss:b.boss});
        }
        b.cooldown=b.boss?(b.enraged?1.25:2.1):3.55+random()*1.55-wave*.21;
        sfx(b.boss?310:690,99,.22,b.boss?.1:.049,'sawtooth');
      }
    }
    shots=shots.filter(s=>{
      s.age+=dt;s.p=add(s.p,mul(s.v,dt));const [x,y,z]=s.p;
      if(s.age>6||y<0||max(abs(x),abs(z))>21.6)return false;
      if(obstacles.some(b=>y<b.h&&abs(x-b.x)<b.w&&abs(z-b.z)<b.d)){burst(s.p,4);return false;}
      if(hypot(x-player.x,z-player.z)<.54&&y>player.y-.15&&y<player.y+2){
        if(!player.invulnerable){
          hurt=.49;player.invulnerable=.37;player.hp=max(0,player.hp-(s.boss?15:10));
          sfx(225,46,.29,.15,'triangle');sfx(1000,160,.22,.19,'noise');hud();
        }
        return false;
      }
      return true;
    });
    if(player.hp<=0)menu('lost');
  }
  function update(dt){
    clock+=dt;hit-=dt;hurt-=dt;tipTime-=dt;noticeTime-=dt;
    player.emp=max(0,player.emp-dt);pulse=max(0,pulse-dt);chainTime=max(0,chainTime-dt);
    if(feedbackTime>0){feedbackTime-=dt;if(feedbackTime<=0)text('feedback','');}
    if(tipTime<=0)text('tip','');if(noticeTime<=0)text('notice','');
    if(roundDelay>0){
      roundDelay-=dt;
      if(roundDelay<=0){if(wave===waves)menu('won');else armory();return;}
    }
    move(dt);enemies(dt);
    pieces=pieces.filter(p=>{p.age+=dt;p.v[1]-=13*dt;p.p=add(p.p,mul(p.v,dt));return p.age<.55&&p.p[1]>0;});
  }
  function overlay(){
    const x=width/2,y=height/2;
    timers();
    fx.clearRect(0,0,width,height);
    if(pulse>0){
      const t=pulse/.65;
      fx.fillStyle=`rgba(63,238,255,${t*.21})`;fx.fillRect(0,0,width,height);
      fx.beginPath();fx.arc(x,y,hypot(x,y)*(1-t*t),0,2*PI);
      fx.strokeStyle=`rgba(116,255,255,${t*.82})`;fx.lineWidth=2+9*t;fx.stroke();
    }
    if(hurt>0){
      const wash=fx.createRadialGradient(x,y,0,x,y,hypot(x,y));
      wash.addColorStop(.36,'transparent');wash.addColorStop(1,`rgba(255,28,7,${hurt*1.6})`);
      fx.fillStyle=wash;fx.fillRect(0,0,width,height);
    }
    fx.save();fx.translate(x,y);fx.shadowColor='#101219';fx.shadowBlur=3;
    fx.lineWidth=2;fx.strokeStyle='#fff';fx.fillStyle='#fff';fx.fillRect(-1,-1,3,3);
    for(let i=0;i<4;i++){
      const offset=6+gun.kick*3;
      fx.beginPath();fx.moveTo(offset,0);fx.lineTo(offset+7,0);fx.stroke();fx.rotate(PI/2);
    }
    if(hit>0){
      fx.rotate(PI/4);fx.strokeStyle=kill?'#ffba23':'#ff6442';fx.lineWidth=3;
      for(let i=0;i<4;i++){
        fx.beginPath();fx.moveTo(9,0);fx.lineTo(19,0);fx.stroke();fx.rotate(PI/2);
      }
    }
    fx.restore();
    // Show the direction of off-screen drones, including those behind you.
    const basis=rotation(cam.yaw,cam.pitch);
    for(const b of bots){
      const v=sub(b.p,cam.p),dot=k=>v[0]*basis[k]+v[1]*basis[k+1]+v[2]*basis[k+2];
      const dx=dot(0),dy=-dot(3),dz=dot(6);
      const sx=dz>0?dx/dz/cam.fov*y:(dx<0?-x:x),sy=dz>0?dy/dz/cam.fov*y:dy/hypot(...v)*y*.65;
      if(dz>0&&abs(sx)<x-14&&abs(sy)<y-14)continue;
      const k=min((x-36)/max(.001,abs(sx)),(y-40)/max(.001,abs(sy)));
      fx.save();fx.translate(x+k*sx,y+k*sy);fx.rotate(Math.atan2(sy,sx));
      fx.beginPath();fx.moveTo(10,0);fx.lineTo(-6,8);fx.lineTo(-3,0);fx.lineTo(-6,-8);fx.closePath();
      fx.fillStyle=b.stun?'#69fff5':b.boss?'#ff2955':'#ff5826';fx.strokeStyle='#481e16';fx.lineWidth=1.5;fx.stroke();fx.fill();fx.restore();
    }
  }
  function preview(t){
    const aspect=width/height,portrait=aspect<1;
    const camera={p:[0,1.35,-12],pitch:.066,yaw:0,fov:.535};
    function flyer(u,v,d,span,phase,bank){
      const x=(u-.5)*d*aspect*1.07,y=(.5-v)*d*1.07;
      const z=d*cos(camera.pitch)-y*sin(camera.pitch),size=span*d*aspect*1.07/3.7;
      return {p:[x+.068*sin(t*.7+phase),1.35+d*sin(camera.pitch)+y*cos(camera.pitch)+.09*sin(t*1.58+phase),z-12],
        size,yaw:Math.atan2(x,z)+.24+.06*sin(t*.9+phase),pitch:.09,bank:bank+.039*sin(t*1.3+phase)};
    }
    const formation=portrait?[flyer(.55,.285,5,.69,0,-.13)]:[
      flyer(aspect<1.28?.77:.73,.436,4.8,min(aspect<1.28?.31:.336,.61/aspect),0,-.145),
      flyer(.53,.242,12,.113,2,.13)
    ];
    draw(camera,formation,[],[],t,null);
  }
  let previous=0,sampleTime=0,frames=0;
  function frame(now){
    const elapsed=(now-previous)*.001;previous=now;
    let dt=min(elapsed,.1);
    if(state==='menu'){
      menuTime+=dt;preview(menuTime);
    }else if(state==='playing'||needsRedraw){
      while(dt>0&&state==='playing'){
        const h=min(dt,1/90);update(h);dt-=h;
      }
      draw(cam,bots,shots,pieces,clock,gun);overlay();needsRedraw=false;
    }
    if((state==='playing'||state==='menu')&&elapsed<.5){
      sampleTime+=elapsed;frames++;
      if(sampleTime>=2.5){
        if(frames/sampleTime<29&&quality>.66){quality-=.15;resize();}
        frames=0;sampleTime=0;
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
