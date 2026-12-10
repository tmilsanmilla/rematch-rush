import {openCosmeticPack,equipCosmetic,cosmeticLoadout} from '../cosmetics.js';
import {ROSTER} from '../characters.js';
import {createHash,randomBytes,randomInt,randomUUID} from 'node:crypto';
import {PRODIGY_EVENT,accountSettings,AVATAR_COLORS,AVATAR_FONTS,normaliseProgress,settleProgress,buySpin,buyFlowSpin,equipFlow,chooseFlow,toggleVariant,stageLeaderboard,parseAdminCommand,banUntil,banMinutes,STYLE_IDS} from '../progression.js';
import {selectedVariants} from '../progression.js';
import {FLOW_IDS} from '../flow.js';
import {ENGINE_VERSION,PRODIGY_ENGINE_VERSION,KEEPER_ENGINE_VERSION,CHAMELEON_ENGINE_VERSION} from '../match-audit.js';
import practiceKit from './practice-kit.mjs';
import {replayMatch} from './game-replay.mjs';
import {rulesFor,MATCH_RULES,validRoomCode} from '../match-rules.js';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const legacyPracticeEngine='private-practice-20261206';
const practiceScope=input=>validRoomCode(input?.room)&&/^[a-f0-9]{32}$/.test(input?.seed||'')&&typeof input?.peer==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(input.peer);
function practiceProof(input){
 if(!practiceScope(input)||typeof input.ticket!=='string'||input.ticket.length!==80)return null;
 const [id,secret]=input.ticket.split('.');
 if(!uuid(id)||!/^[a-zA-Z0-9_-]{43}$/.test(secret||''))return null;
 return {id,hash:createHash('sha256').update(secret).digest('hex'),room:input.room,peer:input.peer,seed:input.seed};
}
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const odds={normal:[['common',4400],['rare',3000],['epic',1500],['legendary',840],['world class',220],['master',40]],lucky:[['rare',3300],['epic',4500],['legendary',1300],['world class',700],['master',200]]};
const rarities=Object.fromEntries(['common','rare','epic','legendary','world class','master'].map(r=>[r,ROSTER.filter(c=>c.rarity===r).map(c=>c.id)]));
export function chooseSpin(type,random=randomInt){let roll=random(10000),rarity;for(const [r,n]of odds[type]){roll-=n;if(roll<0){rarity=r;break;}}const pool=rarities[rarity];return pool[random(pool.length)];}
const cleanStats=input=>{const r={};for(const key of ['goals','assists','steals','ankleBreaks','awakenings','passes','moves','interceptions','skillGoals','dribbleGoals','dribbles','fourthAwakeningUses']){const n=input?.[key]??0;if(!Number.isSafeInteger(n)||n<0||n>500)fail('Invalid match statistics.');r[key]=n;}const seconds=input?.movementSeconds??0;if(!Number.isFinite(seconds)||seconds<0||seconds>3600)fail('Invalid movement time.');r.movementSeconds=seconds;r.continuousMovement=input?.continuousMovement===true;return r;};
/** Repository transactions bind the actor to an existing, currently live opaque
 * session. No action accepts an account ID, role, wallet balance or unlock map. */
