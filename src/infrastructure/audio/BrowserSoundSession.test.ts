import { BrowserSoundSession } from './BrowserSoundSession';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { SoundPlayer } from '@/components/sound/SoundControls';
import { useSoundMode } from '@/hooks/useSoundMode';
jest.mock('@/components/sound/sound.css', () => ({}));
jest.mock('./onsets/OnsetClient', () => ({
    analyzeSong: async () => ({ hits: [1, 2, 3], lowHits: [1], analyzedUntil: 12 }),
}));
const deferred = <T>() => {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>(r => resolve = r);
    return {
        promise, resolve
    };
};
const node = () => ({
    connect: jest.fn(), disconnect: jest.fn(), gain: {
        value: 0, setTargetAtTime: jest.fn()
    }, channelCount: 2, channelCountMode: 'max', channelInterpretation: 'speakers'
});
let contexts: FakeContext[] = [];
const originalFetch = global.fetch;
class FakeContext {
    state = 'running';
    sampleRate = 48000;
    currentTime = 0;
    destination = {};
    onstatechange: () => void = () => {
    };
    gains: ReturnType<typeof node>[] = [];
    sources: ReturnType<typeof node>[] = [];
    media: HTMLAudioElement[] = [];
    splitter = node();
    analysers: any[] = [];
    resume = jest.fn(async () => {
        this.state = 'running';
    });
    suspend = jest.fn(async () => {
        this.state = 'suspended';
    });
    close = jest.fn(async () => {
        this.state = 'closed';
    });
    constructor() {
        contexts.push(this);
    }
    createGain = () => {
        const n = node();
        this.gains.push(n);
        return n;
    };
    createMediaElementSource = (media: HTMLAudioElement) => {
        this.media.push(media);
        const n = node();
        this.sources.push(n);
        return n;
    };
    createChannelSplitter = () => this.splitter;
    createAnalyser = () => {
        const a = {
            ...node(), fftSize: 0, smoothingTimeConstant: 1, getFloatTimeDomainData: jest.fn((x: Float32Array) => x.fill(.1)), getFloatFrequencyData: jest.fn((x: Float32Array) => x.fill(-Infinity))
        };
        this.analysers.push(a);
        return a;
    };
}
const response = (data: unknown) => ({
    ok: true, json: async () => data
} as Response);
const track = (title = 'Song') => response({
    media: {origins:[{url:'https://media.plyr.fm/fixture.mp3'}]},
    metadata: {title,artist_name:'Artist'}, access: {visibility:'public',gate:null}
});
beforeEach(() => {
    contexts = [];
    localStorage.clear();
    Object.defineProperty(window, 'AudioContext', {
        configurable: true, value: FakeContext
    });
    jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {
    });
    jest.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {
    });
    jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    jest.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4);
    global.fetch = jest.fn(async () => track());
});
afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
});
test('stereo channels analysed independently before output volume; no channel cancellation', async () => {
    const session = new BrowserSoundSession();
    await session.playTrack(655);
    const ctx = contexts[0];
    expect(ctx.sources[0].connect.mock.calls.map(c => c[0])).toEqual([ctx.gains[0], ctx.gains[1]]);
    expect(ctx.gains[1].channelCountMode).toBe('explicit');
    expect(ctx.splitter.connect).toHaveBeenCalledWith(ctx.analysers[0], 0);
    expect(ctx.splitter.connect).toHaveBeenCalledWith(ctx.analysers[1], 1);
    ctx.analysers[1].getFloatTimeDomainData.mockImplementation((x: Float32Array) => x.fill(-.1));
    session.setVolume(0);
    expect(ctx.gains[0].gain.setTargetAtTime).toHaveBeenCalledWith(0, ctx.currentTime, .03);
    expect(session.snapshot().raw.rms).toBeCloseTo(.1, 6);
    expect(ctx.analysers[0].smoothingTimeConstant).toBe(0);
    expect(ctx.analysers[0].fftSize).toBe(2048);
    session.dispose();
});
test('pause during resolving track prevents stale media startup', async () => {
    const pending = deferred<Response>();
    global.fetch = jest.fn(() => pending.promise);
    const session = new BrowserSoundSession(), opening = session.playTrack('42');
    await Promise.resolve();
    session.pause();
    pending.resolve(track('Late'));
    await opening;
    expect(session.snapshot().playing).toBe(false);
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    session.dispose();
});
test('dispose pending request closes graph and late response cannot start', async () => {
    const pending = deferred<Response>();
    global.fetch = jest.fn(() => pending.promise);
    const session = new BrowserSoundSession(), opening = session.playTrack('42');
    await Promise.resolve();
    session.dispose();
    session.dispose();
    pending.resolve(track());
    await opening;
    expect(contexts[0].close).toHaveBeenCalledTimes(1);
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
});
test('replacing track disconnects old media and ignores late resolution', async () => {
    const pending = deferred<Response>();
    global.fetch = jest.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(track('New'));
    const session = new BrowserSoundSession(), first = session.playTrack('1');
    await Promise.resolve();
    await session.playTrack('2');
    pending.resolve(track('Old'));
    await first;
    expect(session.snapshot().title).toBe('New');
    expect(session.snapshot().generation).toBe(2);
    session.dispose();
});
test('search generation discards out of order completion', async () => {
    const a = deferred<Response>(), b = deferred<Response>();
    global.fetch = jest.fn().mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const session = new BrowserSoundSession(), one = session.search('old'), two = session.search('new');
    b.resolve(response({
        results: [{
                type: 'track', id: 2, title: 'New'
            }]
    }));
    await two;
    a.resolve(response({
        results: [{
                type: 'track', id: 1, title: 'Old'
            }]
    }));
    await one;
    expect(session.snapshot().results[0].title).toBe('New');
    session.dispose();
});
test('restricted streams never create media', async () => {
    global.fetch = jest.fn(async () => response({
        media:{origins:[{url:'https://media.plyr.fm/private.mp3'}]},access:{visibility:'public',gate:'supporters'}
    }));
    const session = new BrowserSoundSession();
    await session.playTrack('42');
    expect(session.snapshot().status).toBe('error');
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    session.dispose();
});
test('failed browser start releases playback and resets measured history', async () => {
    (HTMLMediaElement.prototype.play as jest.Mock).mockRejectedValueOnce(new Error('Playback denied'));
    const session = new BrowserSoundSession();
    await session.playTrack(1);
    expect(session.snapshot().error).toContain('Playback denied');
    expect(session.snapshot().validity).toBe('unavailable');
    expect(contexts[0].sources[0].disconnect).toHaveBeenCalled();
    session.dispose();
});
test('pause while resume is pending does not restart music', async () => {
    const session = new BrowserSoundSession();
    await session.playTrack(1);
    session.pause();
    const pending = deferred<void>();
    contexts[0].resume.mockReturnValueOnce(pending.promise);
    const resuming = session.resume();
    session.pause();
    pending.resolve();
    await resuming;
    expect(session.snapshot().playing).toBe(false);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    session.dispose();
});
test('pause while media play promise is pending remains paused', async () => {
    const pending = deferred<void>();
    (HTMLMediaElement.prototype.play as jest.Mock).mockReturnValueOnce(pending.promise);
    const session = new BrowserSoundSession(), opening = session.playTrack(1);
    for (let i = 0; i < 6; i++)
        await Promise.resolve();
    session.pause();
    pending.resolve();
    await opening;
    expect(session.snapshot().playing).toBe(false);
    session.dispose();
});

