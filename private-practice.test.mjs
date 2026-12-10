import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Game} from './game.js';
import {ROSTER} from './characters.js';
import {ENGINE_VERSION} from './match-audit.js';
import {STYLE_IDS} from './progression.js';
import {PUBLIC_ASSETS} from './build.mjs';
import {createGameHandler} from './server/game-handler.mjs';
import {createGameService} from './server/game-service.mjs';
import {readPrivatePracticeOwner,ownsPrivatePractice} from './server/private-practice-owner.mjs';
import {replayMatch} from './server/game-replay.mjs';
import {SESSION_COOKIE,SITE_ORIGIN} from './server/pixel-handler.mjs';
import kit from './server/practice-kit.mjs';

function setup({team=0,size=1,ball=true}={}) {
 const format=size===1?'bot-standard':'bot-2v2';
 const players=Array.from({length:size*2},(_,id)=>({id,team:id%2,character:id===team?kit.id:'none',name:'Player '+id,isBot:id!==team}));
 const game=new Game(null,{mode:'bot',gameFormat:format,character:kit.id,players,practiceKit:kit,localPlayerId:team,seed:'11'.repeat(16),recordAudit:true});
 const p=game.localPlayer(),enemy=game.state.players[1-team],mate=game.state.players[team+2];
 game.state.kickoff=null;
 game.updateBot=()=>{};
 Object.assign(p,{x:team===0?385:815,y:350});
 Object.assign(enemy,{x:team===0?800:400,y:530});
 if(mate)Object.assign(mate,{x:team===0?970:230,y:350});
 for(const k of game.state.keepers)k.y=90;
 if(ball){game.setOwner(p);p.shotReadyAt=0;}
 return {game,p,enemy,mate,b:game.state.ball};
}
function advance(game,seconds){
 for(let now=0;now<seconds-1e-8;now+=.01)game.update(Math.min(.01,seconds-now));
}
function enter(game,p){
 p.awakeningCharge=100;
 assert.equal(game.awakenPlayer(p),true);
 assert.equal(p.awakeningLeft,58);
 advance(game,2.22);
}

test('the kit is absent from browser assets, the public roster, progression and ordinary constructors',async()=>{
 assert.ok(!ROSTER.some(c=>c.id===kit.id));
 assert.ok(!STYLE_IDS.includes(kit.id));
 for(const name of PUBLIC_ASSETS){
  const source=await readFile(new URL(name,import.meta.url),'utf8');
  assert.doesNotMatch(source,/Earned Respect|Chemist Cutter|Cutter Dance|private-practice-20261206/);
 }
 const ordinary=new Game(null,{mode:'bot',gameFormat:'bot-standard',character:kit.id});
 assert.equal(ordinary.localPlayer().character,'none');
 assert.equal(ordinary.skillsFor(ordinary.localPlayer()).length,0);
 const online=new Game(null,{mode:'online',gameFormat:'standard-1v1',character:kit.id});
 assert.equal(online.localPlayer().character,'none');
});

