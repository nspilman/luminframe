import type { ShaderType } from '../../types/shader.ts'

// These short aliases already occur in published recipes. Future effects
// use their full AT-URI and need no client-side registration.
export const versionedAliases = [
  'blackAndWhite', 'blend', 'colorTint', 'crystallize', 'dream', 'gaussianBlur', 'glitch',
  'halftone', 'liquify', 'neonGlow', 'sepia', 'swirl', 'vignette', 'wave',
] as const satisfies readonly ShaderType[]

const originals = new Map<string, ShaderType>(versionedAliases.map(key => [key + 'V2', key]))

export function originalKey(key: string): string {
  return originals.get(key) ?? key
}
