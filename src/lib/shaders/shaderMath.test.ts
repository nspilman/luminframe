/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildEffectRecord, minimalEnvFor, parseEffectRecord } from '@/effects-contract'
import { extendEffectSampling } from '@/shaders/extendEffectSampling'
import { shaderBuilder } from '@/shaders/shaderBuilder'
import { passIsAnimated } from './animation'
import { hydrateEffectDefinition } from './customEffects'

function loadEffect(slug: string) {
  const dir = join(process.cwd(), 'effects', slug)
  const meta = JSON.parse(readFileSync(join(dir, 'effect.json'), 'utf8'))
  const body = readFileSync(join(dir, 'body.glsl'), 'utf8')
  const parsed = parseEffectRecord(buildEffectRecord(
    { ...meta, body, env: minimalEnvFor(meta.params) }, '2026-01-01T00:00:00.000Z'
  ))
  if (!parsed.ok) throw Error(parsed.errors.join(', '))
  return hydrateEffectDefinition(parsed.def)
}

const moving = ['glitch', 'liquify', 'wave']
const still = [
  'black-and-white', 'crystallize', 'dream', 'gaussian-blur', 'halftone',
  'neon-glow', 'swirl', 'vignette',
]

test.each([...moving, ...still])('%s supports the editor’s expanded sampling path', slug => {
  const effect = loadEffect(slug)
  const program = shaderBuilder({ vars: effect.declarationVars, getBody: effect.getBody })
  expect(extendEffectSampling(program).supportsExpansion).toBe(true)
  expect(passIsAnimated(effect, {})).toBe(moving.includes(slug))
})

test.each(moving)('%s at zero speed exports a still image', slug => {
  const effect = loadEffect(slug)
  expect(passIsAnimated(effect, { speed: 0 })).toBe(false)
  expect(passIsAnimated(effect, { speed: 0.1 })).toBe(true)
})

test('blur has one size and glow and vignette each have one strength', () => {
  expect(Object.keys(loadEffect('gaussian-blur').inputs).sort()).toEqual(['imageTexture', 'opacity', 'radius'])
  expect(Object.keys(loadEffect('vignette').inputs).sort()).toEqual(['imageTexture', 'opacity', 'smoothness'])
  expect(Object.keys(loadEffect('neon-glow').inputs).sort()).toEqual(['glowColor', 'glowRadius', 'imageTexture', 'opacity'])
})

const essentials = JSON.parse(readFileSync('effects/essentials.json', 'utf8'))
test.each(Object.keys(essentials))('%s works on expanded surfaces with one layer strength and correct motion', slug => {
  const effect = loadEffect(slug)
  const program = shaderBuilder({ vars: effect.declarationVars, getBody: effect.getBody })
  expect(extendEffectSampling(program).supportsExpansion).toBe(true)
  expect(Object.keys(effect.inputs).filter(key => /opacity|strength/i.test(key))).toEqual(['opacity'])
  expect(passIsAnimated(effect, effect.defaultValues)).toBe(slug === 'slow-zoom')
  expect(passIsAnimated(effect, { ...effect.defaultValues, speed: 0 })).toBe(false)
})
