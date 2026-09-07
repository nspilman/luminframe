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
