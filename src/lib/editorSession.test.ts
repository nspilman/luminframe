import { soundRoutes } from '@/domain/audio/SoundBinding'
import { serializeValue, deserializeValue, deserializeSession, serializeSession, loadEditorSession } from './editorSession'
import { Image } from '@/domain/models/Image'
import { Color } from '@/domain/value-objects/Color'
import { Dimensions } from '@/domain/value-objects/Dimensions'

const noImages = new Map<string, Image>()

describe('serializeValue / deserializeValue', () => {
  it('round-trips a number', () => {
    expect(deserializeValue(serializeValue(0.5), noImages)).toBe(0.5)
  })

  it('round-trips a boolean', () => {
    expect(deserializeValue(serializeValue(true), noImages)).toBe(true)
  })

  it('round-trips null', () => {
    expect(deserializeValue(serializeValue(null), noImages)).toBeNull()
  })

  it('round-trips a number array', () => {
    expect(deserializeValue(serializeValue([1, 2]), noImages)).toEqual([1, 2])
  })

  it('round-trips a Float32Array as a Float32Array, not a plain array', () => {
    const restored = deserializeValue(serializeValue(new Float32Array([0.1, 0.2, 0.3])), noImages)
    expect(restored).toBeInstanceOf(Float32Array)
    expect(Array.from(restored as Float32Array)).toEqual([
      new Float32Array([0.1])[0],
      new Float32Array([0.2])[0],
      new Float32Array([0.3])[0],
    ])
  })

  it('round-trips a Color through its channels', () => {
    const restored = deserializeValue(serializeValue(Color.fromHex('#3366ff')), noImages)
    expect(restored).toBeInstanceOf(Color)
    expect((restored as Color).toHex()).toBe('#3366ff')
  })

  it('serializes an Image to an id reference', () => {
    const image = new Image('img-7', new Dimensions(4, 2), { url: 'blob:x' })
    expect(serializeValue(image)).toEqual({ t: 'imageRef', id: 'img-7' })
  })

  it('resolves an image reference back to the rebuilt image', () => {
    const rebuilt = new Image('img-7', new Dimensions(4, 2), { url: 'data:image/png;base64,AAAA' })
    const resolved = deserializeValue({ t: 'imageRef', id: 'img-7' }, new Map([['img-7', rebuilt]]))
    expect(resolved).toBe(rebuilt)
  })

  it('resolves a dangling image reference to null', () => {
    expect(deserializeValue({ t: 'imageRef', id: 'missing' }, noImages)).toBeNull()
  })
})

describe('deserializeSession', () => {
  it('rejects a snapshot whose source image is missing', async () => {
    // A dangling *param* image degrades to null, but a dangling source does not:
    // restoring an edit without its photo would leave the editor looking dormant
    // with a stack of effects behind it. Failing here is what makes the caller
    // fall back to a clean start. (The successful path rebuilds images through
    // window.Image, which jsdom never loads — it's verified in the browser.)
    await expect(
      deserializeSession({
        version: 3,
        sourceId: 'img-gone',
        selectedShader: null,
        draft: {},
        effects: [],
        images: [],
      })
    ).rejects.toThrow('no source image')
  })
})

