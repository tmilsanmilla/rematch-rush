import test from 'node:test';import assert from 'node:assert/strict';
import {Game} from './game.js';import {ROSTER,getSkills,activateSkill,activateAwakening} from './characters.js';
import {FLOW_ROSTER,activateFlow,flowModifiers} from './flow.js';import {selectDuoCopy,duoDuelInput} from './prodigy-duo.js';
import {normaliseProgress,buySpin,buyFlowSpin,settleProgress,PRODIGY_EVENT} from './progression.js';
import {COSMETICS,openCosmeticPack,equipCosmetic,mvpPlayer,prepareMvp} from './cosmetics.js';
function fixture(character,{team=0,mates=true}={}){const players=[{id:0,team:0,character:team===0?character:'ice',isBot:false},{id:1,team:1,character:team===1?character:'ice',isBot:false},...(mates?[{id:2,team:0,character:'raven',isBot:false},{id:3,team:1,character:'ninja',isBot:false}]:[])];const g=new Game(null,{mode:'online',players,localPlayerId:team,random:()=>.3,botRandom:()=>.4,keeperRandom:()=>.9});g.state.kickoff=null;g.actionClock=1;const p=g.state.players[team],enemy=g.state.players[1-team];p.x=team?750:450;p.y=350;enemy.x=team?600:650;enemy.y=350;g.inputs[p.id].aim={x:team?70:1130,y:350};p.aim=g.inputs[p.id].aim;return{g,p,enemy,b:g.state.ball};}
function advance(g,t){for(let n=0;n<Math.ceil(t*60);n++)g.update(Math.min(1/60,t-n/60));}
function ball(g,p){g.state.ball.flowPass=null;g.state.ball.perfectPass=null;g.state.ball.gyro=null;g.state.ball.scriptedGoal=null;g.setOwner(p);p.shotReadyAt=0;}
for(const team of[0,1]){
 test(`Chameleon roles replace benefits, exact cooldowns and no stacked stun/tackle buffs: team ${team}`,()=>{const{g,p}=fixture('chameleon',{team});ball(g,p);g.update(.01);assert.equal(g.powerBonus(p),15);assert.equal(p.abilitySpeedBoost,.15);assert.equal(activateSkill(g,p,1),true);assert.equal(g.powerBonus(p),0);p.cooldowns[1]=0;assert.equal(activateSkill(g,p,1),true);assert.equal(g.powerBonus(p),15);});
 test(`Chameleon targeting copies NORMAL moves and spends only upon use: team ${team}`,()=>{const{g,p,enemy}=fixture('chameleon',{team});enemy.character='powershooter';assert.equal(activateSkill(g,p,0),true);p.aim={x:enemy.x,y:enemy.y};assert.equal(selectDuoCopy(g,p),true);assert.equal(p.ability.duoCopy,undefined);advance(g,5.1);assert.equal(p.ability.duoCopy.character,'powershooter');assert.match(getSkills(p,false,true)[0].name,/COPIED/);ball(g,p);assert.equal(activateSkill(g,p,0),true);assert.equal(p.ability.duoCopy,null);assert.equal(p.cooldowns[0],32);assert.equal(p.character,'chameleon');});
 test(`Impulsive curve windup is vulnerable and stolen possession cancels release: team ${team}`,()=>{const{g,p,enemy,b}=fixture('impulsive',{team});ball(g,p);assert.equal(activateSkill(g,p,0),true);advance(g,.4);assert.equal(p.shotWindup.autoDribble,false);p.invincible=p.dribble=0;g.steal(enemy,p);advance(g,1);assert.notEqual(b.lastKickTeam,team);assert.equal(p.cooldowns[0]<34,true);});
 test(`Impulsive Gravity flips actual carrier and missing it causes stun: team ${team}`,()=>{const{g,p,enemy}=fixture('impulsive',{team});assert.equal(activateSkill(g,p,1),true);ball(g,enemy);enemy.x=p.x+1;enemy.y=p.y;advance(g,.02);assert.equal(g.hasBall(p),true);assert.ok(enemy.stun>1);const m=fixture('impulsive',{team});activateSkill(m.g,m.p,1);advance(m.g,3.1);assert.ok(m.p.stun>2);});
 test(`Prodigy perfect pass cannot be stolen and lowers teammate cooldowns: team ${team}`,()=>{const{g,p,enemy,b}=fixture('prodigy',{team});const mate=g.state.players.find(q=>q.team===p.team&&q.id!==p.id);mate.cooldowns=[20,8,0];ball(g,p);assert.equal(activateSkill(g,p,0),true);advance(g,.51);assert.equal(b.flowPass.absoluteProtected,true);enemy.leap=1;assert.equal(g.setOwner(enemy),false);advance(g,1.3);assert.equal(b.owner,mate.id);assert.ok(mate.cooldowns[0]<10);assert.equal(mate.cooldowns[1],0);});
 test(`Prodigy dribble choices use motion input; still yields 15-step chain: team ${team}`,()=>{const{g,p}=fixture('prodigy',{team});ball(g,p);assert.equal(getSkills(p,false,true)[1].name,'Stepover Chain');assert.equal(activateSkill(g,p,1),true);assert.equal(p.ability.duoRoute.stepovers,true);assert.equal(p.cooldowns[1],21);const v=fixture('prodigy',{team});ball(v.g,v.p);v.p.duoInputY=1;assert.equal(getSkills(v.p,false,true)[1].name,'Crosswise Dismantle');assert.equal(activateSkill(v.g,v.p,1),true);assert.equal(v.p.cooldowns[1],19);});
 test(`Prodigy extra dribbles are bounded and never regenerate every frame: team ${team}`,()=>{const{g,p}=fixture('prodigy',{team});ball(g,p);g.action(p);assert.equal(p.dribbleCd,0);advance(g,.8);g.action(p);assert.ok(p.dribbleCd>0);const wait=p.dribbleCd;advance(g,.5);assert.ok(p.dribbleCd<wait&&p.dribbleCd>0);});
 test(`Prodigy awakening refuses invalid off-ball use without charge loss: team ${team}`,()=>{const{g,p}=fixture('prodigy',{team});p.awakeningCharge=100;assert.equal(activateAwakening(g,p),false);assert.equal(p.awakeningCharge,100);ball(g,p);assert.equal(activateAwakening(g,p),true);assert.equal(p.awakeningLeft,80);advance(g,3.9);assert.equal(p.awakened,true);assert.equal(getSkills(p,true,true).length,4);});
}
test('time stop freezes opponents, keeper, ball velocity and shared tasks; only Chameleon moves',()=>{const{g,p,enemy,b}=fixture('chameleon');ball(g,p);g.state.duoTimeStop={owner:p.id,left:1};g.inputs[p.id].keys={d:true};g.inputs[enemy.id].keys={a:true};let ran=false;g.schedule(.1,()=>ran=true);const x=p.x,ex=enemy.x,keeper=JSON.stringify(g.state.keepers);advance(g,.5);assert.ok(p.x>x);assert.equal(enemy.x,ex);assert.equal(JSON.stringify(g.state.keepers),keeper);assert.equal(ran,false);advance(g,.7);assert.equal(ran,true);});
test('overtime duel uses five shared rounds, wrong keys award other side, scores stay private',()=>{const{g,p,enemy}=fixture('prodigy');enemy.character='impulsive';g.beginOvertime();assert.equal(g.state.phase,'cutscene');advance(g,4.3);assert.equal(g.state.phase,'duel');assert.equal('scores' in g.state.duoDuel,false);for(let i=0;i<5;i++){const key=g.state.duoDuel.key;duoDuelInput(g,p,key);}assert.equal(g.state.phase,'cutscene');assert.match(g.state.cutscene.lines[0],/half-baked/);assert.equal('duelScores' in g.exportState(),false);});
test('free spins respect the Lucky level gate and preserve balances, unlocks and DLSI points',()=>{
 let p=normaliseProgress({money:67.25,xp:11899,characters:{manmarker:{points:500}},unlocked:['none','ice']});
 assert.throws(()=>buySpin(p,'lucky',()=> 'prodigy',{free:true}),/level 15/);
 assert.throws(()=>buyFlowSpin(p,'lucky',()=> 'impulses',{free:true}),/level 15/);
 p.xp=11900;
 for(const type of ['normal','lucky']){
  const style=buySpin(p,type,()=> 'prodigy',{free:true});
  const flow=buyFlowSpin(style.progress,type,()=> 'impulses',{free:true});
  assert.equal(style.cost,0);
  assert.equal(flow.cost,0);
  p=flow.progress;
 }
 assert.deepEqual([p.money,p.xp,p.characters.manmarker.points],[67.25,11900,500]);
 assert.ok(p.unlocked.includes('ice')&&p.unlocked.includes('prodigy')&&p.flows.includes('impulses'));
});
test('career totals only settle completed eligible games once; money/XP paused',()=>{for(const format of['standard-1v1','custom','penalties-1v1']){const r=settleProgress({money:40,xp:200},{matchId:'x',character:'prodigy',format,score:[2,1],stats:{goals:2,assists:1,xp:400},rewardsPaused:true});assert.equal(r.money,0);assert.equal(r.xp,0);assert.equal(r.progress.money,40);assert.equal(r.progress.xp,200);assert.equal(r.progress.career.goals,format==='standard-1v1'?2:0);assert.equal(settleProgress(r.progress,{matchId:'x',stats:{goals:2}}).progress.career.goals,r.progress.career.goals);}});
test('18 cosmetics use exact normal odds, duplicate preservation and typed equip validation',()=>{assert.equal(COSMETICS.length,18);for(const kind of['goalCard','goalEffect','mvp']){const first=openCosmeticPack({},kind,()=>0),last=openCosmeticPack({},kind,()=>.9999);assert.equal(first.item.rarity,'common');assert.equal(last.item.rarity,'master');assert.equal(openCosmeticPack(first.cosmetics,kind,()=>0).duplicate,true);assert.equal(equipCosmetic(first.cosmetics,kind,first.item.id)[kind],first.item.id);assert.throws(()=>equipCosmetic(first.cosmetics,'mvp',first.item.id=== 'mvp-0'?'goalCard-0':first.item.id));}});
test('MVP uses human goals×3+assists×2; My Puppet falls back only without a human teammate',()=>{const{g,p,enemy}=fixture('prodigy');p.stats.goals=2;enemy.stats.assists=4;assert.equal(mvpPlayer(g.state.players).id,enemy.id);enemy.isBot=true;p.cosmetics.mvp='mvp-5';assert.equal(prepareMvp(g.state).id,'mvp-5');g.state.players=g.state.players.slice(0,2);assert.equal(prepareMvp(g.state).id,'mvp-0');});
test('three new flows and bot flows are selected from the real allowlist',()=>{for(const id of['changing-scales','impulses','calculating-cold'])assert.ok(FLOW_ROSTER.some(f=>f.id===id));const{g,p,enemy}=fixture('chameleon');p.flow='changing-scales';enemy.flow='impulses';p.flowMeter=100;p.aim={x:enemy.x,y:enemy.y};assert.equal(activateFlow(g,p),true);assert.equal(p.copiedFlow,'impulses');assert.equal(flowModifiers(g,p).power,30);});