function renderPlayer() {
    let audio!: ReturnType<typeof useSoundMode>;
    function Player() {
        audio = useSoundMode(true);
        return createElement(SoundPlayer, {
            audio, enabled: true, onEnabled: jest.fn(), reducedMotion: false, onReducedMotion: jest.fn()
        });
    }
    render(createElement(Player));
    return audio.session;
}

test('Pause can cancel the first lookup before a track is confirmed', async () => {
    const session = renderPlayer();
    const pending = deferred<Response>();
    global.fetch = jest.fn(() => pending.promise);
    let opening!: Promise<void>;
    await act(async () => { opening = session.playTrack(42); });
    const signal = (global.fetch as jest.Mock).mock.calls[0][1].signal;
    fireEvent.click(screen.getByRole('button', { name: 'Pause music' }));
    expect(signal.aborted).toBe(true);
    await act(async () => { pending.resolve(track()); await opening; });
    expect(screen.getByRole('button', { name: 'Play music' })).toBeDisabled();
    expect(contexts[0].media).toHaveLength(0);
});

test('buffering keeps Pause available and never retries the previous track during a switch', async () => {
    const session = renderPlayer();
    await act(async () => { await session.playTrack(42); });
    const first = contexts[0].media[0];
    first.dispatchEvent(new Event('waiting'));
    await screen.findByText('Buffering…');
    fireEvent.click(screen.getByRole('button', { name: 'Pause music' }));
    first.dispatchEvent(new Event('playing'));
    expect(session.snapshot()).toMatchObject({ status: 'paused', playing: false });
    const started = deferred<void>(), waiting = deferred<void>();
    const play = HTMLMediaElement.prototype.play as jest.Mock;
    play.mockImplementationOnce(() => { started.resolve(); return waiting.promise; });
    let next!: Promise<void>;
    await act(async () => {
        next = session.playTrack(43);
        await started.promise;
        contexts[0].media[1].dispatchEvent(new Event('waiting'));
    });
    await screen.findByText('Buffering…');
    await act(async () => { await session.resume(); });
    fireEvent.click(screen.getByRole('button', { name: 'Pause music' }));
    await act(async () => { waiting.resolve(); await next; });
    expect(session.snapshot()).toMatchObject({ status: 'paused', trackUrl: 'https://plyr.fm/track/42' });
    expect(contexts[0].sources[1].disconnect).toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('analysis, progress and seek belong to the confirmed song, never an incoming candidate', async () => {
    const session = renderPlayer();
    await act(async () => { await session.playTrack(42); });
    const started = deferred<void>(), waiting = deferred<void>();
    (HTMLMediaElement.prototype.play as jest.Mock).mockImplementationOnce(() => {
        started.resolve();
        return waiting.promise;
    });
    let next!: Promise<void>;
    await act(async () => {
        next = session.playTrack(43);
        await started.promise;
    });
    const incoming = contexts[0].media[1];
    jest.spyOn(incoming, 'duration', 'get').mockReturnValue(234);
    incoming.dispatchEvent(new Event('waiting'));
    await screen.findByText('Buffering…');
    expect(session.snapshot()).toMatchObject({
        trackUrl: 'https://plyr.fm/track/42', duration: 0, hitCount: 0, lowHitCount: 0, analyzedUntil: 0,
        analysisCoverage: 'unavailable', hitAnalysis: '',
    });
    expect(screen.queryByText('Ready to follow the music')).toBeNull();
    expect(screen.queryByLabelText('Track position')).toBeNull();
    act(() => session.seek(121));
    expect(incoming.currentTime).toBe(0);
    await act(async () => { waiting.resolve(); await next; });
    expect(session.snapshot()).toMatchObject({
        trackUrl: 'https://plyr.fm/track/43', duration: 234, hitCount: 3, lowHitCount: 1, analyzedUntil: 12,
    });
    expect(await screen.findByText('Ready to follow the music')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Track position'), { target: { value: '121' } });
    expect(incoming.currentTime).toBe(121);
});

test('an external play restores Pause and analysis only for the current, unpaused song', async () => {
    const session = renderPlayer();
    await act(async () => { await session.playTrack(42); });
    const media = contexts[0].media[0];
    const paused = jest.spyOn(media, 'paused', 'get').mockReturnValue(true);
    media.dispatchEvent(new Event('pause'));
    await screen.findByRole('button', { name: 'Play music' });
    media.dispatchEvent(new Event('play'));
    media.dispatchEvent(new Event('playing'));
    expect(session.snapshot().playRequested).toBe(false);
    paused.mockReturnValue(false);
    media.dispatchEvent(new Event('play'));
    expect(session.snapshot()).toMatchObject({ playRequested: true, status: 'buffering' });
    media.dispatchEvent(new Event('playing'));
    await screen.findByRole('button', { name: 'Pause music' });
    expect(session.snapshot()).toMatchObject({ status: 'playing', playing: true, validity: 'valid' });
    await act(async () => { await session.playTrack(43); session.pause(); });
    media.dispatchEvent(new Event('play'));
    media.dispatchEvent(new Event('playing'));
    expect(session.snapshot()).toMatchObject({ status: 'paused', playRequested: false });
});

test('an external pause updates the transport without disturbing newer playback or a completed song', async () => {
    const session = renderPlayer();
    await act(async () => { await session.playTrack(42); });
    const media = contexts[0].media[0];
    const paused = jest.spyOn(media, 'paused', 'get').mockReturnValue(true);
    media.dispatchEvent(new Event('pause'));
    expect(session.snapshot()).toMatchObject({ status: 'paused', playing: false, validity: 'unavailable' });
    const replay = await screen.findByRole('button', { name: 'Play music' });
    paused.mockReturnValue(false);
    await act(async () => { fireEvent.click(replay); });
    media.dispatchEvent(new Event('pause'));
    expect(session.snapshot()).toMatchObject({ status: 'playing', playing: true });
    paused.mockReturnValue(true);
    jest.spyOn(media, 'ended', 'get').mockReturnValue(true);
    media.dispatchEvent(new Event('pause'));
    media.dispatchEvent(new Event('ended'));
    media.dispatchEvent(new Event('pause'));
    expect(session.snapshot()).toMatchObject({ status: 'ended', playing: false });
    await act(async () => { await session.playTrack(43); });
    media.dispatchEvent(new Event('pause'));
    expect(session.snapshot()).toMatchObject({ status: 'playing', playing: true });
});

test('seek completion and pause events cannot steal a newer Play gesture', async () => {
    const session = new BrowserSoundSession();
    await session.playTrack(42);
    const media = contexts[0].media[0];
    const paused = jest.spyOn(media, 'paused', 'get').mockReturnValue(true);
    media.dispatchEvent(new Event('seeking'));
    media.dispatchEvent(new Event('seeked'));
    media.dispatchEvent(new Event('pause'));
    expect(session.snapshot()).toMatchObject({ status: 'paused', playRequested: false, playing: false });
    const pending = deferred<void>();
    contexts[0].resume.mockReturnValueOnce(pending.promise);
    const replay = session.resume();
    media.dispatchEvent(new Event('pause'));
    paused.mockReturnValue(false);
    pending.resolve();
    await replay;
    expect(session.snapshot()).toMatchObject({ status: 'playing', playRequested: true, playing: true });
    session.dispose();
});

test('a delayed seek after Back cannot cancel Play while the output resumes', async () => {
    const session = new BrowserSoundSession();
    await session.playTrack(42);
    const context = contexts[0], media = context.media[0];
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    const paused = jest.spyOn(media, 'paused', 'get').mockReturnValue(true);
    const pending = deferred<void>();
    context.resume.mockReturnValueOnce(pending.promise);
    session.seek(20);
    const replay = session.resume();
    media.dispatchEvent(new Event('seeking'));
    media.dispatchEvent(new Event('seeked'));
    expect(session.snapshot()).toMatchObject({ position: 20, playRequested: true, playing: false });
    paused.mockReturnValue(false);
    context.state = 'running';
    pending.resolve();
    await replay;
    expect(session.snapshot()).toMatchObject({ position: 20, playing: true, status: 'playing' });
    expect(media.play).toHaveBeenCalledTimes(2);
    session.dispose();
});

test('late playing event after pause cannot revive the transport', async () => {
    const session = new BrowserSoundSession();
    await session.playTrack(1);
    const media = contexts[0].media[0];
    session.pause();
    media.dispatchEvent(new Event('playing'));
    expect(session.snapshot().playing).toBe(false);
    expect(session.snapshot().status).toBe('paused');
    session.dispose();
});
test.each(['first', 'second'])('two Play presses keep the latest intent when the %s one finishes first', async order => {
    const session = new BrowserSoundSession();
    await session.playTrack(42);
    session.pause();
    const media = contexts[0].media[0];
    let paused = true;
    const first = deferred<void>(), second = deferred<void>();
    const start = (ready: Promise<void>) => () => {
        paused = false;
        return ready;
    };
    jest.spyOn(media, 'pause').mockImplementation(() => { paused = true; });
    jest.spyOn(media, 'play').mockImplementationOnce(start(first.promise)).mockImplementationOnce(start(second.promise));
    const a = session.resume();
    await Promise.resolve();
    const b = session.resume();
    await Promise.resolve();
    if (order === 'first') {
        first.resolve();
        await a;
        second.resolve();
    } else {
        second.resolve();
        await b;
        first.resolve();
    }
    await Promise.all([a, b]);
    expect(session.snapshot()).toMatchObject({ status: 'playing', playing: true });
    expect(paused).toBe(false);
    session.dispose();
});
test('explicit pause wins over an already started media resume', async () => {
    const session = new BrowserSoundSession();
    await session.playTrack(42);
    session.pause();
    const media = contexts[0].media[0];
    const pending = deferred<void>();
    let paused = true;
    jest.spyOn(media, 'pause').mockImplementation(() => { paused = true; });
    jest.spyOn(media, 'play').mockImplementationOnce(async () => {
        await pending.promise;
        paused = false;
    });
    const playing = session.resume();
    await Promise.resolve();
    session.pause();
    pending.resolve();
    await playing;
    expect(paused).toBe(true);
    expect(session.snapshot()).toMatchObject({ status: 'paused', playing: false });
    session.dispose();
});
test('Back restores a paused song, position and search without toggling Sound or autoplay', async () => {
    const { result, unmount } = renderHook(() => useSoundMode(true));
    const { session } = result.current;
    await act(async () => { await session.playTrack(42); });
    const context = contexts[0];
    context.media[0].currentTime = 17;
    act(() => {
        window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    expect(session.snapshot()).toMatchObject({ title: 'Song', position: 17, playing: false, status: 'paused' });
    expect(result.current.snapshot.playing).toBe(false);
    expect(context.suspend).toHaveBeenCalledTimes(1);
    expect(context.close).not.toHaveBeenCalled();
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    (global.fetch as jest.Mock).mockResolvedValueOnce(response({ results: [{ type: 'track', id: 43, title: 'Next' }] }));
    await act(async () => { await session.search('Next'); });
    expect(session.snapshot().results[0]?.title).toBe('Next');
    await act(async () => { await session.resume(); });
    expect(result.current.snapshot).toMatchObject({ title: 'Song', playing: true, position: 17 });
    act(() => { window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })); });
    expect(context.close).toHaveBeenCalledTimes(1);
    unmount();
    expect(context.close).toHaveBeenCalledTimes(1);
});
test('browser Play after Back resumes audio without issuing another media play', async () => {
    const session = new BrowserSoundSession();
    await session.playTrack(42);
    const context = contexts[0], media = context.media[0];
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(context.state).toBe('suspended');
    jest.spyOn(media, 'paused', 'get').mockReturnValue(false);
    media.dispatchEvent(new Event('play'));
    media.dispatchEvent(new Event('playing'));
    await Promise.resolve();
    expect(context.state).toBe('running');
    expect(session.snapshot()).toMatchObject({ playing: true, validity: 'valid' });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    session.dispose();
});

test.each(['media', 'output'])('browser Play waits for both media and output when %s is ready first', async first => {
    const session = new BrowserSoundSession();
    await session.playTrack(42);
    const context = contexts[0], media = context.media[0];
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    jest.spyOn(media, 'paused', 'get').mockReturnValue(false);
    const pending = deferred<void>();
    context.resume.mockReturnValueOnce(pending.promise);
    const ready = async (source: string) => {
        if (source === 'media') media.dispatchEvent(new Event('playing'));
        else {
            context.state = 'running';
            pending.resolve();
            await pending.promise;
        }
    };
    media.dispatchEvent(new Event('play'));
    await ready(first);
    expect(session.snapshot()).toMatchObject({ playRequested: true, playing: false, status: 'buffering' });
    await ready(first === 'media' ? 'output' : 'media');
    expect(session.snapshot()).toMatchObject({ playing: true, status: 'playing' });
    expect(media.play).toHaveBeenCalledTimes(1);
    session.dispose();
});

test('context interruption preserves media readiness only until the next wait or pause', async () => {
    const session = new BrowserSoundSession();
    await session.playTrack(42);
    const context = contexts[0], media = context.media[0];
    await context.suspend();
    context.onstatechange();
    expect(session.snapshot()).toMatchObject({ playing: false, playRequested: true, status: 'buffering' });
    media.dispatchEvent(new Event('waiting'));
    await context.resume();
    context.onstatechange();
    expect(session.snapshot().playing).toBe(false);
    media.dispatchEvent(new Event('playing'));
    expect(session.snapshot().playing).toBe(true);
    session.pause();
    context.onstatechange();
    expect(session.snapshot()).toMatchObject({ playing: false, playRequested: false, status: 'paused' });
    session.dispose();
});

test('a blocked external resume permits a manual retry and cannot pause a newer track', async () => {
    const session = new BrowserSoundSession();
    await session.playTrack(42);
    const context = contexts[0], media = context.media[0];
    jest.spyOn(media, 'paused', 'get').mockReturnValue(false);
    session.pause();
    await context.suspend();
    context.resume.mockRejectedValueOnce(Error('blocked'));
    media.dispatchEvent(new Event('play'));
    await Promise.resolve();
    expect(session.snapshot()).toMatchObject({ playRequested: false, status: 'paused', title: 'Song' });
    expect(session.snapshot().error).toMatch(/Play/);
    await session.resume();
    expect(session.snapshot()).toMatchObject({ playing: true, error: '' });
    session.pause();
    await context.suspend();
    let reject!: (e: Error) => void;
    context.resume.mockReturnValueOnce(new Promise<void>((_, failed) => { reject = failed; }));
    media.dispatchEvent(new Event('play'));
    await session.playTrack(43);
    reject(Error('late'));
    await Promise.resolve();
    expect(session.snapshot()).toMatchObject({ playing: true, error: '', trackUrl: 'https://plyr.fm/track/43' });
    session.dispose();
});

test('navigating away during buffering cancels an unconfirmed song and Back can play the prior selection', async () => {
    const { result, unmount } = renderHook(() => useSoundMode(true));
    const { session } = result.current;
    await act(async () => { await session.playTrack(42); });
    const started = deferred<void>(), ready = deferred<void>();
    (HTMLMediaElement.prototype.play as jest.Mock).mockImplementationOnce(() => {
        started.resolve();
        return ready.promise;
    });
    await act(async () => {
        const next = session.playTrack(43);
        await started.promise;
        contexts[0].media[1].dispatchEvent(new Event('waiting'));
        expect(session.snapshot().status).toBe('buffering');
        window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
        ready.resolve();
        await next;
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    expect(contexts[0].sources[1].disconnect).toHaveBeenCalled();
    expect(result.current.snapshot).toMatchObject({ trackUrl: 'https://plyr.fm/track/42', playing: false });
    await act(async () => { await session.resume(); });
    expect(result.current.snapshot).toMatchObject({ trackUrl: 'https://plyr.fm/track/42', playing: true });
    unmount();
});
test('the render clock follows audible hits, pause, seeks and replacement even inside a cached sample', async () => {
    jest.spyOn(performance, 'now').mockReturnValue(1000);
    const session = new BrowserSoundSession();
    await session.playTrack(1);
    await waitFor(() => expect(session.snapshot().hitCount).toBe(3));
    Object.assign(contexts[0], {
        currentTime: 5,
        getOutputTimestamp: () => ({ contextTime: 4.875, performanceTime: 1000 }),
    });
    session.seek(1.25);
    expect(session.sample()).toMatchObject({ playhead: 1.125, hitAge: .125 });
    session.pause();
    expect(session.sample().playhead).toBe(1.25);
    session.seek(.75);
    expect(session.sample().playhead).toBe(.75);
    const next = session.playTrack(2);
    expect(session.sample().playhead).toBeUndefined();
    await next;
    expect(session.sample().playhead).toBe(0);
    session.stop();
    expect(session.sample().playhead).toBeUndefined();
    session.dispose();
});

test('seek moves the media playhead, clamps to duration, and preserves transport ownership', async () => {
    const session = new BrowserSoundSession();
    await session.playTrack(1);
    const media = contexts[0].media[0];
    Object.defineProperty(media, 'duration', { configurable: true, value: 120 });
    session.seek(42.5);
    expect(media.currentTime).toBe(42.5);
    expect(session.snapshot().position).toBe(42.5);
    session.seek(999);
    expect(media.currentTime).toBe(120);
    expect(session.snapshot().playing).toBe(true);
    session.dispose();
});

test('analysis terminates at a permanently muted sink and disposal disconnects it', async () => {
    const session = new BrowserSoundSession();
    await session.playTrack(655);
    const context = contexts[0];
    const sink = context.gains[2];
    expect(sink.gain.value).toBe(0);
    expect(sink.connect).toHaveBeenCalledWith(context.destination);
    for (const analyser of context.analysers) {
        expect(analyser.connect).toHaveBeenCalledWith(sink);
        expect(analyser.connect).not.toHaveBeenCalledWith(context.destination);
    }
    session.setVolume(1);
    expect(sink.gain.value).toBe(0);
    session.dispose();
    expect(sink.disconnect).toHaveBeenCalledTimes(1);
    for (const analyser of context.analysers) {
        expect(analyser.disconnect).toHaveBeenCalledTimes(1);
    }
});

test('only listening preferences persist, without playback or track restoration', async () => {
    const first = new BrowserSoundSession();
    first.setVolume(.3);
    first.setSensitivity(1.7);
    await first.playTrack(655);
    first.dispose();
    const second = new BrowserSoundSession();
    expect(second.snapshot()).toMatchObject({ volume: .3, sensitivity: 1.7, playing: false, title: '', status: 'idle' });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem('luminframe.sound.preferences.v1')!)).toEqual({ volume: .3, sensitivity: 1.7, hitSensitivity: 1 });
    second.dispose();
});
test.each([
    'not json', 'null', '42', '{"volume":"0.2","sensitivity":10}', '{"volume":-1,"sensitivity":0}'
])('invalid persisted preferences retain safe defaults: %s', saved => {
    localStorage.setItem('luminframe.sound.preferences.v1', saved);
    const session = new BrowserSoundSession();
    expect(session.snapshot()).toMatchObject({ volume: .65, sensitivity: 1, playing: false });
    session.dispose();
});
test('out-of-range saved sensitivity uses defaults per field, preserving mute', () => {
    localStorage.setItem('luminframe.sound.preferences.v1', JSON.stringify({ volume: 0, sensitivity: 0, hitSensitivity: 9 }));
    const session = new BrowserSoundSession();
    expect(session.snapshot()).toMatchObject({ volume: 0, sensitivity: 1, hitSensitivity: 1 });
    session.dispose();
});

test('controls clamp finite values and reset non-finite input to the same defaults', () => {
    const session = new BrowserSoundSession();
    session.setVolume(2);
    session.setSensitivity(10);
    session.setHitSensitivity(-2);
    expect(session.snapshot()).toMatchObject({ volume: 1, sensitivity: 4, hitSensitivity: .25 });
    session.setVolume(NaN);
    session.setSensitivity(Infinity);
    session.setHitSensitivity(-Infinity);
    expect(session.snapshot()).toMatchObject({ volume: .65, sensitivity: 1, hitSensitivity: 1 });
    session.dispose();
});

test('independent editors save only the preference their listener changed', () => {
    const first = new BrowserSoundSession(), second = new BrowserSoundSession();
    first.setVolume(0);
    second.setSensitivity(2);
    first.setHitSensitivity(1.5);
    expect(second.snapshot().volume).toBe(.65);
    const reopened = new BrowserSoundSession();
    expect(reopened.snapshot()).toMatchObject({ volume: 0, sensitivity: 2, hitSensitivity: 1.5 });
    first.dispose();
    second.dispose();
    reopened.dispose();
});

test('storage failures do not prevent playback or current-session controls', async () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Storage disabled'); });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage disabled'); });
    const session = new BrowserSoundSession();
    session.setVolume(.2);
    await session.playTrack(655);
    expect(session.snapshot()).toMatchObject({ volume: .2, playing: true });
    session.dispose();
});

