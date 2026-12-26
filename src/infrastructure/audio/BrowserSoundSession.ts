import { clampPreference, type ListeningPreferences } from '@/domain/audio/ListeningSettings';
import { MAX_TRACK_RESULTS, trackSearchTerm } from '@/domain/audio/TrackSearch';
import { createTrackCatalog, resolvePlayback } from './TrackCatalog';
import { trackUrl } from '@/domain/audio/TrackId';
import { ageOfLastHit, hitEnvelope } from '@/domain/audio/HitTimeline';
import { soundDebug } from '@/infrastructure/diagnostics/SoundDebug';
import { SoundAnalysis, zeroRaw, zeroSignals, SOUND_CALIBRATION } from '@/domain/audio/SoundAnalysis';
import { ListeningScope, SettingOrigin, SoundSessionPort, initialSoundSnapshot, clampPlaybackPosition } from '@/application/ports/SoundSessionPort';
import { readListeningPreferences, saveListeningPreference } from './listeningPreferences';
const NO_ANALYSIS = {
    analyzedUntil: 0, analysisCoverage: 'unavailable', hitAnalysis: '', hitCount: 0, lowHitCount: 0,
} as const;
const VOLUME_SMOOTHING_SECONDS = 0.03;
const catalog = createTrackCatalog();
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
    private transportGeneration = 0;
    private searchGeneration = 0;
    private disposed = false;
    private lastRead = -1;
    private debugAccentPeak = 0;
    private lastWall = 0;
    private waves = [new Float32Array(2048), new Float32Array(2048)];
    private spectra = [new Float32Array(1024), new Float32Array(1024)];
    private onPageHide = (event: PageTransitionEvent) => {
        if (!event.persisted) return this.dispose();
        // Back/forward restores this same session. Keep the playhead and wait
        // for an explicit Play gesture before resuming either media or audio.
        if (this.state.playRequested) this.pause();
        void this.context?.suspend().catch(() => {});
    };
    // Media events from the last pause can arrive before the next play() is issued.
    private mediaPhase: 'awaiting-play' | 'buffering' | 'playing' = 'awaiting-play';
    constructor(
        private readonly scope: ListeningScope = 'editor',
        listenerVolume?: number,
        private readonly playback = resolvePlayback,
    ) {
        Object.assign(this.state, readListeningPreferences());
        if (listenerVolume !== undefined) this.state.volume = clampPreference('volume', listenerVolume);
        window.addEventListener('pagehide', this.onPageHide);
    }
    // Changing volume after opening a project must never persist that project's calibration.
    private remember(key: keyof ListeningPreferences, origin: SettingOrigin = 'control') {
        if (this.scope === 'viewer' || origin === 'project') return;
        saveListeningPreference(key, this.state[key]);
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
            this.syncPlayback();
        };
    }
    setHitSensitivity(value: number, origin?: SettingOrigin) {
        if (this.disposed) return;
        const next = clampPreference('hitSensitivity', value);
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
    // A play request needs a ready media element and a running output graph, in either order.
    private syncPlayback(phase = this.mediaPhase) {
        if (!this.state.playRequested || !this.media) return;
        this.mediaPhase = phase;
        const running = this.context?.state === 'running';
        this.state.playing = phase === 'playing' && running;
        this.state.status = this.state.playing ? 'playing' : 'buffering';
        if (!this.state.playing) this.state.validity = running ? 'unavailable' : 'suspended';
    }
    private releaseMedia() {
        this.state.playRequested = false;
        clearTimeout(this.hitSensitivityTimer);
        this.hitRequest?.abort();
        this.hitRequest = undefined;
        Object.assign(this.state, NO_ANALYSIS);
        this.hits = []; this.lowHits = [];
        this.request?.abort();
        this.request = undefined;
        if (this.media) {
            this.media.onplay = null;
            this.media.onplaying = null;
            this.media.onpause = null;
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
        query = trackSearchTerm(query);
        this.state.searchQuery = query;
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
            const results = await catalog.search(query, MAX_TRACK_RESULTS, this.searchRequest.signal);
            if (this.disposed || generation !== this.searchGeneration)
                return;
            this.state.results = results.map(({ id, title, artist, access }) => ({ id, title, artist, access }));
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
    private confirmPlayback(media: HTMLAudioElement, transport: number) {
        // A newer Play can own the same element. Only silence it on explicit
        // pause or when the element has been released.
        if (media !== this.media || !this.state.playRequested) {
            media.pause();
            return false;
        }
        return transport === this.transportGeneration;
    }
    async playTrack(id: string | number) {
        if (this.disposed)
            return;
        const transport = ++this.transportGeneration;
        const generation = ++this.state.generation;
        this.releaseMedia();
        this.reset();
        this.state.status = 'loading';
        this.state.playRequested = true;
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
            const { track, source } = await this.playback(String(id), this.request.signal);
            if (this.disposed || generation !== this.state.generation)
                return;
            const media = new Audio();
            for (const event of ['loadstart', 'loadedmetadata', 'canplay', 'playing', 'pause', 'waiting', 'stalled', 'ended', 'error', 'seeking', 'seeked']) {
                media.addEventListener(event, () => soundDebug.event('audio-event', { event, generation, position: media.currentTime, paused: media.paused, readyState: media.readyState, networkState: media.networkState, errorCode: media.error?.code }));
            }
            this.media = media;
            this.mediaPhase = 'buffering';
            media.crossOrigin = 'anonymous';
            media.preload = 'auto';
            const current = () => !this.disposed && this.media === media && generation === this.state.generation;
            // Browser controls can start a paused song. Only a fresh play event
            // owns that intent; a delayed playing or seeked event cannot grant it.
            media.onplay = async () => {
                if (!current() || media !== this.confirmedMedia || media.paused || media.ended || this.state.playRequested) return;
                const request = ++this.transportGeneration;
                this.state.playRequested = true;
                this.state.error = '';
                this.syncPlayback('buffering');
                // After Back, the browser can restart the element while its
                // output graph is still suspended. Never issue a second play().
                if (this.context?.state === 'running') return;
                try {
                    await this.context?.resume();
                    if (current() && request === this.transportGeneration) this.syncPlayback();
                } catch {
                    if (!current() || request !== this.transportGeneration) return;
                    this.pause();
                    this.state.error = 'Press Play here to resume audio.';
                }
            };
            const ownsPlayback = () => current() && this.mediaPhase !== 'awaiting-play' && this.state.playRequested;
            const playing = () => {
                if (ownsPlayback() && media === this.confirmedMedia)
                    this.syncPlayback('playing');
            };
            media.onplaying = playing;
            const buffering = () => {
                if (ownsPlayback()) this.syncPlayback('buffering');
            };
            media.onwaiting = buffering;
            media.onstalled = () => {
                if (media.readyState < 3)
                    buffering();
            };
            const paused = () => {
                if (!ownsPlayback() || !media.paused) return;
                this.settlePlayback(media.ended ? 'ended' : 'paused');
            };
            media.onpause = paused;
            media.onended = () => {
                if (ownsPlayback() && media.ended)
                    this.settlePlayback('ended');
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
                    if (media.paused) paused();
                    else playing();
                }
            };
            this.mediaNode = this.context!.createMediaElementSource(media);
            this.mediaNode.connect(this.output!);
            this.mediaNode.connect(this.stereo!);
            media.src = source;
            this.analyzeHits(media);
            await media.play();
            if (!this.confirmPlayback(media, transport)) return;
            // Metadata alone cannot confirm a track. Publish identity only once playback starts.
            this.state.title = track.title;
            this.state.artist = track.artist;
            // A saved numeric selection keeps its original identity after a modern lookup.
            this.state.trackUrl = trackUrl(String(id));
            this.syncPlayback('playing');
        }
        catch (error) {
            if (transport === this.transportGeneration)
                this.failure(error, generation);
        }
    }
    private settlePlayback(status: 'paused' | 'ended') {
        this.state.playRequested = false;
        ++this.transportGeneration;
        if (this.state.status === 'loading' || (this.media && !this.state.trackUrl)) {
            ++this.state.generation;
            this.releaseMedia();
            this.reset();
        }
        this.state.playing = false;
        this.state.status = status;
        this.state.validity = 'unavailable';
    }
    pause() {
        this.settlePlayback('paused');
        this.media?.pause();
    }
    // A replacement can expose duration before it has earned the selected
    // song's controls. Until playback succeeds, only Pause can act on it.
    private get confirmedMedia() {
        return this.state.trackUrl ? this.media : undefined;
    }
    async resume() {
        const media = this.confirmedMedia;
        if (!media || this.disposed)
            return;
        this.state.playRequested = true;
        this.state.error = '';
        const generation = this.state.generation, transport = ++this.transportGeneration;
        this.syncPlayback('awaiting-play');
        try {
            await this.context?.resume();
            if (this.disposed || transport !== this.transportGeneration || media !== this.media)
                return;
            this.syncPlayback('buffering');
            await media.play();
            if (!this.confirmPlayback(media, transport)) return;
            this.syncPlayback('playing');
        }
        catch (error) {
            if (transport === this.transportGeneration)
                this.failure(error, generation);
        }
    }
    seek(position: number) {
        const media = this.confirmedMedia;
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
        this.state.volume = clampPreference('volume', value);
        if (this.output && this.context) {
            this.output.gain.setTargetAtTime(this.state.volume, this.context.currentTime, VOLUME_SMOOTHING_SECONDS);
        }
        this.remember('volume');
    }
    setSensitivity(value: number, origin?: SettingOrigin) {
        this.state.sensitivity = clampPreference('sensitivity', value);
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
            status: this.state.status, playing: this.state.playing, requested: this.state.playRequested,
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
        const media = this.confirmedMedia;
        this.state.position = media?.currentTime || 0;
        this.state.duration = media && Number.isFinite(media.duration) ? media.duration : 0;
        return {
            ...this.state,
            // Precomputation may finish before playback confirms the new song.
            ...(media ? {} : NO_ANALYSIS),
            signals: {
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
