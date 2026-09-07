import { SoundAnalysis, normalizePower, bandWeight } from './SoundAnalysis';
const wave = (size: number, amp: number, cycles = 32) => Float32Array.from({
    length: size
}, (_, i) => amp * Math.sin(2 * Math.PI * cycles * i / size));
const silentDb = () => new Float32Array(1024).fill(-Infinity);
describe('Sound analysis measurements', () => {
    test.each([22050, 44100, 48000])('RMS convention and stereo phase at %i Hz', fs => {
        const meter = new SoundAnalysis(fs), left = wave(2048, 1), right = Float32Array.from(left, x => -x), db = silentDb();
        meter.measure(left, right, db, db);
        expect(meter.raw.rms).toBeCloseTo(Math.SQRT1_2, 6);
        expect(meter.raw.dbFS).toBeCloseTo(-3.0103, 4);
        expect(meter.raw.peak).toBeCloseTo(1, 6);
        const identical = meter.measure(left, left, db, db).rms;
        expect(identical).toBeCloseTo(Math.SQRT1_2, 6);
        expect(meter.measure(left, new Float32Array(2048), db, db).rms).toBeCloseTo(.5, 6);
    });
    test('unclamped sample peak, silence, DC and small noise remain honest', () => {
        const meter = new SoundAnalysis(48000), db = silentDb(), dc = new Float32Array(2048).fill(1.2);
        meter.measure(dc, dc, db, db);
        expect(meter.raw.peak).toBeGreaterThan(1);
        expect(meter.raw.bandPower.bass).toBe(0);
        expect(normalizePower(1e-8)).toBe(0);
        expect(normalizePower(0)).toBe(0);
        meter.measure(new Float32Array(2048), new Float32Array(2048), db, db);
        expect(meter.raw.rms).toBe(0);
        expect(meter.raw.dbFS).toBe(-Infinity);
    });
    test.each([22050, 44100, 48000])('integrated Blackman spectrum scales to sine power at %i Hz', fs => {
        const meter = new SoundAnalysis(fs), db = silentDb(), bin = Math.round(1000 * 2048 / fs), amp = .5;
        // Exact bin-centred periodic Blackman-windowed sine: main amplitude .42*A/2,
        // adjacent amplitudes .5*A/4 and next-adjacent .08*A/4 under native 1/N FFT.
        db[bin] = 20 * Math.log10(.42 * amp / 2);
        for (const side of [-1, 1]) {
            db[bin + side] = 20 * Math.log10(.5 * amp / 4);
            db[bin + 2 * side] = 20 * Math.log10(.08 * amp / 4);
        }
        meter.measure(wave(2048, amp, bin), wave(2048, amp, bin), db, db);
        expect(meter.raw.bandPower.mids).toBeCloseTo(amp * amp / 2, 6);
        expect(meter.raw.bandPower.bass).toBe(0);
        expect(meter.raw.bandPower.highs).toBe(0);
    });
    test('boundary weights partition bins without double counting and omit DC', () => {
        for (const fs of [22050, 44100, 48000])
            for (const edge of [250, 2400]) {
                const hz = fs / 2048, bin = Math.round(edge / hz);
                expect(bandWeight(bin, hz, 35, edge) + bandWeight(bin, hz, edge, Math.min(12000, fs / 2))).toBeCloseTo(1, 6);
            }
        expect(bandWeight(0, 48000 / 2048, 0, 250)).toBe(0);
    });
    test('time-based attack and release agree at 30, 60, and 120 Hz', () => {
        const results = [30, 60, 120].map(rate => {
            const meter = new SoundAnalysis(48000);
            meter.raw.rms = .2;
            for (let i = 0; i < rate; i++)
                meter.smooth(1 / rate, true);
            const attack = meter.signals.level;
            for (let i = 0; i < rate; i++)
                meter.smooth(1 / rate, false);
            return [attack, meter.signals.level];
        });
        expect(results[0][0]).toBeCloseTo(results[2][0], 10);
        expect(results[0][1]).toBeCloseTo(results[2][1], 10);
    });
    test('reset discards previous source; a long stall produces bounded finite controls', () => {
        const meter = new SoundAnalysis(48000);
        meter.raw.rms = 1;
        meter.smooth(20, true);
        expect(meter.signals.level).toBeLessThanOrEqual(1);
        meter.reset();
        expect(meter.signals.level).toBe(0);
    });
});

// The old linear dB remap saturated ordinary mastered music at -9 dBFS,
// leaving an almost constant visual value even while the track changed.
test('musical dynamics remain distinct above the reference and across quieter passages', () => {
    const signal = (db: number) => normalizePower(10 ** (db / 10));
    expect(signal(-9)).toBeLessThan(signal(-3));
    expect(signal(-3)).toBeLessThan(signal(0));
    expect(signal(0)).toBeLessThan(1);
    expect(signal(-15) - signal(-30)).toBeGreaterThan(.3);
    expect(signal(-60)).toBe(0);
});

describe('relative low accents', () => {
    test.each([30, 60, 120])('detects repeated bass accents with constant total RMS at %i updates/sec', rate => {
        const meter = new SoundAnalysis(48000);
        meter.raw.rms = .5; // Simulate a mastered track with steady broadband energy.
        const run = (power: number, seconds: number) => {
            meter.raw.bandPower.bass = power;
            let peak = 0;
            for (let i = 0; i < rate * seconds; i++) {
                meter.smooth(1 / rate, true);
                peak = Math.max(peak, meter.signals.accents);
            }
            return peak;
        };
        run(.001, 2);
        const level = meter.signals.level;
        expect(meter.signals.accents).toBe(0);
        expect(run(.016, .1)).toBeGreaterThan(.8);
        run(.001, 1.9);
        expect(meter.signals.accents).toBeLessThan(.001);
        expect(run(.016, .1)).toBeGreaterThan(.8);
        expect(meter.signals.level).toBeCloseTo(level, 6);
    });
    test('steady bass, silence, source reset and long stalls do not fabricate hits', () => {
        const meter = new SoundAnalysis(48000);
        meter.raw.bandPower.bass = .2;
        for (let i = 0; i < 120; i++) meter.smooth(1 / 60, true);
        expect(meter.signals.accents).toBe(0);
        meter.reset();
        meter.raw.bandPower.bass = 1;
        meter.smooth(1 / 60, true);
        expect(meter.signals.accents).toBe(0);
        meter.raw.bandPower.bass = 4;
        meter.smooth(2, true);
        expect(meter.signals.accents).toBe(0);
        meter.reset();
        for (let i = 0; i < 120; i++) meter.smooth(1 / 60, true);
        expect(meter.signals.accents).toBe(0);
    });
});
