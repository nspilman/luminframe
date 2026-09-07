import { SoundSessionPort } from './ports/SoundSessionPort';
import { BrowserSoundSession } from '@/infrastructure/audio/BrowserSoundSession';
/** Composition boundary: one independent lifetime per active editor sound mode. */
export function createSoundSession(): SoundSessionPort {
    return new BrowserSoundSession();
}