test('the real asset handler only serves a no-store module for the immutable bound owner',async()=>{
 const id='19000000-0000-4000-8000-000000000001',subject='pixel-owner-subject';
 const pin=readPrivatePracticeOwner({REMATCH_PRIVATE_PRACTICE_ACCOUNT_ID:id,REMATCH_PRIVATE_PRACTICE_PIXEL_SUBJECT:subject});
 const right={account_id:id,subject,issuer:pin.issuer};
 const wrong=[{...right,account_id:randomUUID()},{...right,subject:'other-subject'},{...right,issuer:'https://other.invalid'},null];
 assert.equal(ownsPrivatePractice(right,pin),true);
 for(const candidate of wrong)assert.equal(ownsPrivatePractice(candidate,pin),false);
 let session=right,excluded=false,storage=true,banned=false;
 const service=createGameService({transaction:(_hash,work)=>work({actor:session?.account_id,
  privatePractice:ownsPrivatePractice(session,excluded?null:pin),now:async()=>10,ban:async()=>banned?{active:true,until:null}:null})});
 const handler=createGameHandler({getService:()=>storage?service:null});
 const path=SITE_ORIGIN+'/api/game/practice-kit',cookie=SESSION_COOKIE+'='+'a'.repeat(43);
 const request=()=>handler(new Request(path,{headers:{Cookie:cookie}}));
 assert.equal((await handler(new Request(path))).status,404);
 for(const mismatch of wrong){session=mismatch;assert.equal((await request()).status,404);}
 session=right;
 excluded=true;assert.equal((await request()).status,404);excluded=false;
 banned=true;assert.equal((await request()).status,404);banned=false;
 storage=false;assert.equal((await request()).status,404);storage=true;
 const asset=await request();
 assert.equal(asset.status,200);
 assert.equal(asset.headers.get('Cache-Control'),'private, no-store');
 assert.equal(asset.headers.get('Cross-Origin-Resource-Policy'),'same-origin');
 assert.equal(asset.headers.get('Access-Control-Allow-Origin'),null);
 assert.match(await asset.text(),/Earned Respect/);
});

test('private start rejects unauthorized, unverified online and extra-human solo requests before any profile write',async()=>{
 const {game}=setup();
 const players=game.state.players.map(({id,team,character,isBot,dlsi,flow})=>({id,team,character,isBot,dlsi,flow}));
 let entitled=false,stored;
 const account=randomUUID();
 const service=createGameService({transaction:(_,work)=>work({
  actor:account,privatePractice:entitled,now:async()=>100,ban:async()=>null,isAdmin:async()=>false,
  profile:async()=>({}),operation:async()=>null,saveOperation:async()=>{},saveProfile:async()=>{},abandonActive:async()=>{},
  startMatch:async(data)=>{stored=data;},
 })});
 const base={operationId:randomUUID(),matchId:randomUUID(),engine:kit.engine,format:'bot-standard',character:kit.id,localPlayerId:0,players,seed:'de'.repeat(16)};
 await assert.rejects(service.run('session','start',base),/Invalid match/);
 entitled=true;
 for(const change of [{format:'standard-1v1'},{engine:ENGINE_VERSION},{players:players.map(p=>({...p,isBot:false}))}]){
  await assert.rejects(service.run('session','start',{...base,...change}),/Invalid match/);
 }
 assert.equal(stored,undefined);
 await service.run('session','start',base);
 assert.equal(stored.settings.auditPlan.engine,kit.engine);
 assert.equal(stored.character,'none');
 assert.equal(stored.actor,account);
});

test('Earned Respect moves through its windup, releases a normal shot, or counters an actual steal',()=>{
 const {game,p,b,enemy}=setup();
 const x=p.x;
 assert.equal(game.activateMeteredSkill(p,0),true);
 assert.equal(p.cooldowns[0],18);
 game.setInput(p.id,{keys:{d:true}});
 advance(game,.3);
 assert.ok(p.x>x+25);
 assert.ok(p.shotWindup.power>5);
 assert.equal(game.steal(enemy,p),false);
 assert.equal(game.state.phase,'cutscene');
 assert.equal(b.owner,p.id);
 assert.deepEqual(game.state.cutscene.lines,['Although your effort deserves respect…','Real respect is earned from skill.']);
 advance(game,3.41);
 assert.ok(enemy.practiceDown>2.97);
 const px=enemy.x;
 game.setInput(enemy.id,{keys:{a:true}});
 advance(game,.6);
 assert.equal(enemy.x,px);
 assert.equal(game.hasBall(p),true);
 const normal=setup();
 normal.game.activateMeteredSkill(normal.p,0);
 advance(normal.game,1.4);
 assert.equal(normal.b.owner,null);
 assert.equal(normal.b.lastTouch,normal.p.id);
});

