import type { EffectDefinition } from '@/effects-contract'
import { runPreview } from './previewWorker'

/** Confirm the validated definition renders before committing a private revision. */
export async function compileCandidate(definition: EffectDefinition, signal: AbortSignal): Promise<void> {
  const output = await runPreview(signal, async () => ({ job: { candidate: definition } }))
  if (!('compiled' in output) || output.compiled !== true) throw Error('Missing shader trial result.')
}
