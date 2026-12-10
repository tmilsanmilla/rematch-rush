// Served as a self-contained module only to the entitled account.
const ID = 'cutter';
const ENGINE = 'private-cutter-20261210';
const COLOR = '#ff576b';
const PI2 = Math.PI * 2;
const FIELD = {left:70, right:1130, top:79, bottom:621, middle:350};
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const direction = player => player.team === 0 ? 1 : -1;
const goalX = player => player.team === 0 ? FIELD.right : FIELD.left;
const fieldWidth = FIELD.right - FIELD.left;
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const owner = game => game.state.players.find(p => game.hasBall(p));
const foes = (game,p) => game.state.players.filter(q => q.team !== p.team);
const stateOf = player => (player.privatePractice ??= {});
const reject = (game,message) => { game.notify(message); return false; };
const move = (name,cooldown,description,extra={}) => Object.freeze({name,cooldown,description,...extra});

const respect = move('Earned Respect',18,'Move while charging a normal shot. A successful steal triggers a counter scene, returns possession and puts the thief on the floor for 3 seconds.');
const clearance = move('Cutter Clearance',45,'Slide into the opposing carrier. Slide an extra tenth of the field, take the ball through dribbles or invulnerability, then clear it upfield.');
const through = move('Cutter Through',45,'Dash forward, back and forward again. Pass if you have a teammate. When that teammate receives the pass, Chemist Cutter is available for 2 seconds.');
const chemist = move('Chemist Cutter',45,'Mix for 3 seconds, then choose Blindness, Ultraspeed or Stun within 3 seconds. You get the ball back. Goalkeepers are unaffected.',{followup:true});
const slicing = move('Slicing Shot',25,'Dash a third of the way to goal, spin twice and release a slightly curved 75-power shot. Its protection also blocks Cutter Clearance.');
const claim = move('Slicing Retrieval',25,'On a loose ball, wait one second, then teleport to it and take possession.');
const dance = move('Cutter Dance',0,'Hold the ball for 10 continuous seconds during awakening, then use from the attacking half to score. Once per awakening.',{once:true});
const scissor = move('Scissor Flick',18,'Dash a third of the way to goal, fake a shot, then dash away from the nearest opponent. They fall for 2 seconds if they attempt a steal.');
const velocity = move('Velocity Bullet',39,'Cut halfway to goal, cross both sides, return to the center and blink to the goal line and back. Shoot at 75 power before or after the blink, or finish with five illusions.');

const definition = Object.freeze({
 id:ID,name:'Cutter',rarity:'admin',color:COLOR,tip:'Skill earns respect.',
 description:'A private ADMIN style.',
 skills:Object.freeze([respect,through,slicing]),
 awakening:Object.freeze({name:'Cut Time',duration:58,requires:'any',description:'Hold possession to unlock Cutter Dance. Scissor Flick and Velocity Bullet replace the other moves.'}),
});

function skills(player, awakened, hasBall) {
 const s = player.privatePractice;
 if (awakened) return [{...dance,used:!!s?.danceUsed,wait:Math.max(0,10-(s?.possession||0))},scissor,velocity];
 return [respect,s?.followup > 0 ? chemist : hasBall ? through : clearance,hasBall ? slicing : claim];
}

function cut(game,player,kind,seconds,lines,done,target) {
 game.cutscene(seconds,lines,COLOR,done,{kind:'practice-'+kind,actorId:player.id,targetId:target?.id});
}

function down(player,seconds) {
 player.practiceDown = Math.max(player.practiceDown||0,seconds);
 player.motion = null;
 player.shotWindup = null;
 player.charging = false;
 player.charge = 0;
}

function blockTake(game,attacker,carrier) {
 if (!carrier || attacker.team === carrier.team) return false;
 const s = carrier.privatePractice;
 if (s?.route?.kind === 'slicing' || onGoalLine(carrier) || s?.respect&&typeof attacker.id==='string') return true;
 if (s?.route?.kind === 'scissor') {
  if (!attacker.keeper && typeof attacker.id !== 'string') down(attacker,2);
  return true;
 }
 return false;
}

