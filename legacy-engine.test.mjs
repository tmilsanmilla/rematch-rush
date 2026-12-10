import test from'node:test';import assert from'node:assert/strict';import{readFile}from'node:fs/promises';import{createHash}from'node:crypto';import{Game as LegacyGame}from'./server/legacy-stage1/game.js';import{replayMatch}from'./server/game-replay.mjs';import{LEGACY_ENGINE_VERSION}from'./match-audit.js';
test('all published legacy simulation modules retain their exact source pins and stay outside browser assets',async()=>{const manifest=JSON.parse(await readFile(new URL('./server/legacy-stage1/manifest.json',import.meta.url)));assert.equal(manifest.source,'1068491bca958ff0e864235dbd6d8108bc08905e');for(const[file,hash]of Object.entries(manifest.files))assert.equal(createHash('sha256').update(await readFile(new URL('./server/legacy-stage1/'+file,import.meta.url))).digest('hex'),hash);const{PUBLIC_ASSETS}=await import('./build.mjs');assert.ok(PUBLIC_ASSETS.every(p=>!p.includes('legacy')));});
test('published DLSI matches replay with their original engine after the new route and QTE changes',()=>{const seed='cd'.repeat(16),g=new LegacyGame(null,{mode:'online',gameFormat:'standard-1v1',character:'streetdribbler',dlsi:{moves:[true,true,true],awakening:true},seed,recordAudit:true}),plan={engine:LEGACY_ENGINE_VERSION,format:'standard-1v1',seed,settings:{duration:300},players:g.state.players.map(({id,team,character,name,isBot,dlsi})=>({id,team,character,name,isBot,dlsi})),localPlayerId:0};for(let i=0;i<300;i++){if(i%40===0)g.setInput(0,{keys:{d:true},skill:3});g.update(1/30);}const r=replayMatch(plan,g.audit,{wallSeconds:10,outcome:'opponent-left'});assert.deepEqual(r.stats,g.localPlayer().stats);assert.deepEqual(r.score,g.state.score);});

test('the just-published charge36/DLSI engine stays byte-pinned for its existing account records',async()=>{const m=JSON.parse(await readFile(new URL('./server/legacy-dlsi-20261108/manifest.json',import.meta.url)));assert.equal(m.source,'2c40a516fed98918743590bd15d2b03ed244fc82');for(const[f,hash]of Object.entries(m.files))assert.equal(createHash('sha256').update(await readFile(new URL('./server/legacy-dlsi-20261108/'+f,import.meta.url))).digest('hex'),hash);const {Game}=await import('./server/legacy-dlsi-20261108/game.js');const seed='cd'.repeat(16),g=new Game(null,{mode:'online',gameFormat:'standard-1v1',seed,recordAudit:true}),plan={engine:m.engine,format:'standard-1v1',seed,settings:{duration:300},players:g.state.players.map(({id,team,character,name,isBot,dlsi})=>({id,team,character,name,isBot,dlsi})),localPlayerId:0};for(let i=0;i<300;i++)g.update(1/30);assert.deepEqual(replayMatch(plan,g.audit,{wallSeconds:10,outcome:'opponent-left'}).stats,g.localPlayer().stats);});

