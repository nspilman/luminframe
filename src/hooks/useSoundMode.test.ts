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
 expect(result.current.snapshot).toMatchObject({trackUrl:'https://plyr.fm/track/42',volume:.2,sensitivity:2,hitSensitivity:3,playing:false});
 rerender({active:true});expect(playback.setHitSensitivity).toHaveBeenCalledWith(3);expect(playback.playTrack).not.toHaveBeenCalled();unmount();
});