test('Cutter Clearance’s longer slide beats i-frames and dribbles, and Slicing Shot uses a protected 75-power curve',()=>{
 for(const dribbling of [false,true]){
  const {game,p,enemy,b}=setup({ball:false});
  Object.assign(enemy,{x:p.x+218,y:p.y,invincible:4,dribble:dribbling?4:0});
  p.aim={x:enemy.x,y:enemy.y};
  game.setOwner(enemy);
  assert.equal(game.activateMeteredSkill(p,1),true);
  advance(game,.52);
  assert.equal(p.practiceDown??0,0);assert.equal(b.lastKickTeam,p.team);assert.ok(b.hadAirtime);assert.equal(b.owner,null);
 }
 const {game,p,enemy,b}=setup();
 assert.equal(game.activateMeteredSkill(p,2),true);
 assert.equal(game.setOwner(enemy,{clearance:true}),false);
 assert.equal(game.hasBall(p),true);
 advance(game,1.2);
 assert.equal(b.power,75);
 assert.notEqual(b.curve,0);
 assert.equal(b.lastKickTeam,p.team);
});

test('Cutter Through only opens a 2-second follow-up on the actual teammate reception',()=>{
 const solo=setup();
 solo.game.activateMeteredSkill(solo.p,1);
 advance(solo.game,1.1);
 assert.equal(solo.game.hasBall(solo.p),true);
 assert.equal(solo.p.stats.passes,0);
 const {game,p,mate,b}=setup({size:2});
 assert.equal(game.activateMeteredSkill(p,1),true);
 advance(game,1.06);
 assert.equal(b.pass?.targetId,mate.id);
 game.setOwner(mate);
 advance(game,.02);
 assert.ok(p.privatePractice.followup>1.95);
 advance(game,2.02);
 assert.equal(p.privatePractice.followup,0);
 assert.equal(game.activateMeteredSkill(p,1),false);
});

test('all three potion branches take real inputs after mixing, return the ball and leave the keepers alone',()=>{
 for(const selection of [1,2,3]){
  const {game,p,mate,enemy}=setup({size:2});
  game.activateMeteredSkill(p,1);
  advance(game,1.06);
  game.setOwner(mate);
  advance(game,.02);
  const keepers=structuredClone(game.state.keepers);
  assert.equal(game.activateMeteredSkill(p,1),true);
  assert.equal(game.state.phaseTime,3);
  assert.equal(game.useSkill(selection),false);
  advance(game,3.01);
  assert.equal(kit.choiceOpen(game),true);
  assert.ok(game.state.phaseTime>2.98);
  assert.equal(game.useSkill(selection),true);
  if(selection===2)assert.deepEqual(game.state.cutscene.lines,['Chemists','Chemists know','Chemists know better']);
  advance(game,selection===2?3.01:1.51);
  assert.equal(game.hasBall(p),true);
  assert.deepEqual(game.state.keepers,keepers);
  if(selection===1)assert.ok(enemy.practiceBlind>4.97);
  if(selection===2)assert.ok(p.privatePractice.speed>3.97);
  if(selection===3)assert.ok(enemy.practiceDown>1.97);
  assert.ok(p.cooldowns[1]>43);
 }
});

test('Cutter Dance requires 10 seconds and the correct half; Scissor Flick rebuffs a live steal',()=>{
 const {game,p,enemy}=setup();
 enter(game,p);
 assert.equal(game.activateMeteredSkill(p,0),false);
 advance(game,10.02);
 assert.equal(game.activateMeteredSkill(p,0),false);
 p.x=715;
 assert.equal(game.activateMeteredSkill(p,0),true);
 advance(game,3.7);
 assert.deepEqual(game.state.score,[1,0]);
 assert.equal(game.skillsFor(p)[0].used,true);
 const f=setup();
 enter(f.game,f.p);
 assert.equal(f.game.activateMeteredSkill(f.p,1),true);
 assert.equal(f.game.steal(f.enemy,f.p),false);
 assert.equal(f.enemy.practiceDown,2);
 assert.equal(f.game.hasBall(f.p),true);
 advance(f.game,1.1);
 assert.equal(f.game.hasBall(f.p),true);
});

