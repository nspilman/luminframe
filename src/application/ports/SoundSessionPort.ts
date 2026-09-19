import { SoundRaw, SoundSignals, zeroRaw, zeroSignals } from '@/domain/audio/SoundAnalysis';
export type { SoundSignals } from '@/domain/audio/SoundAnalysis';
export interface SoundTrack {
    id: string;
    title: string;
    artist: string;
}
export interface SoundSnapshot {
    signals: SoundSignals;
    raw: SoundRaw;
    status: 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error';
    validity: 'unavailable' | 'valid' | 'suspended';
    title: string;
    artist: string;
    trackUrl: string;
    playing: boolean;
    position: number;
    duration: number;
    results: SoundTrack[];
    searching: boolean;
    searchMessage: string;
    error: string;
    volume: number;
    sensitivity: number;
    hitSensitivity: number;
    audioTime: number;
    sequence: number;
    generation: number;
    hitAnalysis?: string;
    analyzedUntil?: number;
    analysisCoverage?: 'pending' | 'ready' | 'unavailable';
    hitCount?: number;
    lowHitCount?: number;
}
export interface SoundSessionPort {
    search(query: string): Promise<void>;
    playTrack(id: string | number): Promise<void>;
    pause(): void;
    resume(): Promise<void>;
    /** Move the playhead without changing whether the track is playing. */
    seek(position: number): void;
    stop(): void;
    setVolume(volume: number): void;
    setSensitivity(sensitivity: number): void;
    setHitSensitivity(sensitivity: number): void;
    sample(): SoundSignals;
    snapshot(): SoundSnapshot;
    dispose(): void;
}

/** Keep transport controls finite and inside the known media duration. */
export function clampPlaybackPosition(position: number, duration: number): number {
    if (!Number.isFinite(position)) return 0;
    if (!Number.isFinite(duration) || duration <= 0) return Math.max(0, position);
    return Math.max(0, Math.min(duration, position));
}

export const initialSoundSnapshot = (): SoundSnapshot => ({
    signals: zeroSignals(), raw: zeroRaw(), status: 'idle', validity: 'unavailable', title: '', artist: '', trackUrl: '', playing: false, position: 0, duration: 0, results: [], searching: false, searchMessage: '', error: '', volume: .65, sensitivity: 1, hitSensitivity: 1, audioTime: 0, sequence: 0, generation: 0
});
