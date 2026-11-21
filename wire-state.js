// PeerJS still chunks and delivers reliably. Keep its JS BinaryPack traversal
// away from thousands of replay objects: one native UTF-8 JSON buffer is a leaf.
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
export const MAX_STATE_BYTES=8*1024*1024;
export const isWireState=value=>!!value&&value.encoding==='rematch-state-utf8-v1';
export function encodeState(state){
 const bytes=encoder.encode(JSON.stringify(state));
 if(bytes.byteLength>MAX_STATE_BYTES)throw Error('The match snapshot exceeds its transfer limit.');
 return{encoding:'rematch-state-utf8-v1',phase:state.phase??null,hasReplay:!!state.replay,bytes:bytes.buffer};
}
export function decodeState(value){
 if(!isWireState(value))return value;
 const bytes=value.bytes;
 if(!(bytes instanceof ArrayBuffer||ArrayBuffer.isView(bytes))||bytes.byteLength>MAX_STATE_BYTES)return null;
 try{const state=JSON.parse(decoder.decode(bytes));return state&&typeof state==='object'&&!Array.isArray(state)&&(state.phase??null)===value.phase&&!!state.replay===value.hasReplay?state:null;}catch{return null;}
}
