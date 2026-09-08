import { COMPOSITION_TYPE, Composition, readComposition, compositionJson } from './Composition'
const document = ():Composition => ({
 $type:COMPOSITION_TYPE,version:1,id:'test',name:'Atmosphere',createdAt:'2026-09-08T00:00:00Z',updatedAt:'2026-09-08T00:00:00Z',
 editor:{version:4,sourceId:'photo',images:[{id:'photo',url:'data:image/png;base64,AAAA'}],selectedShader:null,draft:{},effects:[{type:'chromatic',params:{amount:{t:'num',v:.15}},sound:{feature:'hits',depth:.5,peak:.4,enabled:true,gesture:{attack:.2,hold:.1,decay:.8,curve:'ease'}}}]},
 music:{trackId:'1247',title:'Song',artist:'Artist',volume:.6,sensitivity:1,hitSensitivity:2,reducedMotion:false}
})
test('portable composition preserves source, routes, gestures and music preferences',()=>{
 const c=document()
 expect(readComposition(JSON.parse(compositionJson(c)))).toEqual(c)
})
test('rejects unsupported versions, remote image fetches and invalid music settings before restore',()=>{
 const c=document()
 expect(()=>readComposition({...c,version:2})).toThrow()
 expect(()=>readComposition({...c,editor:{...c.editor,images:[{id:'photo',url:'https://example.com/photo'}]}})).toThrow()
 expect(()=>readComposition({...c,music:{...c.music,hitSensitivity:Infinity}})).toThrow()
 expect(()=>readComposition({...c,music:{...c.music,trackId:'../private'}})).toThrow()
})

test('malformed typed parameters and gestures fail instead of silently losing authored behavior',()=>{
 const c=document()
 expect(()=>readComposition({...c,editor:{...c.editor,draft:{amount:{t:'num',v:NaN}}}})).toThrow()
 expect(()=>readComposition({...c,editor:{...c.editor,draftSound:{feature:'hits',depth:.5,enabled:true,gesture:{attack:-1}}}})).toThrow()
})
