import {act, renderHook} from '@testing-library/react';
import {useSoundMode} from './useSoundMode';
import {createSoundSession} from '@/application/createSoundSession';
import {initialSoundSnapshot, SoundSessionPort} from '@/application/ports/SoundSessionPort';
import {zeroSignals} from '@/domain/audio/SoundAnalysis';
jest.mock('@/application/createSoundSession');
const makeSession=():SoundSessionPort=>({
 search:jest.fn(async()=>{}),playTrack:jest.fn(async()=>{}),pause:jest.fn(),resume:jest.fn(async()=>{}),seek:jest.fn(),stop:jest.fn(),setVolume:jest.fn(),setSensitivity:jest.fn(),setHitSensitivity:jest.fn(),sample:jest.fn(zeroSignals),snapshot:jest.fn(initialSoundSnapshot),dispose:jest.fn(),
});
beforeEach(()=>{jest.useFakeTimers();jest.clearAllMocks();});
afterEach(()=>jest.useRealTimers());
test('disabled mode owns no session; activating and leaving disposes audio and polling',()=>{
 const session=makeSession();(createSoundSession as jest.Mock).mockReturnValue(session);
 const {result,rerender,unmount}=renderHook(({active})=>useSoundMode(active),{initialProps:{active:false}});
 expect(createSoundSession).not.toHaveBeenCalled();rerender({active:true});expect(createSoundSession).toHaveBeenCalledTimes(1);
 act(()=>jest.advanceTimersByTime(200));expect(session.snapshot).toHaveBeenCalledTimes(3);
 rerender({active:false});expect(session.dispose).toHaveBeenCalledTimes(1);
 const count=(session.snapshot as jest.Mock).mock.calls.length;act(()=>jest.advanceTimersByTime(500));expect(session.snapshot).toHaveBeenCalledTimes(count);
 expect(result.current.session.sample()).toEqual(zeroSignals());unmount();
});
test('returning creates a fresh silent session and stable renderer proxy',()=>{
 const first=makeSession(),second=makeSession();(createSoundSession as jest.Mock).mockReturnValueOnce(first).mockReturnValueOnce(second);
 const {result,rerender,unmount}=renderHook(({active})=>useSoundMode(active),{initialProps:{active:true}});
 const proxy=result.current.session;rerender({active:false});rerender({active:true});
 expect(result.current.session).toBe(proxy);expect(first.dispose).toHaveBeenCalledTimes(1);expect(second.playTrack).not.toHaveBeenCalled();expect(second.resume).not.toHaveBeenCalled();
 unmount();expect(second.dispose).toHaveBeenCalledTimes(1);
});

test('the current song survives mode switches without reverting to an older selection or autoplay',async()=>{
 const first=makeSession(),second=makeSession();let live=initialSoundSnapshot();
 (first.snapshot as jest.Mock).mockImplementation(()=>({...live}));
 (first.playTrack as jest.Mock).mockImplementation(async(id)=>{live={...live,trackUrl:`https://plyr.fm/track/${id}`,title:`Song ${id}`,status:'playing',playing:true}});
 (createSoundSession as jest.Mock).mockReturnValueOnce(first).mockReturnValueOnce(second);
 const {result,rerender,unmount}=renderHook(({active})=>useSoundMode(active),{initialProps:{active:true}});
 await act(async()=>{await result.current.session.playTrack('1');await result.current.session.playTrack('2')});
 rerender({active:false});expect(result.current.snapshot.trackUrl).toBe('https://plyr.fm/track/2');expect(result.current.snapshot.playing).toBe(false);
 rerender({active:true});expect(result.current.snapshot.title).toBe('Song 2');expect(second.playTrack).not.toHaveBeenCalled();
 await act(async()=>{await result.current.session.resume()});expect(second.playTrack).toHaveBeenCalledWith('2');unmount();
});
test('a composition can restore selection and preferences with sound off',()=>{
 const playback=makeSession();(createSoundSession as jest.Mock).mockReturnValue(playback);
 const {result,rerender,unmount}=renderHook(({active})=>useSoundMode(active),{initialProps:{active:false}});
 act(()=>result.current.restoreSelection({trackId:'42',title:'Quiet song',artist:'Artist',volume:.2,sensitivity:2,hitSensitivity:3}));
 expect(result.current.snapshot).toMatchObject({trackUrl:'https://plyr.fm/track/42',volume:.65,sensitivity:2,hitSensitivity:3,playing:false});
 rerender({active:true});expect(playback.setHitSensitivity).toHaveBeenCalledWith(3, 'project');expect(playback.playTrack).not.toHaveBeenCalled();unmount();
});

test.each([true, false])('failed selection keeps only a confirmed song (previous song %s)', async (previous) => {
  const playback = makeSession()
  const state = initialSoundSnapshot()
  let finish!: () => void
  const waiting = new Promise<void>((resolve) => { finish = resolve })
  ;(playback.snapshot as jest.Mock).mockImplementation(() => ({ ...state }))
  ;(playback.playTrack as jest.Mock).mockImplementationOnce(async () => {
    state.status = 'loading'
    await waiting
    state.status = 'error'
    state.error = 'Unavailable'
  })
  ;(createSoundSession as jest.Mock).mockReturnValue(playback)
  const { result, rerender } = renderHook((active) => useSoundMode(active), { initialProps: true })
  if (previous) act(() => {
    result.current.restoreSelection({ trackId: '58', title: 'Original', artist: 'Artist', sensitivity: 1, hitSensitivity: 1 })
  })
  const trackUrl = previous ? 'https://plyr.fm/track/58' : ''
  let pending!: Promise<void>
  act(() => { pending = result.current.session.playTrack('91') })
  expect(result.current.snapshot).toMatchObject({ trackUrl, status: 'loading' })
  await act(async () => { finish(); await pending })
  expect(result.current.snapshot).toMatchObject({ trackUrl, status: 'error' })
  expect(result.current.session.snapshot().trackUrl).toBe(trackUrl)
  rerender(false)
  expect(result.current.snapshot).toMatchObject({ trackUrl, playing: false })
  rerender(true)
  if (previous) {
    await act(async () => { await result.current.session.resume() })
    expect(playback.playTrack).toHaveBeenLastCalledWith('58')
  } else {
    expect(result.current.snapshot.trackUrl).toBe('')
  }
})
