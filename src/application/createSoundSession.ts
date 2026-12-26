import { ListeningScope, SoundSessionPort } from './ports/SoundSessionPort';
import { BrowserSoundSession } from '@/infrastructure/audio/BrowserSoundSession';
/** Composition boundary: one independent lifetime per active editor sound mode. */
export function createSoundSession(scope: ListeningScope = 'editor', listenerVolume?: number): SoundSessionPort {
    return new BrowserSoundSession(scope, listenerVolume);
}