test('transient sensitivity persists independently of continuous meter sensitivity', () => {
 const session = new BrowserSoundSession()
 session.setHitSensitivity(2.5)
 expect(session.snapshot().sensitivity).toBe(1)
 session.dispose()
 const restored = new BrowserSoundSession()
 expect(restored.snapshot().hitSensitivity).toBe(2.5)
 restored.setHitSensitivity(NaN)
 expect(restored.snapshot().hitSensitivity).toBe(1)
 restored.dispose()
})
test('transient adjustment coalesces analysis without restarting playback and cancels on stop', async () => {
 jest.useFakeTimers()
 const session = new BrowserSoundSession()
 const analyze = jest.spyOn(session as any, 'analyzeHits').mockImplementation(() => {})
 try {
  await session.playTrack(655)
  analyze.mockClear()
  const play = HTMLMediaElement.prototype.play as jest.Mock
  play.mockClear()
  session.setHitSensitivity(2)
  session.setHitSensitivity(3)
  jest.advanceTimersByTime(399)
  expect(analyze).not.toHaveBeenCalled()
  jest.advanceTimersByTime(1)
  expect(analyze).toHaveBeenCalledTimes(1)
  expect(play).not.toHaveBeenCalled()
  expect(session.snapshot().hitSensitivity).toBe(3)
  session.setHitSensitivity(4)
  session.stop()
  jest.advanceTimersByTime(500)
  expect(analyze).toHaveBeenCalledTimes(1)
 } finally { session.dispose(); jest.useRealTimers() }
})