// This only runs after the usual protections have decided the steal would work.
function counterTake(game,attacker,carrier) {
 if (!carrier?.privatePractice?.respect || attacker.team === carrier.team || typeof attacker.id === 'string') return false;
 carrier.privatePractice.respect = false;
 carrier.shotWindup = null;
 carrier.charging = false;
 carrier.charge = 0;
 attacker.motion = null;
 cut(game,carrier,'respect',3.4,['Although your effort deserves respect…','Real respect is earned from skill.'],view=>{
  const finish = view?.players.find(p => p.id === carrier.id);
  if(finish) Object.assign(carrier,{x:finish.x,y:finish.y});
  down(attacker,3);
 },attacker);
 return true;
}

function awaken(game,player) {
 if (game.state.phase !== 'play' || player.awakened || player.awakeningCharge < 100 || player.stun>0 || player.recovery>0 || player.practiceDown>0) return false;
 const s = stateOf(player);
 if (s.route || s.respect || s.clearance || player.motion) return false;
 player.awakened = true;
 player.awakeningLeft = 58;
 player.awakeningCharge = 0;
 player.cooldowns = [0,0,0,0,0,0];
 player.stats.awakenings++;
 s.danceUsed = false;
 s.possession = 0;
 s.followup = 0;
 s.pass = null;
 cut(game,player,'awakening',2.2,['Cut Time.'],()=>{});
 return true;
}

function startDash(game,p,dx,dy,length,time,protectedMove=false) {
 game.dash(p,dx,dy,length,time,{color:COLOR,invincible:protectedMove});
}

function dashTo(game,p,x,y,time) {
 const dx = x-p.x, dy = y-p.y;
 startDash(game,p,dx,dy,Math.hypot(dx,dy),time);
}

function returnBall(game,p) {
 if (!game.hasBall(p)) game.setOwner(p);
}

function openChemistry(game,p) {
 const s = stateOf(p), ball = game.state.ball;
 if ((owner(game)?.team??p.team)!==p.team || typeof ball.owner === 'string' || ball.duoAbsolute || ball.duoAbsoluteTarget != null || ball.scriptedGoal || ball.magnusFlight || ball.perfectPass || ball.flowPass?.absoluteProtected) {
  return reject(game,'Wait until the ball is back in play.');
 }
 s.followup = 0;
 cut(game,p,'mix',3,['Mixing the two potions'],()=>{
  cut(game,p,'choose',3,['Choose a potion'],()=>returnBall(game,p));
 });
 return true;
}

const choices = Object.freeze(['Blindness','Ultraspeed','Stun']);
function choiceOpen(game) {
 return game.state.phase === 'cutscene' && game.state.cutscene?.choreography?.kind === 'practice-choose';
}
function choose(game,p,selection) {
 if (!choiceOpen(game) || game.state.cutscene.choreography.actorId !== p.id || !choices[selection-1]) return false;
 const kind = ['blind','speed','stun'][selection-1];
 const lines = kind==='speed'?['Chemists','Chemists know','Chemists know better']: [choices[selection-1]];
 cut(game,p,kind,kind==='speed'?3:1.5,lines,()=>{
  if(kind==='blind') for(const q of foes(game,p)) {
   q.practiceBlind = 5;
   q.charging = false;
   q.shotWindup = null;
   q.motion = null;
  }
  if(kind==='stun') for(const q of foes(game,p)) down(q,2);
  if(kind==='speed') stateOf(p).speed = 4;
  returnBall(game,p);
 });
 return true;
}

