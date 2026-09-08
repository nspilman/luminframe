# Sound mode progress

7 September 2026 · local integration on `sound-mode` · not deployed

## Working

- Public plyr search and playback live inside the existing image editor.
- Essentia.js 0.1.3 SuperFlux now supplies Hits and Low hits. The custom bass-accent detector has been removed. Low hits run the same established detector on low-pass-filtered audio.
- Native Web Audio decodes at 44.1 kHz; a local worker analyzes stereo channels independently in bounded windows and reports results progressively. Playback starts immediately. Source replacement cancels analysis, ignores stale results, and releases the worker.
- Sound connections can target existing numeric effect parameters. New connections prefer Amount when available, including Chromatic Aberration; existing Strength connections retain their behavior. Response depth and hit decay control the visual interpretation.
- Authored parameters, undo/redo, effect editing, session restoration, and export remain separate from live modulation. Pause settles to the resting look. Listening volume does not change analysis levels.
- Opt-in `?debug=1` reports detector progress, event counts, playhead/output timing, actual target uniforms, draw progress, and sparse pixel changes in a bounded local trace.

## Verified in this revision

- Full Jest run: **56 suites, 476 tests, one snapshot passed**. Includes cancellation/worker cleanup, hit timeline lookup, parameter routing, export restoration, persistence, and existing signal/lifecycle tests.
- TypeScript/Vite production build passed. Existing bundle-size, Browserslist, and `use client` warnings remain. The additional lazy worker bundle is approximately 2.49 MiB uncompressed.
- Five native-browser detector scenarios passed against both the development worker and actual production worker: kicks over a sustained mix, kicks in a constant-RMS mix, opposite-phase stereo, steady bass, and silence.
- Synthetic low-hit timing errors were approximately 9–32 ms against known attacks (60 ms test tolerance). Steady bass produced no repeated hits after its initial attack; silence produced none.
- Live plyr track 1247, “4:32 am” by nate: analysis completed in approximately 3.6 seconds, producing 152 full-band and 120 low-frequency hits. Chromatic Aberration's actual Amount changed while authored Amount stayed at 0.15 and Strength at 1. One trace window recorded Amount from 0.154 to 0.206 and ten distinct pixel samples over five seconds. Apply retained the connection.
- Earlier native Web Audio calibration verified amplitude/stereo behavior at 44.1, 48, and 96 kHz. That calibration was not rerun during this detector replacement; the obsolete custom-accent assertions were removed.

## Limits

- Low hits detect low-frequency attacks, including bass notes; they do not isolate or classify kick drums. Real-song kick accuracy has not been measured against annotated ground truth. Musical feel still needs listening across representative songs.
- Analysis separately fetches the song and holds decoded samples in memory. Encoded input is capped at 64 MiB; duration is capped at 15 minutes after native decoding, so this is not a hard peak decoded-memory bound. Native decoding itself is not cancellable, but stale results are discarded. Long-song memory/performance profiling remains outstanding.
- Safari/iOS, production-origin playback, and a broad device/latency matrix remain unverified. No microphone, beat grid, source separation, or audio-reactive video export is added.
- Essentia.js is AGPL-3.0; dependency licensing is recorded in THIRD_PARTY_NOTICES.md and the upstream license is included. No public deployment or authenticated publish operation was performed.

## Reproduce

Follow README for install and development commands. Open the editor at `http://127.0.0.1:3012/?debug=1`, select Chromatic Aberration, enable its sound connection, and use Low hits → Amount.

Run `npm test -- --runInBand` and `npm run build`. The detector browser harness is `/tests/browser/superflux.html`; its optional `asset` query accepts the generated `/dist/assets/onsets.worker.<hash>.js` path to test the packaged worker. Native meter and renderer harnesses remain under `tests/browser/`.

## Direction control

- Added per-effect Increase with sound / Decrease with sound buttons using the existing signed response depth. Switching preserves magnitude, target, and decay; saved connections retain their direction. New connections default to increasing.
- Browser check: Chromatic Aberration toggled +65% → −65% → +65%, with resting Amount unchanged at 0.15. Production build passed. Set resting Amount to zero for a hit-triggered burst.

## Expanded Sound preview

- Sound mode now fills the available workspace with its effect surface while preserving the original photo contain fit. Source samples outside the photo are transparent; intermediate and feedback sampling use the expanded surface coordinates. Compare covers the expanded surface and shows the original at the same size. Downloads retain existing framing.
- Native GPU harness `/tests/browser/expanded-canvas.html`: five checks passed for unchanged photo size, displacement beyond the photo edge, two-pass coordinate preservation, source-sized still export, and restored expanded preview after export. Full suite: 56 suites, 476 tests, one snapshot passed; production build passed.
- Extra room is limited to the existing workspace; a photo that fills one axis still reaches that workspace boundary. Arbitrary custom shader sampling through aliases or other sampling functions is not rewritten by this integration.

## Chromatic spill correction

- The initial expanded surface evaluated nonlinear shader coordinates outside the photo domain. Chromatic Aberration’s cubic displacement folded back through the image there, causing excessive fringes and an inverted apparent Amount response.
- Expanded sampling now continues the displacement evaluated at the nearest photo edge; coordinates inside the photo are unchanged. The shared renderer correction also applies to saved copies of this shader.
- Native GPU regression now uses the actual built-in Chromatic body: Amount 0 / 0.05 / 0.15 / 0.3 / 0.6 produced exterior fringe widths 0 / 2 / 5 / 10 / 19 pixels on a 64-pixel photo in a 320-pixel workspace. All six GPU checks passed; production build passed.
- Full regression suite: 56 suites, 476 tests, one snapshot passed.