export function createGameService(store,{choose=chooseSpin}={}){
 async function run(tokenHash,action,input={}){return store.transaction(tokenHash,async tx=>{
  const actor=tx.actor,now=await tx.now();if(!actor)fail('Sign in to your Rematch account.',401);
  const ban=await tx.ban(actor),banned=ban?.active&&banMinutes(ban.until,now)!==-1;
  if(action==='practice-kit'){
   if(!tx.privatePractice||banned)fail('Unknown game operation.',404);
   return {privatePractice:true};
  }
  if(action==='practice-ticket'){
   if(!tx.privatePractice||banned||!practiceScope(input))fail('Unknown game operation.',404);
   const id=randomUUID(),secret=randomBytes(32).toString('base64url'),ticket=id+'.'+secret;
   await tx.savePracticeTicket(practiceProof({...input,ticket}));
   return {ticket};
  }
  const admin=await tx.isAdmin(actor);
  if(banned&&!['status','appeal'].includes(action))fail('This account is banned.',403);
  const stored=await tx.profile(actor);
  let profile=normaliseProgress(stored);
  if(!stored.settings&&typeof tx.displayName==='function')profile.settings.name=accountSettings({name:await tx.displayName(actor)}).name;
  if(action==='status')return {authenticated:true,accountId:actor,profile,admin,...(tx.privatePractice&&!banned?{privatePractice:true}:{}),banned:banned?{reason:ban.reason,minutes:banMinutes(ban.until,now),until:ban.until}:null};
  if(action==='leaderboard')return tx.leaderboard();
  if(input.expectedAccountId!==undefined&&input.expectedAccountId!==actor)fail('Return to the original account before retrying this operation.',409);
  if(!uuid(input.operationId))fail('Use a new operation ID.');
  const hash=digest({action,input}),previous=await tx.operation(input.operationId);
  if(previous){if(previous.actor!==actor||previous.digest!==hash)fail('Operation conflict.',409);return previous.result;}
  let result;
  if(action==='preferences'){const v=input.settings;if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['name','sound','reducedMotion','avatarColor','avatarFont'].includes(k))||typeof v.name!=='string'||!v.name.trim()||v.name.length>18||/[<>\x00-\x1f]/.test(v.name)||typeof v.sound!=='boolean'||typeof v.reducedMotion!=='boolean'||!AVATAR_COLORS.includes(v.avatarColor)||!AVATAR_FONTS.includes(v.avatarFont))fail('Choose valid account preferences.');profile.settings=accountSettings(v);await tx.saveProfile(actor,profile);result={profile};}
  else if(action==='equip'){if(!profile.unlocked.includes(input.character))fail('Unlock this character first.');profile.equipped=input.character;await tx.saveProfile(actor,profile);result={profile};}
  else if(action==='variant'){if(typeof input.enabled!=='boolean')fail('Choose an enabled or disabled variant.');profile=toggleVariant(profile,input.character,input.slot,input.enabled);await tx.saveProfile(actor,profile);result={profile};}
  else if(action==='flow-spin'){const purchase=buyFlowSpin(profile,input.type,type=>chooseFlow(type,()=>randomInt(1000000000)/1000000000),{free:PRODIGY_EVENT.freeSpins});await tx.saveProfile(actor,purchase.progress);result={profile:purchase.progress,id:purchase.id,duplicate:purchase.duplicate,cost:purchase.cost};}
  else if(action==='cosmetic-spin'){const pack=openCosmeticPack(profile.cosmetics,input.kind,()=>randomInt(1000000000)/1000000000);profile.cosmetics=pack.cosmetics;await tx.saveProfile(actor,profile);result={profile,item:pack.item,duplicate:pack.duplicate,cost:0};}
  else if(action==='equip-cosmetic'){profile.cosmetics=equipCosmetic(profile.cosmetics,input.kind,input.id);await tx.saveProfile(actor,profile);result={profile};}
  else if(action==='equip-flow'){profile=equipFlow(profile,input.flow);await tx.saveProfile(actor,profile);result={profile};}
  else if(action==='spin'){if(!['normal','lucky'].includes(input.type))fail('Choose a spin.');const purchase=buySpin(profile,input.type,()=>choose(input.type),{free:PRODIGY_EVENT.freeSpins});await tx.saveProfile(actor,purchase.progress);result={profile:purchase.progress,id:purchase.id,duplicate:purchase.duplicate,cost:purchase.cost};}
  else if(action==='start'){
   const privateRound=input.engine===practiceKit.engine;
   const offline=input.format?.startsWith('bot-')&&input.format!=='bot-team';
   const practiceSeat=privateRound?(offline?input.localPlayerId:input.practiceAdmission?.seat):null;
   const proof=privateRound&&!offline?practiceProof(input.practiceAdmission):null;
   const ticketOwner=proof&&proof.seed===input.seed?await tx.practiceTicket(proof):null;
   if(privateRound&&(!Number.isInteger(practiceSeat)||
      (offline?!tx.privatePractice:!ticketOwner||practiceSeat===input.localPlayerId&&ticketOwner!==actor)))fail('Invalid match selection.');
   if(!privateRound&&input.engine!==ENGINE_VERSION)fail('Refresh Rematch Rush before starting another account match.',409);
   if(!uuid(input.matchId)||!Object.hasOwn(MATCH_RULES,input.format)||(!(privateRound&&practiceSeat===input.localPlayerId)&&!profile.unlocked.includes(input.character)))fail('Invalid match selection.');
   const rule=rulesFor(input.format,input.settings||{});if(!/^[a-f0-9]{32}$/.test(input.seed||'')||!Number.isInteger(input.localPlayerId)||!Array.isArray(input.players)||input.players.length<2||input.players.length>6)fail('A fixed match roster and seed are required.');
   const players=input.players.map(p=>{if(!p||typeof p!=='object'||!Number.isInteger(p.id)||p.id<0||p.id>5||p.team!==p.id%2||(!STYLE_IDS.includes(p.character)&&!(privateRound&&p.id===practiceSeat&&!p.isBot&&p.character===practiceKit.id))||typeof p.isBot!=='boolean'||p.flow!=null&&!FLOW_IDS.includes(p.flow))fail('Invalid match roster.');return {id:p.id,team:p.team,character:p.character,isBot:p.isBot,flow:typeof p.flow==='string'?p.flow:'none',cosmetics:cosmeticLoadout(p.cosmetics),name:String(p.name||'Player').slice(0,24),dlsi:{moves:Array.from({length:4},(_,i)=>p.dlsi?.moves?.[i]===true),awakening:p.dlsi?.awakening===true}};});const local=players.find(p=>p.id===input.localPlayerId),variants=selectedVariants(profile,input.character);if(local&&local.flow!==(['raw','penalties','penalty-practice'].includes(rule.variant)?'none':profile.flow))fail('Your Flow does not match your account.');if(new Set(players.map(p=>p.id)).size!==players.length||[0,1].some(t=>players.filter(p=>p.team===t).length<1||players.filter(p=>p.team===t).length>3)||!local||local.isBot||local.character!==(privateRound&&practiceSeat===local.id?practiceKit.id:['raw','penalties','penalty-practice'].includes(rule.variant)?'none':input.character)||JSON.stringify(local.dlsi)!==JSON.stringify({moves:Array.from({length:4},(_,i)=>variants.moves[i]===true),awakening:variants.awakening}))fail('Your match character or variants do not match your account.');
   if(privateRound&&(!players.some(p=>p.id===practiceSeat&&!p.isBot&&p.character===practiceKit.id)||
      practiceSeat===local.id&&!tx.privatePractice||practiceSeat!==local.id&&input.character===practiceKit.id||
      offline&&(players.some(p=>p.id!==local.id&&!p.isBot)||players.length!==rule.size*2||
      [0,1].some(team=>players.filter(p=>p.team===team).length!==rule.size))))fail('Invalid match selection.');
   const auditPlan={engine:input.engine,format:input.format,seed:input.seed,players,localPlayerId:input.localPlayerId,...(privateRound?{practiceSeat}:{}),settings:{duration:rule.duration,variant:rule.variant,scoreLimit:[3,5,10].includes(input.settings?.scoreLimit)?input.settings.scoreLimit:0}};await tx.saveProfile(actor,profile);await tx.abandonActive(actor);
   await tx.startMatch({id:input.matchId,actor,format:input.format,character:privateRound||['raw','penalties','penalty-practice'].includes(rule.variant)?'none':input.character,settings:{duration:rule.duration,variant:rule.variant,auditPlan},startedAt:now,state:'active'});result={matchId:input.matchId};
  }else if(action==='finish'){
   const match=await tx.match(input.matchId);if(!match||match.actor!==actor)fail('This match does not belong to your account.',404);
   if(match.state!=='active')fail('This match has already ended.',409);
   const outcome=['finished','abandoned','opponent-left'].includes(input.outcome)?input.outcome:fail('Invalid outcome.');
   const replay=outcome==='abandoned'?{score:[0,0],stats:{},team:0}:replayMatch(match.settings.auditPlan,input.audit,{wallSeconds:Math.max(0,(now-match.startedAt)/1000),outcome});
   const {team,stats,score}=replay;
   const engine=match.settings.auditPlan?.engine,privateRound=[practiceKit.engine,legacyPracticeEngine].includes(engine);
   const league=await tx.leaderboard(),settled=settleProgress(profile,{matchId:match.id,character:match.character,team,score,stats,format:match.format,abandoned:outcome==='abandoned',opponentAbandoned:outcome==='opponent-left',leagueOpen:league.started===true&&!league.ended,earnMoney:!privateRound&&![ENGINE_VERSION,CHAMELEON_ENGINE_VERSION].includes(engine),rewardsPaused:[KEEPER_ENGINE_VERSION,PRODIGY_ENGINE_VERSION].includes(match.settings.auditPlan?.engine)});
   await tx.finishMatch(match.id,outcome,hash,{score,team,stats});await tx.saveProfile(actor,settled.progress);
   if(settled.points)await tx.points(actor,match.character,settled.points);result={profile:settled.progress,money:settled.money,points:settled.points,xp:settled.xp};
  }else if(action==='appeal'){
   if(!banned)fail('There is no active ban to appeal.');const message=String(input.message||'').trim();if(!message||message.length>1000)fail('Enter an appeal of 1–1000 characters.');await tx.appeal({actor,banVersion:ban.version,message});result={ok:true};
  }else if(action==='admin'){
   if(!admin)fail('Administrator access required.',403);const command=parseAdminCommand(input.command),target=await tx.resolveAccount(command.username);if(!target)fail('Account not found or name is ambiguous.',404);
   const targetId=target.id,targetProfile=normaliseProgress(await tx.profile(targetId));
   if(['grant','revoke','check'].includes(command.command)){
    if(!STYLE_IDS.includes(command.character)||command.character==='none')fail('Choose a valid character ID.');const owns=targetProfile.unlocked.includes(command.character);
    if(command.command==='check')result={value:owns?1:0};else{if(command.command==='grant'&&!owns)targetProfile.unlocked.push(command.character);if(command.command==='revoke'){targetProfile.unlocked=targetProfile.unlocked.filter(x=>x!==command.character);if(targetProfile.equipped===command.character)targetProfile.equipped='none';}await tx.saveProfile(targetId,targetProfile);result={ok:true};}
   }else if(command.command==='query'){const b=await tx.ban(targetId);result={value:b?.active?banMinutes(b.until,now):-1};}
   else if(command.command==='ban'){if(targetId===actor)fail('Another administrator must handle a ban of your own account.');const reason=String(input.reason||'').trim();if(!reason||reason.length>400)fail('A ban reason is required (1–400 characters).');const b=await tx.ban(targetId),until=banUntil(b?.active&&banMinutes(b.until,now)!==-1?b.until:undefined,command.minutes,now);await tx.setBan({actor:targetId,version:randomUUID(),until,reason,createdBy:actor});result={ok:true};}
   else if(command.command==='unban'){await tx.unban(targetId);result={ok:true};}
   else if(command.command==='admin'){await tx.addAdmin(targetId,actor);result={ok:true};}
   else if(command.command==='unadmin'){if(await tx.isAdmin(targetId)&&await tx.adminCount()<=1)fail('Keep at least one administrator.');await tx.removeAdmin(targetId);result={ok:true};}
   await tx.audit({actor,target:targetId,action:command.command,details:command});
  }else if(action==='appeals'){
   if(!admin)fail('Administrator access required.',403);result={appeals:await tx.appeals()};
  }else if(action==='dismiss'){
   if(!admin)fail('Administrator access required.',403);if(!uuid(input.appealId))fail('Choose an appeal.');await tx.dismiss(input.appealId);await tx.audit({actor,action:'dismiss',details:{appealId:input.appealId}});result={ok:true};
  }else fail('Unknown game operation.',404);
  await tx.saveOperation({id:input.operationId,actor,kind:action,digest:hash,result});return result;
 });}
 return {run,verifyPracticePeer:async input=>{const proof=practiceProof(input);return !!(proof&&await store.readPracticeTicket(proof));},leaderboard:()=>store.leaderboard()};
}
export {stageLeaderboard,STYLE_IDS};
