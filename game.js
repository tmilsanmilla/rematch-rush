import {isWireState,decodeState} from './wire-state.js?v=1';
import {curvePoint,curveVelocity,curveProgress,curveCrossing} from './curve-flight.js?v=1';
import {duoPower,duoExtra,afterDuoKick,selectDuoCopy,tickDuoStop,startDuoDuel,duoDuelInput,tickDuoDuel,drawDuo,duoCutsceneView,counterTryMe} from './prodigy-duo.js?v=3';
import {cosmeticLoadout,prepareMvp,drawGoalCard,drawGoalEffect,drawMvp} from './cosmetics.js?v=2';
import {FLOW_ROSTER} from './flow.js?v=4';
import {applyAwakeningView,drawAwakeningScene,drawFootballPose} from './awakening-scenes.js?v=3';
import {FLOW_IDS,activeFlow,flowModifiers,flowStunScale,activateFlow,tickFlow,addFlow,addExperience,MATCH_XP,tickExperience,drawFlow} from './flow.js?v=4';
import {drawExpansion,drawExpansionScene} from './flow-characters.js?v=15';
import {ENGINE_VERSION,LEGACY_ENGINE_VERSION,seededRandom,recordInput,recordStep} from './match-audit.js?v=10';
import {tickDlsi,dlsiAction,dlsiCounter,dlsiQte,drawDlsi,drawDlsiScene} from './dlsi.js?v=5';
import { initPenalties, updatePenalties, resolvePenalty, drawTiebreakPitch } from './penalties.js?v=5';
import { rulesFor,SHOT_CHARGE } from './match-rules.js?v=2';
export { SHOT_CHARGE } from './match-rules.js?v=2';
import {ROSTER,getSkills,activateSkill,activateAwakening,tickAbilities} from './characters.js?v=15';
import {selectBotCharacter,balanceBotCharacters,updateBotPlayer as updateBotBrain} from './bot-brain.js?v=10';

const TAU=Math.PI*2, clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const COLORS=['#4d94ff','#f16b58'];
const WORLD={width:1200,height:700},FIELD={left:70,right:1130,top:65,bottom:635,goalTop:260,goalBottom:440},MID={x:600,y:350};
// Only outward crossings at the height and width of the mouth can score.
function crossedGoalLine(fromX, fromY, fromZ, ball) {
 if (ball.cannotScore) return null;
 const right = fromX <= FIELD.right && ball.x >= FIELD.right && ball.x > fromX;
 const left = fromX >= FIELD.left && ball.x <= FIELD.left && ball.x < fromX;
 if (!right && !left) return null;
 const line = right ? FIELD.right : FIELD.left;
 const fraction = (line - fromX) / (ball.x - fromX);
 const y = fromY + (ball.y - fromY) * fraction;
 const z = fromZ + (ball.z - fromZ) * fraction;
 return y > FIELD.goalTop + 6 && y < FIELD.goalBottom - 6 && z < 100 ? (right ? 0 : 1) : null;
}

const BOT_FLOWS=FLOW_ROSTER.filter(f=>f.rarity!=='undisputed');
const MAX_CANVAS_PIXELS=1600000,MAX_CANVAS_SIDE=2560,MAX_EFFECTS=48;
// Gameplay timers use real seconds; only world-space travel uses this pace.
export const MOTION_PACE=.85*1.15;
export const ACTION_COOLDOWNS=Object.freeze({dribble:1.7,tackle:2});
export const REPLAY_LEAD_IN=3;
export const REPLAY_SPEED=1;
export const POSSESSION_SHOT_DELAY=.15;
export const BOT_POSSESSION_SHOT_DELAY=.75;
const REPLAY_HISTORY_SAMPLES=32;
export function fitViewport(width,height){if(!(Number.isFinite(width)&&Number.isFinite(height)&&width>0&&height>0))return {scale:0,x:0,y:0,width:0,height:0};const scale=Math.max(0,Math.min(width/WORLD.width,height/WORLD.height));return {scale,x:(width-WORLD.width*scale)/2,y:(height-WORLD.height*scale)/2,width:WORLD.width*scale,height:WORLD.height*scale};}
export function canvasResolution(width,height,dpr=1,quality=1){
 if(!(Number.isFinite(width)&&Number.isFinite(height)&&width>0&&height>0))return {width:0,height:0,scale:0};
 const scale=Math.min(Math.max(1,Number.isFinite(dpr)?dpr:1),1.5,MAX_CANVAS_SIDE/width,MAX_CANVAS_SIDE/height,Math.sqrt(MAX_CANVAS_PIXELS/(width*height)))*clamp(Number.isFinite(quality)?quality:1,.5,1);
 return {width:Math.max(1,Math.floor(width*scale)),height:Math.max(1,Math.floor(height*scale)),scale};
}
export function finishingChance({distance,power=0,ownGoal=false,shotType='normal',finishBoost=0}){
 const ultra=shotType==='curve'||shotType==='quick',boost=clamp(finishBoost,0,.08),powerBonus=clamp(power,0,100)*.0004;
 if(ownGoal)return Math.min(.015,.004+(ultra?.006:0)+boost*.02);
 const near=.76+powerBonus+(ultra?.14:0)+boost,middle=.38+powerBonus+(ultra?.14:0)+boost;
 const half=.10+powerBonus*.25+(ultra?.07:0)+boost*.1,far=.018+(ultra?.012:0)+boost*.01;
 if(distance>=750)return far*Math.exp(-(distance-750)/400);
 if(distance>550)return half+(far-half)*(distance-550)/200;
 if(distance>400)return middle+(half-middle)*(distance-400)/150;
 if(distance>250)return Math.min(.96,near)+(middle-Math.min(.96,near))*(distance-250)/150;
 return clamp(.88-Math.max(0,distance)*.00048+powerBonus+(ultra?.14:0)+boost,.01,.96);
}
// Apply the same probabilities to both sides, once per shot on physical contact.
export function keeperSaveChance(origin,team,power=0){
 const forward=Math.max(0,team?FIELD.right-origin.x:origin.x-FIELD.left);
 const lateral=Math.max(0,Math.abs(origin.y-MID.y)-20);
 const range=clamp((forward-75)/470,0,1);
 const angle=Math.atan2(lateral,Math.max(1,forward))/(Math.PI/2);
 return clamp(.065+.84*Math.pow(range,1.35)+.10*clamp((forward-520)/190,0,1)+.47*angle-clamp(power,0,100)*.0003,.025,.995);
}
function keeperReactionDelay(ball){return .10+clamp(ball.savePower||ball.power||0,0,100)*.0006+(ball.shotType==='quick'?.02:0);}

function shotDispersion(distance,roll,shotType,accuracy){
 // The same release roll sets both placement and finishing; flight never rerolls.
 const ultra=shotType==='curve'||shotType==='quick',range=clamp(distance/WORLD.width,0,1);
 const spread=(.006+.72*Math.pow(range,2.1))*(ultra?.45:1)+Math.max(0,1-(accuracy??1))*.4;
 const magnitude=Math.max(0,(roll-.08)/.92),direction=Math.floor(roll*65536)%2?1:-1;
 return {distance,spread,error:direction*spread*magnitude};
}
export const STUN_SCALE=.9;
function scaledStuns(p){let value=0;Object.defineProperty(p,'stun',{enumerable:true,configurable:true,get:()=>value,set(next){next=Number.isFinite(next)?Math.max(0,next):0;value=next>value?Math.max(value,next*STUN_SCALE*flowStunScale(p)*(p.character==='chameleon'&&p.ability?.duoDefensive?.75:1)):next;}});return p;}
const timed=['stun','dribble','recovery','slideCd','dribbleCd','invincible','stealth','ragdollImmune','leap'];
function player(id,team,character,name,isBot=false){const p={id,team,isBot,character:character||'none',name:name||'Striker',x:team?780:420,y:350,angle:team?Math.PI:0,aim:{x:team?70:1130,y:350},stun:0,dribble:0,recovery:0,slideCd:0,dribbleCd:0,invincible:0,cooldowns:[0,0,0,0,0],awakeningCharge:0,awakeningLeft:0,awakened:false,stats:{goals:0,assists:0,steals:0,ankleBreaks:0,awakenings:0,passes:0,moves:0,interceptions:0,skillGoals:0,dribbles:0,dribbleGoals:0,movementSeconds:0,continuousMovement:true,fourthAwakeningUses:0},charge:0,charging:false,maxHold:0,shotsTaken:0,ultraCharge:0,chargingUltra:false,shotType:'normal',shotPower:0,shotPowerLeft:0,shotWindup:null,step:0};return scaledStuns(p);}

