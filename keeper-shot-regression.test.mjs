import {giveBall} from './test-fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Game, MOTION_PACE, keeperSaveChance} from './game.js';

function match(team=0,options={}){
 const game=new Game(null,{mode:'online',localTeam:team,...options});game.state.kickoff=null;
 const player=game.state.players.find(p=>p.team===team),enemy=game.state.players.find(p=>p.team!==team);
 Object.assign(enemy,{x:600,y:580,stun:100});
 return {game,player,enemy,keeper:game.state.keepers[team]};
}
function advance(game,seconds){for(let t=0;t<seconds-1e-9;t+=.005)game.update(Math.min(.005,seconds-t));}
function random(value,callback){const previous=Math.random;try{Math.random=()=>value;return callback();}finally{Math.random=previous;}}

for(const team of [0,1]){
 test(`keeper throws reach a general receiving lane that a player can collect for team ${team}`,()=>{
  for(const x of [180,550,900]){
   const {game,player,keeper}=match(team,{keeperRandom:()=>.6});Object.assign(player,{x:team?1200-x:x,y:380});
   game.keeperCatch(keeper);keeper.holding=0;game.update(.005);
   assert.equal(game.state.ball.passTarget,player.id);assert.equal(game.state.ball.pass.fromId,keeper.id);
   assert.equal(game.state.ball.distribution.targetId,player.id);
   const target=game.state.ball.distribution.target;
   assert.ok(Math.hypot(target.x-player.x,target.y-player.y)>0,'the throw retains a release-time placement error');
   for(let i=0;i<500&&!game.hasBall(player);i++){game.setInput(player.id,{keys:{a:target.x<player.x-4,d:target.x>player.x+4,w:target.y<player.y-4,s:target.y>player.y+4}});game.update(.005);}
   assert.equal(game.state.ball.owner,player.id,`throw to ${x} must reach the intended player`);
   assert.equal(player.shotsTaken,0);assert.equal(player.ultraCharge,0);
   assert.equal(player.lastReceivedFromId,keeper.id);
  }
 });
 test(`keeper throw accuracy improves with proximity and standing still, team ${team}`,()=>{
  const errors={};
  for(const moving of[false,true])for(const distance of[160,500,850]){
   const{game,player,keeper}=match(team,{keeperRandom:()=>0});player.x=keeper.x+(team?-distance:distance);player.y=250;game.setInput(player.id,{keys:moving?{s:true}:{}});game.keeperCatch(keeper);game.distributeKeeper(keeper);
   const b=game.state.ball,{target,flight}=b.distribution,error=Math.abs(target.x-player.x);errors[`${moving}-${distance}`]=error;
   assert.ok(error>0);assert.ok(Math.hypot(b.vx,b.vy)<=721,'ordinary throws no longer launch at the former ~1029 speed');
   const oldFlight=Math.max(.4,Math.min(1.5,Math.hypot(target.x-keeper.x,target.y-keeper.y)/720))*.7;
   assert.ok(flight>oldFlight*1.4,'the same route takes longer');
   const fixed={...target};game.setInput(player.id,{keys:{w:true}});game.update(.02);assert.deepEqual(b.distribution.target,fixed,'the ball does not home after release');
  }
  for(const moving of[false,true])assert.ok(errors[`${moving}-160`]<errors[`${moving}-500`]&&errors[`${moving}-500`]<errors[`${moving}-850`]);
  for(const distance of[160,500,850])assert.ok(errors[`false-${distance}`]<errors[`true-${distance}`]);
 });
 test(`a stunned receiver gets stationary accuracy even with a movement key held, team ${team}`,()=>{
  const result=[];for(const held of[false,true]){const{game,player,keeper}=match(team,{keeperRandom:()=>.6});Object.assign(player,{x:team?700:500,y:350,stun:2});game.setInput(player.id,{keys:held?{d:true}:{}});game.keeperCatch(keeper);game.distributeKeeper(keeper);result.push(game.state.ball.distribution.target);}assert.deepEqual(result[0],result[1]);
 });
 test(`a keeper leads a running player with an interceptable physical pass for team ${team}`,()=>{
  const {game,player,keeper}=match(team,{keeperRandom:()=>0});Object.assign(player,{x:team?750:450,y:350});
  game.setInput(player.id,{keys:{s:true}});game.keeperCatch(keeper);keeper.holding=0;game.update(.005);
  assert.ok(game.state.ball.distribution.target.y>player.y);
  assert.equal(game.state.ball.perfectPass,null);
  for(let i=0;i<500&&!game.hasBall(player);i++)game.update(.005);
  assert.equal(game.state.ball.owner,player.id);
 });
 test(`full normal and Ultra charges release promptly while the player can keep moving, team ${team}`,()=>{
  for(const ultra of [false,true]){
   const {game,player}=match(team);giveBall(game,player);player.ultraCharge=ultra?3:0;
   const x=player.x;game.setInput(player.id,{shootHeld:true,ultraShot:ultra,keys:{[team?'a':'d']:true}});
   game.update(.005);advance(game,.5);assert.ok(Math.abs(player.charge-23.18)<1e-8);assert.equal(player.shotsTaken,0);assert.ok(Math.abs(player.x-x)>50);
   game.setInput(player.id,{shootHeld:true,ultraShot:ultra,keys:{}});advance(game,2.135);assert.equal(player.charge,100);assert.equal(player.shotsTaken,0);
   advance(game,.26);assert.equal(player.shotsTaken,1);assert.equal(player.shotPower,100);assert.equal(player.charging,false);
  }
 });
 test(`actual central close shots beat the keeper more often than half-field and distant shots, team ${team}`,()=>{
  const rates={};
  for(const [label,distance] of [['close',180],['half',530],['far',900]]){
   let goals=0;
   for(let i=0;i<100;i++){
    const {game,player}=match(team,{keeperRandom:()=>((i*37)%100+.5)/100}),goalX=team?70:1130;
    Object.assign(player,{x:goalX+(team?distance:-distance),y:350,aim:{x:goalX,y:350}});giveBall(game,player);
    random((i+.5)/100,()=>game.kick(player,80,{angle:team?Math.PI:0}));
    for(let tick=0;tick<500&&game.state.phase==='play'&&typeof game.state.ball.owner!=='string';tick++)game.update(.005);
    goals+=Number(game.state.score[team]>0);
   }
   rates[label]=goals/100;
  }
  assert.ok(rates.close>.6,JSON.stringify(rates));assert.ok(rates.half<.25,JSON.stringify(rates));assert.ok(rates.far<.05,JSON.stringify(rates));
 });
}

