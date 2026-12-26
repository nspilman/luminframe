// Only explicitly reviewed inputs are eligible for account publication.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ShaderType } from '../src/types/shader'
import { isEffectCategory } from '../src/lib/shaders/catalog'
import { officialRecipeKey, slugForEffectKey } from '../src/lib/shaders/toEffectDefinition'
import { EFFECT_SLUG_PATTERN, LUMINFRAME_DID, EFFECT_COLLECTION, buildEffectRecord, minimalEnvFor, parseEffectRecord } from '../src/effects-contract'
import { controlLabelErrors } from '../src/effects-contract/controlLabels'

export const reviewed = {
  blackAndWhite: 'bafyreigz6gtehb3izkpiipnr5apw7f4n4fer2b2fj6si6tcekva43bphfe',
  blend: 'bafyreiguf6z64z7vghxolgecymygaicnw2lru6zuyoqzgvw5wkqqnmq7pi',
  colorTint: 'bafyreialq65anmndnrkhwdarklkkgoetrpg72grnfxhkhftjh5xwomyywq',
  crystallize: 'bafyreicutfwezkjwj67wegxbiq3v4ngupapnckjh4vvwacih6kvltqmlfe',
  dream: 'bafyreiepqb3onaqg3acjzwv2ohm6n5my6cebstwvhxkn5xzqtqmq3pg3yu',
  gaussianBlur: 'bafyreibdns3neaj74npo4btiwpyddghxs2c3zlvypx5qlgavoq5vid56ie',
  glitch: 'bafyreidxxibcpddvi4n3hhhwjhpdd6j5os4b7lpo45hs3z2li5at5lj4xq',
  halftone: 'bafyreihksn5backtldq37ojm7vhnub2jn4vzsfrlrbbin6rssyqmjqfq6m',
  liquify: 'bafyreiabxo5pjlze4nik5pg5huvqnz5tnb5e7gkjmiifwnixf43n7qicuu',
  neonGlow: 'bafyreihqlhd5mcd4je247ul4ljgbkbz7llia5pdq6smxr6wyrsmngdp4ee',
  sepia: 'bafyreifdgzvshu2naqjdyenxzpvjzsnlstcxv24ofka3o44e2kbgdwnylm',
  swirl: 'bafyreicj2uztim5wf4wsxkeptr5o4wq3q6mwcaflghe5fqenidi6tvazle',
  vignette: 'bafyreiefqid3jvjlkxsjmdojvyf2xv7gb2envjxwpbfsts6xgzas34dxny',
  wave: 'bafyreihxdtlvljocqdcxsgoqbcohzml36m24lfg4akw6fwcyowhfl474wq',
} satisfies Partial<Record<ShaderType, string>>

function readSource(folder: string, target: string, createdAt: string) {
  const read = (file: string) => readFileSync(join('effects', folder, file), 'utf8')
  const meta = JSON.parse(read('effect.json'))
  if (meta.slug !== target) throw Error('Expected slug ' + target + ' in ' + folder)
  const value = buildEffectRecord({
    ...meta, env: minimalEnvFor(meta.params), body: read('body.glsl'),
  }, createdAt)
  const parsed = parseEffectRecord(value)
  const errors = parsed.ok ? controlLabelErrors(parsed.def.params) : parsed.errors
  if (errors.length) throw Error(target + ' ' + errors.join(', '))
  return value
}

export function revisionSources(createdAt: string) {
  return (Object.keys(reviewed) as (keyof typeof reviewed)[]).map(base => {
    const slug = slugForEffectKey(base)
    const target = slugForEffectKey(base + 'V2')
    return { slug, cid: reviewed[base], target, value: readSource(slug, target, createdAt) }
  })
}

export function essentialSources(createdAt: string) {
  const manifest = JSON.parse(readFileSync('effects/essentials.json', 'utf8'))
  return Object.entries(manifest).map(([target, family]) => {
    if (!EFFECT_SLUG_PATTERN.test(target) || officialRecipeKey(`at://${LUMINFRAME_DID}/${EFFECT_COLLECTION}/${target}`)) {
      throw Error('Expected a new effect slug, got ' + target)
    }
    if (typeof family !== 'string' || !isEffectCategory(family)) throw Error('Unknown family for ' + target)
    return { target, family, value: readSource(target, target, createdAt) }
  })
}