export class Game {
 constructor(canvas,options={}){
  this.practiceKit=options.practiceKit||null;
  this.practiceSeat=this.practiceKit?options.practiceSeat??options.localPlayerId??options.localTeam??0:null;
  this.shotChargePerSecond=SHOT_CHARGE.perSecond;
  const seed=options.seed||options.settings?.seed;if(/^[a-f0-9]{32}$/.test(seed||'')){const random=seededRandom(seed);options={...options,random,botRandom:random,keeperRandom:random,seed};}this.canvas=canvas;this.ctx=canvas?.getContext('2d');this.options=options;this.width=WORLD.width;this.height=WORLD.height;this.localPlayerId=options.localPlayerId??options.localTeam??0;this.localTeam=options.localTeam??(this.localPlayerId%2);this.awakeningTurn=undefined;
  const rosterRandom=/^[a-f0-9]{32}$/.test(options.seed||'')?seededRandom(options.seed):options.botRandom||Math.random;
  const rule=rulesFor(options.gameFormat,options.settings||{}),ids=Array.from({length:rule.size*2},(_,id)=>id);this.rules=rule;
  const configured=options.players?.length?options.players.map(entry=>({...entry})):ids.map(id=>{
   const isBot=(options.gameFormat?.startsWith('bot-')&&options.gameFormat!=='bot-team')?id!==this.localPlayerId:options.gameFormat==='bot-team'?id%2===1:!options.gameFormat&&options.mode==='bot'&&id!==this.localPlayerId;
   const character=id===this.localPlayerId?options.character:options.opponentCharacter??'none';
   return {id,team:id%2,character,name:id===this.localPlayerId?options.username||'YOU':id%2===this.localTeam?'TEAMMATE':'RIVAL',isBot};
  });
  if(!options.players){balanceBotCharacters(configured,rosterRandom,{...(options.opponentCharacter?Object.fromEntries(configured.filter(p=>p.isBot).map(p=>[p.id,options.opponentCharacter])):{}),...options.botCharacters});}
  if(rule.variant==='raw')for(const p of configured)if(p.id!==this.practiceSeat||p.isBot)p.character='none';
  this.engineVersion=this.practiceKit?.engine||ENGINE_VERSION;
  const players=configured.map((entry,index)=>Object.assign(player(entry.id??index,entry.team??((entry.id??index)%2),entry.character??(entry.isBot?selectBotCharacter(rosterRandom):'none'),entry.name??entry.username,!!entry.isBot),{flow:FLOW_IDS.includes(entry.flow)?entry.flow:((entry.id??index)===this.localPlayerId?options.flow||'none':entry.isBot?BOT_FLOWS[Math.floor(rosterRandom()*BOT_FLOWS.length)]?.id||'none':'none'),flowMeter:0,flowLeft:0,dlsi:entry.isBot?null:entry.dlsi||((entry.id??index)===this.localPlayerId?options.dlsi:null)}));
  for(const p of players){const entry=configured.find(q=>q.id===p.id);p.cosmetics=cosmeticLoadout(entry?.cosmetics||(!p.isBot&&p.id===this.localPlayerId?options.cosmetics:null));p.career=entry?.career||(!p.isBot&&p.id===this.localPlayerId?options.career:null)||{goals:0,assists:0};}
  for(const p of players)Object.defineProperty(p,'flowRandom',{value:()=>this.random(),enumerable:false});if(['raw','penalties','penalty-practice'].includes(rule.variant))for(const p of players){p.dlsi=null;p.flow='none';}this.localTeam=players.find(p=>p.id===this.localPlayerId)?.team??this.localTeam;
  for(const p of players){
   if(!ROSTER.some(character=>character.id===p.character)&&!this.privateStyle(p))p.character='none';
  }
  this.state={players,gameFormat:options.gameFormat||'standard-1v1',ball:{x:MID.x,y:MID.y,vx:0,vy:0,z:0,vz:0,owner:null,power:0,lastTouch:null,lastKickTeam:null,lastKickAgo:99,curve:0,shotType:'normal',finish:null,distribution:null},keepers:[{id:'k0',team:0,x:98,y:350,holding:0,saveStreak:0,dive:0,diveCd:0},{id:'k1',team:1,x:1102,y:350,holding:0,saveStreak:0,dive:0,diveCd:0}],score:[0,0],time:rule.duration,scoreLimit:[3,5,10].includes(options.settings?.scoreLimit)?options.settings.scoreLimit:0,phase:'play',phaseTime:0,message:'',charge:0,kickoff:null,cutscene:null,elapsed:0,awakeningOwner:null,lastAwakeningRecipient:null,awakeningNotice:null,replayDuration:1};
  this.actionClock=0;this.replayClock=0;this.pendingShots=new Map();this.inputs=[];this.pending=[];for(const p of players){this.inputs[p.id]={keys:{},aim:{...p.aim},shootHeld:false};this.pending[p.id]=[];}this.effects=[];this.tasks=[];this.history=[];this.goalReplay=[];this.shotReplay=[];this.shotLeadIn=null;this.shotStartedAt=null;this.sample=0;this.running=false;this.last=0;this.frame=null;this.hud=0;this.noticeTime=0;this.botThink=0;this.botDecision={};this.botShot=null;this.botBrains={};this.localInput={keys:{},aim:{x:this.localTeam?FIELD.left:FIELD.right,y:MID.y},shootHeld:false};this.handlers=[];
  this.resetKickoff(this.random()<.5?0:1,true);initPenalties(this);if(options.recordAudit)this.audit={version:1,engine:this.engineVersion,seed:options.seed,steps:[],events:[],overflow:false};
 }
 privateStyle(p){return p&&p.id===this.practiceSeat&&!p.isBot&&this.practiceKit?.id===p.character?this.practiceKit:null;}
 characterDefinition(p){return this.privateStyle(p)?.definition||ROSTER.find(r=>r.id===p.character);}
 skillsFor(p){return this.privateStyle(p)?.skills(p,p.awakened,this.hasBall(p))||getSkills(p,p.awakened,this.hasBall(p));}
 awakenPlayer(p){const kit=this.privateStyle(p);return kit?kit.awaken(this,p):activateAwakening(this,p);}
 random(){return (this.options.random||Math.random)();}
 captureFrame(){const s=this.state,v=s.phase==='cutscene'?this.cutsceneView():s;return {at:this.replayClock,cinematic:s.phase==='cutscene'?{...(this.practiceKit?{remaining:s.phaseTime,actorId:s.cutscene?.choreography?.actorId}:{}),lines:s.cutscene?.lines||[],color:s.cutscene?.color,kind:s.cutscene?.choreography?.kind,presentation:s.cutscene?.choreography?.presentation,progress:clamp(1-s.phaseTime/(s.cutscene?.duration||1),0,1)}:null,players:v.players.map(p=>({...(this.practiceKit?{practiceDown:p.practiceDown,practiceIllusions:p.privatePractice?.illusions,practiceBlind:p.practiceBlind}:{}),id:p.id,team:p.team,name:p.name,character:p.character,dlsi:p.dlsi,flow:p.flow,flowMeter:p.flowMeter,flowLeft:p.flowLeft,flowMods:p.flowMods,hidden:p.hidden,x:p.x,y:p.y,angle:p.angle,pose:p.pose,awakeningFx:p.awakeningFx?{...p.awakeningFx}:null,poseRotation:p.poseRotation,visualLift:p.visualLift,step:p.step,shotsTaken:p.shotsTaken,ultraCharge:p.ultraCharge,chargingUltra:p.chargingUltra,shotType:p.shotType,charge:p.charge,charging:p.charging,shotPowerBonus:p.shotPowerBonus,receiptPowerBonus:p.receiptPowerBonus,shotPower:p.shotPower,shotPowerLeft:p.shotPowerLeft,shotWindup:p.shotWindup?{...p.shotWindup}:null,dribble:p.dribble,invincible:p.invincible,aura:p.aura,awakened:p.awakened,stun:p.stun,stealth:p.stealth,leap:p.leap,butterflyWings:p.butterflyWings,ability:['chameleon','impulsive','prodigy'].includes(p.character)?{duoSelecting:p.ability?.duoSelecting?{...p.ability.duoSelecting}:null,duoConnection:p.ability?.duoConnection?{...p.ability.duoConnection}:null,duoRoute:p.ability?.duoRoute?{...p.ability.duoRoute}:null,duoDefensive:p.ability?.duoDefensive}:p.dlsi?{velocity:p.ability?.velocity,dlGinga:p.ability?.dlGinga?{key:p.ability.dlGinga.key}:null,dlRefined:p.ability?.dlRefined,dlHacked:p.ability?.dlHacked,dlStreetRoute:p.ability?.dlStreetRoute?{...p.ability.dlStreetRoute}:null,dlGoalRush:p.ability?.dlGoalRush,dlGoalFlash:p.ability?.dlGoalFlash}:p.character==='butterflydancer'?{wingsLeft:p.ability?.wingsLeft||0}:undefined,motion:p.motion?{...p.motion}:null})),ball:{...v.ball},keepers:v.keepers.map(k=>({...k}))};}
 getState(){return this.state;}
 exportState(){const copy=JSON.parse(JSON.stringify(this.state,(k,v)=>typeof v==='function'?undefined:v));if(this.state.phase==='ended'&&this.audit)copy.audit=this.audit;if((this.state.phase==='celebrate'||this.state.phase==='replay')&&!this.replayExported){copy.replay=this.goalReplay;this.replayExported=true;}return copy;}
 validSnapshot(s){return !!s&&Array.isArray(s.players)&&s.players.length>0&&!!s.ball&&Number.isFinite(s.time);}
 receiveState(s,acknowledge){
  const wire=isWireState(s);
  if(wire&&(!this.running||s.phase==='ended'))s=decodeState(s);
  if(!isWireState(s)&&!this.validSnapshot(s)){acknowledge?.();return false;}
  if(!this.running||s.phase==='ended'){this.pendingNetworkState=null;this.importState(s);acknowledge?.();return false;}
  // Keep encoded snapshots opaque until this display frame consumes the newest.
  // Preserve the one-time replay even when a newer ordinary packet supersedes it.
  const replayState=(isWireState(s)?s.hasReplay:s.replay)?s:this.pendingNetworkState?.replayState;
  this.pendingNetworkState={state:s,replayState,acknowledge};return false;
 }
 consumeNetworkState(pending){
  let state=decodeState(pending.state);
  if(state&&!state.replay&&pending.replayState&&pending.replayState!==pending.state){const replay=decodeState(pending.replayState)?.replay;if(replay)state={...state,replay};}
  if(this.validSnapshot(state))this.importState(state);
  pending.acknowledge?.();
 }
 importState(s){if(!this.validSnapshot(s))return;const now=performance.now(),before=this.guestView(now),samePlay=this.snapshotAt!==undefined&&this.state.phase==='play'&&s.phase==='play'&&this.state.kickoff?.team===s.kickoff?.team;
  this.guestFrom=this.options.mode==='guest'&&samePlay?before:null;this.guestBlendSeconds=clamp((now-(this.snapshotAt??now))/1000,1/60,.12);this.snapshotAt=now;
  if(s.replay)this.goalReplay=s.replay;this.state=s;for(const p of s.players){this.inputs[p.id]||={keys:{},aim:p.aim,shootHeld:false};this.pending[p.id]||=[];}this.localTeam=this.localPlayer().team;this.options.onState?.(this.state);if(s.phase==='ended'&&!this.ended){this.ended=true;this.options.onEnd?.({score:s.score,players:s.players,winnerTeam:s.winnerTeam,practice:s.practiceResult,format:s.gameFormat});}}
 guestView(now=performance.now()){
  const s=this.state;if(this.options.mode!=='guest'||this.snapshotAt===undefined)return s;
  const age=Math.max(0,(now-this.snapshotAt)/1000);
  if(s.phase!=='play')return {...s,phaseTime:Math.max(0,s.phaseTime-age)};
  const from=this.guestFrom;if(!from)return s;
  const t=clamp(age/this.guestBlendSeconds,0,1);
  const blend=(a,b,teleport=true)=>{if(!a||teleport&&Math.hypot(a.x-b.x,a.y-b.y)>250)return b;const result={...b};for(const key of ['x','y','z','step'])if(Number.isFinite(a[key])&&Number.isFinite(b[key]))result[key]=a[key]+(b[key]-a[key])*t;if(Number.isFinite(a.angle)&&Number.isFinite(b.angle))result.angle=a.angle+Math.atan2(Math.sin(b.angle-a.angle),Math.cos(b.angle-a.angle))*t;return result;};
  const players=s.players.map(p=>blend(from.players.find(q=>q.id===p.id),p)),keepers=s.keepers.map(k=>blend(from.keepers?.find(q=>q.id===k.id),k));
  let ball=from.ball.owner===s.ball.owner?blend(from.ball,s.ball,false):{...s.ball};
  const owner=players.find(p=>p.id===s.ball.owner)||keepers.find(k=>k.id===s.ball.owner),actual=s.players.find(p=>p.id===s.ball.owner)||s.keepers.find(k=>k.id===s.ball.owner);
  if(owner&&actual)ball={...ball,x:owner.x+(s.ball.x-actual.x),y:owner.y+(s.ball.y-actual.y)};
  return {...s,players,keepers,ball};
 }
 start(){if(this.running)return;this.running=true;this.bind();this.observeCanvas();this.last=performance.now();const loop=(now)=>{if(!this.running)return;this.frameStep(now);if(this.running)this.frame=requestAnimationFrame(loop);};this.frame=requestAnimationFrame(loop);}
 frameStep(now){const elapsed=Math.min(.5,Math.max(0,(now-this.last)/1000));this.last=now;this.flushAimInput?.(now);
  if(this.options.mode==='guest'){const pending=this.pendingNetworkState;this.pendingNetworkState=null;if(pending){this.consumeNetworkState(pending);}}
  else{this.simulationDebt=(this.simulationDebt||0)+elapsed;const started=performance.now();let steps=0;while(this.simulationDebt>1e-9&&steps<8&&(steps===0||performance.now()-started<5)){const dt=Math.min(1/30,this.simulationDebt);this.update(dt);this.simulationDebt-=dt;steps++;}}
  const renderStarted=performance.now();this.render();this.trackRenderCost(performance.now()-renderStarted,elapsed);
  this.hud+=elapsed;if(this.hud>=1/15){this.hud%=1/15;if(this.options.mode!=='guest')this.options.onState?.(this.state);}}
 trackRenderCost(milliseconds,frameSeconds=0){if(!this.canvas||this.canvas.ownerDocument?.hidden)return;this.renderQuality??=1;this.slowRenderCount=milliseconds>18||frameSeconds>.05?(this.slowRenderCount||0)+1:Math.max(0,(this.slowRenderCount||0)-1);if(this.slowRenderCount>=8&&this.renderQuality>.5){this.renderQuality=Math.max(.5,this.renderQuality-.25);this.slowRenderCount=0;}}
 stop(){this.suspendControls?.();this.pendingNetworkState=null;this.running=false;if(this.frame!==null)cancelAnimationFrame(this.frame);this.frame=null;this.canvasObserver?.disconnect();this.canvasObserver=null;for(const [el,key,fn] of this.handlers)el.removeEventListener(key,fn);this.handlers=[];}
 observeCanvas(){this.canvasBounds=null;const invalidate=()=>{this.canvasBounds=null;};if(typeof ResizeObserver!=='undefined'&&this.canvas){this.canvasObserver?.disconnect();this.canvasObserver=new ResizeObserver(invalidate);this.canvasObserver.observe(this.canvas);}if(typeof window!=='undefined'){for(const key of ['resize','scroll']){window.addEventListener(key,invalidate);this.handlers.push([window,key,invalidate]);}}}
 canvasMetrics(force=false){if(force||!this.canvasBounds){const rect=this.canvas?.getBoundingClientRect?.()||{left:0,top:0,width:WORLD.width,height:WORLD.height};this.canvasBounds={left:rect.left||0,top:rect.top||0,width:rect.width,height:rect.height};}return this.canvasBounds;}
 setInput(playerId,input){const p=this.state.players.find(p=>p.id===playerId);if(!p||!input)return;recordInput(this,playerId,input);const old=this.inputs[playerId]||{keys:{},aim:p.aim,shootHeld:false};this.pending[playerId]||=[];this.inputs[playerId]={...old,...input,keys:{...(input.keys||old.keys)},aim:input.aim||old.aim};if(input.cancelShot){p.tiebreakRelease=null;this.pendingShots.delete(playerId);p.charging=false;p.chargingUltra=false;p.charge=0;p.maxHold=0;this.inputs[playerId].shootHeld=false;this.inputs[playerId].ultraShot=false;this.pending[playerId]=this.pending[playerId].filter(([kind])=>kind!=='shoot');}else if(input.shootRelease&&old.shootHeld)this.pending[playerId].push(['shoot',!!old.ultraShot]);if(input.action)this.pending[playerId].push(['action']);if(input.pass)this.pending[playerId].push(['pass']);if(input.skill){
  const kit=this.privateStyle(p);
  if(kit?.choiceOpen(this))kit.choose(this,p,input.skill);
  else this.pending[playerId].push(['skill',input.skill]);
 }if(input.awaken)this.pending[playerId].push(['awaken']);if(input.flow)this.pending[playerId].push(['flow']);if(input.qte&&/^[a-z]$/.test(input.qte)){if(!duoDuelInput(this,p,input.qte))dlsiQte(this,p,input.qte);}if(input.skipReplay)this.skipReplay(playerId,false);}
 sendLocal(edge={}){const input={...this.localInput,keys:{...this.localInput.keys},...edge};this.aimDirty=false;if(this.options.mode!=='guest')this.setInput(this.localPlayerId,input);this.options.onInput?.(input);return input;}
 queueAim(aim){this.localInput.aim=aim;this.inputs[this.localPlayerId].aim=aim;this.aimDirty=true;}
 flushAimInput(now=performance.now()){if(!this.aimDirty||now-(this.lastAimSentAt??-Infinity)<1000/30)return false;this.sendLocal();this.lastAimSentAt=now;return true;}
 suspendControls({unlock=true}={}){if(unlock)this.unlockCursor();this.controlLockTap=false;this.mouseShotActive=false;this.localInput.keys={};this.localInput.shootHeld=false;this.localInput.ultraShot=false;const p=this.localPlayer();if(p){p.charging=false;p.chargingUltra=false;p.charge=0;p.maxHold=0;}this.sendLocal({cancelShot:true});}
 startShot(){if(this.state.phase!=='play'||this.localInput.shootHeld)return false;this.localInput.ultraShot=false;this.localInput.shootHeld=true;this.sendLocal();return true;}
 ultraReady(p=this.localPlayer()){return (p?.ultraCharge||0)>=3;}
 startUltrashot(){const p=this.localPlayer();if(this.state.phase!=='play'||this.localInput.shootHeld)return false;if(!this.ultraReady(p)){this.notify('Force three saves or score three on-target shots to charge Ultrashot.');return false;}if(!this.hasBall(p)){this.notify('Get possession to use Ultrashot.');return false;}this.localInput.ultraShot=true;this.localInput.shootHeld=true;this.sendLocal();return true;}
 releaseShot(){if(!this.localInput.shootHeld)return false;this.mouseShotActive=false;this.localInput.shootHeld=false;this.sendLocal({shootRelease:true});this.localInput.ultraShot=false;return true;}
 releaseUltrashot(){return this.localInput.ultraShot?this.releaseShot():false;}
 useSkill(slot){return this.command('skill',slot);}
 useAction(){return this.command('action');}
 usePass(){return this.command('pass');}
 useAwakening(){return this.command('awaken');}
 useFlow(){return this.command('flow');}
 canSkipReplay(playerId=this.localPlayerId){if(this.options.mode==='guest'&&playerId!==this.localPlayerId)return false;const p=this.state.players.find(p=>p.id===playerId);return ['celebrate','replay'].includes(this.state.phase)&&!!p&&!p.isBot;}
 skipReplay(playerId=this.localPlayerId,record=true){
  const s=this.state;if(!this.canSkipReplay(playerId))return false;if(record)recordInput(this,playerId,{skipReplay:true});
  if(this.options.mode==='guest'){this.sendLocal({skipReplay:true});return true;}
  s.replayVotes||=[];if(!s.replayVotes.includes(playerId))s.replayVotes.push(playerId);
  const humans=s.players.filter(p=>!p.isBot);
  if(!humans.every(p=>s.replayVotes.includes(p.id))){this.notify(`Skip replay: ${s.replayVotes.length}/${humans.length} players`);return true;}
  if(s.overtime||s.scoreLimit&&s.score.some(score=>score>=s.scoreLimit))this.endMatch();else this.resetKickoff(s.conceded);
  this.options.onEvent?.({type:'replay-skipped',playerId});return true;
 }

 command(type,value){const s=this.state,p=this.localPlayer();if(type==='skill'){if(this.privateStyle(p)?.choiceOpen(this)){if(!Number.isInteger(value)||value<1||value>3)return false;this.sendLocal({skill:value});return true;}const skills=this.skillsFor(p);if(!skills.length){this.notify('Characterless has no character abilities. Spin and equip a character in Characters.');return false;}if(!Number.isInteger(value)||!skills[value-1]){this.notify('That move is not available. Check your character’s ability bar.');return false;}}if(s.phase!=='play'){this.notify('Abilities resume when the ball is back in play.');return false;}if(s.kickoff&&s.kickoff.team!==p.team){this.notify('Opponent kickoff protection — wait for possession or the countdown.');return false;}if(p.stun>0||p.practiceDown>0||p.recovery>0&&!(type==='skill'&&value===2&&p.ability?.dlLefty>0)){this.notify(p.stun>0?'You are stunned. Try again when you recover.':'Finish the current move, then use your next ability.');return false;}this.sendLocal(type==='skill'?{skill:value}:{[type]:true});return true;}
 isCursorLocked(){return !!this.canvas&&this.canvas.ownerDocument?.pointerLockElement===this.canvas;}
 requestCursorLock(){
  if(this.isCursorLocked())return true;
  if(this.state.phase==='ended'||!this.canvas?.requestPointerLock){this.notify('Cursor lock is unavailable here. Normal mouse aiming still works.');return false;}
  if(this.cursorLockPending)return true;
  const doc=this.canvas.ownerDocument;this.cursorLockWanted=true;this.cursorLockPending=true;
  const cleanup=()=>{doc?.removeEventListener('pointerlockchange',finish);doc?.removeEventListener('pointerlockerror',fail);};
  const finish=()=>{cleanup();this.cursorLockPending=false;if(this.isCursorLocked()&&!this.cursorLockWanted)this.unlockCursor();};
  const fail=()=>{const report=this.cursorLockWanted;finish();this.cursorLockWanted=false;if(report)this.notify('Cursor lock was blocked. Try the Lock cursor button, or keep normal mouse aiming.');this.options.onCursorLockChange?.(false);};
  doc?.addEventListener('pointerlockchange',finish,{once:true});doc?.addEventListener('pointerlockerror',fail,{once:true});
  try{const result=this.canvas.requestPointerLock();result?.then?.(finish,fail);return true;}catch{fail();return false;}
 }
 unlockCursor(){this.cursorLockWanted=false;if(!this.isCursorLocked())return false;try{this.canvas.ownerDocument.exitPointerLock?.();return true;}catch{this.notify('Press Escape to release the cursor.');return false;}}
 toggleCursorLock(){return this.isCursorLocked()?this.unlockCursor():this.requestCursorLock();}