test('keepers prefer actual human teammates and share successive throws between two humans',()=>{
 const game=new Game(null,{mode:'online',gameFormat:'bot-2v2',character:'none'});game.state.kickoff=null;
 const keeper=game.state.keepers[0],human=game.state.players[0],mate=game.state.players[2];
 Object.assign(human,{x:800,y:350});Object.assign(mate,{x:170,y:350});
 game.keeperCatch(keeper);game.distributeKeeper(keeper);assert.equal(game.state.ball.passTarget,human.id);
 mate.isBot=false;game.keeperCatch(keeper);game.distributeKeeper(keeper);assert.equal(game.state.ball.passTarget,mate.id);
 game.keeperCatch(keeper);game.distributeKeeper(keeper);assert.equal(game.state.ball.passTarget,human.id);
});

test('a distribution lands at the planned receiving point rather than rolling far beyond it',()=>{
 const {game,player,keeper}=match();Object.assign(player,{x:550,y:400,stun:100});
 game.keeperCatch(keeper);game.distributeKeeper(keeper);
 const {target,flight}=game.state.ball.distribution;advance(game,flight/MOTION_PACE);
 assert.ok(Math.hypot(game.state.ball.x-target.x,game.state.ball.y-target.y)<12);
 assert.ok(game.state.ball.z<2);assert.equal(game.state.ball.cannotScore,true);
});

