import { COMPOSITION_TYPE, Composition, readComposition, compositionJson, importedComposition } from './Composition'
import { createMusicComposition, toMusicSession } from './MusicArrangement'
const document = ():Composition => ({
 $type:COMPOSITION_TYPE,version:1,id:'test',name:'Atmosphere',createdAt:'2026-09-08T00:00:00Z',updatedAt:'2026-09-08T00:00:00Z',
 editor:{version:4,sourceId:'photo',images:[{id:'photo',url:'data:image/png;base64,AAAA'}],selectedShader:null,draft:{},effects:[{type:'chromatic',params:{amount:{t:'num',v:.15}},sound:{feature:'hits',depth:.5,peak:.4,enabled:true,gesture:{attack:.2,hold:.1,decay:.8,curve:'ease'}}}]},
 music:{trackId:'1247',title:'Song',artist:'Artist',volume:.6,sensitivity:1,hitSensitivity:2,reducedMotion:false}
})
test('portable composition preserves source, routes, gestures and music preferences',()=>{
 const c=document()
 expect(readComposition(JSON.parse(compositionJson(c)))).toEqual(c)
})

test('music records contain the song and no embedded image',()=>{
 const base=document();const c={...base,version:2 as const,editor:{...base.editor,sourceId:'',images:[]}}
 const read=readComposition(JSON.parse(compositionJson(c)))
 expect(read.version).toBe(2);expect(read.editor.images).toEqual([]);expect(read.music.trackId).toBe('1247')
})

test('music records reject image-valued effect parameters',()=>{
 const base=document();const c={...base,version:2 as const,editor:{...base.editor,sourceId:'',images:[],draft:{image:{t:'imageRef',id:'photo'}}}}
 expect(()=>readComposition(c)).toThrow()
})

test('music arrangement conversion owns the image-free boundary',()=>{
 const base=document();const music=createMusicComposition({id:'music',name:' Night ',createdAt:base.createdAt,updatedAt:base.updatedAt,editor:base.editor,music:base.music})
 expect(music.version).toBe(2);expect(music.name).toBe('Night');expect(music.editor.images).toEqual([]);expect(music.editor.sourceId).toBe('')
 expect(()=>toMusicSession({...base.editor,draft:{image:{t:'imageRef',id:'photo'}}})).toThrow(/image-valued/)
})
test('rejects unsupported versions, remote image fetches and invalid music settings before restore',()=>{
 const c=document()
 expect(()=>readComposition({...c,version:2})).toThrow()
 expect(()=>readComposition({...c,editor:{...c.editor,images:[{id:'photo',url:'https://example.com/photo'}]}})).toThrow()
 expect(()=>readComposition({...c,music:{...c.music,hitSensitivity:Infinity}})).toThrow()
 expect(()=>readComposition({...c,music:{...c.music,trackId:'../private'}})).toThrow()
})

test('a document must supply valid listening settings even when a device control would clamp them', () => {
  const c = document()
  for (const invalid of [{ volume: -1 }, { sensitivity: .24 }, { hitSensitivity: 4.01 }, { hitSensitivity: undefined }]) {
    expect(() => readComposition({ ...c, music: { ...c.music, ...invalid } })).toThrow(/supported/)
  }
  const music = { ...c.music, volume: 0, sensitivity: .25, hitSensitivity: 4 }
  expect(readComposition({ ...c, music }).music).toEqual(music)
})

test('malformed typed parameters and gestures fail instead of silently losing authored behavior',()=>{
 const c=document()
 expect(()=>readComposition({...c,editor:{...c.editor,draft:{amount:{t:'num',v:NaN}}}})).toThrow()
 expect(()=>readComposition({...c,editor:{...c.editor,draftSound:{feature:'hits',depth:.5,enabled:true,gesture:{attack:-1}}}})).toThrow()
})

test('rejects malformed target and decay rather than silently rerouting or changing the envelope',()=>{
 const c=document();const sound={feature:'hits',enabled:true,depth:.5};
 for(const extra of [{target:'amount-invalid'},{target:5},{decay:9}])expect(()=>readComposition({...c,editor:{...c.editor,draftSound:{...sound,...extra}}})).toThrow();
});

test('importing an older backup creates a new identity and leaves the original untouched',()=>{
 const original=document();const copy=importedComposition(original,'new-id','2026-09-13T00:00:00Z');
 expect(copy.id).toBe('new-id');expect(original.id).toBe('test');expect(copy.editor).toEqual(original.editor);
});

test('photo IDs are unique, nonempty and resolve every source and slot before decode', () => {
  const c = document()
  const editor = c.editor
  const [photo] = editor.images
  const other = { ...photo, url: 'data:image/png;base64,BBBB' }
  for (const patch of [
    { images: [photo, other] },
    { images: [photo, { ...other, id: ' ' }] },
    { images: [null] },
    { sourceId: 'absent' },
    { draft: { slot: { t: 'imageRef', id: 'absent' } } },
    { effects: [{ type: 'blend', params: { photo: { t: 'imageRef', id: 'absent' } } }] },
  ]) {
    expect(() => readComposition({ ...c, editor: { ...editor, ...patch } })).toThrow(/supported/)
  }
  const shared = { t: 'imageRef', id: photo.id }
  expect(readComposition({ ...c, editor: { ...editor, draft: { a: shared, b: shared } } }).editor.images).toHaveLength(1)
})

test('rejects malformed sign-in return identities and strips a valid one on file import', () => {
  const c = document()
  const resume = { route: '/music', project: { id: '', name: 'Untitled', createdAt: '' } }
  expect(() => readComposition({ ...c, resume: { ...resume, project: c } })).toThrow(/supported/)
  expect(() => readComposition({ ...c, resume: null })).toThrow(/supported/)
  expect(importedComposition({ ...c, resume }, 'new', c.createdAt).resume).toBeUndefined()
})

test('an optional definition map covers exactly the referenced keys, including a live draft', () => {
  const c = document()
  const digest = 'v1:sha256:' + 'a'.repeat(64)
  const editor = { ...c.editor, selectedShader: 'wave' }
  for (const effectVersions of [
    null, [], {}, { chromatic: digest }, { chromatic: digest, wave: 'invalid' },
    { chromatic: digest, wave: digest, unrelated: digest },
  ]) {
    expect(() => readComposition({ ...c, editor: { ...editor, effectVersions } })).toThrow(/supported/)
  }
  const complete = { chromatic: digest, wave: digest }
  expect(readComposition({ ...c, editor: { ...editor, effectVersions: complete } }).editor.effectVersions).toEqual(complete)
})

test('sign-in save details are optional, consistent and stay out of imports', () => {
  const c = document()
  const project = { name: c.name, id: 'original', createdAt: c.createdAt }
  const saved = { name: c.name, updatedAt: c.updatedAt, changedPhoto: false, dirty: false }
  const recovery = { ...c, name: 'Recovery · Atmosphere', resume: { route: '/', project, saved } }
  expect(readComposition(JSON.parse(compositionJson(recovery))).resume?.saved).toEqual(saved)
  const imported = importedComposition(recovery, 'new', c.createdAt)
  expect(imported.resume).toBeUndefined()
  expect(imported.name).toBe(project.name)
  expect(readComposition({ ...c, resume: { route: '/', project } }).resume?.saved).toBeUndefined()
  for (const patch of [
    { updatedAt: 'invalid' }, { name: 'Renamed' }, { changedPhoto: true }, { dirty: 'yes' },
  ]) {
    const resume = { ...recovery.resume, saved: { ...saved, ...patch } }
    expect(() => readComposition({ ...c, resume })).toThrow(/supported/)
  }
})