test('search, load and reopen a public XRPC track without a legacy number', async()=>{
 const id='trk_abcdefghijklmnopqrstuvwx.3mtest'
 global.fetch=jest.fn().mockResolvedValueOnce(response({data:[{type:'track',id,title:'Test',owner:{display_name:'Maker'}},{type:'playlist',id:1}]})).mockResolvedValue(track())
 const session=new BrowserSoundSession()
 await session.search('Test')
 expect(session.snapshot().results).toEqual([{id,title:'Test',artist:'Maker',access:'unknown'}])
 await session.playTrack(id)
 expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('getTrack?uri=at%3A%2F%2Fdid%3Aplc%3Aabcdefghijklmnopqrstuvwx%2Ffm.plyr.track%2F3mtest'),expect.anything())
 expect(session.snapshot().trackUrl).toBe('https://plyr.fm/track/'+id)
 expect(contexts[0].media[0].src).toBe('https://media.plyr.fm/fixture.mp3')
 await session.playTrack(321)
 expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('getTrack?legacyId=321'),expect.anything())
 session.dispose()
})

test('track identity is unavailable while starting and after rejected playback', async () => {
    const session = new BrowserSoundSession();
    const entered = deferred<void>();
    const pending = deferred<void>();
    (HTMLMediaElement.prototype.play as jest.Mock).mockImplementationOnce(async () => {
        entered.resolve();
        await pending.promise;
        throw Error('Denied');
    });
    const playing = session.playTrack(42);
    await entered.promise;
    expect(session.snapshot()).toMatchObject({ trackUrl: '', title: '', status: 'loading' });
    pending.resolve();
    await playing;
    expect(session.snapshot()).toMatchObject({ trackUrl: '', title: '', status: 'error' });
    session.dispose();
});

