import OnsetWorker from '../../src/infrastructure/audio/onsets/onsets.worker?worker'
const output = document.querySelector('#results')!, button = document.querySelector<HTMLButtonElement>('#run')!
button.onclick = async () => {
  button.disabled = true
  const lines: string[] = []
  try {
    for (const mode of ['kick on sustained mix', 'constant RMS mix', 'opposite stereo', 'steady bass', 'silence', 'chunk boundary']) {
      const rate = 44100, duration = mode === 'chunk boundary' ? 17 : 4, expected = ['silence','steady bass'].includes(mode) ? [] : mode === 'chunk boundary' ? [7.8,8,8.2,15.8,16,16.2] : [1, 2, 3]
      const samples = Float32Array.from({length: rate * duration}, (_,i) => {
        if (mode === 'silence') return 0
        const t = i / rate, age = t - Math.floor(t)
        if (mode === 'chunk boundary') {
          const kicks=expected.reduce((sum,hit)=>t>=hit ? sum+.4*Math.exp(-(t-hit)*25)*Math.sin(2*Math.PI*70*(t-hit)) : sum,0)
          return .2*Math.sin(2*Math.PI*1000*t)+kicks
        }
        if (mode === 'steady bass') return .2 * Math.sin(2*Math.PI*70*t)
        if (mode === 'constant RMS mix') {
          const low = .05 + (t >= 1 ? .4*Math.exp(-age*25) : 0)
          return low*Math.sin(2*Math.PI*70*t) + Math.sqrt(.25-low*low)*Math.sin(2*Math.PI*1000*t)
        }
        const kick = t >= 1 ? .4 * Math.exp(-age * 25) * Math.sin(2*Math.PI*70*t) : 0
        return .2 * Math.sin(2*Math.PI*1000*t) + kick
      })
      const channels = mode === 'opposite stereo' ? [samples, Float32Array.from(samples, v => -v)] : [samples]
      const asset = new URLSearchParams(location.search).get('asset')
      const worker = asset && /^\/dist\/assets\/onsets\.worker\.[a-zA-Z0-9]+\.js$/.test(asset)
        ? new Worker(asset) : new OnsetWorker()
      const result: any = await new Promise((resolve,reject) => {
        const timeout = setTimeout(() => {worker.terminate(); reject(new Error('Worker timeout'))}, 30000)
        worker.onerror = e => {clearTimeout(timeout);worker.terminate();reject(new Error(e.message))}
        worker.onmessage = ({data}) => { if (data.type === 'progress') return; clearTimeout(timeout);worker.terminate();data.type === 'error' ? reject(new Error(data.message)) : resolve(data) }
        worker.postMessage({channels},channels.map(c => c.buffer))
      })
      const observed = result.lowHits.filter((t:number) => t > .2) // Exclude the known bed onset at t=0.
      const errors = expected.map(t => Math.min(...observed.map((v:number) => Math.abs(v-t))))
      const pass = observed.length === expected.length && errors.every(e => e < .06)
      lines.push(`${pass?'PASS':'FAIL'} ${mode}: low hits=${observed.map((v:number)=>v.toFixed(4))}; errors=${errors.map(e=>(e*1000).toFixed(1))}ms; worker ${result.elapsedMs.toFixed(0)}ms`)
      output.textContent=lines.join('\n')
    }
  } catch(e) { lines.push(`ERROR ${String(e)}`) }
  output.textContent=lines.join('\n');button.disabled=false
}
