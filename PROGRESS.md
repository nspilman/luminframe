# Sound mode progress

7 September 2026 · local integration · not deployed to luminframe.com

## Working

- Sound is part of the existing image editor. The abandoned world scene and navigation have been removed from this branch and preserved outside the repository as a local archive.
- Search public plyr tracks, play/pause, original track/artist link, listening volume, playback position, and clear transport/analysis status.
- Connect an effect's Strength to Energy, Lows, Mids, or Highs. Signed response depth leaves authored parameters unchanged. Rest/live indicators, bypass, and reduced motion are available.
- Connections follow each effect through Apply, in-place editing, cancel, hide, reorder, undo/redo, and editor-session serialization. Legacy v3 sessions remain readable; v4 retains an in-place revision correctly.
- A single existing renderer loop uses cached materials and numeric uniform updates. Pausing or disconnecting settles to the resting look; leaving the editor disposes the audio session, and returning does not autoplay.
- Float stereo measurements combine channel energy, with actual sample-rate bin mapping, a documented Blackman power correction, fixed reference normalization, and time-based attack/release. The analysis branch has a permanently muted output to ensure native processing. Listening gain is separate and ramps over 30 ms.
- Volume, sensitivity, and reduced-motion preferences persist. Song playback does not persist or autoplay.
- Downloads/publishing use authored strengths and existing shader animation, with export feedback isolated from live modulation. Music is not recorded, uploaded, or included in exports.

## Verified

- `npm test -- --runInBand`: **53 suites, 467 tests, 1 snapshot passed**. Coverage includes signal math, stereo phase, calibration, time-based smoothing, transport cancellation, native-event races, persistence, binding lifecycle, material reuse, and export failure cleanup.
- `npm run build`: TypeScript and Vite production build passed. Existing warnings remain for bundle size, old Browserslist data, and ignored `use client` directives.
- Native browser harness `tests/browser/sound-analysis.html`: **42 assertions passed** at 44.1, 48, and 96 kHz using mono, identical stereo, opposite-polarity stereo, left-only audio, and silence through native OfflineAudioContext/AnalyserNodes. RMS matched within 0.002, peak within 0.001, integrated band power within 0.025 absolute. This checks the actual FFT and graph, not only fake spectrum arrays.
- In-app Chromium browser: public plyr search returned tracks; track 1247, “4:32 am” by nate, played with advancing position and nonzero measurements (observed −28.5 dBFS RMS, 0.138 sample peak, normalized energy 0.60). The initial dangling-analysis issue was found through this check and fixed with the silent sink.
- Browser UI: sample photo loaded; Dream connected to energy; resting Strength remained 100% while live Strength moved below it; Apply and reopening the effect retained the connection. Pause returned live Strength to 100%. Gallery → Editor retained the edit and stopped playback.
- Read-only CORS checks: plyr accepts `https://luminframe.com` and `http://localhost:3012`; it does not accept `http://127.0.0.1:3012`. Vite has a fixed development-only plyr proxy for the loopback address required by local OAuth. Production builds use the direct API.

## Limits and next refinement

- The mappings and response depths are artistic starting points. A person should audition them across more songs and images; automated measurements and visible movement cannot establish subjective musical quality.
- Continuous energy controls are implemented. Onsets, spectral centroid/flux mappings, pitch, tempo, audio-reactive video capture, microphone/file inputs, and automatic effect recipes are deliberately deferred as described in SOUND-MODE-DESIGN.md.
- The native calibration harness covers core amplitude/stereo behavior, not a complete browser conformance matrix. Safari/iOS and real-time frame-rate/latency profiling remain unverified.
- Multichannel sources follow Web Audio's explicit stereo speaker downmix before analysis. There is no channel-layout selector.
- A valid stream containing zero samples is reported as “no measurable signal”; this cannot by itself distinguish true silence from an access-policy issue.
- Existing dependency audit findings were not automatically upgraded as part of this feature; no dependencies or lockfiles changed.
- No production deployment or authenticated publish operation was performed. Production playback from luminframe.com still needs a deployment smoke test when this branch is released.

## Reproduce

Use README's npm commands, then open `http://127.0.0.1:3012/`.
The native calibration page is dev-only at `/tests/browser/sound-analysis.html`.
Base repository commit: `27b91f5a54ca8d9c64fb334c3c2fe4ab9b6ee9d4`.

## Response correction — 7 September 2026

- Replaced hard saturation above −9 dBFS with a soft amplitude knee. Louder passages now retain distinct control values; the −60 dBFS floor and fixed reference remain.
- New connections default to 35% response, directed downward near maximum resting strength. Response now spans −100% to +100%; existing saved depths are preserved.
- The Strength slider is explicitly labeled as the resting value beside the live indicator. The mobile sound tuning sheet is capped at 40% of viewport height so the image remains visible.
- Regression: native GPU harness at `/tests/browser/sound-render.html` verifies actual rendered pixel changes, return to rest, and immutable authored opacity. Red-channel results: rest 255 → driven 0 → rest 255; −9 dBFS 75 versus −3 dBFS 27 (previous normalization made these identical).
- Live editor check with Invert and plyr track 1247: playback advanced through 0:52, live strength changed (86%, 84%) with a 100% resting value, and the rendered image visibly blended. A prior preview stalled at 0:01 with zero samples; playback recovered after restarting the stale Vite preview. Its transient cause is not established.
- Full suite: 53 suites, 467 tests and one snapshot pass. Production build passes. This is a local correction, not a production deployment.

## Full-path diagnostics and bass accents — 7 September 2026

- Added opt-in Sound debug with a bounded 300-entry local trace, 2 Hz numeric snapshots, pause/clear/report controls, and existing console/error report integration.
- Trace distinguishes UI-predicted Strength from actual renderer uniforms. Includes audio/media clocks and transport events, raw measurements, derived bass contrast, canvas connectivity/context state, draw progress and sparse pixel fingerprints. Aggregated accent peaks and Strength ranges retain short changes between snapshots.
- Health checks identify frozen clocks, missing sound bindings, potentially clamped responses and stale rendering. These are observations, not automatic proof of a particular browser/network failure.
- User identified Chromatic Aberration and proposed compressed music as the cause. Absolute level is not a kick detector. Added Low accents: relative positive bass-envelope contrast with a 300 ms baseline, 10 ms attack and 160 ms release. It follows the existing binding lifecycle and session serialization. Defaults and saved Energy connections are unchanged.
- Native OfflineAudioContext/AnalyserNode regression: 48 checks pass, including repeated bass accents in a constant-RMS mixture at 44.1/48 kHz. Both accents detected above 0.7; maximum broadband RMS errors were 0.00506 and 0.00633. Pure tests also cover 30/60/120 Hz updates, steady bass, silence, source reset and long gaps.
- Actual editor trace: Dream + plyr 655 advanced audio/media clocks, changed actual Strength/pixels, retained binding after Apply, and returned actual Strength to 1 on pause. Chromatic Aberration + plyr 1247 + Low accents showed 9–10 distinct sparse pixel samples over five-second windows with advancing audio clocks and an attached, healthy canvas. No shader/playback errors appeared in this run.
- This verifies a live path, not the user's exact recording or subjective motion quality. Chromatic Aberration still modulates layer blend strength rather than its displacement Amount. Kick isolation, spectral-flux/onset detection, exact beats, and Safari testing remain unimplemented/unverified.
- Final verification: 54 suites, 474 tests and one snapshot passed; production TypeScript/Vite build passed with existing warnings. No deployment performed.