test('the replay includes the three-second lead-in and final shot at real speed',()=>{
 const {game,player}=match(0,{gameFormat:'standard-2v2'});advance(game,12);
 const mate=game.state.players[2];Object.assign(mate,{x:500,y:350});Object.assign(player,{x:650,y:350});game.state.players.filter(p=>p.team===1).forEach(p=>Object.assign(p,{y:580,stun:100}));
 giveBall(game,mate);game.pass(mate,player);const earlierPass=game.state.elapsed;advance(game,.3);assert.equal(game.hasBall(player),true);advance(game,.16);
 Object.assign(player,{x:880,y:350,aim:{x:1130,y:280}});
 game.state.keepers[1].y=800;const release=game.replayClock;
 random(0,()=>game.kick(player,80,{angle:Math.atan2(-70,250)}));
 for(let i=0;i<400&&game.state.phase==='play';i++)game.update(.005);
 assert.equal(game.state.score[0],1);assert.ok(release>earlierPass);assert.ok(Math.abs(game.state.replayStart-(release-3))<1e-8);assert.ok(game.goalReplay.some(frame=>Math.abs(frame.at-release)<1e-8));
 assert.ok(Math.abs(game.state.replayDuration-(game.goalReplay.at(-1).at-release+3))<1e-8);
 const guest=new Game(null,{mode:'guest'});guest.importState(game.exportState());assert.deepEqual(guest.goalReplay,game.goalReplay);assert.equal(guest.state.replayDuration,game.state.replayDuration);
});

test('ground and curved shots score only when they cross outward through the mouth on either end',()=>{
 for(const team of [0,1])for(const curved of [false,true]){
  const goalX=team===0?1130:70, direction=team===0?1:-1;
  for(const [label,start,y,target,expected] of [
   ['outward on target',-5,350,20,true],
   ['entering from behind',4,350,-20,false],
   ['crossing outside the post',-.1,265,20,false],
  ]){
   const {game,player}=match(team);
   game.state.keepers.forEach(k=>{k.y=90;});
   const ball=game.state.ball;
   const x=goalX+direction*start, endX=goalX+direction*target, endY=y+3;
   Object.assign(ball,{owner:null,x,y,z:0,vx:(endX-x)*35,vy:105,lastTouch:player.id,lastKickTeam:team});
   if(curved)ball.gyro={origin:{x,y},target:{x:endX,y:endY},left:1/35,duration:1/35,bend:0,height:0};
   game.updateBall(.033);
   assert.equal(game.state.score[team],Number(expected),`${label} · team ${team} · curve ${curved}`);
   assert.equal(game.state.score[1-team],0);
   assert.equal(player.stats.goals,Number(expected));
  }
 }
});

test('a kick at the goal line still crosses into the intended net',()=>{
 for(const team of [0,1]){
  const {game,player}=match(team);
  player.x=team===0?1116:84;player.y=350;
  game.state.keepers.forEach(k=>{k.y=90;});
  giveBall(game,player);
  assert.equal(game.kick(player,85,{angle:team===0?0:Math.PI}),true);
  game.updateBall(.016);
  assert.equal(game.state.score[team],1);
  assert.equal(game.state.score[1-team],0);
 }
});

test('keeper saves are symmetric, favor long attempts, and improve against tight angles',()=>{
 for(const team of [0,1]){
  const origin=(distance,y)=>({x:team?1130-distance:70+distance,y});
  const rates=[60,250,530,900].map(distance=>keeperSaveChance(origin(distance,350),team,75));
  assert.ok(rates[0]<.1&&rates[1]>rates[0]&&rates[2]>.8&&rates[3]>rates[2],JSON.stringify(rates));
  assert.ok(keeperSaveChance(origin(60,445),team,75)>rates[0]+.2);
 }
 const {game,player}=match(0);
 const keeper=game.state.keepers[1];
 let rolls=0;game.options.keeperRandom=()=>{rolls++;return .6;};
 Object.assign(player,{x:1060,y:350});
 giveBall(game,player);
 game.kick(player,75,{angle:0});
 Object.assign(game.state.ball,{x:keeper.x,y:keeper.y,lastKickAgo:.3});
 assert.equal(game.tryKeeperSave(keeper),false);
 assert.equal(game.tryKeeperSave(keeper),false);
 assert.equal(rolls,1,'one chance per shot, regardless of collision samples');
});

test('a loose ball is collected by the nearest eligible player for either team even just after a pass',()=>{
 for(const team of [0,1]){
  const {game,player,enemy}=match(team);
  Object.assign(player,{x:610,y:350});
  Object.assign(enemy,{x:618,y:350,stun:0});
  Object.assign(game.state.ball,{owner:null,x:607,y:350,z:0,vx:150,vy:0,pickupDelay:.1,lastTouch:enemy.id});
  game.update(.005);
  assert.equal(game.state.ball.owner,player.id);
 }
});
