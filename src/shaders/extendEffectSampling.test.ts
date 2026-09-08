import { extendEffectSampling } from './extendEffectSampling'
const prefix='varying vec2 vUv; uniform sampler2D imageTexture;'
test('scope-aware conversion leaves helper arguments and comments alone',()=>{
 const result=extendEffectSampling(prefix+'// vUv remains a comment\nfloat helper(float vUv){return vUv;} void main(){gl_FragColor=texture2D(imageTexture,vUv)+vec4(helper(0.));}')
 expect(result.supportsExpansion).toBe(true)
 expect(result.fragmentShader).toContain('helper(float vUv)')
 expect(result.fragmentShader).toContain('lfSampleImage(imageTexture,lfEffectUV)')
 expect(result.fragmentShader).toContain('// vUv remains a comment')
 expect((result.fragmentShader.match(/varying vec2 vUv;/g)||[])).toHaveLength(1)
})
test('helper samplers and unsupported preprocessing keep the unmodified legacy program',()=>{
 for (const body of [
  'vec4 sampleIt(sampler2D tex,vec2 uv){return texture2D(tex,uv);} void main(){gl_FragColor=sampleIt(imageTexture,vUv);}',
  '#define COORD vUv\nvoid main(){gl_FragColor=texture2D(imageTexture,COORD);}',
 ]) {
  const shader=prefix+'\n'+body,result=extendEffectSampling(shader)
  expect(result.supportsExpansion).toBe(false);expect(result.fragmentShader).toBe(shader)
 }
})
