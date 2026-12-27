import * as THREE from 'three'
import { Image } from '@/domain/models/Image'
import { Dimensions } from '@/domain/value-objects/Dimensions'
import { createShaderRecord, createShaderVariable } from '@/lib/shaderConfig'
import { effectiveStrength } from '@/domain/audio/SoundBinding'
import { ThreeJSRenderingAdapter } from './ThreeJSRenderingAdapter'

// WebGL has no home in jsdom, so we stand in fakes for the only three.js
// constructors the setCanvas/dispose path touches. Each fake renderer records
// the canvas it bound to and whether it was disposed — the two things the
// rebind-on-remount behavior turns on. (jest hoists the factory, so the shared
// array must carry the `mock` prefix to be referenceable inside it.)
const mockBuiltRenderers: Array<{ domElement: HTMLCanvasElement; disposed: boolean }> = []

jest.mock('three', () => {
  class FakeRenderer {
    domElement: HTMLCanvasElement
    capabilities = { maxTextureSize: 4096 }
    forceContextLoss() {}
    clear() {}
    setRenderTarget() {}
    setViewport() {}
    copyFramebufferToTexture() {}
    state = {activeTexture() {}}
    getContext() {return {TEXTURE0:33984}}
    disposed = false
    constructor(opts: { canvas: HTMLCanvasElement }) {
      this.domElement = opts.canvas
      mockBuiltRenderers.push(this)
    }
    setSize() {}
    render() {}
    dispose() {
      this.disposed = true
    }
  }
  return {
    ...jest.requireActual('three'),
    WebGLRenderer: FakeRenderer,
    Scene: class {
      add() {}
      remove() {}
    },
    OrthographicCamera: class {
      position = { z: 0 }
    },
    TextureLoader: class {
      load(_url: string, loaded: (t: THREE.Texture) => void) {
        const texture = new (jest.requireActual('three').Texture)()
        loaded(texture)
        return texture
      }
    },
  }
})

describe('ThreeJSRenderingAdapter.setCanvas', () => {
  beforeEach(() => {
    mockBuiltRenderers.length = 0
  })

  // The bug this guards: the adapter is a singleton that outlives a React
  // remount (HMR, a route change). A remount mounts a fresh <canvas>; if
  // setCanvas no-ops because a renderer already exists, every render() draws to
  // the old detached canvas and the visible one stays blank.
  it('rebinds the renderer to a newly mounted canvas', () => {
    const first = document.createElement('canvas')
    const second = document.createElement('canvas')
    const adapter = new ThreeJSRenderingAdapter(first)

    adapter.setCanvas(second)

    expect(adapter.getCanvas()).toBe(second)
  })

  // WebGL contexts are a capped resource (browsers drop the oldest past ~16), so
  // the orphaned renderer must be torn down, not leaked, on each rebind.
  it('disposes the orphaned renderer when rebinding', () => {
    const first = document.createElement('canvas')
    const second = document.createElement('canvas')
    const adapter = new ThreeJSRenderingAdapter(first)
    const orphaned = mockBuiltRenderers[0]

    adapter.setCanvas(second)

    expect(orphaned.disposed).toBe(true)
  })

  // The same canvas on every render must not churn the renderer — rebuilding
  // would drop the mesh and textures and flicker the canvas for no reason.
  it('keeps the existing renderer when handed the same canvas', () => {
    const canvas = document.createElement('canvas')
    const adapter = new ThreeJSRenderingAdapter(canvas)

    adapter.setCanvas(canvas)

    expect(mockBuiltRenderers).toHaveLength(1)
  })
})