test('published possession-XP recordings retain their exact original simulation, XP and source pins',async()=>{
 const m=JSON.parse(await readFile(new URL('./server/legacy-flow-20261109/manifest.json',import.meta.url)));
 assert.equal(m.source,'b4c4b037d8311027ef42048cfd3ed1d6d2268632');
 for(const[f,hash]of Object.entries(m.files))assert.equal(createHash('sha256').update(await readFile(new URL('./server/legacy-flow-20261109/'+f,import.meta.url))).digest('hex'),hash);
 const {Game}=await import('./server/legacy-flow-20261109/game.js'),{tickExperience}=await import('./server/legacy-flow-20261109/flow.js');
 const seed='cd'.repeat(16),g=new Game(null,{mode:'online',gameFormat:'standard-1v1',seed,recordAudit:true}),plan={engine:m.engine,format:'standard-1v1',seed,settings:{duration:300},players:g.state.players.map(({id,team,character,name,isBot,dlsi,flow})=>({id,team,character,name,isBot,dlsi,flow})),localPlayerId:0};
 for(let i=0;i<300;i++){if(i%60===0)g.setInput(0,{keys:{d:true},aim:{x:1130,y:350}});g.update(1/30);}
 assert.deepEqual(replayMatch(plan,g.audit,{wallSeconds:10,outcome:'opponent-left'}).stats,g.localPlayer().stats);
 g.state.ball.owner=0;g.localPlayer().stats.xp=0;tickExperience(g,1);assert.equal(g.localPlayer().stats.xp,2);
 g.state.ball.owner=1;tickExperience(g,1);assert.equal(g.localPlayer().stats.xp,2);
 const {PUBLIC_ASSETS}=await import('./build.mjs');assert.ok(PUBLIC_ASSETS.every(p=>!p.includes('legacy')));
});

test('November keeper receipts retain their original XP and pinned simulation after possession XP returns',async()=>{
 const root=new URL('./server/legacy-keeper-20261121/',import.meta.url);
 const manifest=JSON.parse(await readFile(new URL('manifest.json',root)));
 const {Game}=await import('./server/legacy-keeper-20261121/game.js');
 const seed='da'.repeat(16),format='standard-1v1';
 const g=new Game(null,{mode:'online',gameFormat:format,seed,recordAudit:true});
 const players=g.state.players.map(({id,team,character,name,isBot,dlsi,flow})=>({id,team,character,name,isBot,dlsi,flow}));
 for(let i=0;i<180;i++){
  g.setInput(0,{keys:{d:true}});
  g.update(1/30);
 }
 const replay=replayMatch({engine:manifest.engine,format,seed,settings:{duration:300},players,localPlayerId:0},g.audit,{wallSeconds:6,outcome:'opponent-left'});
 assert.ok(Math.abs(replay.stats.xp-6)<1e-8);
 assert.deepEqual(replay.stats,g.localPlayer().stats);
 for(const [name,hash] of Object.entries(manifest.files)){
  assert.equal(createHash('sha256').update(await readFile(new URL(name,root))).digest('hex'),hash);
 }
});

test('both December 6 engines still settle in-progress public and Cutter rounds from their exact pinned source',async()=>{
 const root=new URL('./server/legacy-chameleon-20261206/',import.meta.url);
 const manifest=JSON.parse(await readFile(new URL('manifest.json',root)));
 assert.equal(manifest.source,'6e20bc17282594a22e3748e0be6dda025bcf83fb');
 for(const [file,hash] of Object.entries(manifest.files)){
  assert.equal(createHash('sha256').update(await readFile(new URL(file,root))).digest('hex'),hash);
 }
 const {Game}=await import(new URL('game.js',root));
 const {default:kit}=await import(new URL('practice-kit.mjs',root));
 const seed='bb'.repeat(16),format='bot-standard';
 for(const privateKit of [null,kit]){
  const g=new Game(null,{mode:'bot',gameFormat:format,seed,recordAudit:true,practiceKit:privateKit,character:privateKit?.id||'none'});
  const players=g.state.players.map(({id,team,character,name,isBot,dlsi,flow})=>({id,team,character,name,isBot,dlsi,flow}));
  for(let i=0;i<360;i++){
   if(i%30===0)g.setInput(0,{keys:{d:i<160},...(privateKit?{skill:1}:{}),aim:{x:1130,y:350}});
   g.update(1/30);
  }
  const result=replayMatch({engine:g.audit.engine,format,seed,players,localPlayerId:0,settings:{duration:300}},g.audit,{wallSeconds:12,outcome:'opponent-left'});
  assert.deepEqual(result.score,g.state.score);
  assert.deepEqual(result.stats,g.localPlayer().stats);
 }
});