function activate(game,p,slot) {
 if (p.practiceDown>0 || p.stun>0 || p.recovery>0 || game.state.phase!=='play') return false;
 const s = stateOf(p), hasBall = game.hasBall(p), dir = direction(p);
 if (!p.awakened && slot===1 && s.followup>0) return openChemistry(game,p);
 if (s.route || s.respect || s.clearance || p.motion || p.cooldowns[slot]>0) return false;
 if (p.awakened && slot===0) {
  if (s.danceUsed || !hasBall || (s.possession||0)+1e-6<10 || (p.x-600)*dir<0) return reject(game,'Cutter Dance needs 10s of possession and the attacking half.');
  s.danceUsed = true;
  cut(game,p,'clock',3.3,['Times called for this — and I called for the times.'],()=>{
   if(game.hasBall(p)) game.guaranteedGoal(p,{color:COLOR,duration:.3});
  });
  return true;
 }
 if (!p.awakened && slot===1 && !hasBall) {
  const rival = owner(game);
  if (!rival || rival.team===p.team) return reject(game,'Cutter Clearance needs an opposing ball carrier.');
  p.cooldowns[slot] = 45;
  const angle = Math.atan2(p.aim.y-p.y,p.aim.x-p.x);
  const forward = Math.cos(angle), sideways = Math.sin(angle);
  s.clearance = true;
  startDash(game,p,forward,sideways,132+fieldWidth/10,.33);
  return true;
 }
 if (!p.awakened && slot===2 && !hasBall) {
  if (game.state.ball.owner!==null) return reject(game,'Slicing Retrieval needs a loose ball.');
  p.cooldowns[slot]=25;
  s.route={kind:'claim',left:1};
  return true;
 }
 if (!hasBall) return reject(game,'Get the ball to use this move.');
 if (!p.awakened && slot===0) {
  const duration = 1.35;
  p.cooldowns[slot] = 18;
  p.shotWindup = {left:duration,duration,power:5,autoDribble:false};
  s.respect = true;
  return true;
 }
 const kind = p.awakened ? (slot===1?'scissor':'velocity') : slot===1?'through':'slicing';
 const cooldown = {scissor:18,velocity:39,through:45,slicing:25}[kind];
 p.cooldowns[slot] = cooldown;
 s.route = {kind,stage:0};
 if(kind==='through') startDash(game,p,dir,0,fieldWidth/5,.32);
 else {
  const portion = kind==='velocity'?.5:1/3;
  startDash(game,p,dir,0,Math.abs(goalX(p)-p.x)*portion,.34,kind!=='velocity');
 }
 return true;
}

function finishRoute(p,s) {
 p.poseRotation = 0;
 p.pose = null;
 p.practiceBallLift = 0;
 s.route = null;
}

function tickRoute(game,p,s,route,dt) {
 if(route.kind==='claim'){
  if(p.stun>0||p.practiceDown>0){finishRoute(p,s);return;}
  route.left-=dt;
  if(route.left>1e-9)return;
  const ball=game.state.ball;
  if(ball.owner===null&&!ball.gyro&&!ball.unstoppableAir&&
     (!game.state.kickoff||game.state.kickoff.team===p.team)){
   const target={x:clamp(ball.x,FIELD.left+14,FIELD.right-14),y:clamp(ball.y,FIELD.top,FIELD.bottom)};
   if(game.setOwner(p))Object.assign(p,target);
  }
  finishRoute(p,s);
  return;
 }
 if ((!game.hasBall(p) && !route.fired) || p.stun>0 || p.practiceDown>0) {
  p.motion = null;
  finishRoute(p,s);
  return;
 }
 if (p.motion) return;
 const dir = direction(p);
 const next = route.stage+1;
 if(route.kind==='through') {
  route.stage = next;
  if(next===1) startDash(game,p,-dir,0,fieldWidth/10,.23);
  else if(next===2) startDash(game,p,dir,0,fieldWidth/5,.32);
  else {
   finishRoute(p,s);
   const mate = game.teammate(p);
   if(mate&&game.pass(p,mate,{air:true})){
    const target=game.state.players.find(q=>q.id===game.state.ball.pass?.targetId);
    if(target)s.pass={id:target.id,version:target.possessionVersion||0};
   }
  }
  return;
 }
 if(route.kind==='slicing') {
  route.left ??= .78;
  route.left = Math.max(0,route.left-dt);
  p.poseRotation = 2*PI2*(1-route.left/.78);
  if (route.left===0) {
   finishRoute(p,s);
   game.kick(p,75,{exactPower:true,curve:dir*.22,color:COLOR});
  }
  return;
 }
 if(route.kind==='scissor') {
  if(route.stage===0) {
   route.left ??= .38;
   p.pose='feint';
   route.left = Math.max(0,route.left-dt);
   p.practiceBallLift = Math.sin(Math.PI*route.left/.38)*26;
   if(route.left>0) return;
   const nearest = foes(game,p).sort((a,b)=>distance(p,a)-distance(p,b))[0];
   const dx = nearest ? p.x-nearest.x : -dir;
   const dy = nearest ? p.y-nearest.y : 0;
   route.stage = 1;
   startDash(game,p,dx || (!dy ? -dir : 0),dy,fieldWidth/20,.23,true);
  } else finishRoute(p,s);
  return;
 }
 const left = dir===1 ? FIELD.top : FIELD.bottom;
 const right = dir===1 ? FIELD.bottom : FIELD.top;
 route.stage = next;
 if(next===1) {
  route.anchor={x:p.x,y:p.y};
  dashTo(game,p,p.x,left,.33);
 } else if (next===2) dashTo(game,p,route.anchor.x,right,.42);
 else if (next===3) dashTo(game,p,route.anchor.x,FIELD.middle,.33);
 else if (next===4) {
  route.lineLeft=.24;
  p.y=FIELD.middle;
  p.invincible=Math.max(p.invincible,.27);
 } else {
  route.lineLeft-=dt;
  if(route.lineLeft>0){route.stage=4;return;}
  p.x=route.anchor.x;
  p.y=route.anchor.y;
  p.invincible=0;
  if (!route.fired) s.illusions=2.6;
  finishRoute(p,s);
 }
}

