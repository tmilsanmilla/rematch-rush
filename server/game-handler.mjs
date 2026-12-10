import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {SESSION_COOKIE,SITE_ORIGIN} from './pixel-handler.mjs';
const actions=new Set(['status','leaderboard','practice-kit','practice-ticket','practice-peer','preferences','equip','flow-spin','equip-flow','cosmetic-spin','equip-cosmetic','variant','spin','start','finish','appeal','admin','appeals','dismiss']);
const reply=(body,status=200,publicRead=false)=>Response.json(body,{status,headers:{...(publicRead?{'Access-Control-Allow-Origin':'*'}:{}),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"}});
async function kitResponse(){
 const source=await readFile(new URL('./practice-kit.mjs',import.meta.url),'utf8');
 return new Response(source,{headers:{
  'Content-Type':'text/javascript; charset=utf-8',
  'Cache-Control':'private, no-store',
  'Cross-Origin-Resource-Policy':'same-origin',
  'X-Content-Type-Options':'nosniff',
  'Vary':'Cookie',
 }});
}
export function createGameHandler({getService}){return async request=>{
 const u=new URL(request.url),action=u.pathname.split('/').at(-1);if(!actions.has(action))return reply({error:'Unknown game operation.'},404);
 const kit=action==='practice-kit';
 const read=['status','leaderboard','practice-kit'].includes(action);if(request.method!==(read?'GET':'POST'))return reply({error:'Method not allowed.'},405);
 if(!read&&(request.headers.get('Origin')!==SITE_ORIGIN||request.headers.get('Content-Type')?.split(';')[0]!=='application/json'))return reply({error:'Invalid request origin or type.'},403);
 let input={};if(!read){try{const text=await request.text();if(Buffer.byteLength(text)>(action.startsWith('practice-')?1024:4000000))return reply({error:'Request too large.'},413);input=JSON.parse(text);if(!input||typeof input!=='object'||Array.isArray(input))throw Error();}catch{return reply({error:'Invalid request body.'},400);}}
 const cookies=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(`${SESSION_COOKIE}=`)),token=cookies.length===1?cookies[0].slice(SESSION_COOKIE.length+1):null;
 try{const service=getService();
 if(action==='practice-peer')return service&&await service.verifyPracticePeer(input)?await kitResponse():reply({error:'Unknown game operation.'},404);
 if(kit&&(!service||!token||!/^[A-Za-z0-9_-]{43}$/.test(token)))return reply({error:'Unknown game operation.'},404);if(!service)return reply({available:false,error:'Account game storage is not configured.'},503);if(action==='leaderboard')return reply({league:await service.leaderboard()},200,true);if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token))return action==='status'?reply({available:true,authenticated:false}):reply({error:'Sign in to your Rematch account.'},401);const result=await service.run(createHash('sha256').update(token).digest('hex'),action,input);if(kit){
  if(result?.privatePractice!==true)return reply({error:'Unknown game operation.'},404);
  return await kitResponse();
 }return reply({available:true,...result});}
 catch(e){if(kit||action==='practice-peer')return reply({error:'Unknown game operation.'},404);const status=Number.isInteger(e.status)?e.status:503;return reply({error:status<500?e.message:'Account game storage is temporarily unavailable.',...(e.uncertain?{uncertain:true}:{})},status);}
};}
