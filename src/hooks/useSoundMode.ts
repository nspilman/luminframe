import { useEffect, useMemo, useRef, useState } from 'react';
import { createSoundSession } from '@/application/createSoundSession';
import { SoundSessionPort, initialSoundSnapshot } from '@/application/ports/SoundSessionPort';
import { zeroSignals } from '@/domain/audio/SoundAnalysis';
export function useSoundMode(active: boolean) {
    const ref = useRef<SoundSessionPort | null>(null);
    const [snapshot, setSnapshot] = useState(initialSoundSnapshot);
    useEffect(() => {
        if (!active) {
            setSnapshot(initialSoundSnapshot());
            return;
        }
        const current = createSoundSession();
        ref.current = current;
        setSnapshot(current.snapshot());
        const timer = window.setInterval(() => setSnapshot(current.snapshot()), 100);
        return () => {
            window.clearInterval(timer);
            current.dispose();
            if (ref.current === current)
                ref.current = null;
        };
    }, [active]);
    const session = useMemo<SoundSessionPort>(() => ({
        search: q => ref.current?.search(q) || Promise.resolve(),
        playTrack: id => ref.current?.playTrack(id) || Promise.resolve(),
        pause: () => ref.current?.pause(),
        resume: () => ref.current?.resume() || Promise.resolve(),
        stop: () => ref.current?.stop(),
        setVolume: v => ref.current?.setVolume(v),
        setSensitivity: v => ref.current?.setSensitivity(v),
        setHitSensitivity: v => ref.current?.setHitSensitivity(v),
        sample: () => ref.current?.sample() || zeroSignals(),
        snapshot: () => ref.current?.snapshot() || initialSoundSnapshot(),
        dispose: () => ref.current?.dispose()
    }), []);
    return {
        snapshot, session
    };
}