test('Velocity Bullet offers 75-power shots, blocks shots on the goal line and spawns illusions only on no-shot runs',()=>{
 for(const team of [0,1]){
  const s=setup({team});
  enter(s.game,s.p);
  assert.equal(s.game.activateMeteredSkill(s.p,2),true);
  assert.equal(s.game.kick(s.p,15,{manual:true,angle:team?Math.PI:0}),true);
  assert.equal(s.b.power,75);
  const v=setup({team});
  enter(v.game,v.p);
  v.game.activateMeteredSkill(v.p,2);
  for(let i=0;i<220&&!kit.onGoalLine(v.p);i++)advance(v.game,.01);
  assert.equal(kit.onGoalLine(v.p),true);
  assert.equal(v.p.x,team===0?1130:70);
  assert.equal(v.game.kick(v.p,100),false);
  assert.equal(v.game.setOwner(v.enemy),false);
  advance(v.game,.32);
  assert.ok(v.p.privatePractice.illusions>2);
  assert.equal(v.game.hasBall(v.p),true);
 }
});

test('an actual recorded private round replays deterministically using the private engine',()=>{
 const seed='df'.repeat(16),format='bot-standard';
 const game=new Game(null,{mode:'bot',gameFormat:format,character:kit.id,practiceKit:kit,seed,recordAudit:true});
 const players=game.state.players.map(({id,team,character,isBot,dlsi,flow,name})=>({id,team,character,isBot,dlsi,flow,name}));
 for(let i=0;i<360;i++){
  if(i%30===0)game.setInput(0,{keys:{d:i<160},skill:1,aim:{x:1130,y:350}});
  game.update(1/30);
 }
 const result=replayMatch({engine:kit.engine,format,seed,players,localPlayerId:0,settings:{duration:300}},game.audit,{wallSeconds:12,outcome:'opponent-left'});
 assert.deepEqual(result.score,game.state.score);
 assert.deepEqual(result.stats,game.localPlayer().stats);
});

test('Slicing Retrieval waits a second, follows the loose ball and cannot take away possession gained in the meantime',()=>{
 const run=setup({ball:false});
 const {game,p,b,enemy}=run,x=p.x;
 Object.assign(b,{x:720,y:395,vx:0,vy:0});
 assert.equal(game.activateMeteredSkill(p,2),true);
 advance(game,.99);
 assert.equal(p.x,x);
 assert.equal(b.owner,null);
 b.x=746;
 advance(game,.02);
 assert.equal(p.x,746);
 assert.equal(b.owner,p.id);
 assert.ok(p.cooldowns[2]>23.9);
 const interrupted=setup({ball:false});
 Object.assign(interrupted.b,{x:720,y:395});
 assert.equal(interrupted.game.activateMeteredSkill(interrupted.p,2),true);
 advance(interrupted.game,.5);
 interrupted.game.setOwner(interrupted.enemy);
 advance(interrupted.game,.6);
 assert.equal(interrupted.b.owner,interrupted.enemy.id);
});

test('the verified seat retains Cutter in raw play and can release Earned Respect in a shootout',()=>{
 for(const format of ['raw-1v1','penalties-1v1']){
  const players=[{id:0,team:0,character:'ice',isBot:false},{id:1,team:1,character:kit.id,isBot:false}];
  const game=new Game(null,{mode:'online',gameFormat:format,players,practiceKit:kit,practiceSeat:1,localPlayerId:0});
  const p=game.state.players[1];
  assert.equal(game.localPlayer().character,'none');
  assert.equal(game.privateStyle(p),kit);
  if(game.state.penalty){
   game.state.penalty.turnTeam=1;
   game.state.penalty.shooterId=1;
   game.state.penalty.defenderId=0;
   game.state.penalty.phase='ready';
  }
  game.state.kickoff=null;
  Object.assign(p,{x:740,y:350});
  game.setOwner(p);
  game.setInput(p.id,{skill:1,aim:{x:70,y:340}});
  advance(game,1.4);
  assert.equal(p.shotsTaken,1,format);
  assert.equal(game.state.ball.lastTouch,p.id);
 }
});

