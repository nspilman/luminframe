import { validateDraftDef } from './effectDraftValidation'
import { checkEffectCompiles, compileErrors } from './shaders/compileCheck'
import { EffectDefinition, buildEffectRecord, parseEffectRecord } from '@/effects-contract'

const validDef: EffectDefinition = {
  name: 'Invert',
  env: 1,
  params: [{ type: 'range', name: 'amount', label: 'Amount', default: 1, min: 0, max: 1, step: 0.01 }],
  body: 'void main() { gl_FragColor = vec4(1.0 - texture2D(imageTexture, vUv).rgb * amount, 1.0); }',
}

describe('validateDraftDef', () => {
  it('a sound draft → effect, no errors', () => {
    const result = validateDraftDef(validDef, () => ({ status: 'ok' }))
    expect(result.grammarErrors).toEqual([])
    expect(result.effect?.name).toBe('Invert')
  })

  it('keeps ambiguous legacy records readable but rejects publishing a draft with those labels', () => {
    const def = { ...validDef, params: [
      ...validDef.params,
      { ...validDef.params[0], name: 'other', label: '  AMOUNT  ' },
      { ...validDef.params[0], name: 'blend', label: ' overall   STRENGTH' },
    ] }
    expect(parseEffectRecord(buildEffectRecord(def, '2026-01-01T00:00:00Z')).ok).toBe(true)
    const compile = jest.fn()
    const result = validateDraftDef(def, compile)
    expect(result.grammarErrors).toEqual([expect.stringMatching(/other.*amount/), expect.stringMatching(/blend.*built-in/)])
    expect(result.effect).toBeNull()
    expect(compile).not.toHaveBeenCalled()
  })

  it('grammar violations → all reported, compiler never consulted', () => {
    const compile = jest.fn()
    const result = validateDraftDef({ ...validDef, name: '', body: 'void main() { }' }, compile)
    expect(result.grammarErrors.length).toBeGreaterThan(1)
    expect(result.compile).toBeNull()
    expect(compile).not.toHaveBeenCalled()
  })

  it('compile failure → no effect, log carried', () => {
    const result = validateDraftDef(validDef, () => ({ status: 'failed', log: 'ERROR: 0:9: boom' }))
    expect(result.effect).toBeNull()
    expect(result.compile).toEqual({ status: 'failed', log: 'ERROR: 0:9: boom' })
  })

  it('compile unavailable counts as a pass', () => {
    // Pins the degrade path: no WebGL (jsdom/CI) must not report a broken draft.
    const result = validateDraftDef(validDef, () => ({ status: 'unavailable' }))
    expect(result.effect).not.toBeNull()
  })
})

describe('author-facing compile errors', () => {
  function errors(body: string) {
    let lines: string[] = []
    const gl = {
      createShader: () => ({}), deleteShader: jest.fn(), compileShader: jest.fn(),
      getShaderParameter: () => false,
      shaderSource: (_: unknown, source: string) => { lines = source.split('\n') },
      getShaderInfoLog: () => [
        'WARNING: 0:2: extension',
        'ERROR: 0:2: preamble',
        'ERROR: 0:' + (lines.findIndex(line => line.includes('missingControl')) + 1) + ': unknown input',
        'ERROR: 0:' + lines.length + ': wrapper',
      ].join('\n'),
    }
    const result = validateDraftDef({ ...validDef, body }, effect =>
      checkEffectCompiles(effect, gl as unknown as WebGL2RenderingContext))
    expect(gl.deleteShader).toHaveBeenCalledTimes(1)
    return compileErrors(result.compile)
  }

  it('locates errors against the actual submitted code and excludes generated lines', () => {
    expect(errors('void main() {\n\n  gl_FragColor = vec4(missingControl);\n}')).toEqual([
      { bodyLine: null, message: 'preamble' },
      { bodyLine: 3, message: 'unknown input' },
      { bodyLine: null, message: 'wrapper' },
    ])
  })

  it('avoids guessing locations when rewriting the entry point changes line counts', () => {
    expect(errors('void\nmain() { gl_FragColor = vec4(missingControl); }')[1].bodyLine).toBeNull()
  })

  it('keeps unstructured driver messages visible', () => {
    expect(compileErrors({ status: 'failed', log: 'Compiler unavailable' })).toEqual([
      { bodyLine: null, message: 'Compiler unavailable' },
    ])
  })
})
