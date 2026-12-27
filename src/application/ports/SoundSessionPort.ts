import { LISTENING_DEFAULTS, type ListeningPreferences } from '@/domain/audio/ListeningSettings';
import type { TrackMetadata } from './TrackCatalogPort';
import { SoundRaw, SoundSignals, zeroRaw, zeroSignals } from '@/domain/audio/SoundAnalysis';
export type { SoundSignals } from '@/domain/audio/SoundAnalysis';
export type SoundTrack = Pick<TrackMetadata, 'id' | 'title' | 'artist' | 'access'>;
export interface SoundSample extends SoundSignals {
    /** Position in seconds used for this sample's hit ages, absent without a confirmed track. */
    playhead?: number;
}
/** Durable musical choice; playback and analysis state are intentionally absent. */
export interface SoundSelection extends ListeningPreferences {
    trackUrl: string;
    title: string;
    artist: string;
}
export interface SoundSnapshot extends SoundSelection {
    signals: SoundSample;
    raw: SoundRaw;
    status: 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error';
    validity: 'unavailable' | 'valid' | 'suspended';
    /** Pause remains available from the start of lookup through any buffering. */
    playRequested: boolean;
    playing: boolean;
    position: number;
    duration: number;
    /** The submitted query that owns results, progress and feedback. */
    searchQuery: string;
    results: SoundTrack[];
    searching: boolean;
    searchMessage: string;
    error: string;
    audioTime: number;
    sequence: number;
    generation: number;
    hitAnalysis?: string;
    analyzedUntil?: number;
    analysisCoverage?: 'pending' | 'ready' | 'unavailable';
    hitCount?: number;
    lowHitCount?: number;
}
export type ListeningScope = 'editor' | 'viewer';
export type SettingOrigin = 'control' | 'project';

export interface SoundSessionPort {
    search(query: string): Promise<void>;
    playTrack(id: string | number): Promise<void>;
    pause(): void;
    resume(): Promise<void>;
    /** Move the playhead without changing whether the track is playing. */
    seek(position: number): void;
    stop(): void;
    setVolume(volume: number): void;
    setSensitivity(sensitivity: number, origin?: SettingOrigin): void;
    setHitSensitivity(sensitivity: number, origin?: SettingOrigin): void;
    sample(): SoundSample;
    snapshot(): SoundSnapshot;
    dispose(): void;
}

/** Keep transport controls finite and inside the known media duration. */
export function clampPlaybackPosition(position: number, duration: number): number {
    if (!Number.isFinite(position)) return 0;
    if (!Number.isFinite(duration) || duration <= 0) return Math.max(0, position);
    return Math.max(0, Math.min(duration, position));
}

export const initialSoundSelection = (): SoundSelection => ({
    trackUrl: '', title: '', artist: '', ...LISTENING_DEFAULTS,
});

export const initialSoundSnapshot = (): SoundSnapshot => ({
    ...initialSoundSelection(),
    playRequested: false, playing: false, status: 'idle', validity: 'unavailable',
    signals: zeroSignals(), raw: zeroRaw(), position: 0, duration: 0, audioTime: 0,
    searchQuery: '', results: [], searching: false, searchMessage: '', error: '',
    sequence: 0, generation: 0,
});

export function soundSelection(snapshot: SoundSnapshot): SoundSelection {
    return {
        trackUrl: snapshot.trackUrl,
        title: snapshot.title,
        artist: snapshot.artist,
        volume: snapshot.volume,
        sensitivity: snapshot.sensitivity,
        hitSensitivity: snapshot.hitSensitivity,
    };
}
