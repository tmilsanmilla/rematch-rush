// Presentation only: deterministic views never change possession or match RNG.
const TAU=Math.PI*2,clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),lerp=(a,b,t)=>a+(b-a)*clamp(t);
const themes={chameleon:['#bc77ff','geometry'],impulsive:['#58eaff','lightning'],prodigy:['#ff579c','binary'],manmarker:['#ffe45e','radar'],ice:['#8ceaff','frost'],powershooter:['#ff923d','lightning'],ninja:['#75ff98','shadow'],playmaker:['#5eabff','binary'],falcon:['#d3dde7','wings'],streetdribbler:['#c17aff','street'],magician:['#ff84cf','magic'],trapper:['#5eabff','geometry'],serpent:['#75ff98','serpent'],butterflydancer:['#ffe45e','butterfly'],supersonic:['#ff4165','speed'],emperor:['#65a5ff','royal'],malicia:['#ffe45e','halo'],raven:['#ad85ff','crow']};
const introBeats = {
 chameleon: ['FRACTURE', 'REFLECT', 'ADAPT'],
 impulsive: ['HEARTBEAT', 'IMPULSE', 'BREAKOUT'],
 prodigy: ['SCAN', 'CALCULATE', 'SOLVE'],
 manmarker: ['SWEEP', 'ACQUIRE', 'LOCK'],
 ice: ['CHILL', 'CRYSTALLIZE', 'SHATTER'],
 powershooter: ['DRAW IN', 'CHARGE', 'DISCHARGE'],
 ninja: ['VANISH', 'CROSS', 'REAPPEAR'],
 playmaker: ['OBSERVE', 'CONNECT', 'EXECUTE'],
 falcon: ['DIVE', 'SPREAD', 'SOAR'],
 streetdribbler: ['STEP IN', 'FAKE', 'BREAK AWAY'],
 magician: ['MISDIRECT', 'REVEAL', 'ESCAPE'],
 trapper: ['ABSORB', 'LOCK', 'RELEASE'],
 serpent: ['COIL', 'WAIT', 'STRIKE'],
 butterflydancer: ['FOLD', 'UNFURL', 'DANCE'],
 supersonic: ['IGNITE', 'ACCELERATE', 'BREAK THROUGH'],
 emperor: ['ASCEND', 'CROWN', 'COMMAND'],
 malicia: ['SUMMON', 'BAIT', 'DRAW THE FOUL'],
 raven: ['GATHER', 'FAN OUT', 'TAKE FLIGHT'],
};

function strokePath(c, points, closed = false) {
 c.beginPath();
 c.moveTo(...points[0]);
 for (const point of points.slice(1)) c.lineTo(...point);
 if (closed) c.closePath();
 c.stroke();
}