describe('live sound rendering', () => {
  const effect = createShaderRecord({ name: 'test', variables: [createShaderVariable('imageTexture').asImage('Image')], body: 'void main(){gl_FragColor=texture2D(imageTexture,vUv);}' });
  const source = () => new Image('test', new Dimensions(4, 2), { url: 'blob:test' });
  const binding = { feature: 'level' as const, enabled: true, depth: -0.4 };
  let scheduled: FrameRequestCallback | undefined;
  beforeEach(() => {
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { scheduled = cb; return 1; });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('shares a single playhead across animated passes and falls back to loop time without a track', () => {
    const clock = jest.spyOn(performance, 'now').mockReturnValue(1000)
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'))
    const moving = { ...effect, getBody: () => 'void main(){gl_FragColor=vec4(time);}' }
    let playhead: number | undefined = 7
    const sample = jest.fn(() => ({ level: 0, bass: 0, mids: 0, highs: 0, accents: 0, playhead }))
    adapter.setSoundInput({ sample, active: () => false, reducedMotion: () => false })
    adapter.renderChain(source(), [{ effect: moving, params: {} }, { effect: moving, params: {} }], [4, 2])
    const times = () => (adapter as any).passMaterials.map((pass: any) => pass.material.uniforms.time.value)
    expect(times()).toEqual([7, 7])
    clock.mockReturnValue(4000)
    sample.mockClear()
    scheduled!(4000)
    expect(sample).toHaveBeenCalledTimes(1)
    expect(times()).toEqual([7, 7])
    playhead = 0
    scheduled!(4000)
    expect(times()).toEqual([0, 0])
    playhead = undefined
    scheduled!(4000)
    expect(times()).toEqual([3, 3])
    adapter.dispose()
  })

  it('samples the actual live uniform at a pinned time and releases the clock even after a failed sample', () => {
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'))
    const moving = { ...effect, getBody: () => 'void main(){gl_FragColor=vec4(time);}' }
    const signal = { level: .5, bass: 0, mids: 0, highs: 0, accents: 0, playhead: 8 }
    adapter.setSoundInput({ sample: () => signal, active: () => true, reducedMotion: () => true })
    adapter.renderChain(source(), [{ effect: moving, params: { opacity: .8 }, sound: binding }], [4, 2])
    const uniforms = (adapter as any).mesh.material.uniforms
    const live = uniforms.opacity.value
    expect(live).toBeCloseTo(.75)
    const report = jest.fn()
    expect(() => adapter.drawSoundFrame(1, report)).toThrow(/paused/)
    adapter.setPreviewActive(false)
    adapter.drawSoundFrame(4, report)
    expect(uniforms.time.value).toBe(4)
    expect(report).toHaveBeenCalledWith(0, 'opacity', live)
    signal.level = 1
    adapter.drawSoundFrame(2, report)
    expect(report).toHaveBeenLastCalledWith(0, 'opacity', expect.closeTo(.7))
    expect(uniforms.time.value).toBe(2)
    expect(() => adapter.drawSoundFrame(7, () => { throw Error('aborted') })).toThrow(/aborted/)
    adapter.setSoundInput(null)
    expect(uniforms.time.value).toBe(0)
    adapter.dispose()
  })

  it('rejects isolated timestamps for feedback effects that depend on intervening frames', () => {
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'))
    const feedback = { ...effect, getBody: () => 'void main(){gl_FragColor=texture2D(prevFrame,vUv);}' }
    adapter.setPreviewActive(false)
    adapter.setSoundInput({ sample: () => ({ level: 1, bass: 0, mids: 0, highs: 0, accents: 0 }), active: () => false, reducedMotion: () => false })
    adapter.renderChain(source(), [{ effect: feedback, params: {} }], [4, 2])
    expect(() => adapter.drawSoundFrame(.5, jest.fn())).toThrow(/continuous playback/)
    adapter.dispose()
  })

  it('lets live sound reveal a bypassed animation while still exporting its resting photo', async () => {
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'))
    const moving = { ...effect, getBody: () => 'void main(){gl_FragColor=vec4(time);}' }
    adapter.renderChain(source(), [{ effect: moving, params: { opacity: 0 }, sound: { ...binding, depth: .5 } }], [4, 2])
    expect(adapter.isAnimated()).toBe(false)
    expect(window.requestAnimationFrame).not.toHaveBeenCalled()
    adapter.setSoundInput({ sample: () => ({ level: 1, bass: 0, mids: 0, highs: 0, accents: 0 }), active: () => true, reducedMotion: () => false })
    expect(window.requestAnimationFrame).toHaveBeenCalled()
    scheduled!(16)
    const opacity = () => (adapter as any).mesh.material.uniforms.opacity.value
    expect(opacity()).toBeCloseTo(.5)
    await adapter.exportAtSourceSize(async () => expect(opacity()).toBe(0))
    expect(opacity()).toBeCloseTo(.5)
    adapter.dispose()
  })

  it('reuses GPU materials across audio frames and never mutates authored strength', () => {
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'));
    const params = { opacity: 0.8 };
    adapter.setSoundInput({ sample: () => ({ level: 0.5, bass: 0, mids: 0, highs: 0, accents: 0 }), active: () => true, reducedMotion: () => false });
    adapter.renderChain(source(), [{ effect, params, sound: binding }], [4, 2]);
    const material = (adapter as any).mesh.material as THREE.ShaderMaterial;
    const dispose = jest.spyOn(material, 'dispose');
    scheduled!(0);
    scheduled!(16);
    expect((adapter as any).mesh.material).toBe(material);
    expect(dispose).not.toHaveBeenCalled();
    expect(material.uniforms.opacity.value).toBeCloseTo(0.6);
    expect(params.opacity).toBe(0.8);
    adapter.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('captures the authored image and restores modulation even when encoding fails', async () => {
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'));
    adapter.setSoundInput({ sample: () => ({ level: 1, bass: 0, mids: 0, highs: 0, accents: 0 }), active: () => true, reducedMotion: () => false });
    adapter.renderChain(source(), [{ effect, params: { opacity: 0.8 }, sound: binding }], [4, 2]);
    await expect(adapter.exportAtSourceSize(async () => {
      expect((adapter as any).mesh.material.uniforms.opacity.value).toBe(0.8);
      throw new Error('encode failed');
    })).rejects.toThrow('encode failed');
    expect((adapter as any).mesh.material.uniforms.opacity.value).toBeCloseTo(0.4);
    adapter.dispose();
  });

  it('pauses a hidden editor and resumes a single loop with its current layers', () => {
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'));
    adapter.setSoundInput({ sample: () => ({ level: 1, bass: 0, mids: 0, highs: 0, accents: 0 }), active: () => true, reducedMotion: () => false });
    adapter.renderChain(source(), [{ effect, params: { opacity: 0.8 }, sound: binding }], [4, 2]);
    adapter.setPreviewActive(false);
    expect(window.cancelAnimationFrame).toHaveBeenCalledTimes(1);
    adapter.setPreviewActive(true);
    adapter.setPreviewActive(true);
    expect(window.requestAnimationFrame).toHaveBeenCalledTimes(2);
    adapter.dispose();
  });

  it('stops the single render loop when sound stops on a static effect', () => {
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'));
    let active = true;
    adapter.setSoundInput({ sample: () => ({ level: 0, bass: 0, mids: 0, highs: 0, accents: 0 }), active: () => active, reducedMotion: () => false });
    adapter.renderChain(source(), [{ effect, params: { opacity: 0.8 }, sound: binding }], [4, 2]);
    const calls = (window.requestAnimationFrame as jest.Mock).mock.calls.length;
    active = false;
    scheduled!(0);
    expect(window.requestAnimationFrame).toHaveBeenCalledTimes(calls);
    adapter.dispose();
  });

  it('disposes removed pass materials exactly once while retaining the remaining pass', () => {
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'));
    const first = { effect, params: { opacity: 0.8 } };
    const second = { effect, params: { opacity: 0.3 } };
    const image = source();
    adapter.renderChain(image, [first, second], [4, 2]);
    const [one, two] = (adapter as any).passMaterials;
    const keep = jest.spyOn(one.material, 'dispose');
    const remove = jest.spyOn(two.material, 'dispose');
    adapter.renderChain(image, [first], [4, 2]);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(keep).not.toHaveBeenCalled();
    adapter.dispose();
    expect(keep).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('reads only requested frames, restarts feedback for fallback, and stops on a changed edit', async () => {
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'))
    const feedback = { ...effect, getBody: () => 'void main(){gl_FragColor=texture2D(prevFrame,vUv);}' }
    const image = source()
    adapter.renderChain(image, [{ effect: feedback, params: { opacity: 1 } }], [4, 2])
    const getImageData = jest.fn(() => ({}))
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      getImageData, clearRect: jest.fn(), drawImage: jest.fn(),
    } as unknown as CanvasRenderingContext2D)
    const opts = { frameCount: 150, fps: 15, maxSize: 480 }
    await expect(adapter.captureAnimationFrames(opts, async frames => {
      expect(getImageData).not.toHaveBeenCalled()
      frames[Symbol.iterator]().next()
      const firstFeedback = (adapter as any).feedbackTexture
      const retry = frames[Symbol.iterator]()
      retry.next()
      expect((adapter as any).feedbackTexture).not.toBe(firstFeedback)
      adapter.renderChain(image, [], [4, 2])
      retry.next()
    })).rejects.toThrow(/edit changed/)
    expect(getImageData).toHaveBeenCalledTimes(2)
    await adapter.exportAtSourceSize(async () => expect((adapter as any).captureTime).toBeNull())
    adapter.dispose()
  })

  it('isolates exported feedback history and restores the live texture', async () => {
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'));
    const feedbackEffect = { ...effect, getBody: () => 'void main(){gl_FragColor=texture2D(prevFrame,vUv);}' };
    adapter.renderChain(source(), [{ effect: feedbackEffect, params: { opacity: 0.8 } }], [4, 2]);
    const live = (adapter as any).feedbackTexture;
    const dispose = jest.spyOn(live, 'dispose');
    let temporary: THREE.Texture;
    await adapter.exportAtSourceSize(async () => {
      temporary = (adapter as any).feedbackTexture;
      expect(temporary).not.toBe(live);
    });
    expect((adapter as any).feedbackTexture).toBe(live);
    expect(dispose).not.toHaveBeenCalled();
    adapter.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('lets a disconnected binding settle home before stopping its loop', () => {
    let time = 0;
    jest.spyOn(performance, 'now').mockImplementation(() => time);
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'));
    adapter.setSoundInput({ sample: () => ({ level: 1, bass: 0, mids: 0, highs: 0, accents: 0 }), active: () => false, reducedMotion: () => false });
    const image = source();
    const params = { opacity: 0.8 };
    adapter.renderChain(image, [{ effect, params, sound: binding }], [4, 2]);
    adapter.renderChain(image, [{ effect, params, sound: { ...binding, enabled: false } }], [4, 2]);
    expect((adapter as any).mesh.material.uniforms.opacity.value).toBeCloseTo(0.4);
    time = 150;
    scheduled!(time);
    expect((adapter as any).mesh.material.uniforms.opacity.value).toBeGreaterThan(0.77);
    expect((adapter as any).mesh.material.uniforms.opacity.value).toBeLessThan(0.8);
    time = 600;
    const calls = (window.requestAnimationFrame as jest.Mock).mock.calls.length;
    scheduled!(time);
    expect((adapter as any).mesh.material.uniforms.opacity.value).toBe(0.8);
    expect(window.requestAnimationFrame).toHaveBeenCalledTimes(calls);
    adapter.dispose();
  });

  it('does not lend a removed effect’s release to the pass taking its place', () => {
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'));
    adapter.setSoundInput({ sample: () => ({ level: 1, bass: 0, mids: 0, highs: 0, accents: 0 }), active: () => true, reducedMotion: () => false });
    const image = source();
    adapter.renderChain(image, [{ effect, params: { opacity: 0.8 }, sound: binding }], [4, 2]);
    adapter.renderChain(image, [{ effect, params: { opacity: 0.6 } }], [4, 2]);
    expect((adapter as any).mesh.material.uniforms.opacity.value).toBe(0.6);
    adapter.dispose();
  });

  it('bounds malformed measurements, preserves silence and reduces motion', () => {
    expect(effectiveStrength(0.8, binding, { level: 0, bass: 0, mids: 0, highs: 0, accents: 0 })).toBe(0.8);
    expect(effectiveStrength(0.8, binding, { level: NaN, bass: 0, mids: 0, highs: 0, accents: 0 })).toBe(0.8);
    expect(effectiveStrength(0.8, binding, { level: 1, bass: 0, mids: 0, highs: 0, accents: 0 }, true)).toBeCloseTo(0.7);
    expect(effectiveStrength(0.8, { ...binding, depth: 3 }, { level: 3, bass: 0, mids: 0, highs: 0, accents: 0 })).toBe(1);
  });
});

test('routes hits to Amount, restores a changed target, and exports authored parameters', async () => {
  const effect = createShaderRecord({ name: 'Amount route', variables: [
    createShaderVariable('imageTexture').asImage('Image'),
  ], body: 'void main(){gl_FragColor=texture2D(imageTexture,vUv);}' });
  effect.inputs.amount = { type: 'range', label: 'Amount', min: 0, max: .6, step: .001 };
  effect.defaultValues.amount = .15;
  effect.declarationVars.amount = 'float';
  const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'));
  jest.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  const params = { amount: .15, opacity: 1 };
  const source = new Image('test', new Dimensions(4,2), {url:'blob:test'});
  adapter.setSoundInput({sample:()=>({level:1,bass:0,mids:0,highs:0,accents:1,lowHitAge:0}),active:()=>true,reducedMotion:()=>false});
  const sound = {feature:'accents' as const,target:'amount',enabled:true,depth:.65};
  adapter.renderChain(source,[{effect,params,sound}],[4,2]);
  const material = (adapter as any).mesh.material;
  expect(material.uniforms.amount.value).toBeCloseTo(.54);
  expect(material.uniforms.opacity.value).toBe(1);
  await adapter.exportAtSourceSize(async () => {
    expect(material.uniforms.amount.value).toBe(.15);
    expect(material.uniforms.opacity.value).toBe(1);
  });
  expect(material.uniforms.amount.value).toBeCloseTo(.54);
  adapter.renderChain(source,[{effect,params,sound:{...sound,target:'opacity',depth:-.5}}],[4,2]);
  expect(material.uniforms.amount.value).toBe(.15);
  expect(material.uniforms.opacity.value).toBe(.5);
  expect(params).toEqual({amount:.15,opacity:1});
  adapter.dispose();jest.restoreAllMocks();
});

test('independent sound routes drive two uniforms, export resting values, and remove without stale offsets', async () => {
 const effect = createShaderRecord({name:'Two routes',variables:[createShaderVariable('imageTexture').asImage('Image')],body:'void main(){gl_FragColor=texture2D(imageTexture,vUv);}'});
 effect.inputs.amount={type:'range',label:'Amount',min:0,max:1,step:.01};effect.defaultValues.amount=.2;effect.declarationVars.amount='float';
 const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'));
 jest.spyOn(window,'requestAnimationFrame').mockReturnValue(1);
 const source = new Image('test',new Dimensions(4,2),{url:'blob:test'});
 const params={amount:.2,opacity:1};
 const sound=[{target:'amount',feature:'accents' as const,depth:.5,peak:.8,enabled:true},{target:'opacity',feature:'highs' as const,depth:-.8,peak:.2,enabled:true}];
 adapter.setSoundInput({sample:()=>({level:0,bass:0,mids:0,highs:.5,accents:1,lowHitAge:0}),active:()=>true,reducedMotion:()=>false});
 adapter.renderChain(source,[{effect,params,sound}],[4,2]);
 const material=(adapter as any).mesh.material;
 expect(material.uniforms.amount.value).toBeCloseTo(.8);
 expect(material.uniforms.opacity.value).toBeCloseTo(.6);
 await adapter.exportAtSourceSize(async()=>{expect(material.uniforms.amount.value).toBe(.2);expect(material.uniforms.opacity.value).toBe(1)});
 expect(material.uniforms.opacity.value).toBeCloseTo(.6);
 adapter.renderChain(source,[{effect,params,sound:[sound[1]]}],[4,2]);
 expect(material.uniforms.amount.value).toBe(.2);
 expect(material.uniforms.opacity.value).toBeCloseTo(.6);
 adapter.renderChain(source,[{effect,params,sound:[]}],[4,2]);
 expect(material.uniforms.opacity.value).toBe(1);
 expect(params).toEqual({amount:.2,opacity:1});
 adapter.dispose();jest.restoreAllMocks();
});

describe('capture ownership', () => {
  const image = (id: string) => new Image(id, new Dimensions(4, 2), { url: 'blob:' + id })
  const effect = createShaderRecord({
    name: 'Blend',
    variables: [createShaderVariable('imageTexture').asImage('Image'), createShaderVariable('other').asImage('Other')],
    body: 'void main(){gl_FragColor=texture2D(other,vUv);}',
  })

  function holdTextures() {
    const loads: { finish: () => void; fail: () => void }[] = []
    jest.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation((_url, ready, _, error) => {
      const texture = new THREE.Texture()
      loads.push({ finish: () => ready?.(texture), fail: () => error?.(new Error('failed')) })
      return texture
    })
    return loads
  }

  afterEach(() => jest.restoreAllMocks())

  test('waits for both the photo and the extra input before reading pixels', async () => {
    const loads = holdTextures()
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'))
    adapter.renderChain(image('first'), [{ effect, params: { other: image('other') } }], [4, 2])
    const body = jest.fn(async () => 'encoded')
    const pending = adapter.exportAtSourceSize(body)
    loads[0].finish()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(body).not.toHaveBeenCalled()
    loads[1].finish()
    await expect(pending).resolves.toBe('encoded')
    expect(body).toHaveBeenCalledTimes(1)
    adapter.dispose()
  })

  test.each(['failure', 'cleared', 'replaced'])('never captures a missing input after %s', async reason => {
    const loads = holdTextures()
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'))
    adapter.renderChain(image('first'), [{ effect, params: { other: image('other') } }], [4, 2])
    const body = jest.fn(async () => 'stale')
    const pending = adapter.exportAtSourceSize(body)
    if (reason === 'failure') loads[0].fail()
    if (reason === 'cleared') adapter.clearEdit()
    if (reason === 'replaced') adapter.renderChain(image('next'), [], [4, 2])
    await expect(pending).rejects.toThrow()
    expect(body).not.toHaveBeenCalled()
    adapter.dispose()
  })

  test('a new photo during encoding invalidates the result and redraws the latest edit', async () => {
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'))
    adapter.renderChain(image('first'), [], [4, 2])
    const renderer = (adapter as any).renderer
    const draw = jest.spyOn(renderer, 'render')
    await expect(adapter.exportAtSourceSize(async () => {
      draw.mockClear()
      adapter.renderChain(image('next'), [], [4, 2])
      expect(draw).not.toHaveBeenCalled()
      return 'stale'
    })).rejects.toThrow(/changed/)
    expect(draw).toHaveBeenCalledTimes(1)
    await expect(adapter.exportAtSourceSize(async () => 'new')).resolves.toBe('new')
    adapter.dispose()
  })

  test('rebinding during capture never restores an old canvas over its replacement', async () => {
    const adapter = new ThreeJSRenderingAdapter(document.createElement('canvas'))
    const replacement = document.createElement('canvas')
    adapter.renderChain(image('first'), [], [4, 2])
    await expect(adapter.exportAtSourceSize(async () => {
      adapter.updateDimensions(new Dimensions(321, 123))
      adapter.setCanvas(replacement)
      expect((adapter as any).currentDimensions).toEqual(new Dimensions(321, 123))
      adapter.renderChain(image('next'), [], [4, 2])
    })).rejects.toThrow(/changed/)
    await expect(adapter.exportAtSourceSize(async canvas => canvas)).resolves.toBe(replacement)
    adapter.dispose()
  })
})