test('copy timeout and out-of-range clicks do not create a copied move; awakening copy ignores DLSI variants',()=>{const{g,p,enemy}=fixture('chameleon');activateSkill(g,p,0);p.aim={x:0,y:0};assert.equal(selectDuoCopy(g,p),false);advance(g,5.1);assert.equal(p.ability.duoCopy,undefined);assert.ok(p.cooldowns[0]>9);p.cooldowns[0]=0;p.awakened=true;p.awakeningLeft=60;enemy.character='powershooter';enemy.dlsi={awakening:true,moves:[true,true,true]};activateSkill(g,p,0);advance(g,2.6);p.aim={x:enemy.x,y:enemy.y};selectDuoCopy(g,p);advance(g,5.1);assert.equal(p.ability.duoCopy.awake,true);assert.equal(p.ability.duoCopy.name,'WILDCARD');});
test('a Prodigy instant goal uses scripted flight rather than an ordinary gyro override',()=>{const{g,p,b}=fixture('prodigy');ball(g,p);assert.equal(g.guaranteedGoal(p,{color:'#ff579c'}),true);assert.equal(b.gyro,null);assert.ok(b.scriptedGoal);advance(g,1);assert.equal(g.state.score[0],1);});
test('MVP phase delays results exactly once and cannot select a bot with a higher score',()=>{let ended=0;const{g,p,enemy}=fixture('prodigy');g.options.onEnd=()=>ended++;enemy.isBot=true;enemy.stats.goals=100;p.cosmetics.mvp='mvp-0';g.endMatch();assert.equal(g.state.phase,'mvp');assert.equal(g.state.mvp.playerId,p.id);assert.equal(ended,0);advance(g,6.1);assert.equal(g.state.phase,'ended');assert.equal(ended,1);});
test('new cutscene projections and cosmetic rendering do not mutate the authoritative match',()=>{const{g,p}=fixture('prodigy');ball(g,p);for(const kind of['prodigy-half-baked','prodigy-nutmeg','prodigy-fall','impulsive-awakening']){g.cutscene(3,['REHEARSAL'],'#ff579c',()=>{},{kind,actorId:p.id});const before=JSON.stringify(g.state);for(const t of[0,.2,.4,.6,.8,1]){const view=g.cutsceneView(t);assert.ok(view.players.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));}assert.equal(JSON.stringify(g.state),before);}});
test('Calculating and Cold replaces Prodigy dribble passives instead of double-counting them',()=>{for(const awakened of[false,true]){const{g,p}=fixture('prodigy');ball(g,p);p.awakened=awakened;p.awakeningLeft=awakened?80:0;p.flow='calculating-cold';p.flowMeter=100;activateFlow(g,p);const free=awakened?3:2;for(let i=0;i<=free;i++){g.action(p);assert.equal(p.dribbleCd===0,i<free);advance(g,.8);}}});
test('actual new awakening and move scenes contain complete renderer data at every animation phase',async()=>{const{drawAwakeningScene}=await import('./awakening-scenes.js');for(const id of ['chameleon','impulsive','prodigy']){const{g,p}=fixture(id);ball(g,p);p.awakeningCharge=100;assert.equal(activateAwakening(g,p),true);const fx=g.state.cutscene.choreography.presentation;assert.equal(fx.beats.length,3);assert.ok(Number.isSafeInteger(fx.seed));for(const t of[0,.2,.5,.8,1]){const calls=[],c=new Proxy({}, {get:(o,k)=>o[k]||((...args)=>calls.push([k,...args]))});assert.doesNotThrow(()=>drawAwakeningScene(g,c,fx,t,{actor:g.cutsceneView(t).players[0]}));assert.ok(calls.length>0);}}});

