import type { EffectRegistry, ShaderType } from '@/types/shader'

// Only replace a reviewed revision in the picker. New records from the
// curator and unrelated authors remain authoritative. Both keys resolve.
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

export type RevisedType = keyof typeof reviewed
const originals = new Map(Object.keys(reviewed).map(key => [key + 'V2', key as RevisedType]))

export function originalKey(key: string): string {
  return originals.get(key) ?? key
}

export function pickerKey(key: string, available: EffectRegistry): string {
  const base = originalKey(key)
  const preferred = available[base]?.preferredKey
  return preferred && available[preferred] ? preferred : base
}