function tick(game,p,dt) {
 const s=stateOf(p), ball=game.state.ball;
 if (p.awakened && game.hasBall(p)) s.possession=Math.min(10,(s.possession||0)+dt);
 else s.possession=0;
 s.followup=Math.max(0,(s.followup||0)-dt);
 s.speed=Math.max(0,(s.speed||0)-dt);
 s.illusions=Math.max(0,(s.illusions||0)-dt);
 if(s.pass) {
  const mate=game.state.players.find(q=>q.id===s.pass.id);
  if(mate && game.hasBall(mate) && mate.lastReceivedFromId===p.id && mate.possessionVersion>s.pass.version) {
   s.followup=2;
   s.pass=null;
  } else if (ball.pass?.fromId!==p.id || ball.pass?.targetId!==s.pass.id) s.pass=null;
 }
 if(s.respect) {
  const wind=p.shotWindup;
  if (!wind || !game.hasBall(p)) s.respect=false;
  else if (wind.left>0) wind.power=5+(wind.duration-wind.left)*game.shotChargePerSecond;
  else {
   p.shotWindup=null;
   s.respect=false;
   game.kick(p,5+wind.duration*game.shotChargePerSecond,{manual:true,exactPower:true});
  }
 }
 if(s.clearance) {
  const rival=owner(game);
  if (rival && rival.team!==p.team && distance(p,rival)<42 && !p.stun && !p.practiceDown) {
   s.clearance=false;
   p.motion=null;
   if(game.setOwner(p,{clearance:true})) {
    const angle=(p.team?Math.PI:0)+(game.random()-.5)*1.45;
    game.kick(p,50,{angle,air:true,color:COLOR});
   }
  } else if(!p.motion || !rival || rival.team===p.team) s.clearance=false;
 }
 if(s.route)tickRoute(game,p,s,s.route,dt);
}

function onGoalLine(p) {
 const route=p.privatePractice?.route;
 return route?.kind==='velocity' && route.stage===4;
}
function shotPower(p,power,options) {
 const s=p.privatePractice,route=s?.route;
 if(s?.respect || route && route.kind!=='velocity') return null;
 if(route?.kind==='velocity') return onGoalLine(p)||options.pass?null:75;
 return power;
}
function afterKick(p) {
 if(p.privatePractice?.route?.kind==='velocity')p.privatePractice.route.fired=true;
}
function reset(p) {
 const used=p.privatePractice?.danceUsed;
 p.privatePractice={danceUsed:used};
 p.poseRotation=0;
 p.practiceBallLift=0;
}