test('room capability verifies only the issued peer, rejects revocation and never sends the owner session to the peer',async()=>{
 const account=randomUUID(),records=new Map();
 let entitled=true,current=true;
 const matching = (proof)=>{
  const entry=records.get(proof.id);
  return current&&entry&&['hash','room','peer','seed'].every(key=>proof[key]===entry[key])?account:null;
 };
 const store={transaction:(_,work)=>work({
  actor:account,privatePractice:entitled,now:async()=>10,ban:async()=>null,
  savePracticeTicket:async proof=>records.set(proof.id,proof),
 }),readPracticeTicket:async proof=>matching(proof)};
 const service=createGameService(store),handler=createGameHandler({getService:()=>service});
 const scope={room:'QWER',peer:'some-room-peer',seed:'bc'.repeat(16)};
 const request=(action,input,authenticated=false)=>handler(new Request(SITE_ORIGIN+'/api/game/'+action,{
  method:'POST',headers:{'Origin':SITE_ORIGIN,'Content-Type':'application/json',...(authenticated?{'Cookie':SESSION_COOKIE+'='+'a'.repeat(43)}:{})},
  body:JSON.stringify(input)
 }));
 assert.equal((await request('practice-ticket',scope)).status,401);
 entitled=false;
 assert.equal((await request('practice-ticket',scope,true)).status,404);
 entitled=true;
 const ticket=await (await request('practice-ticket',scope,true)).json();
 assert.match(ticket.ticket,/^[\w-]{36}\.[\w-]{43}$/);
 assert.doesNotMatch(JSON.stringify(ticket),/session|accountId/);
 const valid={...scope,ticket:ticket.ticket};
 const module=await request('practice-peer',valid);
 assert.equal(module.status,200);
 assert.equal(module.headers.get('Cache-Control'),'private, no-store');
 assert.match(await module.text(),/Earned Respect/);
 for(const change of [{peer:'other-peer'},{room:'AB12'},{seed:'11'.repeat(16)},{ticket:''}]){
  assert.equal((await request('practice-peer',{...valid,...change})).status,404);
 }
 current=false;
 assert.equal((await request('practice-peer',valid)).status,404);
});

test('an online round accepts the private seat only with the same room seed and verified owner',async()=>{
 const owner=randomUUID(),opponent=randomUUID(),seed='ab'.repeat(16);
 let actor=owner,stored;
 const ticket=randomUUID()+'.'+'x'.repeat(43);
 const service=createGameService({transaction:(_,work)=>work({
  actor,privatePractice:actor===owner,now:async()=>100,ban:async()=>null,isAdmin:async()=>false,
  profile:async()=>({}),operation:async()=>null,saveOperation:async()=>{},saveProfile:async()=>{},abandonActive:async()=>{},
  practiceTicket:async proof=>proof.room==='QWER'&&proof.seed===seed?owner:null,
  startMatch:async value=>{stored=value;},
 })});
 const players=[{id:0,team:0,character:'none',isBot:false},{id:1,team:1,character:kit.id,isBot:false}];
 const request={operationId:randomUUID(),matchId:randomUUID(),engine:kit.engine,format:'raw-1v1',settings:{},
  character:kit.id,localPlayerId:1,players,seed,practiceAdmission:{room:'QWER',peer:'peer-123',seed,ticket,seat:1}};
 await assert.rejects(service.run('session','start',{...request,seed:'ff'.repeat(16)}),/Invalid match/);
 actor=opponent;
 await assert.rejects(service.run('session','start',request),/Invalid match/);
 await service.run('session','start',{...request,localPlayerId:0,character:'none'});
 assert.equal(stored.settings.auditPlan.practiceSeat,1);
 assert.equal(stored.actor,opponent);
 assert.doesNotMatch(JSON.stringify(stored),new RegExp(ticket,'u'));
 actor=owner;
 await service.run('session','start',request);
 assert.equal(stored.settings.auditPlan.players[1].character,kit.id);
 assert.equal(stored.character,'none');
});