 bind(){if(typeof window==='undefined'||!this.canvas)return;const listen=(el,key,fn)=>{el.addEventListener(key,fn);this.handlers.push([el,key,fn]);};
  const editable=e=>/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName)||e.target?.isContentEditable;
  const keyOf=e=>({KeyW:'w',KeyA:'a',KeyS:'s',KeyD:'d',KeyF:'f',KeyC:'c',KeyE:'e',KeyQ:'q',KeyR:'r',KeyX:'x',Digit1:'1',Digit2:'2',Digit3:'3',Digit4:'4',Digit5:'5',Digit6:'6',Numpad6:'6',Numpad1:'1',Numpad2:'2',Numpad3:'3',Numpad4:'4',Numpad5:'5',ArrowUp:'w',ArrowLeft:'a',ArrowDown:'s',ArrowRight:'d'}[e.code]||({arrowup:'w',arrowleft:'a',arrowdown:'s',arrowright:'d'}[(e.key||'').toLowerCase()])||e.key||'').toLowerCase();
  listen(window,'keydown',e=>{if(editable(e))return;if((e.code==='ControlLeft'||e.code==='ControlRight'||e.key==='Control')&&!e.metaKey&&!e.altKey){if(!e.repeat)this.controlLockTap=true;return;}this.controlLockTap=false;if(e.metaKey||e.ctrlKey||e.altKey)return;const key=keyOf(e),letter=(e.key||'').toLowerCase();if((this.state.phase==='duel'||this.localPlayer().ability?.dlGinga?.key)&&/^[a-z]$/.test(letter)){e.preventDefault();this.sendLocal({qte:letter});return;}if(['w','a','s','d','f','c','e','q','r','x','1','2','3','4','5','6',' '].includes(key))e.preventDefault();if('wasd'.includes(key)&&key.length===1){this.localInput.keys[key]=true;this.sendLocal();}if(e.repeat)return;if((key==='r'||key===' ')&&['celebrate','replay'].includes(this.state.phase)){this.skipReplay();return;}if(key==='f')this.startUltrashot();if(key==='c')this.useAction();if(key==='e')this.useAwakening();if(key==='x')this.useFlow();if(key==='q')this.usePass();if(/^[1-6]$/.test(key))this.useSkill(+key);});
  listen(window,'keyup',e=>{if(e.code==='ControlLeft'||e.code==='ControlRight'||e.key==='Control'){const toggle=this.controlLockTap;this.controlLockTap=false;if(toggle&&!editable(e)&&!e.metaKey&&!e.altKey){e.preventDefault();this.toggleCursorLock();}return;}const key=keyOf(e);if('wasd'.includes(key)&&key.length===1&&this.localInput.keys[key]){this.localInput.keys[key]=false;this.sendLocal();}if(key==='f')this.releaseUltrashot();});
  listen(window,'blur',()=>this.suspendControls());
  const doc=this.canvas.ownerDocument;
  if(doc){
   listen(doc,'pointerlockchange',()=>{const locked=this.isCursorLocked();this.cursorLockPending=false;if(!locked)this.cursorLockWanted=false;this.suspendControls({unlock:false});this.options.onCursorLockChange?.(locked);});
   listen(doc,'mousemove',e=>{if(!this.isCursorLocked())return;const r=this.canvasMetrics(),scale=fitViewport(r.width,r.height).scale;if(!scale)return;const dx=Number.isFinite(e.movementX)?e.movementX:0,dy=Number.isFinite(e.movementY)?e.movementY:0;this.queueAim({x:clamp(this.localInput.aim.x+dx/scale,0,WORLD.width),y:clamp(this.localInput.aim.y+dy/scale,0,WORLD.height)});});
  }
  const aim=(event,refresh=false)=>{if(!this.isCursorLocked()&&Number.isFinite(event.clientX)&&Number.isFinite(event.clientY))this.queueAim(this.pointerToPitch(event.clientX,event.clientY,refresh));};
  listen(this.canvas,'pointermove',e=>aim(e));
  listen(window,'pointermove',e=>{if(e.pointerType==='mouse'||!e.pointerType)aim(e);});
  listen(this.canvas,'pointerdown',e=>{if(e.pointerType==='mouse'&&e.button===0){aim(e,true);this.mouseShotActive=this.startShot();}});
  listen(window,'pointerup',e=>{if(this.mouseShotActive&&this.localInput.shootHeld&&!this.localInput.ultraShot&&e.pointerType==='mouse'){aim(e,true);this.releaseShot();}});
  listen(window,'pointercancel',()=>{if(this.mouseShotActive)this.suspendControls();});
 }
 pointerToPitch(clientX,clientY,refresh=false){const r=this.canvasMetrics(refresh),view=fitViewport(r.width,r.height);if(!view.scale)return {...this.localInput.aim};const raw={x:(clientX-r.left-view.x)/view.scale,y:(clientY-r.top-view.y)/view.scale},p=this.localPlayer();if(raw.x>=FIELD.left&&raw.x<=FIELD.right&&raw.y>=FIELD.top&&raw.y<=FIELD.bottom)return raw;const dx=raw.x-p.x,dy=raw.y-p.y,t=Math.min(dx>0?(FIELD.right-p.x)/dx:dx<0?(FIELD.left-p.x)/dx:Infinity,dy>0?(FIELD.bottom-p.y)/dy:dy<0?(FIELD.top-p.y)/dy:Infinity,1);return {x:clamp(p.x+dx*t,FIELD.left,FIELD.right),y:clamp(p.y+dy*t,FIELD.top,FIELD.bottom)};}
 motionSeconds(seconds){return seconds*MOTION_PACE;}
 motionDuration(seconds){return seconds/MOTION_PACE;}
 mobileInput(input){Object.assign(this.localInput,input);this.sendLocal?.(input);}
 localPlayer(){return this.state.players.find(p=>p.id===this.localPlayerId)||this.state.players[0];}
 hasBall(p){return !!p&&this.state.ball.owner===p.id;}
 shotReady(p){return this.actionClock+1e-9>=(p.shotReadyAt||0);}
 deferShot(p,fire){
  if(this.pendingShots.has(p.id))return false;
  const wait=Math.max(.001,(p.shotReadyAt||0)-this.actionClock);if(p.shotWindup?.duration>=.75)p.shotWindup.left=Math.max(p.shotWindup.left,wait);const pending={version:p.possessionVersion,fire};this.pendingShots.set(p.id,pending);
  this.schedule(wait,()=>{if(this.pendingShots.get(p.id)!==pending)return;this.pendingShots.delete(p.id);if(this.hasBall(p)&&p.possessionVersion===pending.version&&p.stun<=0)fire();});return true;
 }
 autoDribbling(p){return this.hasBall(p)&&p.shotWindup?.duration>=.75&&p.shotWindup.left>1e-9&&p.shotWindup.autoDribble!==false&&!(Number.isFinite(p.shotWindup.protectedAbove)&&p.shotWindup.left<=p.shotWindup.protectedAbove);}
 creditOnTarget(defendingTeam,goal=false){
  const b=this.state.ball,finish=b.finish,p=this.state.players.find(player=>player.id===finish?.shooterId);
  if(!p||p.team===defendingTeam||b.cannotScore||finish.creditAwarded||finish.ultraShot||finish.exemptCredit||b.scriptedGoal||b.scriptedReturn||finish.source==='reflection')return false;
  const direction=defendingTeam?1:-1,speed=b.vx*direction;
  if(!goal){const curved=b.gyro?curveCrossing(b.gyro,defendingTeam?FIELD.right:FIELD.left):null,flight=b.gyro?(curved?.remaining??-1)/MOTION_PACE:((defendingTeam?FIELD.right:FIELD.left)-b.x)/(b.vx||1),y=curved?.y??b.y+b.vy*flight,z=curved?.z??b.z+b.vz*flight-220*flight*flight;if(speed<300||flight<0||flight>1.2||y<FIELD.goalTop||y>FIELD.goalBottom||z>=100)return false;}
  finish.creditAwarded=true;p.shotsOnTarget=(p.shotsOnTarget||0)+1;p.ultraCharge=Math.min(3,(p.ultraCharge||0)+1);this.options.onEvent?.({type:'shot-on-target',playerId:p.id,ultraCharge:p.ultraCharge});return true;
 }
 opponent(p){const rivals=this.state.players.filter(q=>q.team!==p.team);return rivals.find(q=>q.id===this.state.ball.owner)||rivals.sort((a,b)=>this.distance(p,a)-this.distance(p,b))[0];}
 teammate(p=this.localPlayer()){return this.state.players.filter(q=>q.id!==p.id&&q.team===p.team).sort((a,b)=>this.distance(p.aim||p,a)-this.distance(p.aim||p,b))[0]||null;}
 powerBonus(p){const a=p.ability||{},emperor=p.character==='emperor'?(p.team===0?p.x<MID.x:p.x>MID.x)?35:20:0;return duoPower(p)+(flowModifiers(this,p).power||0)+(p.shotPowerBonus||0)+(p.receiptPowerBonus||0)+(p.character==='butterflydancer'&&a.ankleBoostLeft>0?10:0)+emperor+(p.character==='emperor'&&a.emperorChemistry?5:0);}
 pass(p,target=this.teammate(p),opts={}){const mods=flowModifiers(this,p);if(!this.hasBall(p)&&mods.commandPass){const mate=this.state.players.find(q=>q.team===p.team&&this.hasBall(q));return mate?this.pass(mate,p):false;}if(mods.autoPass||p.character==='prodigy')target=this.state.players.filter(q=>q.team===p.team&&q.id!==p.id).sort((a,b)=>this.distance(a,p.aim)-this.distance(b,p.aim))[0];if(!target||!this.hasBall(p)||target.id===p.id)return false;const b=this.state.ball,dx=target.x-p.x,dy=target.y-p.y;if(!this.kick(p,opts.power??15,{...opts,pass:true,angle:Math.atan2(dy,dx),air:!!opts.air,accuracy:1}))return false;b.finish=null;b.cannotScore=true;b.passTarget=target.id;b.pass={fromId:p.id,targetId:target.id,team:p.team};b.pickupDelay=.12;if(opts.air){const remainingX=target.x-b.x,remainingY=target.y-b.y,distance=Math.hypot(remainingX,remainingY),flight=clamp(distance/700,.6,1.3);b.z=12;b.vz=220*flight-b.z/flight;b.vx=remainingX/flight;b.vy=remainingY/flight;b.curve=0;b.noFrictionFor=Math.max(b.noFrictionFor||0,flight+.15);}if(p.character==='playmaker'&&(p.dlsi?.awakening||p.dlsi?.moves?.some(Boolean))){b.passProtectedUntil=this.state.elapsed+(p.ability?.dlVision>0?1:.5);b.color='#5eabff';}this.applyFlowPass(p,target);p.stats.passes=(p.stats.passes||0)+1;this.options.onEvent?.({type:'pass',playerId:p.id,targetId:target.id,team:p.team});return true;}
 distance(a,b){return Math.hypot(a.x-b.x,a.y-b.y);}
 notify(text){this.state.message=text;this.noticeTime=3;this.options.onEvent?.({type:'message',text});}
 effect(type,x,y,color='#ffd166',duration=.7){const previous=this.effects.at(-1);if(previous&&previous.type===type&&previous.color===color&&(type==='air'||type==='bounce')&&previous.left>previous.total-1/30&&Math.hypot(previous.x-x,previous.y-y)<100){previous.x=x;previous.y=y;return;}if(this.effects.length>=MAX_EFFECTS)this.effects.shift();this.effects.push({type,x,y,color,left:duration,total:duration});}
 applyFlowPass(p,target,{alreadyPaced=false}={}){const m={...flowModifiers(this,p)};if(p.character==='prodigy'||m.prodigyAwake){m.curvedPass=true;m.passColor='#ff579c';if(p.awakened||m.prodigyAwake)m.absoluteProtected=true;}const b=this.state.ball;if(!target)return;if(p.character==='prodigy'||m.prodigyAwake){b.binary=true;if(m.absoluteProtected)b.duoAbsoluteTarget=target.id;}if(!alreadyPaced){if(b.perfectPass){b.perfectPass.duration/=m.passSpeed;b.perfectPass.left/=m.passSpeed;}else{b.vx*=m.passSpeed;b.vy*=m.passSpeed;b.vz*=m.passSpeed;}}if(m.passColor){b.color=m.passColor;if(b.perfectPass)b.perfectPass.color=m.passColor;}b.flowPass={targetId:target.id,curved:!!m.curvedPass,contactProtected:!!m.contactProtected,absoluteProtected:!!m.absoluteProtected};if(b.perfectPass){if(m.absoluteProtected)b.perfectPass.interceptable=false;else if(m.contactProtected)b.perfectPass.interceptable=true;}}
 schedule(delay,callback){this.tasks.push({left:delay,callback});}
 cutscene(duration,lines,color,callback,choreography=null){const rawPresentation=choreography?.presentation||this.activeAwakeningScene,presentation=rawPresentation?{...rawPresentation,actorId:choreography?.actorId??rawPresentation.actorId}:null;const spec=choreography||presentation?{kind:'awakening-pose',actorId:presentation?.actorId,...choreography,...(presentation?{presentation}:{})}:null;const origins=spec?this.captureFrame():null;this.state.phase='cutscene';this.state.phaseTime=duration;this.state.cutscene={lines:Array.isArray(lines)?lines:[lines],color,duration,choreography:spec?{...spec,origins}:null};this.cutsceneCallback=callback;this.options.onEvent?.({type:'cutscene',lines,color});}
 dash(p,dx,dy,distance,duration,opts={}){const n=Math.hypot(dx,dy)||1,travelDuration=this.motionDuration(duration);p.motion={dx:dx/n,dy:dy/n,speed:distance/Math.max(duration,.01)*(p.isBot?.98:1),left:duration,duration,...opts};p.angle=Math.atan2(dy,dx);if(opts.invincible)p.invincible=Math.max(p.invincible||0,travelDuration);if(opts.dribble)p.dribble=Math.max(p.dribble||0,travelDuration);if(opts.color)p.aura=opts.color;this.effect('dash',p.x,p.y,opts.color||COLORS[p.team],.35);}
 setOwner(p,{clearance=false}={}){if(this.state.ball.duoAbsolute||this.state.ball.duoAbsoluteTarget!=null&&this.state.ball.duoAbsoluteTarget!==p.id)return false;if(this.state.ball.flowPass?.absoluteProtected&&this.state.ball.flowPass.targetId!==p.id)return false;const carrier=this.state.players.find(q=>q.id===this.state.ball.owner);if(carrier&&carrier.team!==p.team){
  if(this.practiceKit?.blockTake(this,p,carrier))return false;
  if(this.autoDribbling(carrier)&&!(clearance&&this.privateStyle(p)))return false;
 }if(this.state.ball.passProtectedUntil>this.state.elapsed&&this.state.ball.lastKickTeam!==p.team)return false;const b=this.state.ball;if(b.magnusFlight||b.scriptedGoal||b.perfectPass&&b.perfectPass.targetId!==p.id&&!(b.perfectPass.interceptable&&(p.leap>0||p.flowMods?.trap||p.motion?.steal||p.ability?.dlMark||p.ability?.trapLeft>0)))return false;if(carrier&&carrier.team!==p.team&&(this.state.duoTimeStop?.owner===carrier.id||counterTryMe(this,carrier)||this.practiceKit?.counterTake(this,p,carrier)))return false;this.inputs[p.id]||={keys:{},aim:p.aim,shootHeld:false};this.pending[p.id]||=[];this.botShot=null;this.shotReplay=[];this.shotLeadIn=null;this.shotStartedAt=null;if(p.motion?.steal)p.motion=null;const changed=b.owner!==p.id;if(changed){if(carrier?.ability?.duoTry)carrier.ability.duoTry=null;if(carrier&&carrier.team!==p.team){dlsiAction(carrier,'stolen');p.stats.steals=(p.stats.steals||0)+1;addFlow(p,5);addFlow(carrier,-20);this.options.onEvent?.({type:'steal',playerId:p.id});}else if(b.owner===null&&b.lastKickTeam!=null&&b.lastKickTeam!==p.team&&b.finish?.source!=='distribution'){p.stats.interceptions=(p.stats.interceptions||0)+1;}p.lastReceivedFromId=b.pass?.fromId??b.lastTouch;if(p.character==='emperor'){const source=this.state.players.find(q=>q.id===p.lastReceivedFromId);p.ability||={};p.ability.emperorChemistry=source?.team===p.team&&source.character==='magician';}}b.owner=p.id;b.duoAbsoluteTarget=null;b.duoAbsolute=false;b.duoScreamer=null;if(changed){p.possessionVersion=(p.possessionVersion||0)+1;p.shotReadyAt=this.actionClock+(p.isBot?BOT_POSSESSION_SHOT_DELAY:POSSESSION_SHOT_DELAY);this.pendingShots.delete(p.id);p.receivedAt=p.possessionStartedAt=this.state.elapsed;p.possessionAge=0;p.receiptPowerBonus=(p.character==='trapper'?(p.awakened?40:20):0)+5*this.state.players.filter(q=>q.id!==p.id&&q.team===p.team&&q.character==='magician').length;}b.flowPass=null;b.skillUnsaveable=null;b.gyro=null;b.passProtectedUntil=0;b.perfectPass=null;b.pass=null;b.passTarget=null;b.unstoppableAir=false;b.noFrictionFor=0;b.topspin=false;b.cannotScore=false;b.scriptedGoal=null;b.scriptedReturn=false;b.vx=b.vy=b.vz=b.z=0;b.finish=null;b.shotType='normal';b.curve=0;b.color=null;b.knuckle=false;p.charge=0;p.charging=false;p.chargingUltra=false;p.maxHold=0;p.shotPowerLeft=0;p.shotWindup=null;b.lastTouch=p.id;if(this.state.kickoff?.team===p.team){this.state.kickoff=null;this.notify(`${p.name} takes possession`);}this.effect('touch',p.x,p.y,COLORS[p.team],.35);return true;}
 steal(p,enemy,stun=1){if(!enemy||!this.hasBall(enemy)||this.state.ball.duoAbsolute)return false;if(this.practiceKit?.blockTake(this,p,enemy))return false;if(enemy.counter>0){dlsiAction(p,'ankle-broken');enemy.stats.ankleBreaks=(enemy.stats.ankleBreaks||0)+1;addFlow(enemy,10);addFlow(p,-10);if(activeFlow(enemy)==='weavethrough')enemy.flowAnkleBoost=5;this.options.onEvent?.({type:'ankle-break',playerId:enemy.id});p.stun=Math.max(p.stun,2*(p.flowMods?.ankle??1));p.motion=null;const cb=enemy.onCounter;enemy.onCounter=null;cb?.(p);return false;}if(enemy.dribble>0||this.autoDribbling(enemy)){enemy.stats.ankleBreaks=(enemy.stats.ankleBreaks||0)+1;addFlow(enemy,10);addFlow(p,-10);if(activeFlow(enemy)==='weavethrough')enemy.flowAnkleBoost=5;enemy.lastAnkleBreakAt=this.state.elapsed;this.options.onEvent?.({type:'ankle-break',playerId:enemy.id});if(enemy.character==='butterflydancer'){enemy.ability||={};enemy.ability.ankleBoostLeft=5;}if(dlsiCounter(this,p,enemy))return false;dlsiAction(p,'ankle-broken');p.stun=Math.max(p.stun,stun*(p.flowMods?.ankle??1));p.motion=null;this.effect('counter',enemy.x,enemy.y,enemy.aura||COLORS[enemy.team],.8);return false;}if(enemy.invincible>0){p.motion=null;return false;}if(p.team!==enemy.team&&(this.state.duoTimeStop?.owner===enemy.id||counterTryMe(this,enemy)||this.practiceKit?.counterTake(this,p,enemy)))return false;if(!(enemy.ragdollImmune>0))enemy.stun=Math.max(enemy.stun,stun/(enemy.ragdollRecovery||1));enemy.motion=null;enemy.charging=false;enemy.charge=0;enemy.shotWindup=null;return this.setOwner(p);}
 prepareShot(p,power,{origin=p,source='ability',shotType='normal',finishBoost=0}={}){const b=this.state.ball;
  b.shotType=shotType;b.finish={source,team:p.team,origin:{x:origin.x,y:origin.y},roll:this.random(),chances:[0,1].map(team=>finishingChance({distance:Math.hypot((team?FIELD.right:FIELD.left)-origin.x,MID.y-origin.y),power,ownGoal:team===p.team,shotType,finishBoost}))};return b.finish;
 }
 startShotReplay(){this.shotStartedAt=this.replayClock;this.shotLeadIn=this.history.filter(frame=>frame.at<this.shotStartedAt);this.shotReplay=[this.captureFrame()];}
 recordDeflection(p){const b=this.state.ball;b.savePower=b.power;b.pickupDelay=.2;this.prepareShot(p,b.power,{origin:b,source:'reflection'});p.shotPower=b.power;p.shotPowerLeft=.7;p.shotType='normal';this.startShotReplay();}
 recordKickCharge(p,{ultraShot=false}={}){p.shotsTaken=(p.shotsTaken||0)+1;if(ultraShot)p.ultraCharge=0;}
 kick(p,power,opts={}){if(p.ability?.duoTry)return false;if(!this.hasBall(p)||opts.manual&&(p.shotWindup||p.ability?.dlStreetRoute))return false;if(!opts.pass&&!this.shotReady(p))return this.deferShot(p,()=>this.kick(p,power,opts));const kit=this.privateStyle(p);
  if(kit){
   const replacement=kit.shotPower(p,power,opts);
   if(replacement===null)return false;
   if(replacement!==power||p.privatePractice?.route?.kind==='velocity')opts={...opts,exactPower:true};
   power=replacement;
  }
  const b=this.state.ball;let angle=opts.angle??Math.atan2(p.aim.y-p.y,p.aim.x-p.x);
  const ultra=opts.ultraShot===true;if(ultra&&!this.ultraReady(p))return false;const shotType=ultra?(this.random()<.5?'curve':'quick'):'normal';this.recordKickCharge(p,{ultraShot:ultra});kit?.afterKick(p);
  const penalty=this.state.penalty;
  if(penalty?.phase==='ready'&&penalty.shooterId===p.id&&!opts.pass){
   penalty.phase='shot';penalty.shotAge=0;penalty.pendingPower=null;penalty.botAim=null;
  }
  power=clamp(power+(kit&&opts.exactPower?0:this.powerBonus(p)),5,100);const speedBoost=shotType==='quick'?1.45:shotType==='curve'?1.12:1,speed=(540+power*15.3)*speedBoost;let curve=opts.curve||0;
  const finish=this.prepareShot(p,power,{source:ultra?'ultra':opts.fromF||opts.manual?'f':'ability',shotType,finishBoost:opts.finishBoost||0}),goalX=Math.cos(angle)>=0?FIELD.right:FIELD.left,distance=Math.hypot(goalX-p.x,MID.y-p.y);
  finish.shooterId=p.id;finish.ultraShot=ultra;finish.exemptCredit=!!opts.instantGoal;finish.placement=opts.accuracy===1||opts.angle!==undefined?{distance,spread:0,error:0}:shotDispersion(distance,finish.roll,shotType,opts.accuracy);angle+=finish.placement.error;
  if(shotType==='curve'){curve=(p.aim.y>=p.y?1:-1)*.30;angle-=curve*Math.min(1.5,Math.hypot(p.aim.x-p.x,p.aim.y-p.y)/speed)*.5;}
  b.flowPass=null;b.skillUnsaveable=null;b.gyro=null;b.passProtectedUntil=0;b.perfectPass=null;b.cannotScore=false;b.scriptedGoal=null;b.scriptedReturn=false;b.owner=null;b.x=clamp(p.x+Math.cos(angle)*25,FIELD.left+.01,FIELD.right-.01);b.y=p.y+Math.sin(angle)*25;b.vx=Math.cos(angle)*speed;b.vy=Math.sin(angle)*speed;b.power=power;b.savePower=opts.savePower||power;b.z=opts.air?8:0;b.vz=opts.air?(160+power*.8)*speedBoost:0;b.hadAirtime=!!opts.air;b.curve=curve;b.color=shotType==='curve'?'#c59cff':shotType==='quick'?'#ffe07d':opts.color||null;b.lastTouch=p.id;b.lastKickTeam=p.team;b.lastKickAgo=0;b.distribution=null;b.pickupDelay=.25;b.pass=null;b.passTarget=null;b.unstoppableAir=!!opts.unstoppableAir;b.noFrictionFor=Number.isFinite(opts.noFrictionFor)?opts.noFrictionFor:opts.noFrictionFor===Infinity||opts.noFriction?3600:0;b.knuckle=!!opts.knuckle;b.topspin=!!opts.topspin;if(opts.topspin){b.z=12;b.vz=360;b.flightAge=0;b.flightGoalX=p.team?FIELD.left:FIELD.right;b.finish.chances[1-p.team]=.985;}if(opts.rose)this.effect('rose',b.x,b.y,'#62a8ff',1.2);
  if(p.character==='emperor'&&p.ability){p.ability.emperorChemistry=false;p.ability.emperorHadPossession=false;}p.charging=false;p.chargingUltra=false;p.charge=0;p.maxHold=0;p.shotPower=power;p.shotPowerLeft=.7;p.shotType=shotType;p.shotWindup=null;this.inputs[p.id].shootHeld=false;if(p.character==='streetdribbler'&&p.dlsi&&(p.ability?.dlPlan>0)&&!opts.instantGoal){const target={...p.aim},duration=clamp(Math.hypot(target.x-b.x,target.y-b.y)/1400,.25,1.2);b.gyro={origin:{x:b.x,y:b.y},target,left:duration,duration,bend:WORLD.width*.12};b.color='#c17aff';}if(!opts.pass&&flowModifiers(this,p).gyroShot){const target={...p.aim},duration=clamp(Math.hypot(target.x-b.x,target.y-b.y)/1400,.25,1.2);b.gyro={origin:{x:b.x,y:b.y},target,duration,left:duration,bend:WORLD.width*.12};if(b.finish)b.finish.chances=b.finish.chances.map(n=>Math.min(.98,n*1.3));}afterDuoKick(this,p,opts);if(!opts.pass)this.startShotReplay();this.effect('kick',b.x,b.y,b.color||'#ffffff',.6);if(shotType!=='normal')this.notify(`${p.name} · ULTRA ${shotType.toUpperCase()} SHOT`);this.options.onEvent?.({type:'kick',power,shotType,fromF:ultra,playerId:p.id,ultraCharge:p.ultraCharge});return true;
 }

 guaranteedGoal(p,opts={}){if(!this.hasBall(p))return false;if(!this.shotReady(p))return this.deferShot(p,()=>this.guaranteedGoal(p,opts));const goalX=p.team?FIELD.left-2:FIELD.right+2,goalY=MID.y;if(!this.kick(p,opts.power||100,{...opts,instantGoal:true,angle:Math.atan2(goalY-p.y,goalX-p.x)}))return false;const duration=clamp(opts.duration||.55,.3,3);this.state.ball.scriptedGoal={team:p.team,left:duration,duration,curve:opts.curve||0,from:{x:this.state.ball.x,y:this.state.ball.y},to:{x:goalX,y:goalY}};p.invincible=Math.max(p.invincible||0,.55);return true;}
 clearBall(p,power){this.setOwner(p);return this.kick(p,power,{color:p.aura});}
 action(p){if(this.hasBall(p)&&flowModifiers(this,p).noDribble){this.notify('Prayer to Sky prevents dribbling.');return false;}if(p.stun>0||p.practiceDown>0||p.recovery>0||p.motion)return;if(this.hasBall(p)){if(p.dribbleCd>0)return;const a=p.ability||{};p.duoExtraRemaining??=duoExtra(p);const duoDribble=p.duoExtraRemaining>0?(p.duoExtraRemaining--,true):false;const extraDribble=duoDribble||dlsiAction(p,'dribble')||((p.flowDribbles||0)>0&&!(p.character==='streetdribbler'&&(p.dlsi?.awakening||p.dlsi?.moves?.some(Boolean)))?(p.flowDribbles--,true):false),duration=.5+(p.flowMods?.dribbleTime||0)+(p.character==='butterflydancer'?.5:0)+(p.dribbleDurationBonus||0)+(p.character==='emperor'&&a.emperorChemistry?.35:0);p.stats.dribbles=(p.stats.dribbles||0)+1;p.dribble=duration;p.dribbleCd=extraDribble||a.infiniteDribble>0?0:Math.max(.2,ACTION_COOLDOWNS.dribble-(p.character==='butterflydancer'?.5:0)-(p.flowMods?.dribbleCooldownBonus||0));if(p.dribbleCd>0){p.flowComboCooling=true;p.duoExtraCooling=true;}p.afterDribble=true;this.dash(p,Math.cos(p.angle),Math.sin(p.angle),78,duration,{dribble:true,feint:true,duration,sway:0,color:COLORS[p.team]});this.effect('dribble',p.x,p.y,COLORS[p.team],duration);}else{if(p.slideCd>0)return;dlsiAction(p,'slide');p.slideCd=ACTION_COOLDOWNS.tackle*(p.character==='chameleon'&&p.ability?.duoDefensive?.65:1)*(p.character==='raven'?.8:1)*(p.flowMods?.tackle||1);this.dash(p,Math.cos(p.angle),Math.sin(p.angle),105,.28,{steal:true,stun:1,color:COLORS[p.team]});}}
 resetKickoff(team,initial=false){this.pendingShots.clear();this.botShot=null;this.botBrains={};const s=this.state;s.duoTimeStop=null;s.phase='play';s.phaseTime=0;s.cutscene=null;s.kickoff={team,left:5};for(const p of s.players){if(p.isBot){this.inputs[p.id].shootHeld=false;this.pending[p.id]=[];}const allies=s.players.filter(q=>q.team===p.team),lane=allies.findIndex(q=>q.id===p.id);p.x=p.team===0?(team===0?550:435):(team===1?650:765);p.y=lane===0?MID.y:MID.y+(lane===1?-135:135);p.possessionAge=0;p.receivedAt=p.possessionStartedAt=null;p.angle=p.team?Math.PI:0;p.stun=p.recovery=p.dribble=0;p.afterDribble=false;p.motion=null;p.charging=false;p.chargingUltra=false;p.charge=0;p.shotPowerLeft=0;p.shotWindup=null;if(this.practiceKit){p.practiceDown=p.practiceBlind=0;this.privateStyle(p)?.reset(p);}if(p.ability){p.ability.duoRoute=null;p.ability.duoRouteVersion=(p.ability.duoRouteVersion||0)+1;p.ability.duoGravity=p.ability.duoSwipe=p.ability.duoPower=0;p.ability.duoTry=null;}}Object.assign(s.ball,{x:MID.x,y:MID.y,vx:0,vy:0,vz:0,z:0,owner:null,skillUnsaveable:null,gyro:null,passProtectedUntil:0,perfectPass:null,pass:null,passTarget:null,reaction:null,magnusFlight:false,distribution:null,unstoppableAir:false,noFrictionFor:0,topspin:false,cannotScore:false,scriptedGoal:null,scriptedReturn:false,flowPass:null,power:0,curve:0,knuckle:false,finish:null,shotType:'normal',pickupDelay:0,duoAbsolute:false,duoAbsoluteTarget:null,duoScreamer:null,duoEmpower:null});for(const k of s.keepers){k.x=k.team?1102:98;k.y=MID.y;k.holding=0;k.dive=0;k.diveCd=0;k.saveStreak=0;}this.history=[this.captureFrame()];this.sample=0;this.shotReplay=[];this.shotLeadIn=null;this.shotStartedAt=null;this.tasks=[];this.notify(`${team===this.localTeam?'Your':'Rival'} kickoff · five-second protection`);if(!initial)this.options.onEvent?.({type:'kickoff',team});}
 goal(team){
  const s=this.state;
  if(team!==0&&team!==1)return;
  if(s.penalty)return resolvePenalty(this,team===s.penalty.turnTeam);
  if(s.phase!=='play')return;
  this.creditOnTarget(1-team,true);
  s.score[team]++;
  const lastTouch=s.players.find(player=>player.id===s.ball.lastTouch);
  const scorer=lastTouch?.team===team?lastTouch:null;
  s.ownGoal=!!lastTouch&&!scorer;
  if(scorer){
   scorer.stats.goals++;
   addExperience(scorer,MATCH_XP.goal);
   addFlow(scorer,45);
   if(s.ball.finish?.source==='ability')scorer.stats.skillGoals=(scorer.stats.skillGoals||0)+1;
   if(s.elapsed-(scorer.lastAnkleBreakAt??-999)<10)scorer.stats.dribbleGoals=(scorer.stats.dribbleGoals||0)+1;
   const assister=s.players.find(player=>player.id===scorer.lastReceivedFromId&&player.team===team&&player.id!==scorer.id);
   if(assister){
    assister.stats.assists++;
    addExperience(assister,MATCH_XP.assist);
    addFlow(assister,25);
   }
  }
  s.goalCelebration=scorer?.goalCelebration||null;
  if(lastTouch)lastTouch.goalCelebration=null;
  s.scorer=scorer?.id??null;
  s.scorerTeam=team;
  s.replayVotes=[];
  s.phase='celebrate';
  s.phaseTime=7.5;
  s.conceded=1-team;
  s.keepers[1-team].saveStreak=0;
  s.kickoff=null;
  const final=this.captureFrame(), shotAt=this.shotStartedAt??final.at;
  const frames=this.shotStartedAt===null?this.history:[...(this.shotLeadIn||[]),...this.shotReplay];
  const leadAt=shotAt-REPLAY_LEAD_IN;
  const firstAfterStart=frames.findIndex(frame=>frame.at>=leadAt);
  this.goalReplay=frames.slice(firstAfterStart<0?Math.max(0,frames.length-1):Math.max(0,firstAfterStart-1)).filter(frame=>frame.at<final.at);
  this.goalReplay.push(final);
  s.replayStart=Math.max(leadAt,this.goalReplay[0].at);
  s.replayDuration=Math.max(1/60,(final.at-s.replayStart)/REPLAY_SPEED);this.replayExported=false;this.tasks=[];this.effect('goal',s.ball.x,s.ball.y,COLORS[team],3);this.options.onEvent?.({type:'goal',team,playerId:scorer?.id,scorer:scorer?.name,ownGoal:s.ownGoal});
 }

 beginOvertime(){
  const s=this.state;if(s.overtime)return;s.overtime=true;if(startDuoDuel(this))return;s.overtimeOwners=[];s.overtimeQueue=[];
  for(const p of s.players){p.awakened=false;p.awakeningLeft=0;p.awakeningCharge=0;p.aura=null;if(p.ability)p.ability.awakeningActive=false;}
  if(this.rules.variant!=='raw')for(const team of [0,1]){const eligible=s.players.filter(p=>p.team===team&&this.characterDefinition(p)?.awakening);if(eligible.length){const chosen=eligible[Math.floor((this.options.botRandom||Math.random)()*eligible.length)];chosen.awakeningCharge=100;s.overtimeOwners.push(chosen.id);s.overtimeQueue.push(chosen.id);}}
  this.notify('OVERTIME · next goal wins');this.options.onEvent?.({type:'overtime',players:s.overtimeOwners});
 }
 endMatch(){if(this.state.phase==='ended')return;if(!this.state.mvpPlayed){this.state.mvpPlayed=true;const mvp=prepareMvp(this.state);if(mvp){this.state.mvp=mvp;this.state.phase='mvp';return;}}this.state.phase='ended';this.options.onEnd?.({score:this.state.score,players:this.state.players,winnerTeam:this.state.winnerTeam,practice:this.state.practiceResult,format:this.state.gameFormat});this.options.onEvent?.({type:'end'});}
 update(dt){recordStep(this,dt);this.actionClock+=dt;const s=this.state;if(s.phase==='mvp'){s.mvp.left-=dt;if(s.mvp.left<=0)this.endMatch();return;}if(tickDuoDuel(this,dt)||tickDuoStop(this,dt))return;if(s.phase==='play'||s.phase==='cutscene'){this.replayClock+=dt;this.sample+=dt;}for(const p of s.players){this.inputs[p.id]||={keys:{},aim:p.aim||{x:p.team?FIELD.left:FIELD.right,y:MID.y},shootHeld:false};this.pending[p.id]||=[];}if(s.awakeningNotice){s.awakeningNotice.left=Math.max(0,s.awakeningNotice.left-dt);if(s.awakeningNotice.left===0)s.awakeningNotice=null;}this.noticeTime-=dt;if(this.noticeTime<=0)s.message='';for(const f of this.effects)f.left-=dt;this.effects=this.effects.filter(f=>f.left>0);
  for(const p of s.players){if(p.awakeningFx){p.awakeningFx.left=Math.max(0,p.awakeningFx.left-dt);if(!p.awakeningFx.left)p.awakeningFx=null;}p.shotPowerLeft=Math.max(0,(p.shotPowerLeft||0)-dt);if(p.shotWindup){if(!this.hasBall(p)&&!p.shotWindup.allowOffBall||p.stun>0)p.shotWindup=null;else if(s.phase==='play'||s.phase==='cutscene'&&p.shotWindup.cinematic)p.shotWindup.left=Math.max(0,p.shotWindup.left-dt);}}
  if(s.phase==='ended')return;if(s.phase==='play')tickExperience(this,dt);if(updatePenalties(this,dt))return;
  if(s.phase==='celebrate'||s.phase==='replay'){for(const p of s.players)tickDlsi(this,p,dt,true);s.phaseTime-=dt;if(s.phaseTime<=0){if(s.phase==='celebrate'){s.phase='replay';s.phaseTime=s.replayDuration||1;}else if(s.overtime||s.scoreLimit&&s.score.some(score=>score>=s.scoreLimit))this.endMatch();else this.resetKickoff(s.conceded);}return;}
  if(s.phase==='cutscene'){for(const p of s.players)tickDlsi(this,p,dt,true);s.phaseTime-=dt;this.recordHistory();if(s.phaseTime<=0){const finalView=s.cutscene?.choreography?this.cutsceneView(1):null;s.phase='play';s.cutscene=null;const cb=this.cutsceneCallback;this.cutsceneCallback=null;cb?.(finalView);}return;}
  const tasks=this.tasks;this.tasks=[];for(const task of tasks){task.left-=dt;if(task.left<=0)task.callback();else this.tasks.push(task);}
  s.time=Math.max(0,s.time-dt);s.elapsed+=dt;s.ball.lastKickAgo+=dt;if(s.ball.distribution){s.ball.distribution.age+=dt;if(s.ball.distribution.landedAge!==null)s.ball.distribution.landedAge+=dt;}if(s.ball.noFrictionFor>0)s.ball.noFrictionFor=Math.max(0,s.ball.noFrictionFor-this.motionSeconds(dt));if(s.time<=0&&!s.overtime){if(s.score[0]===s.score[1])this.beginOvertime();else{this.endMatch();return;}}
  if(s.kickoff){s.kickoff.left-=dt;if(s.kickoff.left<=0)s.kickoff=null;}
  if(s.players.some(p=>p.isBot))this.updateBot(dt);
  if(s.overtimeQueue?.length&&s.phase==='play'){const next=s.players.find(p=>p.id===s.overtimeQueue[0]);if(!next)s.overtimeQueue.shift();else{next.overtimeAwakening=true;if(this.awakenPlayer(next))s.overtimeQueue.shift();if(s.phase==='cutscene')return;}}
  const newlyReady=[];for(const p of s.players){if(!s.overtime&&p.id!==s.lastAwakeningRecipient&&this.characterDefinition(p)?.awakening&&p.awakeningCharge<100){p.awakeningCharge=Math.min(100,p.awakeningCharge+dt);if(p.awakeningCharge>=100)newlyReady.push(p);}}
  if(newlyReady.length){let winner;if(s.players.length===2){if(this.awakeningTurn===undefined)this.awakeningTurn=this.random()<.5?0:1;winner=newlyReady.find(p=>p.team===this.awakeningTurn)||newlyReady[0];this.awakeningTurn=1-winner.team;}else winner=newlyReady[Math.floor(this.random()*newlyReady.length)];for(const other of s.players)if(other!==winner){other.awakened=false;other.awakeningLeft=0;other.awakeningCharge=0;other.aura=null;other.worldRecordSpeed=false;}s.awakeningOwner=winner.id;s.lastAwakeningRecipient=winner.id;s.awakeningNotice={playerId:winner.id,name:winner.name,team:winner.team,left:4};this.notify(`${winner.name} · awakening ready`);this.options.onEvent?.({type:'awakening-ready',playerId:winner.id,name:winner.name,team:winner.team});}
  for(const p of s.players){const previousX=p.x,previousY=p.y;tickFlow(this,p,dt);p.possessionAge=this.hasBall(p)&&Number.isFinite(p.possessionStartedAt)?Math.max(0,s.elapsed-p.possessionStartedAt):0;const input=this.inputs[p.id]||{keys:{},aim:p.aim};p.aim=input.aim||p.aim;p.duoInputX=(input.keys?.d?1:0)-(input.keys?.a?1:0);p.duoInputY=(input.keys?.s?1:0)-(input.keys?.w?1:0);if(p.duoExtraCooling&&p.dribbleCd<=0&&!p.motion){p.duoExtraRemaining=duoExtra(p);p.duoExtraCooling=false;}for(const field of timed)p[field]=Math.max(0,(p[field]||0)-dt);p.cooldowns=p.cooldowns.map(c=>Math.max(0,c-dt/(p.flowMods?.moveCooldown||1)));
   if(p.afterDribble&&p.dribble===0){p.recovery=.2;p.afterDribble=false;if(p.motion?.feint){const m=p.motion,left=Math.max(0,m.left);p.x=clamp(p.x+m.dx*m.speed*left+m.dy*(m.sway||0),FIELD.left+14,FIELD.right-14);p.y=clamp(p.y+m.dy*m.speed*left-m.dx*(m.sway||0),FIELD.top+14,FIELD.bottom-14);p.motion=null;}}
   if(p.awakened){p.awakeningLeft-=dt;if(p.awakeningLeft<=0){p.awakened=false;p.awakeningLeft=0;p.aura=null;p.worldRecordSpeed=false;if(s.awakeningOwner===p.id)s.awakeningOwner=null;}}
   const locked=s.kickoff&&s.kickoff.team!==p.team;
   const kit=this.privateStyle(p);
   if(this.practiceKit){p.practiceDown=Math.max(0,(p.practiceDown||0)-dt);p.practiceBlind=Math.max(0,(p.practiceBlind||0)-dt);}
   if(kit)kit.tick(this,p,dt);
   else if(!locked)tickAbilities(this,p,dt);
   if(s.duoTimeStop||s.phase!=='play')return;
   if(p.stun>0||p.practiceDown>0||p.recovery>0&&!(p.ability?.dlLefty>0&&this.pending[p.id].some(([a,k])=>a==='skill'&&k===2))||locked){if(!locked)p.stats.continuousMovement=false;if(this.pending[p.id].some(([kind])=>kind==='skill'||kind==='awaken'))this.notify(locked?'Opponent kickoff protection — wait for possession or the countdown.':p.stun>0?'You are stunned. Try again when you recover.':'Finish the current move, then use your next ability.');p.charging=false;p.charge=0;this.pending[p.id]=[];continue;}
   for(const [action,slot] of this.pending[p.id]){if(s.phase!=='play'||s.duoTimeStop)break;if(action==='action')this.action(p);if(action==='pass')this.pass(p);if(action==='skill'){if(this.skillsFor(p).length)this.activateMeteredSkill(p,slot-1);else this.notify('Characterless has no character abilities. Spin and equip a character in Characters.');}if(action==='awaken')this.awakenPlayer(p);if(action==='flow')activateFlow(this,p);if(action==='shoot'&&p.ability?.duoSelecting){selectDuoCopy(this,p);continue;}if(action==='shoot'&&this.hasBall(p))this.kick(p,Math.max(5,p.charge),{air:p.charge>=100,manual:true,ultraShot:slot===true});}this.pending[p.id]=[];
   if(s.phase!=='play'||s.duoTimeStop)return;
   if(input.shootHeld&&this.hasBall(p)&&!p.shotWindup&&!p.ability?.dlStreetRoute&&(!input.ultraShot||this.ultraReady(p))){if(!p.charging){p.charging=true;p.chargingUltra=!!input.ultraShot;p.charge=5;p.maxHold=0;}p.charge=Math.min(100,p.charge+dt*this.shotChargePerSecond);if(p.charge>=100){p.maxHold+=dt;if(p.maxHold>=SHOT_CHARGE.maxHold)this.kick(p,100,{air:true,manual:true,ultraShot:!!input.ultraShot});}}else if(!this.hasBall(p)||input.ultraShot&&!this.ultraReady(p)){p.charging=false;p.chargingUltra=false;p.charge=0;}
   let dx=(input.keys?.d?1:0)-(input.keys?.a?1:0),dy=(input.keys?.s?1:0)-(input.keys?.w?1:0),distance=0;
   if(p.motion){const m=p.motion,motionDt=Math.min(this.motionSeconds(dt),Math.max(0,m.left));m.left-=motionDt;distance=m.speed*motionDt;dx=m.dx;dy=m.dy;p.x+=dx*distance;p.y+=dy*distance;if(m.feint){const progress=clamp(1-m.left/m.duration,0,1),sway=Math.sin(progress*TAU)*26,shift=sway-(m.sway||0);p.x-=m.dy*shift;p.y+=m.dx*shift;m.sway=sway;}if(m.steal){const enemy=this.opponent(p);if(this.hasBall(enemy)&&this.distance(p,enemy)<42){const ok=this.steal(p,enemy,m.stun||1);if(s.duoTimeStop||s.phase!=='play')return;if(m.knockback){const target=ok?enemy:p;target.x+=dx*125;target.y+=dy*125;}}if(!(s.ball.passProtectedUntil>s.elapsed&&s.ball.lastKickTeam!==p.team)&&s.ball.owner===null&&!s.ball.magnusFlight&&!s.ball.perfectPass&&!s.ball.scriptedGoal&&s.ball.z===0&&this.distance(p,s.ball)<40)this.setOwner(p);}if(m.left<=0)p.motion=null;
   }else if((dx||dy)&&!p.privatePractice?.route){const n=Math.hypot(dx,dy);dx/=n;dy/=n;let speed=194*(p.isBot?.98:1)*((p.dlsiSpeed??1)*(1+(p.ability?.crowTheft>0?1:0)+(p.character==='supersonic'&&!p.dlsiSpeed?.5:0)+(p.abilitySpeedBoost||0)+(p.speedBoost||0)+(p.character==='butterflydancer'&&p.ability?.ankleBoostLeft>0?.2:0))+(p.flowMods?.speed||1)-1)*(this.hasBall(p)?.8:1);distance=speed*this.motionSeconds(dt)*(p.privatePractice?.speed>0?2:1);p.x+=dx*distance;p.y+=dy*distance;p.angle=Math.atan2(dy,dx);}
   p.x=clamp(p.x,FIELD.left+14,FIELD.right-14);p.y=clamp(p.y,FIELD.top+14,FIELD.bottom-14);distance=Math.hypot(p.x-previousX,p.y-previousY);p.lastTravelDistance=distance;if(distance>.01)p.stats.movementSeconds=(p.stats.movementSeconds||0)+dt;else if(s.phase==='play'&&!s.kickoff&&p.stun<=0&&p.recovery<=0)p.stats.continuousMovement=false;p.step+=distance*.06;p.x=clamp(p.x,FIELD.left+14,FIELD.right-14);p.y=clamp(p.y,FIELD.top+14,FIELD.bottom-14);
   if(kit?.onGoalLine(p))p.x=p.team===0?FIELD.right:FIELD.left;
   // Hidden Ninja contact also steals, with a dribble counter.
   if(p.stealth>0&&this.hasBall(this.opponent(p))&&this.distance(p,this.opponent(p))<28){p.stealth=0;this.steal(p,this.opponent(p),2);}
   if(s.duoTimeStop||s.phase!=='play')return;
  }
  this.collectLooseBall();this.updateKeepers(dt);if(s.duoTimeStop||s.phase!=='play')return;this.updateBall(dt);s.charge=this.localPlayer().charge;
  this.recordHistory();
 }
 recordHistory(){
  if(this.sample<.1)return;
  this.sample%=.1;
  const frame=this.captureFrame();
  this.history.push(frame);
  if(this.history.length>REPLAY_HISTORY_SAMPLES)this.history.shift();
  if(this.shotStartedAt!==null&&frame.at>this.shotReplay.at(-1)?.at){
   // Keep the release even if a long rebound runs past the usual buffer.
   if(this.shotReplay.length>=252)this.shotReplay=this.shotReplay.filter((_,index)=>index%2===0);
   this.shotReplay.push(frame);
  }
 }
 collectLooseBall(){
  const s=this.state,b=s.ball;
  if(b.owner!==null||b.magnusFlight||b.perfectPass||b.scriptedGoal||b.scriptedReturn||b.gyro||b.unstoppableAir||b.duoAbsolute)return false;
  const speed=Math.hypot(b.vx,b.vy);
  const players=s.players.filter(p=>!p.hidden&&p.stun<=0&&!(p.practiceDown>0)&&p.recovery<=0&&p.privatePractice?.route?.kind!=='claim'&&
   (!s.kickoff||s.kickoff.team===p.team)&&!(b.passProtectedUntil>s.elapsed&&b.lastKickTeam!==p.team)&&
   (!b.flowPass?.contactProtected||b.flowPass.targetId===p.id)&&
   (b.z===0||b.pass&&(b.z<24||p.leap>0&&b.z<90)));
  players.sort((a,q)=>this.distance(a,b)-this.distance(q,b)||a.id-q.id);
  for(const p of players){
   const d=this.distance(p,b);
   const settled=(b.pickupDelay||0)<=0;
   const atFeet=d<=19&&b.z<=10&&speed<=450&&p.id!==b.lastTouch;
   if((settled&&d<27||atFeet)&&this.setOwner(p))return true;
  }
  return false;
 }
 activateMeteredSkill(p,slot){
  const kit=this.privateStyle(p);
  if(kit){
   if(!Number.isInteger(slot)||slot<0||slot>2||!kit.activate(this,p,slot))return false;
   p.stats.moves++;
   this.options.onEvent?.({type:'skill',playerId:p.id,slot});
   return true;
  }
  let windup=null;
  if(p.character==='powershooter'&&slot===0&&!p.awakened)windup={power:45,duration:1};
  if(p.character==='powershooter'&&slot===2&&p.awakened)windup={power:80,duration:3};
  if(p.character==='streetdribbler'&&slot===1&&p.ability?.rouletteFollowup>0)windup={power:75,duration:1};
  if(p.character==='streetdribbler'&&slot===2&&p.awakened)windup={power:90,duration:2};
  if(p.awakened){if(p.character==='ninja'&&slot===2)windup={power:65,duration:1.6};if(p.character==='falcon'&&slot===0)windup={power:80,duration:2.4};if(p.character==='magician'&&slot===2)windup={power:90,duration:3.5};if(p.character==='trapper'){if(slot===0)windup={power:this.hasBall(p)?80:75,duration:this.hasBall(p)?3:2.5,allowOffBall:!this.hasBall(p)};if(slot===1&&this.hasBall(p))windup={power:75,duration:2.2};if(slot===2)windup={power:100,duration:6,allowOffBall:true};}}
  if(p.character==='emperor'){if(!p.awakened&&slot===0)windup={power:80,duration:.5};if(!p.awakened&&slot===1&&p.ability?.emperorFollowup>0&&this.hasBall(p))windup={power:70,duration:.5};if(p.awakened){if(slot===0)windup={power:95,duration:3.2};if(slot===1)windup={power:85,duration:2,allowOffBall:true};if(slot===3)windup={power:100,duration:5};}}
  if(p.character==='butterflydancer'&&slot===2&&!p.awakened)windup={power:10,duration:1.5};if(p.character==='butterflydancer'&&slot===1&&p.awakened)windup={power:10,duration:1.8};
  if(p.character==='serpent'&&p.awakened){if(slot===0)windup={power:65,duration:2.2,allowOffBall:true};if(slot===1)windup={power:70,duration:2.6,allowOffBall:true};}
  if(this.hasBall(p)&&!this.shotReady(p))return false;const activated=activateSkill(this,p,slot);if(activated){p.stats.moves=(p.stats.moves||0)+1;if(p.awakened&&slot===3)p.stats.fourthAwakeningUses=(p.stats.fourthAwakeningUses||0)+1;this.options.onEvent?.({type:'skill',playerId:p.id,slot});}if(activated&&windup&&!p.dlsi?.awakening&&!p.dlsi?.moves?.[slot])p.shotWindup={...windup,left:windup.duration,cinematic:this.state.phase==='cutscene'};return activated;
 }
 shotMeter(p){if(p.shotWindup)return {power:clamp(p.shotWindup.power+this.powerBonus(p),5,100),fill:clamp(1-p.shotWindup.left/p.shotWindup.duration,0,1),label:'WINDUP'};if(p.charging)return {power:clamp(p.charge+this.powerBonus(p),5,100),fill:clamp((p.charge+this.powerBonus(p))/100,0,1),label:p.chargingUltra?'ULTRA POWER':'POWER'};if(p.shotPowerLeft>0)return {power:p.shotPower,fill:clamp(p.shotPower/100,0,1),label:p.shotType==='curve'?'ULTRA CURVE':p.shotType==='quick'?'ULTRA QUICK':'SHOT'};return null;}
 drawShotPower(c,p){const meter=this.shotMeter(p);if(!meter||p.keeper||p.stealth>0&&p.id!==this.localPlayerId)return;
  const rect=this.canvasMetrics?.()||this.canvas?.getBoundingClientRect?.()||{width:WORLD.width,height:WORLD.height},displayScale=fitViewport(rect.width,rect.height).scale,uiScale=clamp(1/(displayScale||1),.125,8);
  const width=124*uiScale,height=32*uiScale,pad=8*uiScale,gap=22+10*uiScale,right=p.x+gap,x=clamp(right+width<=WORLD.width-pad?right:p.x-gap-width,pad,WORLD.width-width-pad),y=clamp(p.y-height/2,pad,WORLD.height-height-pad),color=COLORS[p.team];
  c.save();c.fillStyle='#0c1828ed';c.beginPath();c.roundRect(x,y,width,height,6*uiScale);c.fill();c.strokeStyle=color;c.lineWidth=1.5*uiScale;c.stroke();c.textAlign='left';c.font=`700 ${10*uiScale}px Arial`;c.fillStyle='#ffffff';c.fillText(`${meter.label} ${Math.round(meter.power)}`,x+pad,y+12*uiScale);c.fillStyle='#f4f6e12b';c.fillRect(x+pad,y+19*uiScale,width-2*pad,6*uiScale);c.fillStyle=color;c.fillRect(x+pad,y+19*uiScale,(width-2*pad)*meter.fill,6*uiScale);c.restore();}

 updateBot(dt){for(const p of this.state.players.filter(p=>p.isBot))this.updateBotPlayer(p,dt);}
 updateBotPlayer(p,dt){
  if(p.practiceDown>0||p.practiceBlind>0){
   const keys={};
   if(p.practiceBlind>0&&p.practiceDown<=0){
    const dx=Math.cos(p.angle),dy=Math.sin(p.angle);
    if(Math.abs(dx)>.4)keys[dx>0?'d':'a']=true;
    if(Math.abs(dy)>.4)keys[dy>0?'s':'w']=true;
   }
   this.setInput(p.id,{keys,cancelShot:true});
   this.pending[p.id]=[];
   return;
  }
  return updateBotBrain(this,p,dt);
 }
 distributeKeeper(k){
  const teammates=this.state.players.filter(p=>p.team===k.team),humans=teammates.filter(p=>!p.isBot),pool=humans.length?humans:teammates;
  const mate=pool.slice().sort((a,b)=>(this.distance(k,a)+(a.id===k.lastReceiverId?WORLD.width*2:0))-(this.distance(k,b)+(b.id===k.lastReceiverId?WORLD.width*2:0)))[0];
  if(!mate)return false;
  const keys=this.inputs[mate.id]?.keys||{},dx=(keys.d?1:0)-(keys.a?1:0),dy=(keys.s?1:0)-(keys.w?1:0),n=Math.hypot(dx,dy)||1;
  const speed=194*(1+(mate.character==='supersonic'?.5:0)+(mate.abilitySpeedBoost||0)+(mate.speedBoost||0)),mobile=mate.stun<=0&&mate.recovery<=0,m=mate.motion,velocity=!mobile?{x:0,y:0}:m?{x:m.dx*m.speed,y:m.dy*m.speed}:{x:dx/n*speed,y:dy/n*speed};
  let flight=clamp(this.distance(k,mate)/720,.4,1.5),target;
  for(let i=0;i<3;i++){target={x:clamp(mate.x+velocity.x*flight*1.08,FIELD.left+25,FIELD.right-25),y:clamp(mate.y+velocity.y*flight*1.08,FIELD.top+25,FIELD.bottom-25)};flight=clamp(this.distance(k,target)/720,.4,1.5);}
  // Short throws and a stationary receiver are easier. Placement is fixed at
  // release, so moving after the throw still requires meeting the physical ball.
  const range=clamp((this.distance(k,mate)-80)/850,0,1),spread=(5+range*20)*(Math.hypot(velocity.x,velocity.y)>1?1.4:.55);
  const random=this.options.keeperRandom||Math.random,angle=random()*TAU,radius=spread*(.6+random()*.4);
  target={x:clamp(target.x+Math.cos(angle)*radius,FIELD.left+30,FIELD.right-30),y:clamp(target.y+Math.sin(angle)*radius,FIELD.top+30,FIELD.bottom-30)};
  flight=clamp(this.distance(k,target)/720,.4,1.5);
  const power=clamp(this.distance(k,target)/10,15,65),b=this.state.ball;
  Object.assign(b,{owner:null,x:k.x,y:k.y,vx:(target.x-k.x)/flight,vy:(target.y-k.y)/flight,z:12,vz:220*flight-12/flight,power,savePower:power,curve:0,knuckle:false,lastTouch:k.id,lastKickTeam:k.team,lastKickAgo:0,pickupDelay:.12,shotType:'normal',finish:null,color:COLORS[k.team],distribution:{team:k.team,keeperId:k.id,targetId:mate.id,target,flight,age:0,landedAge:null},pass:{fromId:k.id,targetId:mate.id,team:k.team},passTarget:mate.id,unstoppableAir:false,noFrictionFor:flight+.08,topspin:false,hadAirtime:true,cannotScore:true});
  k.lastReceiverId=mate.id;this.prepareShot(mate,power,{origin:k,source:'distribution'});this.notify(`${k.team===0?'Blue':'Red'} keeper → ${mate.name}`);this.options.onEvent?.({type:'keeper-distribution',team:k.team,targetId:mate.id});return true;
 }

 clearKeeper(k){
  const b=this.state.ball,random=this.options.keeperRandom||Math.random,dir=k.team?-1:1;
  const angle=(k.team?Math.PI:0)+(random()-.5)*.85,speed=1050;
  Object.assign(b,{owner:null,x:k.x+dir*24,y:k.y,z:8,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,vz:170,power:45,savePower:45,lastTouch:k.id,lastKickTeam:k.team,lastKickAgo:0,finish:null,distribution:null,pass:null,passTarget:null,pickupDelay:.2,curve:0,knuckle:false,cannotScore:true,noFrictionFor:.4,hadAirtime:true});
  k.backpass=false;k.holding=0;k.clearLeft=.3;this.effect('kick',b.x,b.y,COLORS[k.team],.5);this.notify('Keeper clears upfield');this.options.onEvent?.({type:'keeper-clearance',team:k.team});return true;
 }

 updateKeepers(dt){const s=this.state,b=s.ball;
  for(const k of s.keepers){
   k.clearLeft=Math.max(0,(k.clearLeft||0)-dt);k.dive=Math.max(0,k.dive-dt);k.diveCd=Math.max(0,(k.diveCd||0)-dt);
   if(b.perfectPass||b.scriptedGoal||b.scriptedReturn)continue;
   if(b.owner===k.id){k.holding-=dt;if(k.holding<=0){if(k.backpass)this.clearKeeper(k);else this.distributeKeeper(k);}continue;}
   const home=k.team?1102:98,enemy=s.players.find(p=>p.team!==k.team&&this.hasBall(p));
   const close=enemy&&(k.team===0?enemy.x<210:enemy.x>990)&&Math.abs(enemy.y-MID.y)<130;
   let tx=home,ty=clamp(b.y,280,420);
   // Hold an angle rather than shadowing a striker all the way to a point-blank release.
   if(close&&!this.autoDribbling(enemy)){tx=clamp(enemy.x+(k.team?18:-18),home-55,home+55);ty=MID.y+(enemy.y-MID.y)*.55;}
   const incoming=b.owner===null&&(k.team===0?b.vx<0:b.vx>0);
   if(incoming){
    const curved=b.gyro?curveCrossing(b.gyro,home):null,flight=b.gyro?(curved?.remaining??-1)/MOTION_PACE:(home-b.x)/(b.vx||1),target=curved?.y??b.y+b.vy*flight+.5*b.vx*(b.curve||0)*flight*flight;
    if(b.lastKickTeam!==k.team&&b.lastKickAgo<keeperReactionDelay(b)){ty=k.y;tx=home;}
    else if(flight>0&&flight<3){
     ty=clamp(target,FIELD.goalTop+8,FIELD.goalBottom-8);tx=home;
     if(flight<.45&&k.diveCd===0&&(Math.abs(ty-k.y)>22||b.z>30)){k.dive=.4;k.diveCd=.8;this.effect('dive',k.x,k.y,COLORS[k.team],.4);}
    }
   }
   const speed=incoming&&b.lastKickTeam===k.team?850:k.dive>0?380:240,n=Math.hypot(tx-k.x,ty-k.y);
   if(n>1){k.x+=(tx-k.x)/n*Math.min(speed*this.motionSeconds(dt),n);k.y+=(ty-k.y)/n*Math.min(speed*this.motionSeconds(dt),n);}
   k.x=clamp(k.x,k.team?990:78,k.team?1122:210);k.y=clamp(k.y,230,470);
   if(close&&this.distance(k,enemy)<26&&!(enemy.invincible>0)&&!(enemy.dribble>0)&&!this.autoDribbling(enemy)&&!enemy.motion){if(this.practiceKit?.blockTake(this,k,enemy))continue;if(counterTryMe(this,enemy))return;this.keeperCatch(k,false);enemy.stun=.35;enemy.motion=null;}
  }
 }
 tryKeeperSave(k){const b=this.state.ball;
  if(b.skillUnsaveable?.shooterId===b.lastTouch&&b.lastKickTeam!==k.team||b.scriptedGoal||b.scriptedReturn||b.lastKickTeam===k.team&&(k.team?b.vx<=0:b.vx>=0))return false;
  if(b.gyro&&b.finish?.chances[k.team]>=.98&&b.finish.roll<b.finish.chances[k.team])return false;
  const power=b.savePower||b.power,delay=keeperReactionDelay(b),reacted=b.lastKickTeam===k.team||!b.finish||b.finish.source==='distribution'||b.lastKickAgo>=delay;
  const settled=clamp((b.lastKickAgo-delay)/.25,0,1),reach=reacted?(k.dive>0?32+8*settled:22+6*settled)-power*.035:10;
  if(!(reacted||Math.hypot(b.vx,b.vy)<300)||this.distance(k,b)>=reach||b.z>=(b.topspin?105:k.dive>0?95:38)||k.holding>0)return false;
  const finish=b.finish,realShot=finish?.origin&&b.lastKickTeam!==k.team&&!b.cannotScore&&finish.source!=='distribution';
  if(realShot&&k.controlledBy==null){
   const decisions=finish.keeperDecisions??=[];
   decisions[k.team]??=(this.options.keeperRandom||this.options.random||Math.random)()<keeperSaveChance(finish.origin,k.team,power);
   if(!decisions[k.team])return false;
  }
  this.keeperCatch(k);return true;
 }
 keeperCatch(k,shot=true){const backpass=this.state.ball.lastKickTeam===k.team&&this.state.ball.owner===null;if(shot&&!backpass)this.creditOnTarget(k.team);this.botShot=null;this.shotReplay=[];this.shotLeadIn=null;this.shotStartedAt=null;const b=this.state.ball;b.gyro=null;b.duoScreamer=null;b.duoAbsolute=false;b.duoAbsoluteTarget=null;b.owner=k.id;b.z=b.vx=b.vy=b.vz=0;b.finish=null;b.shotType='normal';k.backpass=backpass;k.holding=backpass?.18:2;if(shot&&!backpass)k.saveStreak++;this.effect('save',k.x,k.y,COLORS[k.team],.8);this.options.onEvent?.({type:backpass?'keeper-receive':'save',team:k.team});this.notify(backpass?'Keeper preparing a clearance':`${k.team===this.localTeam?'Your':'Rival'} keeper · saved`);}
 updateBall(dt){const s=this.state,b=s.ball;if(b.duoScreamer&&b.gyro){const r=b.gyro,sc=b.duoScreamer;if(1-r.left/r.duration>=sc.at&&sc.left>0){sc.left-=dt;if(sc.left<=0){r.origin={x:b.x,y:b.y};r.target={x:b.lastKickTeam?68:1132,y:clamp(350-(b.y-350)*.5,275,425)};r.duration=r.left=.22;r.bend=0;sc.at=Infinity;}return;}}if(b.flowPass?.curved&&b.owner==null&&!b.perfectPass){const target=s.players.find(p=>p.id===b.flowPass.targetId);if(target){const speed=Math.hypot(b.vx,b.vy),angle=Math.atan2(target.y-b.y,target.x-b.x),t=1-Math.exp(-3*dt);b.vx+=(Math.cos(angle)*speed-b.vx)*t;b.vy+=(Math.sin(angle)*speed-b.vy)*t;}}if(b.perfectPass)return;if(b.gyro){const r=b.gyro,start=curveProgress(r),end=Math.min(1,start+this.motionSeconds(dt)/r.duration),distance=Math.hypot(r.target.x-r.origin.x,r.target.y-r.origin.y),steps=Math.max(1,Math.min(256,Math.ceil((distance+Math.PI*Math.abs(r.bend))*(end-start)/10)));
   for(let i=1;i<=steps;i++){const fromX=b.x,fromY=b.y,fromZ=b.z,t=start+(end-start)*i/steps;r.left=Math.max(0,r.duration*(1-t));Object.assign(b,curvePoint(r,t),curveVelocity(r,t));
    for(const k of s.keepers)if(this.tryKeeperSave(k))return;
    const team=crossedGoalLine(fromX,fromY,fromZ,b);
    if(team!==null){b.gyro=null;this.goal(team);return;}
    if(b.x<FIELD.left||b.x>FIELD.right){
     b.gyro=null;
     b.vx=(b.x<FIELD.left?1:-1)*Math.abs(b.vx)*.84;
     b.x=clamp(b.x,FIELD.left+7,FIELD.right-7);
     return;
    }
   }
   if(r.left<=1e-9){b.gyro=null;if(r.continueFlight){b.z=b.vz=0;}else b.vx=b.vy=b.vz=b.z=0;}return;}
  if(b.scriptedGoal){const shot=b.scriptedGoal;shot.left=Math.max(0,shot.left-this.motionSeconds(dt));const t=1-shot.left/shot.duration;b.x=shot.from.x+(shot.to.x-shot.from.x)*t;b.y=shot.from.y+(shot.to.y-shot.from.y)*t+Math.sin(Math.PI*t)*(shot.curve||0)*100;b.z=Math.sin(Math.PI*t)*70;if(shot.left===0){b.scriptedGoal=null;this.goal(shot.team);}return;}b.pickupDelay=Math.max(0,(b.pickupDelay||0)-dt);if(b.owner!==null){const p=s.players.find(p=>p.id===b.owner)||s.keepers.find(k=>k.id===b.owner);if(p){b.x=p.x+Math.cos(typeof p.id==='string'?p.angle||0:Math.atan2(p.aim.y-p.y,p.aim.x-p.x))*23;b.y=p.y+Math.sin(typeof p.id==='string'?p.angle||0:Math.atan2(p.aim.y-p.y,p.aim.x-p.x))*23;if(p.motion?.feint){const sway=Math.sin(clamp(1-p.motion.left/p.motion.duration,0,1)*TAU)*10;b.x-=Math.sin(p.angle)*sway;b.y+=Math.cos(p.angle)*sway;}b.z=p.ability?.dlStreetRoute?.stage==='flick'?Math.sin(clamp(1-p.ability.dlStreetRoute.left/.55,0,1)*Math.PI)*65:p.practiceBallLift|| (this.autoDribbling(p)?7+Math.sin(s.elapsed*20)*5:0);}return;}
  if(b.topspin&&Math.abs((b.flightGoalX??(b.vx>0?FIELD.right:FIELD.left))-b.x)<100&&b.z>70){b.z=70;b.vz=-180;}const motionDt=this.motionSeconds(dt),speed=Math.hypot(b.vx,b.vy),steps=Math.max(1,Math.ceil(speed*motionDt/12)),step=motionDt/steps;for(let i=0;i<steps;i++){const fromX=b.x,fromY=b.y,fromZ=b.z;if(b.knuckle)b.curve=Math.sin(this.motionSeconds(this.state.elapsed)*13)*1.7;if(b.curve){const a=b.curve*step*(Math.abs(b.curve)>3?.12:1),c=Math.cos(a),si=Math.sin(a),vx=b.vx;b.vx=vx*c-b.vy*si;b.vy=vx*si+b.vy*c;}b.x+=b.vx*step;b.y+=b.vy*step;if(b.z>0||b.vz>0){b.z+=b.vz*step;b.vz-=440*step;if(b.z<=0){b.z=0;b.vz=Math.abs(b.vz)>.65*100?-b.vz*.24:0;if(b.distribution&&b.distribution.landedAge===null)b.distribution.landedAge=0;this.effect('bounce',b.x,b.y,'#e9f3d6',.25);}}
   if(b.y<FIELD.top+8){b.y=FIELD.top+8;b.vy=Math.abs(b.vy)*.85;}if(b.y>FIELD.bottom-8){b.y=FIELD.bottom-8;b.vy=-Math.abs(b.vy)*.85;}
   const team=crossedGoalLine(fromX,fromY,fromZ,b);
   if(team!==null){this.goal(team);return;}
   const openGoal=!b.cannotScore&&b.y>FIELD.goalTop+6&&b.y<FIELD.goalBottom-6&&b.z<100;
   if(b.x<FIELD.left||!openGoal&&b.x<FIELD.left+7){b.x=FIELD.left+7;b.vx=Math.abs(b.vx)*.84;}if(b.x>FIELD.right||!openGoal&&b.x>FIELD.right-7){b.x=FIELD.right-7;b.vx=-Math.abs(b.vx)*.84;}
   for(const k of s.keepers)if(this.tryKeeperSave(k))return;
   if(!s.penalty&&this.collectLooseBall())return;
  }
  const friction=b.noFrictionFor>0?1:Math.exp(-(b.z>0?.08:.42)*motionDt);b.vx*=friction;b.vy*=friction;if(Math.hypot(b.vx,b.vy)<7){b.vx=b.vy=0;}if(b.z>10)this.effect('air',b.x,b.y,b.color||'#f9e8a1',.18);
 }
 cutsceneView(progressOverride,s=this.state){
  const scene=s.cutscene,spec=scene?.choreography;
  if(!spec?.origins)return s;
  const originals=spec.origins,view={...s,players:s.players.map(p=>({...p})),keepers:s.keepers.map(k=>({...k})),ball:{...originals.ball}};
  const actor=view.players.find(p=>p.id===spec.actorId),start=originals.players.find(p=>p.id===spec.actorId);
  if(!actor||!start)return view;
  const t=clamp(progressOverride??1-s.phaseTime/(scene.duration||1),0,1),dir=actor.team===0?1:-1;
  const target=view.players.find(p=>p.id===spec.targetId),targetStart=originals.players.find(p=>p.id===spec.targetId),mate=view.players.find(p=>p.id===spec.mateId);
  const lerp=(a,b,q)=>a+(b-a)*clamp(q,0,1),point=(a,b,q)=>({x:lerp(a.x,b.x,q),y:lerp(a.y,b.y,q)});
  const move=(p,to)=>{p.x=clamp(to.x,FIELD.left+14,FIELD.right-14);p.y=clamp(to.y,FIELD.top+14,FIELD.bottom-14);p.step=(p.step||0)+t*75;};
  const face=p=>{const aim=spec.aim||{x:actor.team?FIELD.left:FIELD.right,y:MID.y};p.angle=Math.atan2(aim.y-p.y,aim.x-p.x);};
  const ball=view.ball;ball.owner=null;
  if(spec.kind==='panther'){const waypoints=[start,{x:start.x+dir*WORLD.width/3,y:start.y},{x:actor.team?650:550,y:180},{x:actor.team?430:770,y:200}],phase=Math.min(2,Math.floor(t*3)),q=t===1?1:t*3-phase;move(actor,point(waypoints[phase],waypoints[phase+1],q));face(actor);ball.x=actor.x+dir*25;ball.y=actor.y;ball.z=Math.sin(q*Math.PI)*30;if(target&&targetStart)move(target,{x:actor.x+dir*35,y:actor.y+30});}else if(spec.kind==='sword'){const goal={x:actor.team?FIELD.left:FIELD.right,y:MID.y},travel=clamp(t/.5,0,1);if(t<.5){ball.x=lerp(start.x,goal.x,travel);ball.y=lerp(start.y,goal.y,travel);ball.z=Math.sin(travel*Math.PI/2)*240;}else{const chase=(t-.5)/.5;move(actor,point(start,{x:goal.x-dir*70,y:goal.y},chase));actor.pose='bicycle';actor.visualLift=Math.sin(chase*Math.PI)*120;actor.poseRotation=Math.sin(chase*Math.PI)*Math.PI;ball.x=goal.x-dir*(20+chase*50);ball.y=goal.y;ball.z=240*(1-chase);}ball.color=scene.color;}else if(spec.kind==='dribble-route'){const to=spec.destination||{x:start.x+dir*WORLD.width*.5,y:start.y};move(actor,{x:lerp(start.x,to.x,t),y:lerp(start.y,to.y,t)+Math.sin(t*TAU*3)*35});face(actor);ball.x=actor.x+dir*25;ball.y=actor.y+Math.sin(t*TAU*4)*8;ball.z=Math.max(0,Math.sin(t*TAU*3))*25;ball.color=scene.color;}else if(spec.kind==='hexchamber'){
   const trap={x:originals.ball.x,y:originals.ball.y};
   if(t<.12){move(actor,point(start,trap,t/.12));actor.angle=Math.atan2(trap.y-actor.y,trap.x-actor.x);actor.pose='block';actor.visualLift=Math.sin(t/.12*Math.PI)*35;ball.z=lerp(originals.ball.z||0,8,t/.12);return view;}
   const progress=(t-.12)/.88,stage=Math.min(4,Math.floor(progress*5)),q=t===1?1:progress*5-stage,room=Math.max(0,actor.team?trap.x-FIELD.left:FIELD.right-trap.x);
   const end={x:trap.x+dir*Math.min(WORLD.width*.30,room*.75),y:clamp(trap.y,FIELD.top+40,FIELD.bottom-40)};
   const a=point(trap,end,stage/5),b=point(trap,end,(stage+1)/5);
   move(actor,point(a,b,q));face(actor);actor.pose='volley';actor.visualLift=stage===4?Math.sin(Math.PI*q)*100:Math.sin(Math.PI*q)*18;
   ball.x=lerp(a.x,b.x,q)+dir*(35+Math.sin(Math.PI*q)*90);ball.y=lerp(a.y,b.y,q)+(stage===4?110:(stage%2?1:-1)*55)*Math.sin(Math.PI*q);ball.z=15+Math.sin(Math.PI*q)*(stage===4?150:105);ball.color=spec.color||'#5eabff';
   if(target&&targetStart){const behind=stage===4?lerp(80,-180,clamp((q-.3)/.5,0,1)):25+Math.cos(q*Math.PI)*75;move(target,{x:actor.x+dir*behind,y:lerp(targetStart.y,actor.y,Math.min(1,progress*4))+Math.sin(Math.PI*q)*25});target.angle=Math.atan2(actor.y-target.y,actor.x-target.x);target.pose='block';}
  }else if(spec.kind==='bicycle'||spec.kind==='scorpion'||spec.kind==='volley'||spec.kind==='header'){
   const q=clamp((t-.15)/.7,0,1),jump=Math.sin(q*Math.PI),flight=clamp((t-.65)/.35,0,1),goal={x:actor.team?FIELD.left:FIELD.right,y:spec.aim?.y??MID.y};
   face(actor);actor.pose=spec.kind;actor.visualLift=jump*(spec.kind==='bicycle'?120:85);actor.poseRotation=spec.kind==='bicycle'?Math.sin(q*Math.PI)*Math.PI:spec.kind==='scorpion'?-Math.sin(q*Math.PI)*Math.PI*.55:0;
   const near={x:start.x+dir*50,y:start.y};const aimed=point(near,goal,flight*.6);
   ball.x=aimed.x;ball.y=aimed.y;ball.z=15+Math.sin(Math.PI*clamp(t/.8,0,1))*150;ball.color=scene.color;if(spec.kind==='volley'&&target&&targetStart){const approach=Math.sin(Math.PI*clamp(t/.7,0,1));move(target,point(targetStart,{x:actor.x+dir*65,y:actor.y},approach));target.angle=Math.atan2(actor.y-target.y,actor.x-target.x);target.pose='block';if(t>.35&&t<.65){ball.z+=70;actor.poseRotation=Math.sin((t-.35)/.3*Math.PI)*.5;}}
  }else if(spec.kind==='give-and-go'&&mate){
   const mateStart=originals.players.find(p=>p.id===mate.id)||mate,box={x:actor.team?WORLD.width*.13:WORLD.width*.87,y:MID.y};
   move(actor,point(start,box,clamp((t-.15)/.5,0,1)));face(actor);mate.angle=Math.atan2(actor.y-mate.y,actor.x-mate.x);
   let pass;if(t<.3)pass=point(start,mateStart,t/.3);else if(t<.65)pass={x:mate.x,y:mate.y};else pass=point(mateStart,box,(t-.65)/.23);
   ball.x=pass.x;ball.y=pass.y;ball.z=10+Math.sin(Math.PI*(t<.3?t/.3:clamp((t-.65)/.23,0,1)))*45;ball.color=scene.color;
   if(t>.88){actor.pose='header';actor.visualLift=Math.sin((t-.88)/.12*Math.PI)*70;ball.z=50;}
  }else if(spec.kind==='butterfly-finish'){
   const box=spec.destination||{x:actor.team?WORLD.width*.18:WORLD.width*.82,y:MID.y},keeper=view.keepers.find(k=>k.id===spec.keeperId)||view.keepers.find(k=>k.team!==actor.team),keeperStart=originals.keepers.find(k=>k.id===keeper?.id);
   const run=clamp(t/.55,0,1);move(actor,{x:lerp(start.x,box.x,run),y:lerp(start.y,box.y,run)+Math.sin(run*TAU*3)*65*(1-run*.5)});face(actor);actor.butterflyWings=true;
   if(keeper&&keeperStart&&t>.5){const up=clamp((t-.5)/.18,0,1);keeper.x=lerp(keeperStart.x,box.x+dir*35,up);keeper.y=lerp(keeperStart.y,box.y,up);keeper.pose='block';}
   ball.x=actor.x+dir*20;ball.y=actor.y;ball.z=0;ball.color=scene.color;
   if(t>.68){const slip=clamp((t-.68)/.14,0,1);ball.x=lerp(box.x+dir*20,box.x+dir*75,slip);ball.y=box.y;move(actor,{x:lerp(box.x,box.x+dir*80,slip),y:box.y+Math.sin(slip*Math.PI)*45});actor.angle=-dir*Math.PI/2;}
   if(t>.82){actor.pose='backheel';actor.angle=actor.team?0:Math.PI;const shot=clamp((t-.82)/.18,0,1);ball.x=lerp(box.x+dir*75,actor.team?FIELD.left:FIELD.right,shot);ball.y=box.y;ball.z=Math.sin(shot*Math.PI)*12;}
   for(const rival of view.players.filter(q=>q.team!==actor.team)){rival.pose='block';rival.stun=2;}
  }else if(spec.kind==='foul-draw'&&target&&targetStart){const drive=clamp(t/.5,0,1),advance=(target.team?-1:1)*120;move(target,{x:targetStart.x+advance*drive,y:targetStart.y});move(actor,{x:target.x-dir*24,y:target.y+35+clamp((t-.45)/.2,0,1)*70});actor.pose=t>.45?'block':null;actor.poseRotation=t>.45?.7:0;ball.x=target.x+(target.team?-1:1)*23;ball.y=target.y;ball.z=0;
  }else if(spec.kind==='magnus-freeze'){
   face(actor);actor.pose='volley';actor.aura=scene.color;ball.x=originals.ball.x;ball.y=originals.ball.y;ball.z=originals.ball.z;
  }else if(spec.kind==='dash'){
   const end=spec.destination||{x:start.x+dir*WORLD.width/3,y:start.y-WORLD.height*.2};move(actor,point(start,end,t));face(actor);ball.x=actor.x+dir*25;ball.y=actor.y;ball.z=0;
  }
  return this.practiceKit?.projectView(view,spec,t,originals)||duoCutsceneView(applyAwakeningView(view,spec,t,originals),spec,t,originals);
 }
 replayView(s=this.state){const frames=this.goalReplay;if(!frames.length)return s;const first=frames[0],last=frames.at(-1),start=s.replayStart??first.at??0,end=last.at??start,time=clamp(start+((s.replayDuration||end-start)-s.phaseTime)*REPLAY_SPEED,start,end);let index=0;while(index<frames.length-2&&(frames[index+1].at??start)<time)index++;const a=frames[index],b=frames[Math.min(index+1,frames.length-1)],span=(b.at??start)-(a.at??start),t=span>0?clamp((time-(a.at??start))/span,0,1):0;const blend=(left,right)=>{const result={...left};for(const key of ['x','y','z','step','poseRotation','visualLift'])if(Number.isFinite(left[key])&&Number.isFinite(right?.[key]))result[key]=left[key]+(right[key]-left[key])*t;return result;};return {...a,players:a.players.map(p=>blend(p,b.players.find(q=>q.id===p.id))),keepers:a.keepers.map(p=>blend(p,b.keepers.find(q=>q.id===p.id))),ball:blend(a.ball,b.ball)};}
 render(){const c=this.ctx;if(!c)return;const canvas=this.canvas,r=this.canvasMetrics();if(!r.width||!r.height)return;const resolution=canvasResolution(r.width,r.height,globalThis.devicePixelRatio||1,this.renderQuality||1);if(canvas.width!==resolution.width||canvas.height!==resolution.height){canvas.width=resolution.width;canvas.height=resolution.height;}const viewport=fitViewport(canvas.width,canvas.height);this.displayScale=fitViewport(r.width,r.height).scale;c.setTransform(1,0,0,1,0,0);c.fillStyle='#101d24';c.fillRect(0,0,canvas.width,canvas.height);c.setTransform(viewport.scale,0,0,viewport.scale,viewport.x,viewport.y);c.save();c.beginPath();c.rect(0,0,WORLD.width,WORLD.height);c.clip();
  const s=this.guestView(),view=s.phase==='replay'&&this.goalReplay.length?this.replayView(s):s.phase==='cutscene'?this.cutsceneView(undefined,s):s;
  c.save();const cinemaKind=s.phase==='cutscene'?s.cutscene?.choreography?.kind:s.phase==='replay'?view.cinematic?.kind:null;if(cinemaKind==='awake:manmarker')c.filter='grayscale(1)';if(s.phase==='celebrate'&&s.phaseTime<=5){const p=s.players.find(p=>p.id===s.scorer)||{x:s.scorerTeam?160:1040,y:MID.y},z=1.35+Math.sin((5-s.phaseTime)*.8)*.1;c.translate(MID.x,MID.y);c.scale(z,z);c.translate(-p.x,-p.y);}else if(s.phase==='cutscene'&&s.cutscene?.choreography?.kind==='magnus-freeze'){const actor=view.players.find(p=>p.id===s.cutscene.choreography.actorId);if(actor){c.translate(MID.x,MID.y);c.scale(1.9,1.9);c.translate(-actor.x,-actor.y);}}
  if(s.penalty?.phase==='tiebreak')drawTiebreakPitch(this,c);else this.drawCachedPitch(c,viewport.scale);drawDuo(this,c,view);this.practiceKit?.drawField(this,c,view);for(const k of view.keepers||s.keepers)this.drawPlayer(c,{...k,angle:k.team?Math.PI:0,name:'KEEPER',keeper:true,pose:k.clearLeft>0?'clear':undefined,character:'none'});for(const p of view.players||s.players)if(!p.hidden)this.drawPlayer(c,p);if(s.penalty?.phase==='tiebreak')for(const b of s.penalty.balls)this.drawBall(c,b);else this.drawBall(c,view.ball||s.ball);
  if(s.phase==='play'&&this.isCursorLocked()){const {x,y}=this.localInput.aim,scale=Math.max(.3,this.displayScale||1);c.save();c.strokeStyle='#ffffff';c.lineWidth=1.5/scale;c.beginPath();c.arc(x,y,7/scale,0,TAU);c.moveTo(x-11/scale,y);c.lineTo(x+11/scale,y);c.moveTo(x,y-11/scale);c.lineTo(x,y+11/scale);c.stroke();c.restore();}
  for(const e of this.effects){if(e.type==='rose'){c.save();c.translate(e.x,e.y);c.strokeStyle=e.color;c.fillStyle=e.color+'66';c.lineWidth=2;for(let petal=0;petal<5;petal++){const a=petal*TAU/5+(1-e.left/e.total);c.beginPath();c.ellipse(Math.cos(a)*12,Math.sin(a)*12,11,6,a,0,TAU);c.fill();c.stroke();}c.restore();continue;}c.globalAlpha=clamp(e.left/e.total,0,1)*.65;c.strokeStyle=e.color;c.lineWidth=e.type==='goal'?8:3;c.beginPath();c.arc(e.x,e.y,14+(1-e.left/e.total)*48,0,TAU);c.stroke();}c.globalAlpha=1;
  c.restore();
  if(s.phase==='celebrate'){if(s.phaseTime>5)drawGoalEffect(this,c,s);else drawGoalCard(this,c,s);}
  drawMvp(this,c,s);
  if(s.phase==='replay'){c.save();c.fillStyle='#111e29d9';c.fillRect(35,30,155,38);c.fillStyle='#ff7456';c.beginPath();c.arc(53,49,4,0,TAU);c.fill();c.fillStyle='#fff';c.textAlign='left';c.font='700 13px Arial';c.fillText('REPLAY',66,54);c.fillStyle='#f6f1df66';c.fillRect(35,660,1130,3);c.fillStyle='#ff8054';c.fillRect(35,660,1130*clamp(1-s.phaseTime/(s.replayDuration||1),0,1),3);c.restore();}
  const replayCinema=s.phase==='replay'?view.cinematic:null;if(s.phase==='cutscene'||replayCinema){const scene=replayCinema||s.cutscene,progress=replayCinema?replayCinema.progress:1-s.phaseTime/(s.cutscene?.duration||1);const kind=replayCinema?.kind||s.cutscene?.choreography?.kind;if(!this.practiceKit?.drawScene(this,c,kind,progress,replayCinema?.remaining??s.phaseTime,view,replayCinema?.actorId??s.cutscene?.choreography?.actorId)){drawDlsiScene(this,c,kind,progress);drawExpansionScene(this,c,replayCinema?.kind||s.cutscene?.choreography?.kind,progress);const presentation=replayCinema?.presentation||s.cutscene?.choreography?.presentation;if((replayCinema?.kind||s.cutscene?.choreography?.kind)!=='goal-in-time')drawAwakeningScene(this,c,presentation,progress,{actor:view.players?.find(p=>p.id===(replayCinema?.presentation||s.cutscene?.choreography?.presentation)?.actorId)});c.save();c.fillStyle='#10151ce0';c.fillRect(0,0,1200,70);c.fillRect(0,540,1200,160);c.fillStyle=scene?.color||'#ffd166';c.textAlign='center';c.font='italic 800 29px Arial';const lines=scene?.lines||[];const line=lines[Math.min(lines.length-1,Math.floor(progress*lines.length))]||'';this.wrapText(c,line,600,595,980,38);c.font='11px Arial';c.fillStyle='#f6f1df';c.fillText('C I N E M A T I C',600,650);c.restore();}}
  if(s.kickoff&&s.phase==='play'){c.save();c.fillStyle='#142433d9';c.fillRect(440,100,320,42);c.fillStyle=COLORS[s.kickoff.team];c.textAlign='center';c.font='700 12px Arial';c.fillText(`${s.kickoff.team===this.localTeam?'YOUR':'RIVAL'} KICKOFF · ${Math.ceil(s.kickoff.left)}s PROTECTION`,600,126);c.restore();}
  if(s.phase==='play'||s.phase==='replay'||s.phase==='cutscene')for(const p of view.players||s.players){if(activeFlow(p)!=='shuriken-bombardment'){drawDlsi(this,c,p);drawExpansion(this,c,p);}drawFlow(this,c,p);if(p.awakeningFx?.left>0)drawAwakeningScene(this,c,p.awakeningFx,1-p.awakeningFx.left/p.awakeningFx.duration,{actor:p,live:true});this.drawShotPower(c,p);}
  c.restore();
 }
 drawCachedPitch(c,scale){const width=Math.max(1,Math.round(WORLD.width*scale)),height=Math.max(1,Math.round(WORLD.height*scale));if(!this.pitchCanvas){if(typeof OffscreenCanvas!=='undefined')this.pitchCanvas=new OffscreenCanvas(width,height);else if(this.canvas?.ownerDocument?.createElement)this.pitchCanvas=this.canvas.ownerDocument.createElement('canvas');else if(typeof document!=='undefined'&&document.createElement)this.pitchCanvas=document.createElement('canvas');}const layer=this.pitchCanvas;if(!layer||!c.drawImage){this.drawPitch(c);return;}if(this.pitchWidth!==width||this.pitchHeight!==height){layer.width=width;layer.height=height;const context=layer.getContext('2d');if(!context){this.drawPitch(c);return;}context.setTransform(width/WORLD.width,0,0,height/WORLD.height,0,0);this.drawPitch(context);this.pitchWidth=width;this.pitchHeight=height;}c.drawImage(layer,0,0,WORLD.width,WORLD.height);}
 wrapText(c,text,x,y,maxWidth,lineHeight){let line='';for(const word of text.split(' ')){const test=line+word+' ';if(c.measureText(test).width>maxWidth&&line){c.fillText(line.trim(),x,y);line=word+' ';y+=lineHeight;}else line=test;}c.fillText(line.trim(),x,y);}
 drawPitch(c){c.save();c.fillStyle='#19372d';c.fillRect(0,0,1200,700);c.fillStyle='#8ba776';c.fillRect(52,48,1096,604);c.fillStyle='#70a876';c.fillRect(65,60,1070,580);for(let i=0;i<10;i++){c.fillStyle=i%2?'#83b984':'#78ae7b';c.fillRect(70+i*106,65,106,570);}c.strokeStyle='#f1f5d9bf';c.lineWidth=2;c.strokeRect(70,65,1060,570);c.beginPath();c.moveTo(600,65);c.lineTo(600,635);c.stroke();c.beginPath();c.arc(600,350,78,0,TAU);c.stroke();c.fillStyle='#ecf3dd';c.beginPath();c.arc(600,350,3,0,TAU);c.fill();for(const team of [0,1]){const x=team?970:70;c.strokeRect(x,220,160,260);c.strokeRect(team?1070:70,280,60,140);c.beginPath();c.arc(team?1000:200,350,3,0,TAU);c.fill();c.fillStyle='#e6ede322';c.fillRect(team?1130:27,260,43,180);c.strokeStyle='#ecf5e799';c.strokeRect(team?1130:27,260,43,180);c.lineWidth=1;c.strokeStyle='#ecf5e733';for(let i=0;i<6;i++){c.beginPath();const gx=(team?1130:27)+i*8;c.moveTo(gx,260);c.lineTo(gx,440);c.stroke();}for(let y=260;y<=440;y+=12){c.beginPath();c.moveTo(team?1130:27,y);c.lineTo(team?1173:70,y);c.stroke();}c.strokeStyle='#e8efdc9c';c.lineWidth=2;c.fillStyle='#ecf3dd';}c.font='italic 900 17px Arial';c.textAlign='center';c.fillStyle='#e3ead333';c.fillText('REMATCH RUSH',600,25);c.restore();}
 drawPlayer(c,p){const local=p.id===this.localPlayerId&&!p.keeper;if(p.stealth>0&&!local)return;const aura=activeFlow(p)==='shuriken-bombardment'?null:p.aura||(p.awakened?this.characterDefinition(p)?.color:null);c.save();c.translate(p.x,p.y);c.globalAlpha=p.flowMods?.opacity??1;if(p.stealth>0)c.globalAlpha=local?.4:.025;c.fillStyle='#10272355';c.beginPath();c.ellipse(2,10,17,9,0,0,TAU);c.fill();if(p.visualLift>0||p.leap>0)c.translate(0,-(p.visualLift??40));if(p.character==='butterflydancer'&&(p.awakened||p.butterflyWings||p.ability?.wingsLeft>0)){c.save();c.globalAlpha=.3;c.fillStyle='#ffe15b';for(const side of [-1,1]){c.beginPath();c.ellipse(side*24,-16,20,34,side*.5,0,TAU);c.fill();c.beginPath();c.ellipse(side*24,20,16,25,-side*.5,0,TAU);c.fill();}c.restore();}if(aura){const grad=c.createRadialGradient(0,0,8,0,0,42);grad.addColorStop(0,aura+'70');grad.addColorStop(1,aura+'00');c.fillStyle=grad;c.beginPath();c.arc(0,0,42,0,TAU);c.fill();}if(this.state.ball.owner===p.id||local){c.strokeStyle=COLORS[p.team];c.lineWidth=this.state.ball.owner===p.id?4:2;c.beginPath();c.ellipse(0,8,21,12,0,0,TAU);c.stroke();}if(p.dribble>0||p.invincible>0){c.strokeStyle=p.aura||'#ffdb82';c.lineWidth=2;c.beginPath();c.arc(0,-3,27,performance.now()*.01,performance.now()*.01+4.8);c.stroke();}
  const feint=p.motion?.feint?clamp(1-p.motion.left/p.motion.duration,0,1):null;c.rotate((p.angle||0)+(p.practiceDown>0?Math.PI/2:(p.poseRotation||0))+(feint!==null?Math.sin(feint*TAU)*.7:0));const swing=feint!==null?Math.sin(feint*TAU*2)*9:Math.sin(p.step||0)*4;drawFootballPose(c,p.pose?p:{...p,pose:p.awakeningFx?.left>0?p.awakeningFx.pose:null},swing);c.fillStyle=p.keeper?'#f8c95b':COLORS[p.team];c.beginPath();c.roundRect(-9,-12,22,24,6);c.fill();c.fillStyle='#f4efdd';c.fillRect(-3,-12,5,24);c.fillStyle='#bd8665';c.beginPath();c.arc(8,-13,4,0,TAU);c.arc(8,13,4,0,TAU);c.fill();c.fillStyle='#e8b78c';c.beginPath();c.arc(5,0,9,0,TAU);c.fill();c.fillStyle='#242830';c.beginPath();c.arc(2,0,8,Math.PI*.5,Math.PI*1.5);c.fill();c.restore();if(p.stun>0||p.practiceDown>0){c.fillStyle='#ffdd75';c.font='700 18px Arial';c.textAlign='center';c.fillText('✦',p.x,p.y-28);}if(!p.keeper){c.textAlign='center';c.font='700 10px Arial';c.fillStyle='#10222eaa';c.fillRect(p.x-38,p.y+25,76,18);c.fillStyle=local?'#ffffff':'#e6ebdb';c.fillText((p.name||'STRIKER').slice(0,13),p.x,p.y+38);}}
 drawBall(c,b){c.save();if(b.binary){c.fillStyle='#ff579c';c.font='bold 13px monospace';const n=Math.hypot(b.vx,b.vy)||1;for(let i=1;i<=5;i++)c.fillText(i%2?'01':'10',b.x-b.vx/n*i*18,b.y-b.vy/n*i*18-b.z*.38+Math.sin(i)*10);}const shadow=1+Math.min(b.z/120,.9);c.fillStyle=b.z>10?'#0d283e55':'#0b263f66';c.beginPath();c.ellipse(b.x+3,b.y+5,8*shadow,4*shadow,0,0,TAU);c.fill();const y=b.y-b.z*.38;if(b.z>10||b.color){c.shadowColor=b.color||'#ffedb5';c.shadowBlur=14;c.fillStyle=(b.color||'#fff4ce')+'35';c.beginPath();c.arc(b.x,y,16,0,TAU);c.fill();}c.translate(b.x,y);c.rotate((b.x+b.y)*.05);c.fillStyle='#fffcf1';c.beginPath();c.arc(0,0,8,0,TAU);c.fill();c.fillStyle='#1b2935';c.beginPath();for(let i=0;i<5;i++){const a=i*TAU/5;c.lineTo(Math.cos(a)*3.4,Math.sin(a)*3.4);}c.closePath();c.fill();for(let i=0;i<5;i++){const a=i*TAU/5;c.beginPath();c.arc(Math.cos(a)*7.2,Math.sin(a)*7.2,2.1,0,TAU);c.fill();}c.restore();}
}
