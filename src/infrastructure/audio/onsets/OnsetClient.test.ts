const workers: any[] = []
jest.mock('./onsets.worker?worker', () => ({ __esModule: true, default: class {
  onmessage: any; onerror: any; terminate = jest.fn(); postMessage = jest.fn()
  constructor() { workers.push(this) }
}}), {virtual:true})
import { analyzeSong, MAX_ANALYSIS_BYTES } from './OnsetClient'
const originalFetch = global.fetch
beforeEach(() => {
  workers.length = 0
  Object.defineProperty(window,'OfflineAudioContext',{configurable:true,value:class {
    decodeAudioData = async () => ({duration:1,numberOfChannels:1,getChannelData:()=>new Float32Array(44100)})
  }})
  global.fetch = jest.fn(async () => ({ok:true,headers:{get:()=>null},body:{getReader:()=>({read:async()=>({done:true}),cancel:async()=>{},releaseLock:()=>{}})}})) as any
})
afterEach(() => { global.fetch = originalFetch })
const waitWorker = async () => { for(let i=0;i<20&&!workers.length;i++) await Promise.resolve(); return workers[0] }
test('abort kills a computing worker and rejects instead of applying a stale result', async () => {
  const abort = new AbortController()
  const result = analyzeSong('/audio',abort.signal,()=>{})
  const rejection = expect(result).rejects.toMatchObject({name:'AbortError'})
  const worker = await waitWorker()
  expect(worker).toBeDefined()
  abort.abort()
  await rejection
  expect(worker.terminate).toHaveBeenCalledTimes(1)
})
test('completed analysis releases its worker', async () => {
  const result = analyzeSong('/audio',new AbortController().signal,()=>{})
  const worker = await waitWorker()
  worker.onmessage({data:{type:'complete',hits:[1],lowHits:[1],elapsedMs:50}})
  expect((await result).lowHits).toEqual([1])
  expect(worker.terminate).toHaveBeenCalledTimes(1)
})
test('oversized audio is canceled before decoding', async () => {
  const cancel = jest.fn(async()=>{})
  global.fetch = jest.fn(async()=>({ok:true,headers:{get:()=>String(MAX_ANALYSIS_BYTES+1)},body:{cancel}})) as any
  await expect(analyzeSong('/audio',new AbortController().signal,()=>{})).rejects.toThrow('64 MB')
  expect(cancel).toHaveBeenCalled();expect(workers).toHaveLength(0)
})

test('a canceled native decode finishes before another job starts; queued canceled jobs never fetch', async () => {
 let finishDecode!: (value:unknown)=>void
 let decodes=0
 Object.defineProperty(window,'OfflineAudioContext',{configurable:true,value:class {
  decodeAudioData=()=>{decodes++;return new Promise(resolve=>{finishDecode=resolve})}
 }})
 const first=new AbortController(), skipped=new AbortController(), last=new AbortController()
 const a=analyzeSong('/first',first.signal,()=>{});const ar=expect(a).rejects.toMatchObject({name:'AbortError'})
 for(let i=0;i<30&&decodes===0;i++) await Promise.resolve()
 expect(decodes).toBe(1)
 first.abort()
 const b=analyzeSong('/skip',skipped.signal,()=>{});const br=expect(b).rejects.toMatchObject({name:'AbortError'});skipped.abort()
 const c=analyzeSong('/last',last.signal,()=>{});const cr=expect(c).rejects.toMatchObject({name:'AbortError'})
 expect(global.fetch).toHaveBeenCalledTimes(1)
 finishDecode({duration:1,length:44100,numberOfChannels:1,getChannelData:()=>new Float32Array(44100)})
 await ar;await br
 for(let i=0;i<30&&decodes<2;i++) await Promise.resolve()
 expect(decodes).toBe(2);expect(global.fetch).toHaveBeenCalledTimes(2)
 last.abort();finishDecode({duration:1,length:44100,numberOfChannels:1,getChannelData:()=>new Float32Array(44100)})
 await cr;expect(workers).toHaveLength(0)
})

test('decoded PCM budget is enforced before channel copies or worker creation',async()=>{
 const copy=jest.fn()
 Object.defineProperty(window,'OfflineAudioContext',{configurable:true,value:class {
  decodeAudioData=async()=>({duration:500,length:44100*500,numberOfChannels:2,getChannelData:copy})
 }})
 await expect(analyzeSong('/large',new AbortController().signal,()=>{})).rejects.toThrow('128 MiB')
 expect(copy).not.toHaveBeenCalled();expect(workers).toHaveLength(0)
})

test('passes transient sensitivity to the detector worker', async () => {
 const result = analyzeSong('/audio',new AbortController().signal,()=>{},2.5)
 const worker = await waitWorker()
 expect(worker.postMessage.mock.calls[0][0].hitSensitivity).toBe(2.5)
 worker.onmessage({data:{type:'complete',hits:[],lowHits:[],elapsedMs:1,analyzedUntil:1}})
 await result
})
