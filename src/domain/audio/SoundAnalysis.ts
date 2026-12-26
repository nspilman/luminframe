import { clampPreference, LISTENING_DEFAULTS } from './ListeningSettings';

/** Values are controls, not perceived loudness, instrument identification, or beats. */
export interface SoundSignals {
    level: number;
    bass: number;
    mids: number;
    highs: number;
    accents: number;
    hits?: number;
    hitAge?: number;
    lowHitAge?: number;
}
export interface SoundRaw {
    rms: number;
    dbFS: number;
    peak: number;
    bandPower: {
        bass: number;
        mids: number;
        highs: number;
    };
}
export const zeroSignals = (): SoundSignals => ({
    level: 0, bass: 0, mids: 0, highs: 0, accents: 0
});
export const zeroRaw = (): SoundRaw => ({
    rms: 0, dbFS: -Infinity, peak: 0, bandPower: {
        bass: 0, mids: 0, highs: 0
    }
});
export const SOUND_CALIBRATION = {
    fftSize: 2048,
    // Fixed references retain dynamics; -60 dBFS amplitude is treated as silence.
    floorDb: -60, referenceDb: -9,
    // Native AnalyserNode Blackman window: mean-square window = .42² + .5(.5² + .08²).
    // Positive-frequency bin power × 2 / window mean square approximates signal power.
    spectralPowerCorrection: 2 / (.42 * .42 + (.5 * .5 + .08 * .08) / 2),
    attack: {
        level: .1, bass: .07, mids: .15, highs: .06
    },
    release: {
        level: .6, bass: .45, mids: .7, highs: .3
    },
} as const;
export function normalizePower(power: number, sensitivity = LISTENING_DEFAULTS.sensitivity): number {
    if (!(power > 0))
        return 0;
    // A soft amplitude knee preserves differences between loud passages instead
    // of pinning every value above referenceDb to 1. The floor only removes noise.
    const gain = clampPreference('sensitivity', sensitivity);
    const aboveFloor = Math.max(0, power * gain * gain - 10 ** (SOUND_CALIBRATION.floorDb / 10));
    const referencePower = 10 ** (SOUND_CALIBRATION.referenceDb / 10);
    return Math.sqrt(aboveFloor / (aboveFloor + referencePower));
}
/** Fractional bin-cell overlap; DC excluded. Boundary bins contribute only once. */
export function bandWeight(bin: number, binHz: number, low: number, high: number): number {
    if (bin === 0)
        return 0;
    return Math.max(0, Math.min((bin + .5) * binHz, high) - Math.max((bin - .5) * binHz, low)) / binHz;
}
export class SoundAnalysis {
    readonly signals = zeroSignals();
    readonly raw = zeroRaw();
    private weights: Float32Array[];
    constructor(readonly sampleRate: number, readonly fftSize = 2048) {
        const binHz = sampleRate / fftSize;
        this.weights = [[35, 250], [250, 2400], [2400, Math.min(12000, sampleRate / 2)]].map(([lo, hi]) => Float32Array.from({
            length: fftSize / 2
        }, (_, i) => bandWeight(i, binHz, lo, hi)));
    }
    reset() {
        Object.assign(this.signals, zeroSignals());
        Object.assign(this.raw, zeroRaw());
    }
    measure(left: Float32Array, right: Float32Array, leftDb: Float32Array, rightDb: Float32Array): SoundRaw {
        if (left.length !== this.fftSize || right.length !== this.fftSize || leftDb.length !== this.fftSize / 2 || rightDb.length !== this.fftSize / 2)
            throw new Error('Unexpected analysis buffer length');
        let square = 0, peak = 0;
        for (let i = 0; i < left.length; i++) {
            const l = Number.isFinite(left[i]) ? left[i] : 0, r = Number.isFinite(right[i]) ? right[i] : 0;
            square += (l * l + r * r) / 2;
            peak = Math.max(peak, Math.abs(l), Math.abs(r));
        }
        this.raw.rms = Math.sqrt(square / left.length);
        this.raw.dbFS = this.raw.rms > 0 ? 20 * Math.log10(this.raw.rms) : -Infinity;
        this.raw.peak = peak;
        let bass = 0, mids = 0, highs = 0;
        for (let i = 1; i < leftDb.length; i++) {
            const p = ((Number.isFinite(leftDb[i]) ? 10 ** (leftDb[i] / 10) : 0) + (Number.isFinite(rightDb[i]) ? 10 ** (rightDb[i] / 10) : 0)) / 2 * SOUND_CALIBRATION.spectralPowerCorrection;
            bass += p * this.weights[0][i];
            mids += p * this.weights[1][i];
            highs += p * this.weights[2][i];
        }
        Object.assign(this.raw.bandPower, {
            bass, mids, highs
        });
        return this.raw;
    }
    smooth(dt: number, valid: boolean, sensitivity?: number): SoundSignals {
        for (const key of ['level', 'bass', 'mids', 'highs'] as const) {
            const power = key === 'level' ? this.raw.rms * this.raw.rms : this.raw.bandPower[key];
            const target = valid ? normalizePower(power, sensitivity) : 0;
            const tau = target > this.signals[key] ? SOUND_CALIBRATION.attack[key] : SOUND_CALIBRATION.release[key];
            this.signals[key] += (target - this.signals[key]) * (1 - Math.exp(-Math.max(0, dt) / tau));
            if (this.signals[key] < 1e-6)
                this.signals[key] = 0;
        }
        return this.signals;
    }
}