test('when storage writes fail, disabling and re-enabling Sound preserves the listener’s mute', async () => {
    const { result, rerender, unmount } = renderHook((active: boolean) => useSoundMode(active), { initialProps: true });
    const writes = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('Full'); });
    const { session } = result.current;
    await act(async () => { await session.playTrack(42); });
    act(() => session.setVolume(0));
    rerender(false);
    rerender(true);
    expect(result.current.snapshot).toMatchObject({ volume: 0, playing: false });
    expect(writes).toHaveBeenCalledTimes(1);
    await act(async () => { await session.resume(); });
    expect(contexts[1].gains[0].gain.value).toBe(0);
    unmount();
});

test('restoring before the first listener opens uses device volume, never project volume', () => {
    localStorage.setItem('luminframe.sound.preferences.v1', JSON.stringify({ volume: .15 }));
    const { result, rerender, unmount } = renderHook((active: boolean) => useSoundMode(active), { initialProps: false });
    act(() => result.current.restoreSelection({ trackId: '42', title: 'Song', artist: '', volume: .9, sensitivity: 1, hitSensitivity: 1 }));
    rerender(true);
    expect(result.current.snapshot).toMatchObject({ volume: .15, playing: false });
    unmount();
});

test('a viewer can listen at its own volume without changing editor preferences', () => {
    const key = 'luminframe.sound.preferences.v1';
    const preferences = { volume: 0, sensitivity: 2, hitSensitivity: 1.5 };
    localStorage.setItem(key, JSON.stringify(preferences));
    const viewer = new BrowserSoundSession('viewer');
    expect(viewer.snapshot().volume).toBe(0);
    viewer.setVolume(.5);
    viewer.setSensitivity(3);
    viewer.setHitSensitivity(4);
    expect(viewer.snapshot()).toMatchObject({ volume: .5, sensitivity: 3, hitSensitivity: 4 });
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(preferences);
    viewer.dispose();
});

