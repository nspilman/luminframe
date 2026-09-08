import Worker from '../../src/infrastructure/audio/onsets/onsets.worker?worker'
const output = document.querySelector('#results')!
document.querySelector<HTMLButtonElement>('#run')!.onclick = async () => {
 const results:any[] = []
 try {
  for (const hitSensitivity of [.25,1,4]) {
   const rate=44100
   const channels=[Float32Array.from({length:rate*8},(_,i)=>{
    const t=i/rate, beat=Math.floor(t), age=t-beat
    const amplitude=[0,.001,.003,.01,.03,.1,.3,0][beat]
    return .2*Math.sin(2*Math.PI*440*t)+amplitude*Math.exp(-age*35)*Math.sin(2*Math.PI*2200*t)
   })]
   const worker=new Worker()
   const result:any=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{worker.terminate();reject(new Error('timeout'))},30000)
    worker.onerror=e=>{clearTimeout(timer);worker.terminate();reject(new Error(e.message))}
    worker.onmessage=({data})=>{if(data.type==='progress')return;clearTimeout(timer);worker.terminate();data.type==='error'?reject(new Error(data.message)):resolve(data)}
    worker.postMessage({channels,hitSensitivity},channels.map(c=>c.buffer))
   })
   results.push(result)
   output.textContent+=`${hitSensitivity}×: ${result.hits.join(', ')}\n`
  }
  const counts=results.map(r=>r.hits.filter((t:number)=>t>.2).length)
  const unchanged=results.every(r=>JSON.stringify(r.lowHits)===JSON.stringify(results[0].lowHits))
  if(!(counts[2]>counts[0]&&counts[1]>=counts[0]&&counts[2]>=counts[1]&&unchanged))throw new Error(`Unexpected counts ${counts}; low hits unchanged=${unchanged}`)
  output.textContent+=`PASS sensitivity counts ${counts.join(' / ')}; Low hits unchanged`
 }catch(e){output.textContent+=`FAIL ${e}`}
}