function projectView(view,spec,t,origins) {
 if(!spec.kind?.startsWith('practice-'))return null;
 if(spec.kind!=='practice-respect')return view;
 const actor=view.players.find(p=>p.id===spec.actorId);
 const rival=view.players.find(p=>p.id===spec.targetId);
 const from=origins.players.find(p=>p.id===spec.actorId);
 if(!actor||!rival||!from)return view;
 const dir=direction(actor), lunge=clamp((t-.27)/.6,0,1);
 actor.x=clamp(from.x+dir*(132*lunge),84,1116);
 actor.y=clamp(from.y+Math.sin(lunge*PI2)*58,79,621);
 actor.pose=lunge<.45?'feint':'roulette';
 actor.poseRotation=Math.sin(lunge*PI2)*1.4;
 rival.poseRotation=t>.62?Math.PI/2:Math.sin(t*PI2)*.5;
 if(t>.68)rival.practiceDown=3;
 view.ball.x=actor.x+dir*19;
 view.ball.y=actor.y;
 view.ball.z=Math.sin(lunge*Math.PI)*51;
 return view;
}

function drawField(game,c,view) {
 for(const p of view.players){
  const illusions=p.privatePractice?.illusions || p.practiceIllusions;
  if(illusions>0)for(let i=0;i<5;i++){
   const angle=i*PI2/5+(view.elapsed||0)*.8;
   c.save();
   game.drawPlayer(c,{...p,id:'illusion-'+i,name:'',x:p.x+Math.cos(angle)*47,y:p.y+Math.sin(angle)*38,flowMods:{opacity:Math.min(.43,illusions*.4)},aura:COLOR});
   c.restore();
  }
  if(p.practiceBlind>0){
   c.save();c.fillStyle='#f5fff3aa';c.beginPath();c.ellipse(p.x,p.y,28,14,0,0,PI2);c.fill();c.restore();
  }
 }
}