test('Try Me cancels the transfer before steal credit and lets Chameleon shoot through Time Stop',()=>{
 for(const team of [0,1]){
  for(const steal of [(g,enemy,p)=>g.steal(enemy,p),(g,enemy)=>g.setOwner(enemy)]){
   const {g,p,enemy,b}=fixture('chameleon',{team});
   ball(g,p);
   assert.equal(activateSkill(g,p,1),true);
   assert.equal(activateSkill(g,p,2),true);
   assert.equal(g.kick(p,65),false);
   const version=p.possessionVersion;
   assert.equal(steal(g,enemy,p),false);
   assert.equal(b.owner,p.id);
   assert.equal(p.possessionVersion,version);
   assert.equal(enemy.stats.steals,0);
   assert.equal(p.stun,0);
   assert.deepEqual(g.state.duoTimeStop,{owner:p.id,left:4});
   advance(g,1);
   assert.equal(b.owner,p.id);
   assert.equal(g.kick(p,65),true);
   const at=b.x;
   advance(g,.25);
   assert.equal(b.x,at);
  }
 }
});

test('Try Me expires and ordinary steals work afterwards',()=>{
 const {g,p,enemy,b}=fixture('chameleon');
 ball(g,p);
 activateSkill(g,p,1);
 activateSkill(g,p,2);
 advance(g,5.05);
 assert.equal(p.ability.duoTry,null);
 assert.equal(g.state.duoTimeStop,null);
 assert.ok(p.stun>0);
 assert.equal(g.steal(enemy,p),true);
 assert.equal(b.owner,enemy.id);
});
