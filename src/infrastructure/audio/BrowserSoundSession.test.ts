import { BrowserSoundSession } from './BrowserSoundSession';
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
    const session = new BrowserSoundSession(), opening = session.playTrack('x');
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
    const session = new BrowserSoundSession(), opening = session.playTrack('x');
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
    const session = new BrowserSoundSession(), first = session.playTrack('old');
    await Promise.resolve();
    await session.playTrack('new');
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
    await session.playTrack('x');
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
 expect(session.snapshot().results).toEqual([{id,title:'Test',artist:'Maker'}])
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