function text(c,value,x,y,size,color='#f7f3e8',font='bold'){
 c.textAlign='center';c.fillStyle=color;c.font=`${font} ${size}px system-ui`;c.fillText(value,x,y);
}
function flask(c,x,y,angle,color,t) {
 c.save();c.translate(x,y);c.rotate(angle);
 c.beginPath();c.moveTo(-15,-70);c.lineTo(15,-70);c.lineTo(15,-22);c.lineTo(60,48);c.quadraticCurveTo(73,67,47,70);c.lineTo(-47,70);c.quadraticCurveTo(-73,67,-60,48);c.lineTo(-15,-22);c.closePath();
 c.strokeStyle='#d9faff';c.lineWidth=5;c.stroke();c.clip();
 c.fillStyle=color;c.fillRect(-70,12+Math.sin(t*PI2)*7,140,70);
 for(let i=0;i<6;i++){
  c.fillStyle='#f5fff3ae';c.beginPath();c.arc((i%3-1)*19,60-((t*110+i*19)%63),3+i%3,0,PI2);c.fill();
 }
 c.restore();
}
function burst(c,color,progress) {
 c.save();c.translate(600,340);c.strokeStyle=color;c.lineWidth=8;c.globalAlpha=1-progress;
 for(let i=0;i<16;i++){
  c.rotate(PI2/16);c.beginPath();c.moveTo(25+130*progress,0);c.lineTo(115+350*progress,0);c.stroke();
 }
 c.restore();
}
function drawPortrait(game,c,player,x,y,angle,scale){
 c.save();
 c.translate(x,y);
 c.scale(scale,scale);
 game.drawPlayer(c,{...player,id:'portrait',x:0,y:0,angle,poseRotation:0,name:'',aura:null});
 c.restore();
}
function drawScene(game,c,kind,t,remaining,view,actorId) {
 if (!kind?.startsWith('practice-') || kind==='practice-respect') return false;
 c.save();
 c.fillStyle='#150c1cf0';c.fillRect(0,80,1200,495);
 if(kind==='practice-clock'){
  text(c,t>.83?'GOAL':`00:${String(Math.max(0,Math.ceil(remaining*12))).padStart(2,'0')}`,600,366,106,'#ffe4af');
  text(c,'Times called for this — and I called for the times.',600,480,30);
 }else if (kind==='practice-mix'){
  flask(c,482+t*68,285,.45*t,'#dd5de6',t);
  flask(c,718-t*68,285,-.45*t,'#34d6dd',t);
  c.fillStyle='#f089fb';c.fillRect(594,306,12,90*t);
  flask(c,600,426,0,'#ff6a94',t);
  text(c,'Mixing potions',600,175,43);
 }else if(kind==='practice-choose'){
  flask(c,600,385,0,'#fc6482',t);
  text(c,'Choose a potion',600,219,46);
  text(c,`${remaining.toFixed(1)}s`,600,293,54,'#ffce78');
 }else if(kind==='practice-speed'){
  const drink=t>.69, reach=clamp(t*1.8,0,1)*(drink?0:1);
  const actor=view.players.find(p=>p.id===actorId);
  const rival=view.players.find(p=>p.team!==actor?.team);
  if(rival)drawPortrait(game,c,rival,910-reach*170,400,Math.PI,2.4);
  if(actor)drawPortrait(game,c,actor,415+(drink?(t-.69)*170:0),400,0,2.5);
  c.strokeStyle='#8ce7ee';c.lineWidth=13;c.beginPath();c.moveTo(860-reach*140,395);c.lineTo(820-reach*158,372);c.lineTo(770-reach*144,350);c.stroke();
  flask(c,600+(drink?-(t-.69)*330:0),352-(drink?(t-.69)*310:0),drink?-.82:0,'#e42756',t);
  if(t<.69)burst(c,'#d42762',t*.4);
  const words=['Chemists','Chemists know','Chemists know better'];
  c.fillStyle='#63112b';c.beginPath();
  for(let i=0;i<32;i++){
   const angle=i*PI2/32, radius=i%2===0?1:.7;
   c.lineTo(600+Math.cos(angle)*radius*430,180+Math.sin(angle)*radius*71);
  }
  c.closePath();c.fill();
  c.strokeStyle='#220011';c.lineWidth=11;c.textAlign='center';c.font='italic 900 70px system-ui';
  const line=words[Math.min(2,Math.floor(t*4))];c.strokeText(line,600,200);
  c.fillStyle='#ff334e';c.fillText(line,600,200);
 }else if(kind==='practice-blind' || kind==='practice-stun'){
  const blind=kind==='practice-blind';
  flask(c,600,322,Math.sin(t*28)*.3,blind?'#fff7bd':'#ff494e',t);
  burst(c,blind?'#fff7bd':'#ff494e',t);
  text(c,blind?'BLINDNESS':'STUN',600,196,64,blind?'#fff7bd':'#ff7267');
  if(!blind&&t>.49){
   const rivals=view.players.filter(p=>p.team!==view.players.find(q=>q.id===actorId)?.team);
   rivals.forEach((q,i)=>drawPortrait(game,c,q,340+i*250,458+clamp((t-.49)*75,0,32),clamp((t-.49)*4,0,Math.PI/2),1.9));
  }
  if(blind && t>.2 && t<.55){c.fillStyle=`rgba(255,250,218,${Math.sin((t-.2)/.35*Math.PI)*.7})`;c.fillRect(0,80,1200,495);}
 }else{
  burst(c,COLOR,t);
  text(c,'CUT TIME',600,374,89,COLOR,'italic 900');
 }
 c.restore();
 return true;
}

export default Object.freeze({id:ID,engine:ENGINE,definition,skills,chemist,choices,activate,awaken,tick,
 blockTake,counterTake,choiceOpen,choose,onGoalLine,shotPower,afterKick,reset,projectView,drawField,drawScene});