describe('sound session persistence', () => {
  const image = new Image('source', new Dimensions(4, 2), { url: 'data:image/png;base64,AA==' });
  const binding = { feature: 'accents' as const, depth: -0.2, enabled: true, target: 'amount', decay: .25, peak: .1, gesture: {attack:.2,hold:.1,decay:.7,curve:'ease' as const} };
  beforeEach(() => { jest.spyOn(Image, 'fromUrl').mockResolvedValue(image); });
  afterEach(() => { jest.restoreAllMocks(); localStorage.clear(); });
  it('restores independent committed and in-place draft connections', async () => {
    const restored = await deserializeSession({
      version: 4, sourceId: 'source', selectedShader: 'wave', draft: {},
      draftSound: { ...binding, enabled: false }, editingIndex: 0,
      effects: [{ type: 'wave', params: {}, sound: binding, hidden: true }],
      images: [{ id: 'source', url: image.data.url }],
    });
    expect(soundRoutes(restored.draftSound)[0]?.enabled).toBe(false);
    expect(restored.effects[0]).toMatchObject({ hidden: true, sound: binding });
    expect(restored.editingIndex).toBe(0);
  });
  it('serializes authored connections and reads legacy v3 sessions', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ blob: async () => new Blob(['pixels'], { type: 'image/png' }) });
    try {
      const snapshot = await serializeSession({
        source: image, selectedShader: 'wave', draftVars: { strength: 0.4 },
        draftSound: { ...binding, enabled: false }, editingIndex: 0,
        effects: [{ type: 'wave', params: { strength: 0.3 }, sound: binding }],
      });
      expect(snapshot.version).toBe(4);
      expect(snapshot.effects[0].sound).toEqual(binding);
      expect(soundRoutes(snapshot.draftSound)[0]?.enabled).toBe(false);
      expect(snapshot.editingIndex).toBe(0);
      expect(snapshot.effects[0].params.strength).toEqual({ t: 'num', v: 0.3 });
      localStorage.setItem('luminframe:editor-session', JSON.stringify({ ...snapshot, version: 3 }));
      expect(loadEditorSession()?.version).toBe(3);
      localStorage.setItem('luminframe:editor-session', JSON.stringify({ ...snapshot, version: 2 }));
      expect(loadEditorSession()).toBeNull();
    } finally { global.fetch = originalFetch; }
  });
  it('round-trips a long shader parameter alongside strength and refuses lossy saves', async () => {
    const originalFetch = global.fetch
    global.fetch = jest.fn().mockResolvedValue({ blob: async () => new Blob(['pixels'], { type: 'image/png' }) })
    const routes = [{ ...binding, target: 'opacity' }, { ...binding, target: 'a'.repeat(65) }]
    const state = {
      source: image, selectedShader: 'wave', draftVars: {}, draftSound: routes,
      effects: [{ type: 'wave', params: {}, sound: routes }],
    }
    try {
      const saved = await serializeSession(state)
      const restored = await deserializeSession(JSON.parse(JSON.stringify(saved)))
      expect(restored.draftSound).toEqual(routes)
      expect(restored.effects[0].sound).toEqual(routes)
      const broken = [...routes, { ...binding, target: 'bad-name' }]
      await expect(serializeSession({ ...state, draftSound: broken })).rejects.toThrow('sound connection')
      await expect(serializeSession({ ...state, effects: [{ ...state.effects[0], sound: broken }] }))
        .rejects.toThrow('sound connection')
    } finally {
      global.fetch = originalFetch
    }
  })
  it('discards malformed connections without losing the edit', async () => {
    const restored = await deserializeSession({
      version: 4, sourceId: 'source', selectedShader: null, draft: {},
      draftSound: { ...binding, depth: NaN }, editingIndex: 6,
      effects: [{ type: 'wave', params: {}, sound: { ...binding, depth: 99 } }],
      images: [{ id: 'source', url: image.data.url }],
    });
    expect(restored.draftSound).toBeUndefined();
    expect(restored.effects[0].sound).toBeUndefined();
    expect(restored.editingIndex).toBeNull();
  });
});

test('multiple mappings survive draft and applied session serialization including explicit removal', async()=>{
 const originalFetch=global.fetch
 global.fetch=jest.fn().mockResolvedValue({blob:async()=>new Blob(['pixels'],{type:'image/png'})})
 const routes=[{target:'amount',feature:'accents' as const,enabled:true,depth:.5,peak:.7},{target:'opacity',feature:'highs' as const,enabled:true,depth:-.5,peak:.3}]
 try {
  const source=new Image('source',new Dimensions(2,2),{url:'blob:source'})
  const saved=await serializeSession({source,selectedShader:null,draftVars:{},draftSound:routes,effects:[{type:'wave',params:{},sound:routes},{type:'dream',params:{},sound:[]}]})
  expect(saved.draftSound).toEqual(routes);expect(saved.effects[0].sound).toEqual(routes);expect(saved.effects[1].sound).toEqual([])
 }finally{global.fetch=originalFetch}
})
