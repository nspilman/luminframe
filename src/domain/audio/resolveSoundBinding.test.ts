import { defaultSoundBinding, resolveSoundBinding } from './resolveSoundBinding'
import { createShaderRecord, createShaderVariable } from '@/lib/shaderConfig'
const effect = createShaderRecord({name:'Spatial',body:'void main(){}',variables:[createShaderVariable('amount').asRange('Renamed control',.15,0,.6,.01)]})
test('defaults use stable keys even when labels change',()=>expect(defaultSoundBinding(effect).target).toBe('amount'))
test('missing legacy target means opacity but removed targets never reroute',()=>{
 expect(resolveSoundBinding(effect,{}, {feature:'bass',depth:.5,enabled:true}).target).toBe('opacity')
 const result=resolveSoundBinding(effect,{}, {target:'removed',feature:'bass',depth:.5,enabled:true})
 expect(result.binding).toBeUndefined();expect(result.reason).toContain('unavailable');expect(result.target).toBe('removed')
})
test('UI and renderer receive finite bounds and authored defaults',()=>{
 const result=resolveSoundBinding(effect,{},defaultSoundBinding(effect))
 expect(result.base).toBe(.15);expect(result.max).toBe(.6)
 expect(resolveSoundBinding(effect,{amount:NaN},defaultSoundBinding(effect)).base).toBe(0)
})
