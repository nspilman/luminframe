import { SOUND_CALIBRATION, SoundAnalysis } from '@/domain/audio/SoundAnalysis'

/** Live playback and offline frames sample the same stereo signal before output volume. */
export function stereoMeter(context: BaseAudioContext) {
  const meter = new SoundAnalysis(context.sampleRate, SOUND_CALIBRATION.fftSize)
  const input = context.createGain()
  // Speaker upmix duplicates mono before splitting. Keep the meter pulled but inaudible.
  input.channelCount = 2
  input.channelCountMode = 'explicit'
  input.channelInterpretation = 'speakers'
  const splitter = context.createChannelSplitter(2)
  input.connect(splitter)
  const sink = context.createGain()
  sink.gain.value = 0
  sink.connect(context.destination)
  const channels = [0, 1].map(channel => {
    const analyser = context.createAnalyser()
    analyser.fftSize = meter.fftSize
    analyser.smoothingTimeConstant = 0
    splitter.connect(analyser, channel)
    analyser.connect(sink)
    return { analyser, wave: new Float32Array(meter.fftSize), spectrum: new Float32Array(meter.fftSize / 2) }
  })
  const [left, right] = channels
  return {
    input, meter, channelCount: channels.length,
    measure() {
      for (const { analyser, wave, spectrum } of channels) {
        analyser.getFloatTimeDomainData(wave)
        analyser.getFloatFrequencyData(spectrum)
      }
      return meter.measure(left.wave, right.wave, left.spectrum, right.spectrum)
    },
    dispose() {
      channels.forEach(({ analyser }) => analyser.disconnect())
      splitter.disconnect()
      input.disconnect()
      sink.disconnect()
    },
  }
}