test('changing volume after project restore preserves the device calibration', () => {
    const session = new BrowserSoundSession();
    session.setSensitivity(1.3);
    session.setHitSensitivity(2);
    session.setSensitivity(3, 'project');
    session.setHitSensitivity(4, 'project');
    session.setVolume(.3);
    expect(session.snapshot()).toMatchObject({ volume: .3, sensitivity: 3, hitSensitivity: 4 });
    session.dispose();
    const other = new BrowserSoundSession();
    expect(other.snapshot()).toMatchObject({ volume: .3, sensitivity: 1.3, hitSensitivity: 2 });
    other.dispose();
});

test('playing a legacy project preserves its saved reference even if plyr resolves a modern one', async () => {
    global.fetch = jest.fn(async () => response({
        id: 'trk_abcdefghijklmnopqrstuvwx.3mtest', legacy_id: 321,
        access: { visibility: 'public' }, metadata: { title: 'Resolved' },
        media: { origins: [{ url: 'https://media.plyr.fm/fixture.mp3' }] },
    }));
    const session = new BrowserSoundSession();
    await session.playTrack(321);
    expect(session.snapshot()).toMatchObject({ title: 'Resolved', trackUrl: 'https://plyr.fm/track/321' });
    session.dispose();
});

test('conflicting identities never reach media and a corrected lookup can reopen by AT URI', async () => {
    const id = 'trk_abcdefghijklmnopqrstuvwx.3mtest';
    const uri = 'at://did:plc:abcdefghijklmnopqrstuvwx/fm.plyr.track/3mtest';
    const view = {
        record: { uri }, access: { visibility: 'public' }, metadata: { title: 'Resolved' },
        media: { origins: [{ url: 'https://media.plyr.fm/fixture.mp3' }] },
    };
    global.fetch = jest.fn().mockResolvedValueOnce(response({ ...view, id: id + 'other' }))
        .mockResolvedValueOnce(response({ ...view, id }));
    const session = new BrowserSoundSession();
    await session.playTrack(id);
    expect(session.snapshot()).toMatchObject({ status: 'error', trackUrl: '', title: '' });
    expect(contexts[0].media).toHaveLength(0);
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    await session.playTrack(uri);
    expect(session.snapshot()).toMatchObject({ status: 'playing', trackUrl: 'https://plyr.fm/track/' + id });
    session.dispose();
});
