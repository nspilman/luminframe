import {gestureEnvelope,readGesture} from './SoundGesture'
import {effectiveParameter,withSoundPeak,withSoundDirection,soundEnvelope,soundResponse} from './SoundBinding'
import {zeroSignals} from './SoundAnalysis'
const gesture={attack:.2,hold:.1,decay:.4,curve:'linear' as const}
test('attack, hold and decay meet continuously and return exactly to rest',()=>{
 for(const [age,value] of [[0,0],[.1,.5],[.2,1],[.3,1],[.5,.5],[.7,0],[Infinity,0],[-1,0]]) expect(gestureEnvelope(age,gesture)).toBeCloseTo(value)
})
test('every curve is bounded and monotonic within each phase',()=>{
 for(const curve of ['linear','ease','exponential'] as const){
  const g={...gesture,curve};let previous=0
  for(let i=0;i<=20;i++){const v=gestureEnvelope(i*.01,g);expect(v).toBeGreaterThanOrEqual(previous);expect(v).toBeLessThanOrEqual(1);previous=v}
  for(let i=0;i<=40;i++){const v=gestureEnvelope(.3+i*.01,g);expect(v).toBeLessThanOrEqual(previous+1e-12);expect(v).toBeGreaterThanOrEqual(0);previous=v}
 }
})
test('each connection shapes the same event independently and seeks are deterministic',()=>{
 const b={feature:'accents' as const,enabled:true,depth:.5,peak:.5,gesture}
 const signals={...zeroSignals(),lowHitAge:.1}
 expect(effectiveParameter(.1,b,signals,0,1)).toBeCloseTo(.3)
 expect(effectiveParameter(.1,{...b,gesture:{...gesture,attack:.4}},signals,0,1)).toBeCloseTo(.2)
 expect(effectiveParameter(.1,b,{...signals,lowHitAge:Infinity},0,1)).toBe(.1)
 expect(effectiveParameter(.1,b,signals,0,1)).toBeCloseTo(.3)
 expect(effectiveParameter(.1,b,signals,0,1,true)).toBeCloseTo(.15)
 expect(effectiveParameter(.6,{...b,peak:.2},signals,0,1)).toBeCloseTo(.4)
})
test('invalid stored gestures are rejected, with no nonfinite output',()=>{
 expect(readGesture({...gesture,attack:NaN})).toBeUndefined()
 expect(readGesture({...gesture,hold:99})).toBeUndefined()
 expect(gestureEnvelope(.1,{...gesture,decay:NaN})).toBe(0)
})

test('explicit peak maps to the same excursion after the resting edit changes',()=>{
 const b=withSoundPeak({feature:'bass',enabled:true,depth:.65},.5,.9,0,1)
 expect(effectiveParameter(.7,b,{...zeroSignals(),bass:.5},0,1)).toBeCloseTo(.8)
 expect(b.peak).toBe(.9)
})
test('direction can recover the intended excursion after clipping at a boundary',()=>{
 const b=withSoundPeak({feature:'accents',enabled:true,depth:.65},0,.6,0,1)
 const down=withSoundDirection(b,0,-1,0,1)
 expect(down.peak).toBe(0)
 expect(withSoundDirection(down,0,1,0,1).peak).toBe(.6)
 const clipped=withSoundDirection({...b,peak:.9},.8,1,0,1)
 expect(clipped.peak).toBe(1)
 expect(withSoundDirection(clipped,.8,-1,0,1).peak).toBeCloseTo(.2)
})
test('legacy event shape and shared response remain identical for preview and rendering',()=>{
 const b={feature:'accents' as const,enabled:true,depth:.5,decay:.3}
 for(const age of [0,.1,.5,1.9,2,Infinity]){
  const response=soundEnvelope(b,age)
  expect(soundResponse(b,{...zeroSignals(),lowHitAge:age})).toBe(response)
  expect(effectiveParameter(.1,b,{...zeroSignals(),lowHitAge:age},0,1)).toBeCloseTo(.1+.5*response)
 }
})
