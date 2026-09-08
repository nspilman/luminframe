import { parse, generate } from '@shaderfrog/glsl-parser/index.js'
import { visit } from '@shaderfrog/glsl-parser/ast/index.js'

export interface EffectSurfaceProgram {
  fragmentShader: string
  supportsExpansion: boolean
  reason?: string
}

/** Surface contract v1: photo UVs, edge continuation, and explicit image/history samplers.
 * The established GLSL parser resolves lexical scope. Unsupported legacy programs
 * retain their original shader and render within the photo rectangle.
 */
export function extendEffectSampling(shader: string): EffectSurfaceProgram {
  const fallback = (reason:string) => ({fragmentShader:shader,supportsExpansion:false,reason})
  try {
    const ast = parse(shader, {quiet:true})
    const globals = ast.scopes[0].bindings
    const uv = globals.vUv
    if (!uv) return fallback('No photo coordinate binding')
    const reserved = ['lfEffectUV','lfCanvasScale','lfCanvasOffset','lfExpanded','lfInputIsSurface','lfSampleImage','lfSampleHistory','lfSampleBounds']
    if (ast.scopes.some(scope=>reserved.some(name=>scope.bindings[name] || scope.functions[name]))) return fallback('Reserved surface interface name')
    let unsupported = false
    const consumed = new Set<unknown>()
    visit(ast, {
      preprocessor: {enter(){unsupported=true}},
      function_call: {enter({node}) {
        const first = node.args?.[0]
        if (!first || first.type !== 'identifier') return
        const source = ['imageTexture','prevFrame'].find(name=>globals[name]?.references.includes(first))
        if (!source) return
        if (node.identifier.type !== 'identifier' || node.identifier.identifier !== 'texture2D') { unsupported=true; return }
        node.identifier.identifier = source === 'imageTexture' ? 'lfSampleImage' : 'lfSampleHistory'
        consumed.add(first)
      }},
    })
    for (const name of ['imageTexture','prevFrame']) {
      const binding=globals[name]
      if (binding?.references.some(ref=>ref!==binding.declaration && !consumed.has(ref))) unsupported=true
    }
    if (unsupported) return fallback('Legacy sampling or preprocessing needs image-bounded rendering')
    for (const ref of uv.references) if (ref!==uv.declaration && ref.type==='identifier') ref.identifier='lfEffectUV'
    // The varying stays named vUv; only references resolved to that global change.
    ast.program = ast.program.filter(statement => {
      if (statement.type !== 'declaration_statement' || statement.declaration.type !== 'declarator_list') return true
      const declarations = statement.declaration.declarations
      if (!declarations.some(decl=>decl.identifier===uv.declaration)) return true
      if (declarations.length !== 1) { unsupported=true; return true }
      return false
    })
    if (unsupported) return fallback('Combined photo coordinate declaration')
    const body = generate(ast)
    return {supportsExpansion:true,fragmentShader: `
varying vec2 vUv;
uniform vec2 lfCanvasScale;
uniform vec2 lfCanvasOffset;
// Continue the displacement at the nearest photo edge instead of evaluating
// nonlinear effects arbitrarily far outside their authored coordinate domain.
#define lfEffectUV (lfExpanded ? clamp(vUv, vec2(0.0), vec2(1.0)) : vUv)
uniform bool lfExpanded;
uniform bool lfInputIsSurface;
vec4 lfSampleBounds(sampler2D tex, vec2 photoUV, bool surface, float bias) {
  if (!lfExpanded) return texture2D(tex, photoUV, bias);
  photoUV += vUv - clamp(vUv, vec2(0.0), vec2(1.0));
  vec2 uv = surface ? (photoUV + lfCanvasOffset) / lfCanvasScale : photoUV;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec4(0.0);
  return texture2D(tex, uv, bias);
}
vec4 lfSampleImage(sampler2D tex, vec2 uv, float bias) { return lfSampleBounds(tex, uv, lfInputIsSurface, bias); }
vec4 lfSampleImage(sampler2D tex, vec2 uv) { return lfSampleImage(tex, uv, 0.0); }
vec4 lfSampleHistory(sampler2D tex, vec2 uv, float bias) { return lfSampleBounds(tex, uv, true, bias); }
vec4 lfSampleHistory(sampler2D tex, vec2 uv) { return lfSampleHistory(tex, uv, 0.0); }
${body}`}
  } catch {
    return fallback('Shader syntax outside the supported surface interface')
  }
}
