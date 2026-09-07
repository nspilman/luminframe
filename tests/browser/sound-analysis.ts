import { SoundAnalysis } from '../../src/domain/audio/SoundAnalysis'
const output = document.querySelector('#results')!
const button = document.querySelector<HTMLButtonElement>('#run')!
button.onclick = async () => {
  button.disabled = true
  const lines: string[] = []
  let failures = 0
  const check = (label: string, actual: number, expected: number, tolerance: number) => {
    const pass = Math.abs(actual-expected) <= tolerance
    if(!pass) failures++
    lines.push(`${pass ? 'PASS' : 'FAIL'} ${label}: ${actual.toFixed(5)} (expected ${expected.toFixed(5)} ± ${tolerance})`)
    output.textContent = lines.join('\n')
  }
  try {
    for (const rate of [44100,48000,96000]) {
      for (const kind of ['mono','stereo','opposite','left only','silence']) {
        const ctx = new OfflineAudioContext(2, rate/4, rate)
        const source = ctx.createBufferSource()
        const buffer = ctx.createBuffer(kind==='mono' ? 1 : 2,rate/4,rate)
        // A bin-centered tone: whole-window RMS is exact; Blackman leakage stays within the low band.
        const frequency = rate/2048*3
        for(let c=0;c<buffer.numberOfChannels;c++) {
          const samples=buffer.getChannelData(c)
          for(let i=0;i<samples.length;i++) samples[i]=kind==='silence'||(kind==='left only'&&c===1)?0:Math.sin(i*2*Math.PI*frequency/rate)*(kind==='opposite'&&c===1?-1:1)
        }
        source.buffer=buffer
        const stereo=ctx.createGain();stereo.channelCount=2;stereo.channelCountMode='explicit';stereo.channelInterpretation='speakers'
        const splitter=ctx.createChannelSplitter(2)
        source.connect(stereo);stereo.connect(splitter)
        const analysers=[ctx.createAnalyser(),ctx.createAnalyser()]
        const silent=ctx.createGain();silent.gain.value=0;silent.connect(ctx.destination)
        analysers.forEach((a,c)=>{a.fftSize=2048;a.smoothingTimeConstant=0;splitter.connect(a,c);a.connect(silent)})
        source.start()
        const paused=ctx.suspend(.125)
        const rendered=ctx.startRendering()
        await paused
        const waves=[new Float32Array(2048),new Float32Array(2048)], spectra=[new Float32Array(1024),new Float32Array(1024)]
        analysers.forEach((a,c)=>{a.getFloatTimeDomainData(waves[c]);a.getFloatFrequencyData(spectra[c])})
        const raw=new SoundAnalysis(rate).measure(waves[0],waves[1],spectra[0],spectra[1])
        const expected=kind==='silence'?0:kind==='left only'?.5:Math.SQRT1_2
        check(`${rate} Hz / ${kind} / RMS`,raw.rms,expected,.002)
        check(`${rate} Hz / ${kind} / total band power`,raw.bandPower.bass+raw.bandPower.mids+raw.bandPower.highs,expected*expected,.025)
        if(kind!=='silence') check(`${rate} Hz / ${kind} / peak`,raw.peak,1,.001)
        await ctx.resume();await rendered
      }
    }
    lines.push(`\n${failures===0?'ALL PASSED':`${failures} FAILED`}`)
  } catch(error) {lines.push(`ERROR: ${String(error)}`)}
  output.textContent=lines.join('\n');button.disabled=false
}
