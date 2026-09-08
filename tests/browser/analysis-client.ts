import { analyzeSong } from '../../src/infrastructure/audio/onsets/OnsetClient'
const result=document.querySelector('#results')!,button=document.querySelector<HTMLButtonElement>('#run')!
button.onclick=async()=>{
 button.disabled=true
 // A generated WAV fixture exercises native fetch/decode/transfer as well as WASM.
 const rate=44100,frames=rate*4,bytes=new ArrayBuffer(44+frames*2),v=new DataView(bytes)
 const text=(at:number,value:string)=>[...value].forEach((c,i)=>v.setUint8(at+i,c.charCodeAt(0)))
 text(0,'RIFF');v.setUint32(4,36+frames*2,true);text(8,'WAVE');text(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,frames*2,true)
 for(let i=0;i<frames;i++){const t=i/rate,age=t-Math.floor(t);const sample=.15*Math.sin(2*Math.PI*1000*t)+(t>=1?.4*Math.exp(-age*25)*Math.sin(2*Math.PI*70*t):0);v.setInt16(44+i*2,Math.round(sample*32767),true)}
 const url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));let coverage=0
 try {
  const map=await analyzeSong(url,new AbortController().signal,(_,partial)=>{if(partial)coverage=partial.analyzedUntil})
  const hits=map.lowHits.filter(t=>t>.2)
  const pass=coverage===4&&map.analyzedUntil===4&&hits.length===3&&hits.every((t,i)=>Math.abs(t-i-1)<.06)
  result.textContent=`${pass?'PASS':'FAIL'} Native fetch → decode → worker → coverage: ${coverage}s, low hits ${hits.join(', ')}`
 } catch(e){result.textContent=`FAIL ${String(e)}`} finally{URL.revokeObjectURL(url);button.disabled=false}
}
