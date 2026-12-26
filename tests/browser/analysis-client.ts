import { calibrationWav } from '../../fixtures/calibration'
import { analyzeSong } from '../../src/infrastructure/audio/onsets/OnsetClient'
const result=document.querySelector('#results')!,button=document.querySelector<HTMLButtonElement>('#run')!
button.onclick=async()=>{
 button.disabled=true
 const url=URL.createObjectURL(calibrationWav());let coverage=0
 try {
  const map=await analyzeSong(url,new AbortController().signal,(_,partial)=>{if(partial)coverage=partial.analyzedUntil})
  const hits=map.lowHits.filter(t=>t>.2)
  const pass=coverage===4&&map.analyzedUntil===4&&hits.length===3&&hits.every((t,i)=>Math.abs(t-i-1)<.06)
  result.textContent=`${pass?'PASS':'FAIL'} Native fetch → decode → worker → coverage: ${coverage}s, low hits ${hits.join(', ')}`
 } catch(e){result.textContent=`FAIL ${String(e)}`} finally{URL.revokeObjectURL(url);button.disabled=false}
}