function drawSignature(c, character, t, scale) {
 const pulse = Math.sin(t * Math.PI);
 const sweep = t * TAU;
 c.scale(scale, scale);
 switch (character) {
  case 'chameleon':
   for (const side of [-1, 1]) {
    const edge = side * (33 + t * 68);
    strokePath(c, [[0, -72], [edge, -44], [side * 18, -13], [edge * .9, 49], [0, 72]]);
    strokePath(c, [[edge, -44], [side * 126, -73], [side * 108, 6], [side * 18, -13]], true);
    strokePath(c, [[side * 18, -13], [side * 56, 12], [side * 43, 26]], true);
   }
   break;
  case 'impulsive':
   for (const y of [-30, 0, 30]) {
    const peak = 22 + pulse * 39;
    strokePath(c, [[-152, y], [-56, y], [-31, y - 12], [-12, y + 11], [12, y - peak], [29, y + peak * .6], [49, y], [152, y]]);
   }
   break;
  case 'prodigy':
   c.font = 'bold 16px monospace';
   c.textAlign = 'center';
   for (let row = -2; row <= 2; row++) {
    const width = 44 + Math.abs(row) * 28 + pulse * 25;
    c.fillText(row % 2 ? '110010' : '010011', -width, row * 25);
    c.fillText(row % 2 ? '001101' : '101100', width, row * 25);
   }
   strokePath(c, [[-132, -69], [132, -69], [105, 69], [-105, 69]], true);
   break;
  case 'manmarker':
   for (const radius of [35, 65, 99]) {
    c.beginPath();
    c.arc(0, 0, radius, sweep - Math.PI * 1.5, sweep);
    c.stroke();
   }
   strokePath(c, [[0, 0], [Math.cos(sweep) * 103, Math.sin(sweep) * 103]]);
   strokePath(c, [[-120, 0], [-18, 0]]);
   strokePath(c, [[18, 0], [120, 0]]);
   break;
  case 'ice':
   for (let i = 0; i < 7; i++) {
    const x = (i - 3) * 31, tip = -23 - pulse * (40 + (i % 3) * 19);
    strokePath(c, [[x - 13, 48], [x - 17, tip + 28], [x, tip], [x + 17, tip + 18], [x + 11, 48]], true);
    strokePath(c, [[x, tip], [x + 4, 48]]);
   }
   break;
  case 'powershooter':
   for (let i = 0; i < 8; i++) {
    const angle = (i * TAU / 8) + .22, outer = 72 + pulse * 70;
    c.save();
    c.rotate(angle);
    strokePath(c, [[20, 2], [44, -9], [38, 11], [67, -4], [outer, 6]]);
    c.restore();
   }
   break;
  case 'ninja':
   for (const side of [-1, 1]) {
    c.beginPath();
    c.moveTo(side * 140, -46);
    c.quadraticCurveTo(side * 30, 47 - pulse * 85, side * 12, 58);
    c.quadraticCurveTo(side * 58, -50, side * 140, -46);
    c.stroke();
    c.fillRect(side * (34 + t * 78), -25, 18, 3);
   }
   break;
  case 'playmaker':
   for (const side of [-1, 1]) {
    strokePath(c, [[0, 0], [side * 40, -12], [side * 73, -55], [side * 126, -55 - t * 8]]);
    strokePath(c, [[side * 40, -12], [side * 79, 28], [side * 145, 28]]);
    for (const [x, y] of [[40, -12], [73, -55], [79, 28], [145, 28]]) {
     c.strokeRect(side * x - 7, y - 7, 14, 14);
    }
   }
   break;
  case 'falcon':
   for (const side of [-1, 1]) {
    const span = side * (78 + pulse * 74);
    strokePath(c, [[0, 12], [span * .51, -58], [span, -67], [span * .78, -24], [span * .51, 8], [span * .24, 16]], true);
    for (let i = 1; i <= 5; i++) strokePath(c, [[span * i / 6, -31], [span * (i + 1) / 6, 0 - i * 8]]);
   }
   break;
  case 'streetdribbler':
   c.font = '900 29px monospace';
   for (let i = 0; i < 7; i++) {
    const x = (i - 3) * 36, y = Math.sin(i * 1.4 + sweep) * 41;
    c.fillText(i % 2 ? '×' : '○', x, y);
   }
   strokePath(c, [[-131, 62], [-76, 35], [-35, 62], [20, 30], [62, 52], [134, 22]]);
   break;
  case 'magician':
   for (const i of [-1, 0, 1]) {
    c.save();
    c.translate(i * (38 + pulse * 19), -24 + Math.abs(i) * 12);
    c.rotate(i * .35 + .2 * pulse);
    c.strokeRect(-15, -24, 30, 48);
    strokePath(c, [[0, -8], [8, 0], [0, 8], [-8, 0]], true);
    c.restore();
   }
   c.beginPath();
   c.ellipse(0, 31, 75 + pulse * 42, 21, 0, sweep, sweep + Math.PI * 1.7);
   c.stroke();
   break;
  case 'trapper':
   for (const side of [-1, 1]) {
    const edge = side * (100 - pulse * 61);
    strokePath(c, [[edge + side * 34, -60], [edge, -60], [edge, 59], [edge + side * 34, 59]]);
    strokePath(c, [[edge + side * 56, -26], [edge + side * 16, 0], [edge + side * 56, 26]]);
   }
   c.strokeRect(-15, -15, 30, 30);
   break;
  case 'serpent':
   c.beginPath();
   c.moveTo(-141, 40);
   c.bezierCurveTo(-92, -108 * pulse, -82, 110, -31, 26);
   c.bezierCurveTo(9, -69, 31, 61, 65, 17);
   c.quadraticCurveTo(99, -62, 134, -33);
   c.stroke();
   strokePath(c, [[121, -44], [139, -33], [126, -18]], true);
   break;
  case 'butterflydancer':
   for (const side of [-1, 1]) {
    const span = side * (49 + pulse * 68);
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(span * .9, -137, span * 1.45, -57, span * .49, 4);
    c.bezierCurveTo(span * 1.09, 57, span * .35, 95, 0, 0);
    c.stroke();
    c.beginPath();
    c.ellipse(span * .66, -39, 16, 26, side * .6, 0, TAU);
    c.stroke();
   }
   break;
  case 'supersonic':
   for (let i = 0; i < 9; i++) {
    const x = ((i * 47 + t * 485) % 310) - 155, y = (i - 4) * 14;
    strokePath(c, [[x - 83 - pulse * 55, y + 22], [x, y], [x + 13, y - 8]]);
   }
   break;
  case 'emperor':
   c.translate(0, -36 - pulse * 28);
   strokePath(c, [[-72, 26], [-83, -28], [-42, -8], [0, -59], [42, -8], [83, -28], [72, 26]], true);
   strokePath(c, [[-68, 8], [68, 8]]);
   strokePath(c, [[0, -12], [12, 0], [0, 12], [-12, 0]], true);
   break;
  case 'malicia':
   c.beginPath();
   c.ellipse(0, -38 - pulse * 27, 54 + pulse * 27, 14, 0, 0, TAU);
   c.stroke();
   for (const x of [-76, -38, 38, 76]) {
    const shaft = 56 + pulse * 35;
    strokePath(c, [[x * .7, -shaft], [x, 50]]);
    c.fillRect(x - 3, 57, 6, 6);
   }
   break;
  case 'raven':
   for (const side of [-1, 1]) for (let i = 1; i <= 6; i++) {
    const x = side * i * (17 + t * 10), y = -i * 10 + Math.sin(sweep + i) * 13;
    c.beginPath();
    c.moveTo(side * 17, 20);
    c.quadraticCurveTo(x * .46, y - 31, x, y);
    c.quadraticCurveTo(x * .92, y + 20, x * .49, y + 23);
    c.stroke();
   }
   break;
 }
}
function seedOf(s){let n=2166136261;for(const c of s)n=Math.imul(n^c.charCodeAt(0),16777619);return n>>>0;}
export function awakeningScene(p,{title='Awakening',slot=-1,kind='',intro=false}={}){
 const id=`${p.character}:${p.dlsi?.awakening?'dlsi':'base'}:${slot}:${title}`,seed=seedOf(id),[color,theme]=themes[p.character]||['#ffe45e','street'];
 const word=(title+' '+kind).toLowerCase();
 const pose=intro?'rise':/bicycle|fallr|sword/.test(word)?'bicycle':/joker shot|instant pay-off|rabona/.test(word)?'rabona':/trivela|curve|curva|magnus/.test(word)?'curve':/knuckle/.test(word)?'knuckle':/roulette|roleta|nutmeg|ginga/.test(word)?'roulette':/scorpion/.test(word)?'scorpion':/header|head-away/.test(word)?'header':/heel/.test(word)?'backheel':/volley|direct/.test(word)?'volley':/pass|assist|chemical/.test(word)?'pass':/dribbl|ginga|dance|swerve|finta|fadeaway/.test(word)?'feint':/trap|kill|takedown|catch|intercept/.test(word)?'trap':/mark|patrol|clear|goalkeep/.test(word)?'block':/slow|speed|velocity|dash|burst|panther/.test(word)?'sprint':/disappear|blindspot|wildcard/.test(word)?'shadow':'strike';
 const beats=intro?(introBeats[p.character]||['AWAKEN','FOCUS','UNLEASH']):pose==='roulette'?['INVITE','SPIN','BREAK FREE']:pose==='curve'?['WIND UP','BEND','TOP CORNER']:pose==='knuckle'?['PLANT','STRIKE','NO ROTATION']:pose==='rabona'?['CROSS','DISGUISE','RELEASE']:pose==='feint'?['BAIT','BREAK','ESCAPE']:pose==='block'?['READ','LOCK','INTERCEPT']:pose==='pass'?['VISION','CONNECT','DELIVER']:pose==='sprint'?['IGNITE','ACCELERATE','BREAK THROUGH']:pose==='trap'?['READ','CONTROL','TURN']:['FOCUS','CREATE','FINISH'];
 return Object.freeze({id,title:String(title).slice(0,90),character:p.character,color,theme,pose,seed,beats,intro});
}
export function applyAwakeningView(view,spec,t,origins){
 const fx=spec.presentation;if(!fx)return view;
 const actor=view.players.find(p=>p.id===spec.actorId),start=origins.players.find(p=>p.id===spec.actorId);if(!actor||!start)return view;
 // Existing set pieces retain their exact endpoint/ball choreography. These
 // endpoints are also used by some real move callbacks.
 if(spec.kind!=='awakening-pose')return view;
 const dir=actor.team?-1:1,charge=clamp(t/.65),finish=clamp((t-.65)/.35),jump=Math.sin(t*Math.PI),phase=(fx.seed%7)/7;
 actor.x=start.x;actor.y=start.y;actor.pose=fx.pose;actor.poseRotation=0;actor.visualLift=0;
 actor.angle=Math.atan2((spec.aim?.y??350)-start.y,(spec.aim?.x??(actor.team?70:1130))-start.x);
 if(fx.pose==='bicycle'){actor.poseRotation=Math.sin(charge*Math.PI)*Math.PI;actor.visualLift=jump*110;}
 else if(fx.pose==='scorpion'){actor.poseRotation=-jump*.8;actor.visualLift=jump*80;}
 else if(fx.pose==='header'){actor.visualLift=jump*95;actor.x+=dir*25*jump;actor.poseRotation=-jump*.25;}
 else if(fx.pose==='volley'){actor.visualLift=jump*45;actor.poseRotation=jump*.35;}
 else if(fx.pose==='roulette'){actor.x+=dir*70*charge;actor.y+=Math.sin(t*TAU)*28;actor.poseRotation=charge*TAU;actor.step+=t*12;}
 else if(fx.pose==='curve'){actor.x-=dir*30*jump;actor.y+=dir*35*jump;actor.poseRotation=-dir*.8*jump+dir*.5*finish;}
 else if(fx.pose==='knuckle'){actor.x-=dir*14*jump;actor.poseRotation=-.28*jump+finish*.5;actor.visualLift=jump*12;}
 else if(fx.pose==='rabona'){actor.x+=dir*16*jump;actor.poseRotation=.55*jump;actor.visualLift=jump*25;}
 else if(fx.pose==='feint'){actor.x+=dir*60*charge;actor.y+=Math.sin(t*TAU*(1+fx.seed%3))*30;actor.poseRotation=Math.sin(t*TAU)*.4;}
 else if(fx.pose==='sprint'){actor.x+=dir*125*charge;actor.y+=Math.sin(t*Math.PI)*((fx.seed%2?1:-1)*40);actor.step+=t*35;}
 else if(fx.pose==='shadow'){actor.x+=dir*80*(t>.5?1:0);actor.y+=Math.sin(t*TAU)*25;actor.stealth=t>.3&&t<.6?.8:0;}
 else if(fx.pose==='rise'){actor.visualLift=jump*20;actor.poseRotation=Math.sin(t*TAU)*.08;}
 else if(fx.pose==='strike'){actor.poseRotation=-charge*(.2+(fx.seed&255)/510)+finish*.55;actor.x-=dir*(8+((fx.seed>>>8)&255)/12)*jump;actor.y+=(((fx.seed>>>16)&255)/255-.5)*24*jump;}
 actor.x=clamp(actor.x,84,1116);actor.y=clamp(actor.y,79,621);
 if(origins.ball.owner===actor.id){
  const b=view.ball;b.x=actor.x+dir*(22+finish*115);b.y=actor.y+Math.sin((t+phase)*TAU)*8*(1-finish);b.z=['header','bicycle','scorpion','volley'].includes(fx.pose)?15+jump*115:Math.max(0,Math.sin(t*TAU))*12;b.color=fx.color;
  if(fx.pose==='roulette'&&finish<.25){b.x=actor.x+Math.cos(charge*TAU)*26;b.y=actor.y+Math.sin(charge*TAU)*26;b.z=0;}
  if(fx.pose==='curve'){b.y+=dir*Math.sin(finish*Math.PI)*90;b.z+=Math.sin(finish*Math.PI)*40;}
  if(fx.pose==='knuckle'){b.y+=Math.sin(finish*TAU*4)*12*finish;b.z+=finish*18;}
  if(fx.pose==='rabona'){b.y+=25*jump;b.z+=25*finish;}
 }
 return view;
}
export function drawFootballPose(c,p,swing=0){
 const line=(points,color='#192d3c',width=7)=>{c.strokeStyle=color;c.lineWidth=width;c.lineCap='round';c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.stroke();};
 const pose=p.pose,boot=(x,y)=>{c.fillStyle='#192d3c';c.fillRect(x-4,y-3,9,7);};
 if(pose==='roulette'){line([[-5,-7],[-18,3],[-11,20]],'#fff6e4',6);line([[-3,8],[11,-1],[20,-19]],'#fff6e4',6);boot(-11,20);boot(20,-19);line([[5,-11],[18,-16],[22,-6]],'#bd8665',5);}
 else if(pose==='rabona'){line([[-4,-7],[5,12],[27,21]],'#fff6e4',7);line([[-3,7],[13,-1],[15,-17]],'#fff6e4',6);boot(27,21);boot(15,-17);}
 else if(pose==='curve'){line([[-5,-7],[-14,-17],[-21,-9]],'#fff6e4',6);line([[-2,7],[14,18],[34,-2]],'#fff6e4',7);boot(34,-2);line([[7,-10],[18,-20]],'#bd8665',5);}
 else if(pose==='knuckle'){line([[-5,-8],[-18,-9]],'#fff6e4',7);line([[-1,8],[20,6],[35,6]],'#fff6e4',7);boot(35,6);line([[6,12],[17,29]],'#bd8665',5);}
 else if(pose==='bicycle'){line([[-3,-5],[-18,-17],[-29,-10]],'#fff6e4',6);line([[-3,6],[13,19],[27,7]],'#fff6e4',6);boot(-29,-10);boot(27,7);}
 else if(pose==='scorpion'){line([[-3,-6],[-22,-8],[-29,5]],'#fff6e4',6);line([[-3,6],[-18,21],[-33,12]],'#fff6e4',6);boot(-29,5);boot(-33,12);}
 else if(pose==='header'){line([[-5,-8],[-18,-13]],'#fff6e4',6);line([[-5,8],[-17,15]],'#fff6e4',6);line([[6,-12],[15,-24]],'#bd8665',5);line([[6,12],[15,24]],'#bd8665',5);}
 else if(pose==='backheel'){line([[-5,-6],[-14,-6],[-26,2]],'#fff6e4',6);line([[-5,7],[-13,13]],'#fff6e4',6);boot(-26,2);}
 else if(pose==='volley'||pose==='strike'||pose==='clear'){line([[-5,-7],[-13,-13]],'#fff6e4',6);line([[-2,6],[12,8],[29,pose==='volley'?-7:12]],'#fff6e4',7);boot(29,pose==='volley'?-7:12);}
 else if(pose==='trap'){line([[-5,-7],[-15,-13]],'#fff6e4',6);line([[-3,7],[12,11],[19,4]],'#fff6e4',6);boot(19,4);}
 else if(pose==='pass'){line([[-6,-7],[-14,-10]],'#fff6e4',6);line([[-2,7],[12,18],[25,18]],'#fff6e4',6);boot(25,18);}
 else if(pose==='feint'){line([[-5,-6],[-15,9],[-5,19]],'#fff6e4',6);line([[-5,6],[12,-7],[20,-15]],'#fff6e4',6);boot(20,-15);}
 else if(pose==='block'||pose==='rise'){line([[-6,-7],[-14,-16]],'#fff6e4',6);line([[-6,7],[-14,16]],'#fff6e4',6);line([[6,-10],[13,-27]],'#bd8665',5);line([[6,10],[13,27]],'#bd8665',5);}
 else{c.fillStyle='#192d3c';c.fillRect(-8,-9+swing,10,7);c.fillRect(-8,3-swing,10,7);c.fillStyle='#fff6e4';c.fillRect(-5,-10+swing,6,3);c.fillRect(-5,7-swing,6,3);}
}
export function drawAwakeningScene(g,c,fx,t,{actor=null,live=false}={}){
 if(!fx)return;const wave=Math.sin(clamp(t)*Math.PI),x=actor?.x??600,y=actor?.y??300;
 c.save();c.strokeStyle=fx.color;c.fillStyle=fx.color;c.globalAlpha=live?.5:.7;c.lineWidth=live?2:3;
 if(!live){c.fillStyle='#08101a';c.globalAlpha=.2;c.fillRect(0,70,1200,470);c.globalAlpha=.65;c.fillStyle=fx.color;}
 c.save();
 c.translate(x,y);
 c.globalAlpha=live?.65*(1-t):.35+.6*wave;
 drawSignature(c,fx.character,t,live?.42:fx.intro?1.3:1);
 c.restore();
 if(!live){
  c.globalAlpha=.8;c.textAlign='center';c.font='italic 900 34px Arial';c.fillStyle=fx.color;c.fillText(fx.title.toUpperCase(),600,120);
  c.font='bold 12px monospace';for(let i=0;i<3;i++){c.globalAlpha=t>=i/3?1:.25;c.fillText(fx.beats[i],460+i*140,490);c.fillRect(407+i*140,501,clamp(t*3-i)*106,3);}
 }c.restore();
}
