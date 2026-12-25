import { isTrackId, trackQuery } from '@/domain/audio/TrackId';
import { transientSensitivity } from './onsets/settings';
import { ageOfLastHit, hitEnvelope } from '@/domain/audio/HitTimeline';
import { soundDebug } from '@/infrastructure/diagnostics/SoundDebug';
import { SoundAnalysis, zeroRaw, zeroSignals, clamp01, SOUND_CALIBRATION } from '@/domain/audio/SoundAnalysis';
import { ListeningScope, SettingOrigin, SoundSessionPort, initialSoundSnapshot, clampPlaybackPosition } from '@/application/ports/SoundSessionPort';
declare const __PLYR_API_BASE__: string;
const PREFERENCES_KEY = 'luminframe.sound.preferences.v1';
const VOLUME_SMOOTHING_SECONDS = 0.03;
const API = typeof __PLYR_API_BASE__ === 'string' ? __PLYR_API_BASE__ : 'https://api.plyr.fm';
/** Owned by the editor's sound-mode lifetime. No capture, recording, or secondary render clock. */
export class BrowserSoundSession implements SoundSessionPort {
    private state = initialSoundSnapshot();
    private context?: AudioContext;
    private media?: HTMLAudioElement;
    private output?: GainNode;
    private mediaNode?: MediaElementAudioSourceNode;
    private stereo?: GainNode;
    private analysisSink?: GainNode;
    private splitter?: ChannelSplitterNode;
    private analysers: AnalyserNode[] = [];
    private meter?: SoundAnalysis;
    private request?: AbortController;
    private hitRequest?: AbortController;
    private hitSensitivityTimer?: ReturnType<typeof setTimeout>;
    private hits: number[] = [];
    private lowHits: number[] = [];
    private searchRequest?: AbortController;
    private playRequested = false;
    private transportGeneration = 0;
    private searchGeneration = 0;
    private disposed = false;
    private lastRead = -1;
    private debugAccentPeak = 0;
    private lastWall = 0;
    private waves = [new Float32Array(2048), new Float32Array(2048)];
    private spectra = [new Float32Array(1024), new Float32Array(1024)];
    private onPageHide = () => this.dispose();
    private readonly defaults: Pick<typeof this.state, 'volume' | 'sensitivity' | 'hitSensitivity'>;
    constructor(private readonly scope: ListeningScope = 'editor') {
        this.restorePreferences();
        const { volume, sensitivity, hitSensitivity } = this.state;
        this.defaults = { volume, sensitivity, hitSensitivity };
        window.addEventListener('pagehide', this.onPageHide);
    }
    private restorePreferences() {
        try {
            const saved = JSON.parse(localStorage.getItem(PREFERENCES_KEY) || 'null');
            if (!saved || typeof saved !== 'object') return;
            if (typeof saved.volume === 'number' && Number.isFinite(saved.volume) && saved.volume >= 0 && saved.volume <= 1) {
                this.state.volume = saved.volume;
            }
            this.state.hitSensitivity = transientSensitivity(saved.hitSensitivity);
            if (typeof saved.sensitivity === 'number' && Number.isFinite(saved.sensitivity) && saved.sensitivity >= .25 && saved.sensitivity <= 4) {
                this.state.sensitivity = saved.sensitivity;
            }
        } catch {
            // Unavailable or malformed local storage must never prevent listening.
        }
    }
    // Changing volume after opening a project must never persist that project's calibration.
    private remember(key: keyof typeof this.defaults, origin: SettingOrigin = 'control') {
        if (this.scope === 'viewer' || origin === 'project') return;
        this.defaults[key] = this.state[key];
        try {
            localStorage.setItem(PREFERENCES_KEY, JSON.stringify(this.defaults));
        } catch {
            // Private or quota-limited storage: retain settings for this session.
        }
    }
    private setup() {
        if (this.disposed)
            throw new Error('This sound session has ended.');
        if (this.context)
            return;
        this.context = new AudioContext();
        this.meter = new SoundAnalysis(this.context.sampleRate);
        this.output = this.context.createGain();
        this.output.gain.value = this.state.volume;
        this.output.connect(this.context.destination);
        // Explicit speaker upmix duplicates mono before splitting; multichannel follows Web Audio stereo speaker downmix.
        this.stereo = this.context.createGain();
        this.stereo.channelCount = 2;
        this.stereo.channelCountMode = 'explicit';
        this.stereo.channelInterpretation = 'speakers';
        this.splitter = this.context.createChannelSplitter(2);
        this.stereo.connect(this.splitter);
        // Keep the analysis branch connected to an actively pulled destination.
        // Its permanently muted sink cannot duplicate or alter audible playback.
        this.analysisSink = this.context.createGain();
        this.analysisSink.gain.value = 0;
        this.analysisSink.connect(this.context.destination);
        this.analysers = [0, 1].map(channel => {
            const a = this.context!.createAnalyser();
            a.fftSize = SOUND_CALIBRATION.fftSize;
            a.smoothingTimeConstant = 0;
            this.splitter!.connect(a, channel);
            a.connect(this.analysisSink!);
            return a;
        });
        this.context.onstatechange = () => {
            soundDebug.event('audio-event', { event: 'context-state', state: this.context?.state });
            if (this.context?.state !== 'running')
                this.state.validity = 'suspended';
        };
    }
    setHitSensitivity(value: number, origin?: SettingOrigin) {
        if (this.disposed) return;
        const next = transientSensitivity(value);
        if (next === this.state.hitSensitivity) return;
        this.state.hitSensitivity = next;
        this.remember('hitSensitivity', origin);
        clearTimeout(this.hitSensitivityTimer);
        if (!this.media?.src) return;
        this.hitRequest?.abort();
        this.hits = []; this.lowHits = [];
        this.state.hitCount = 0; this.state.lowHitCount = 0;
        this.state.analyzedUntil = 0; this.state.analysisCoverage = 'pending';
        this.state.hitAnalysis = 'Updating transient sensitivity…';
        this.reset();
        const media = this.media;
        this.hitSensitivityTimer = setTimeout(() => {
            if (!this.disposed && this.media === media) this.analyzeHits(media);
        }, 400);
    }
    private analyzeHits(media: HTMLAudioElement) {
        this.hitRequest?.abort();
        this.hitRequest = new AbortController();
        const hitSignal = this.hitRequest.signal;
        const current = () => !this.disposed && this.media === media && !hitSignal.aborted;
        const sensitivity = this.state.hitSensitivity;
        this.hits = []; this.lowHits = [];
        this.state.hitCount = 0; this.state.lowHitCount = 0;
        this.reset();
        this.state.hitAnalysis = 'Preparing local hit detection…';
        this.state.analyzedUntil = 0; this.state.analysisCoverage = 'pending';
        void import('./onsets/OnsetClient').then(({ analyzeSong }) => analyzeSong(media.src, hitSignal, (message, partial) => {
            if (current()) {
                this.state.hitAnalysis = message;
                if (partial) {
                    this.state.analyzedUntil = partial.analyzedUntil;
                    this.hits = partial.hits; this.lowHits = partial.lowHits;
                    this.state.hitCount = this.hits.length; this.state.lowHitCount = this.lowHits.length;
                    soundDebug.event('detector-progress', { analyzedUntil: partial.analyzedUntil, playhead: media.currentTime, hits: this.hits.length, lowHits: this.lowHits.length });
                }
            }
        }, sensitivity)).then(result => {
            if (!current() || hitSignal.aborted) return;
            this.state.analyzedUntil = result.analyzedUntil;
            this.hits = result.hits; this.lowHits = result.lowHits;
            this.state.hitCount = this.hits.length; this.state.lowHitCount = this.lowHits.length;
            this.state.hitAnalysis = 'SuperFlux ready';
            soundDebug.event('detector', { engine: 'Essentia.js 0.1.3 SuperFlux', hitSensitivity: sensitivity, elapsedMs: result.elapsedMs,
                hits: this.hits.length, lowHits: this.lowHits.length, firstLowHits: this.lowHits.slice(0, 20) });
        }).catch(error => {
            if (current() && !hitSignal.aborted) {
                this.state.analysisCoverage = 'unavailable';
                this.state.hitAnalysis = `Hit detection unavailable: ${String(error instanceof Error ? error.message : error)}`;
                soundDebug.event('detector-error', { message: this.state.hitAnalysis });
            }
        });
    }
    private reset() {
        this.meter?.reset();
        this.state.signals = zeroSignals();
        this.state.raw = zeroRaw();
        this.lastRead = -1;
        this.lastWall = 0;
    }
    private releaseMedia() {
        this.playRequested = false;
        clearTimeout(this.hitSensitivityTimer);
        this.hitRequest?.abort();
        this.hitRequest = undefined;
        this.state.analyzedUntil = 0; this.state.analysisCoverage = 'unavailable';
        this.hits = []; this.lowHits = [];
        this.state.hitAnalysis = ''; this.state.hitCount = 0; this.state.lowHitCount = 0;
        this.request?.abort();
        this.request = undefined;
        if (this.media) {
            this.media.onplaying = null;
            this.media.onwaiting = null;
            this.media.onstalled = null;
            this.media.onended = null;
            this.media.onerror = null;
            this.media.onseeking = null;
            this.media.onseeked = null;
            this.media.pause();
            this.media.removeAttribute('src');
            this.media.load();
        }
        this.mediaNode?.disconnect();
        this.mediaNode = undefined;
        this.media = undefined;
        this.state.playing = false;
        this.state.validity = 'unavailable';
    }
    private failure(error: unknown, generation: number) {
        if (this.disposed || generation !== this.state.generation)
            return;
        this.releaseMedia();
        this.reset();
        // A released media element can only be retried via a fresh lookup.
        this.state.trackUrl = '';
        this.state.title = '';
        this.state.artist = '';
        this.state.status = 'error';
        this.state.error = error instanceof Error ? error.message : 'Could not play this track.';
    }
    async search(query: string) {
        this.searchRequest?.abort();
        const generation = ++this.searchGeneration;
        query = query.trim().slice(0, 100);
        this.state.results = [];
        this.state.searchMessage = '';
        this.state.searching = false;
        if (this.disposed || !query) {
            if (!query)
                this.state.searchMessage = 'Enter a song or artist to search plyr.';
            return;
        }
        this.searchRequest = new AbortController();
        this.state.searching = true;
        try {
            const response = await fetch(`${API}/xrpc/fm.plyr.unspecced.search?q=${encodeURIComponent(query)}&types=track`, {
                signal: this.searchRequest.signal
            });
            if (!response.ok)
                throw new Error('Search is unavailable. Try again.');
            const data = await response.json();
            if (this.disposed || generation !== this.searchGeneration)
                return;
            const results = data.data ?? data.results;
            this.state.results = (Array.isArray(results) ? results : []).flatMap((item: any) => {
                const id = isTrackId(item?.id) ? item.id : String(item?.legacy_id ?? item?.id);
                if (item?.type !== 'track' || !isTrackId(id)) return [];
                const artist = item.owner?.display_name || item.owner?.handle || item.artist_display_name || item.artist_handle;
                return [{id, title: String(item.title || 'Untitled'), artist: String(artist || 'Unknown artist')}];
            }).slice(0,24);
            this.state.searchMessage = this.state.results.length ? '' : 'No tracks found. Try another search.';
        }
        catch (error) {
            if (!this.disposed && generation === this.searchGeneration && (error as Error).name !== 'AbortError')
                this.state.searchMessage = (error as Error).message;
        }
        finally {
            if (generation === this.searchGeneration)
                this.state.searching = false;
        }
    }
    async playTrack(id: string | number) {
        if (this.disposed)
            return;
        const transport = ++this.transportGeneration;
        const generation = ++this.state.generation;
        this.releaseMedia();
        this.reset();
        this.state.status = 'loading';
        this.state.error = '';
        this.state.position = 0;
        this.state.duration = 0;
        this.state.title = '';
        this.state.artist = '';
        this.state.trackUrl = '';
        try {
            this.setup();
            await this.context!.resume(); // Called synchronously in the selection gesture.
            if (this.disposed || generation !== this.state.generation)
                return;
            this.request = new AbortController();
            const response = await fetch(`${API}/xrpc/fm.plyr.unspecced.getTrack?${trackQuery(String(id))}`, {
                signal: this.request.signal
            });
            if (!response.ok)
                throw new Error('This track is unavailable. Choose another song.');
            const data = await response.json();
            if (this.disposed || generation !== this.state.generation)
                return;
            const source = data.media?.origins?.find((origin: any) =>
                typeof origin?.url === 'string' && /^https:\/\/(audio|media)\.plyr\.fm\//.test(origin.url)
            )?.url;
            if (data.access?.visibility !== 'public' || data.access.gate || !source)
                throw new Error('This track is restricted. Choose a public song.');
            const media = new Audio();
            for (const event of ['loadstart', 'loadedmetadata', 'canplay', 'playing', 'pause', 'waiting', 'stalled', 'ended', 'error', 'seeking', 'seeked']) {
                media.addEventListener(event, () => soundDebug.event('audio-event', { event, generation, position: media.currentTime, paused: media.paused, readyState: media.readyState, networkState: media.networkState, errorCode: media.error?.code }));
            }
            this.media = media;
            media.crossOrigin = 'anonymous';
            media.preload = 'auto';
            const current = () => !this.disposed && this.media === media && generation === this.state.generation;
            media.onplaying = () => {
                if (current() && this.playRequested) {
                    this.state.status = 'playing';
                    this.state.playing = true;
                }
            };
            const buffering = () => {
                if (current()) {
                    this.state.status = 'buffering';
                    this.state.playing = false;
                    this.state.validity = 'unavailable';
                }
            };
            media.onwaiting = buffering;
            media.onstalled = () => {
                if (media.readyState < 3)
                    buffering();
            };
            media.onended = () => {
                if (current()) {
                    this.state.status = 'ended';
                    this.state.playing = false;
                    this.state.validity = 'unavailable';
                }
            };
            media.onerror = () => {
                if (current())
                    this.failure(new Error('Audio could not load. The stream may be unavailable or blocked by its access policy.'), generation);
            };
            media.onseeking = () => {
                if (current()) {
                    this.reset();
                    buffering();
                }
            };
            media.onseeked = () => {
                if (current()) {
                    this.reset();
                    this.state.playing = !media.paused;
                    this.state.status = media.paused ? 'paused' : 'playing';
                }
            };
            this.mediaNode = this.context!.createMediaElementSource(media);
            this.mediaNode.connect(this.output!);
            this.mediaNode.connect(this.stereo!);
            media.src = source;
            this.analyzeHits(media);
            this.playRequested = true;
            await media.play();
            if (!current() || transport !== this.transportGeneration) {
                media.pause();
                return;
            }
            // Metadata alone cannot confirm a track. Publish identity only once playback starts.
            this.state.title = String(data.metadata?.title || 'Untitled');
            this.state.artist = String(data.metadata?.artist_name || data.artist?.profile?.display_name || data.artist?.profile?.handle || 'Unknown artist');
            this.state.trackUrl = 'https://plyr.fm/track/' + encodeURIComponent(String(id));
            this.state.status = 'playing';
            this.state.playing = true;
        }
        catch (error) {
            if (transport === this.transportGeneration)
                this.failure(error, generation);
        }
    }
    pause() {
        this.playRequested = false;
        ++this.transportGeneration;
        if (this.state.status === 'loading') {
            ++this.state.generation;
            this.releaseMedia();
            this.reset();
        }
        else
            this.media?.pause();
        this.state.playing = false;
        this.state.status = 'paused';
        this.state.validity = 'unavailable';
    }
    async resume() {
        const media = this.media;
        if (!media || this.disposed)
            return;
        this.playRequested = true;
        const generation = this.state.generation, transport = ++this.transportGeneration;
        try {
            await this.context?.resume();
            if (this.disposed || transport !== this.transportGeneration || media !== this.media)
                return;
            await media.play();
            if (this.disposed || transport !== this.transportGeneration || media !== this.media) {
                media.pause();
                return;
            }
            this.state.playing = true;
            this.state.status = 'playing';
        }
        catch (error) {
            if (transport === this.transportGeneration)
                this.failure(error, generation);
        }
    }
    seek(position: number) {
        const media = this.media;
        if (this.disposed || !media || !Number.isFinite(position) || media.readyState < 1) return;
        const next = clampPlaybackPosition(position, media.duration);
        try {
            media.currentTime = next;
            this.state.position = next;
        } catch {
            // A stream can lose its metadata while buffering; the next snapshot will recover.
        }
    }
    stop() {
        ++this.transportGeneration;
        ++this.state.generation;
        this.releaseMedia();
        this.reset();
        this.state.status = 'idle';
        this.state.title = '';
        this.state.artist = '';
        this.state.trackUrl = '';
        this.state.position = 0;
        this.state.duration = 0;
        this.state.error = '';
    }
    setVolume(value: number) {
        this.state.volume = clamp01(value);
        if (this.output && this.context) {
            this.output.gain.setTargetAtTime(this.state.volume, this.context.currentTime, VOLUME_SMOOTHING_SECONDS);
        }
        this.remember('volume');
    }
    setSensitivity(value: number, origin?: SettingOrigin) {
        this.state.sensitivity = Number.isFinite(value) ? Math.max(.25, Math.min(4, value)) : 1;
        this.remember('sensitivity', origin);
    }
    sample() {
        const wall = performance.now();
        if (wall - this.lastRead < 8)
            return this.state.signals;
        this.lastRead = wall;
        const dt = this.lastWall ? Math.max(0, (wall - this.lastWall) / 1000) : 1 / 60;
        this.lastWall = wall;
        const valid = this.state.playing && this.context?.state === 'running' && !!this.media && !this.media.seeking && this.media.readyState >= 3;
        this.state.validity = valid ? 'valid' : this.context && this.context.state !== 'running' ? 'suspended' : 'unavailable';
        if (valid && this.meter) {
            for (let i = 0; i < 2; i++) {
                this.analysers[i].getFloatTimeDomainData(this.waves[i]);
                this.analysers[i].getFloatFrequencyData(this.spectra[i]);
            }
            this.state.raw = this.meter.measure(this.waves[0], this.waves[1], this.spectra[0], this.spectra[1]);
        }
        if (!valid)
            this.state.raw = zeroRaw();
        if (this.meter)
            this.state.signals = this.meter.smooth(dt, !!valid, this.state.sensitivity);
        // Align precomputed events to audible output when the browser exposes its output clock.
        let outputLag = 0;
        if (this.context?.getOutputTimestamp) {
            const stamp = this.context.getOutputTimestamp();
            if (stamp.contextTime && stamp.performanceTime) outputLag = Math.max(0, Math.min(.5,
                this.context.currentTime - (stamp.contextTime + (wall - stamp.performanceTime) / 1000)));
        }
        const time = (this.media?.currentTime ?? 0) - outputLag;
        if (this.state.analysisCoverage !== 'unavailable') this.state.analysisCoverage = (this.state.analyzedUntil ?? 0) > time ? 'ready' : 'pending';
        const covered = this.state.analysisCoverage === 'ready';
        const hitAge = valid && covered ? ageOfLastHit(this.hits, time) : Infinity;
        const lowHitAge = valid && covered ? ageOfLastHit(this.lowHits, time) : Infinity;
        Object.assign(this.state.signals, { hitAge, lowHitAge, hits: hitEnvelope(hitAge), accents: hitEnvelope(lowHitAge) });
        this.state.audioTime = this.context?.currentTime || 0;
        if (soundDebug.enabled) this.debugAccentPeak = Math.max(this.debugAccentPeak, this.state.signals.accents);
        if (soundDebug.due('audio')) { soundDebug.event('audio', {
            accentPeakSinceSample: this.debugAccentPeak,
            generation: this.state.generation, sequence: this.state.sequence,
            status: this.state.status, playing: this.state.playing, requested: this.playRequested,
            validity: this.state.validity, contextState: this.context?.state, audioTime: this.state.audioTime,
            sampleRate: this.context?.sampleRate, mediaTime: this.media?.currentTime,
            paused: this.media?.paused, readyState: this.media?.readyState, networkState: this.media?.networkState,
            seeking: this.media?.seeking, errorCode: this.media?.error?.code,
            visibility: document.visibilityState, volume: this.state.volume, sensitivity: this.state.sensitivity, hitSensitivity: this.state.hitSensitivity,
            detector: this.state.hitAnalysis, hitCount: this.hits.length, lowHitCount: this.lowHits.length, outputLag, analyserCount: this.analysers.length, raw: this.state.raw, signals: this.state.signals,
        });
        this.debugAccentPeak = 0; }
        this.state.sequence++;
        return this.state.signals;
    }
    snapshot() {
        this.sample();
        this.state.position = this.media?.currentTime || 0;
        this.state.duration = Number.isFinite(this.media?.duration) ? this.media!.duration : 0;
        return {
            ...this.state, signals: {
                ...this.state.signals
            }, raw: {
                ...this.state.raw, bandPower: {
                    ...this.state.raw.bandPower
                }
            }, results: [...this.state.results]
        };
    }
    dispose() {
        if (this.disposed)
            return;
        this.stop();
        this.disposed = true;
        this.searchRequest?.abort();
        ++this.searchGeneration;
        this.state.searching = false;
        this.analysers.forEach(a => a.disconnect());
        this.splitter?.disconnect();
        this.stereo?.disconnect();
        this.analysisSink?.disconnect();
        this.output?.disconnect();
        if (this.context) {
            this.context.onstatechange = null;
            void this.context.close().catch(() => {
            });
        }
        window.removeEventListener('pagehide', this.onPageHide);
    }
}
