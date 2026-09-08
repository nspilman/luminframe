import {act, renderHook} from '@testing-library/react';
import {useSoundMode} from './useSoundMode';
import {createSoundSession} from '@/application/createSoundSession';
import {initialSoundSnapshot, SoundSessionPort} from '@/application/ports/SoundSessionPort';
import {zeroSignals} from '@/domain/audio/SoundAnalysis';
jest.mock('@/application/createSoundSession');
const makeSession=():SoundSessionPort=>({
 search:jest.fn(async()=>{}),playTrack:jest.fn(async()=>{}),pause:jest.fn(),resume:jest.fn(async()=>{}),stop:jest.fn(),setVolume:jest.fn(),setSensitivity:jest.fn(),setHitSensitivity:jest.fn(),sample:jest.fn(zeroSignals),snapshot:jest.fn(initialSoundSnapshot),dispose:jest.fn(),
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
