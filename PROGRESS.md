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


## Architecture consolidation after the Alexander audit

- Shared binding resolution now owns defaults, bounds, missing-target behavior, and the authored resting value. Labels no longer choose routing; removed named controls cannot silently drive opacity.
- RenderLayout carries explicit photo bounds and edge policy independently of audio. GPU buffers have a 4-million-pixel / 4096-side budget. Portrait/landscape replacement updates bounds even with an unchanged canvas size. Resize requests during capture are deferred and restored afterward.
- ShaderFrog 7.0.1 replaces regex-based shader adaptation with scoped parsing. Unsupported legacy sampling/preprocessing retains the original shader and an image-bounded stack. Compiled adaptations are cached per effect. A real feedback fixture also exposed and verified a Three r170 texture-unit compatibility correction.
- Analysis jobs serialize native decoding, skip canceled queued jobs, enforce a 128 MiB decoded PCM budget before channel copies, and exchange typed messages containing incremental events and analyzed-through time. The UI distinguishes pending coverage from no detected hits.
- Verification: 60 suites / 486 tests / one snapshot passed; production build passed. In-app browser: 11 GPU contract checks, six SuperFlux scenarios against each of development and packaged workers (including chunk-boundary attacks), and a native fetch/decode/worker/coverage integration check passed.
- `npm run test:browser` now builds and runs four Playwright tests covering those fixtures. Test discovery succeeded. The standalone Chromium launch was blocked by this sandbox (SIGTRAP/process restrictions), so a successful unattended runner execution is not claimed. The same fixtures passed through the in-app browser.
- Normal-editor smoke test: sample photo, Chromatic controls, and sound connection rendered without shader errors. Algorithm details now live under Listening settings; the main controls describe musical behavior.
- Limits remain explicit: arbitrary legacy shaders may be image-bounded; native decoding cannot be interrupted and its peak allocation occurs before duration/PCM checks. Real-song kick precision, long-input peak-memory profiling, Safari/iOS, and musical listening judgments remain unverified. No deployment or external publication was performed.


## Independent effect gestures

- Hits and Low hits now support per-effect attack, hold, decay, and curve controls, with Snap, Bloom, and Drift starting points. A compact SVG previews the exact envelope and follows the current event age. Each hit restarts the gesture.
- Peak specifies an absolute endpoint while the original slider remains the resting value. Direction, reduced motion, Apply, and saved sessions use the same bounded mapping. Existing connections preserve legacy depth/decay behavior until the corresponding new controls are edited.
- Detection stays shared; gesture evaluation is a pure playhead-based function. No new visualization dependency, analysis job, or animation loop was added.
- Verification: 61 suites / 490 tests / one snapshot passed; production build passed. Native GPU gesture fixture passed rest → peak → hold → decay end → pause → seek with sampled red values 0 / 255 / 255 / 0 / 0 / 255 and unchanged authored shift. In the normal editor, Bloom showed 0.20 s attack, 0.05 s hold, 0.80 s decay, Rounded curve; Apply/reopen retained its 1.05 s shape and Amount resting 0.150 / peak 0.540. Visual layout inspected in the in-app browser.
- The Playwright suite now includes a fifth gesture fixture; an unattended run remains unverified due to the previously observed standalone Chromium sandbox restriction. This milestone used the in-app browser for the GPU/UI checks.
- Scope: instrument isolation, stem import, alternate retrigger policies, and independent continuous-signal follower timing are not implemented. No deployment or publication performed.

## Whole-path architecture follow-up

- Audited session lifecycle, shared event timing, per-effect expression, editor persistence, renderer restoration/export, and bounded diagnostics.
- Consolidated event age/envelope/response selection and endpoint/direction edits in SoundBinding. Preview, rendering, and diagnostics share the shaped-response contract. Stored gestures are validated once when read.
- New connections capture their absolute peak on enable. Legacy routes remain unchanged. Direction reversal preserves the requested excursion through clipping; a route at a boundary can recover movement. Debug warnings distinguish a resting gesture from a response blocked at a limit.
- Regression coverage added for resting-value edits, clipped direction reversal, legacy preview/render agreement, and resting-gesture diagnostics. No new dependency or subsystem introduced.
- Verification: 61 suites / 494 tests / one snapshot and production build passed. Native GPU gesture fixture passed again with 0 / 255 / 255 / 0 / 0 / 255 pixels and unchanged authored value. Local preview restarted on port 3012. Prior platform/source-separation limitations remain; no deployment performed.


## Configurable Hits transient sensitivity

- Added Transient sensitivity (0.25×–4×) under Hits, shared across Hits connections and persisted with listening preferences. 1× retains the original SuperFlux thresholds; higher values lower both peak-picking thresholds. Low hits calibration and per-effect gesture shape remain unchanged.
- Adjustments coalesce for 400 ms, cancel obsolete analysis, clear stale maps, and reanalyze without restarting playback. Stop cancels pending changes. Reanalysis currently fetches/decodes again; hit-driven effects wait for new coverage, including Low hits while its unchanged analysis is recomputed.
- Verified: 62 suites / 498 tests / one snapshot passed; production build passed. Native SuperFlux synthetic amplitude sweep detected 0 / 1 / 6 attacks at 0.25× / 1× / 4×, with identical Low hits timestamps. Normal editor Hits control rendered at 1× and a native slider click updated application state to 2.15×. Preference persistence, coalescing, cancellation on stop, and worker option forwarding are covered by tests.
- Added a repeatable browser fixture at /tests/browser/transient.html and a sixth Playwright contract. The fixture ran in the in-app browser; unattended Playwright execution remains unverified. Real-song precision at different sensitivities still needs listening. Local only; no deployment.


## Two modes and compositions — step 1

- Image (`/`) and Music (`/music`) now have explicit navigation. They share the mounted editor and authored effect stack; the music surface and sound controls appear only in Music. Leaving Music disposes its audio session and detaches live modulation without deleting effect connections.
- Alexander-inspired review: two clear entrances strengthen the user's sense of place while one underlying editor avoids competing copies of the same work. Switching modes preserves the photo and effects. The sound ON/OFF control remains an instrument control within Music, rather than the only way to discover the mode.
- Composition persistence is the next step; mode separation alone does not complete the goal.

## Two modes and compositions — step 2

- Added named composition documents, IndexedDB save/open, portable JSON backup/import, and a proposed separate com.luminframe.composition lexicon. Documents retain embedded photo assets, applied effects and hidden state, active draft, per-effect sound connections/gestures, song reference, and listening preferences. No audio is embedded or autoplayed.
- QWAN review: saving is beside the Music instrument, distinct from image publication. A durable named home and portable backup support continuity. Missing dependencies fail visibly instead of disappearing. Review of the first browser reopen exposed an effect-library loading race; composition actions now wait for official library initialization. Restoring clears unrelated image-remix provenance.
- Verified initial implementation: 63 suites / 500 tests / one snapshot, production build passed. Native browser saved a photo plus Chromatic Hits draft, navigated the page away, then reopened with Amount 0.150, Peak 0.540, Hits, and transient sensitivity 2.15 restored. The library-race correction and Save a copy addition still need final verification.
- Remaining: verify applied-stack/song and backup round trips, final mode-switch behavior and layout; improve validation where tests reveal gaps. The proposed lexicon is not registered or published; public remote composition persistence is not enabled.


## Two modes and compositions — step 3 and completion audit

- Music has its own welcome copy and page title. Export image / Publish image are explicitly distinct from Save composition. Import validates typed parameters and sound gestures before restoring; malformed settings cannot be silently discarded.
- QWAN review: confirmed the photo remains the center, the modes share one pipeline, saved work has a named home and portable backup, and destructive replacement is explained beside Open. Missing effects remain visible dependencies; no additional renderer, analysis engine, or public upload is hidden behind saving.
- Final verification: 63 suites / 501 tests / one snapshot passed; production build passed. Native browser saved and reopened an applied Chromatic effect after full navigation, retained its photo, and switched to Image with Applied 1 retained and Music controls absent. Screenshot inspected the distinct Music navigation and composition controls. Native IndexedDB → portable JSON → image decoding fixture passed ordered effects, hidden state, gesture, peak, song ID, and listening preferences. The first fixture assertion was corrected to compare semantic fields rather than JSON property order.
- Requirement audit: explicit Image/Music entry points implemented; local persistent compositions and portable backups implemented; composition lexicon and persistence architecture recorded; three coherent implementation commits; each step received a recorded Alexander-inspired review. Public composition publishing is deliberately not enabled or claimed: the proposed schema has not been registered, and remote/OAuth integration needs separate verification. No external writes performed.
- Limits: compositions refer to effect identifiers rather than freezing shader implementations. Missing effects block opening; changed remote shaders can change the look. Browser storage may be cleared, so export backups. Audio availability depends on the referenced plyr song. Unattended Playwright and a broad mobile/Safari matrix remain unverified.


## Multiple audio mappings per effect

- Added Add sound mapping / Remove controls within each effect. Each numeric target can follow a different audio source, direction, peak and event gesture. Occupied targets cannot be assigned twice; at most 32 routes per effect. Existing single routes remain readable; empty lists mean explicit removal.
- The pipeline, draft state, renderer port, session serializer and composition validator carry the same routing representation. Rendering and diagnostics are per target, with one shared analysis sample. Exports use all authored resting values; removing mappings clears old offsets.
- QWAN review recorded in architecture section 39: complete relationships belong inside the effect; one writer per parameter makes behavior clear without a mixer, additional clocks or duplicated detection. Upper-bound defaults move downward to avoid a motionless starting point.
- Verification: 63 suites / 503 tests / one snapshot passed; production build passed. GPU fixture /tests/browser/mappings.html passed independent low-hit displacement/high-band brightness and removal with pixels 255 / 64 / 0 / 255 / 0 (fixture waits for initial texture upload). Native UI saved and reopened a composition after reload with Hits → Amount peak 0.540 and Highs → Strength peak 0.500 intact. Tests cover two uniforms, export restoration, removing one/all routes, and serialized route arrays/empty lists.
- Added eighth Playwright contract; native in-app execution verified, unattended runner remains unverified. Low hits still means low-frequency attacks, not isolated kick drums. No deployment performed.


## Architecture cleanup — 2026-09-13

- Backup imports now create new identities, preserving newer local originals. Validation rejects malformed mapping targets and invalid decay values instead of silently changing their meaning.
- Workspace song selection and preferences survive disposal of playback resources. Returning to Music waits for Play; composition saving and restoration work with Sound off.
- A document revision check cancels composition decoding when newer editor work overtakes it. Source operation generations also prevent an older image load from replacing a newer source.
- IndexedDB v2 atomically maintains lightweight summaries with documents. Its migration handles each record independently; unreadable records remain listed and can be exported raw for recovery. Listing no longer retrieves every embedded photo.
- QWAN review, persistence step: preserve the identity and continuity of a person's work; allow local repair without forcing the whole library to fail. Playback lifetime and document lifetime now have distinct ownership. One shared renderer, analysis pipeline, and mapping model remain intact.
- QWAN review, restoration step: newer deliberate edits take precedence over delayed loading. Invalid relationships fail visibly at the document boundary. No additional event bus, rendering system, or generalized controller framework was introduced.
- Verification: 63 suites / 508 tests / one snapshot passed; production build passed. New regressions cover imported identity, malformed targets, song retention, restoration with Sound off, and superseded composition opens. Native browser fixtures passed v1 storage migration, mixed-validity recovery, metadata-only listing, non-overwriting imports, and full composition/photo roundtrip. Native UI confirmed Save composition remains enabled with Sound off.
- Limits: unattended Playwright was not rerun; native fixtures are separate evidence. A broad browser/mobile matrix and fresh real-track listening test were not performed in this cleanup. The shared durable schema still resides in the editor-session module; extracting it is a future boundary improvement, not required for these fixes. Existing dependency bundling warnings remain.

## Fullscreen completion — 2026-09-13

- Canvas fullscreen uses the existing mounted renderer, with visible entry/exit controls, Escape exit, browser-state synchronization, and an actionable error if entry fails.
- QWAN review: the photo remains the center; expanding its room does not create a second scene or discard state. An obvious return keeps immersion reversible. Event listeners are removed when the canvas unmounts.
- Verification: native browser entered fullscreen, displayed Exit fullscreen, and returned to Enter fullscreen after Escape. Production build and the 508-test suite include the final code. Broader browser fullscreen behavior remains unverified.

## Music records without embedded images — 2026-09-16

- New composition v2 records store the reusable effect stack, sound routes,
  listening preferences, and plyr track metadata without embedding a source image.
  Opening one applies it to the image already in the workspace; legacy v1
  image-backed records remain readable.
- Image-valued effect parameters are rejected for v2 so a reusable music record
  cannot carry a hidden image dependency. The AT Protocol lexicon now describes
  the image-free record and requires its public track reference.
- QWAN review: the music arrangement is now the center of the saved object. A
  song can travel between images, while the image editor remains the place that
  owns pixels. The boundary is explicit and reversible rather than silently
  dropping an image during serialization.
- Verification: 63 suites / 510 tests / one snapshot passed; production build
  passed. The native persistence fixture now verifies an empty image list and
  restores against the current source image.

## Track scrubbing — 2026-09-16

- Music transport now exposes a track-position slider once plyr metadata is
  available. Seeking uses the existing HTML audio element, clamps to duration,
  and preserves whether playback was paused or running.
- Seeking resets live meters and transient envelopes at the new playhead so the
  visual response does not carry stale audio from the previous position.
- QWAN review: the listener can move through a song directly from the same quiet
  transport, with no second clock or hidden playback path. The position control
  remains available to keyboard users and is absent until a real duration exists.
- Verification: 63 suites / 511 tests / one snapshot passed; production build
  passed. Browser-level drag behavior remains a native interaction check.

## QWAN cleanup of transport and Music records — 2026-09-18

- Audited the recent image-free record and scrubbing changes. Corrected stale
  export and size-limit language so the interface tells the truth about what a
  Music record contains.
- Centralized finite, duration-bounded playhead normalization in the audio port;
  both the scrubber and browser session now share the same transport boundary.
- QWAN review: one playhead, one owner, one vocabulary. The UI does not invent a
  second clock, and the saved Music object does not imply an image it no longer
  stores. Invalid input falls back to a safe position at the boundary.
- Verification: 63 suites / 511 tests / one snapshot passed; production build
  passed. Existing WebGL test output still includes jsdom's expected unavailable
  canvas warnings; no new failures were introduced.

## Higher-level QWAN cleanup — 2026-09-18

- Made the reusable Music arrangement a named domain boundary. `MusicSession`
  and `createMusicComposition` now own the image-free conversion, naming, and
  validation; React controls only coordinate capture, storage, and display.
- QWAN review: the saved musical idea has its own center instead of borrowing an
  editor session and leaving empty image fields behind. The pixel editor still
  owns pixels, while Music owns arrangement and song.
- Verification: the arrangement boundary has direct regression coverage; the
  focused transport/composition tests (33 tests) and production build passed.

## Bringing shared audio concepts home — 2026-09-18

- Moved the complete sound-route wire grammar into `domain/audio/SoundBinding`.
  Editor snapshots and composition validation now use the same strict parser for
  targets, peaks, decay, gestures, route counts, and duplicate targets.
- `useSoundMode` now retains only `SoundSelection` (song identity and listening
  preferences). Playback position, meters, hit timelines, and analysis validity
  remain ephemeral session state and are no longer copied across mode lifetimes.
- QWAN review: each musical idea has one home. A route is an audio-domain value;
  a saved song choice is durable selection; a running audio graph is a disposable
  instrument. The boundaries are smaller without introducing a second event bus
  or state system.
- Verification: focused routing, composition, and lifecycle tests passed; the
  production build passed. Full-suite verification remains the final step for
  this cleanup.

## Clarifying the Music flow — 2026-09-18

- Reduced the visible path to the useful sequence: enable Sound, choose a song,
  play it, then shape an effect. An empty Sound state now opens with a direct
  “Choose a song” prompt instead of exposing a wall of controls.
- Moved save-a-copy, backup import/export, recovery, diagnostics, sensitivity,
  and reduced-motion settings behind labeled disclosures. Existing effect
  mappings and the track scrubber remain available when needed.
- QWAN review: the center is now legible at a glance. Primary actions share one
  quiet transport; maintenance and expert controls stay close, but do not
  compete with listening and shaping.
- Verification: 64 suites / 513 tests / one snapshot passed; production build
  passed. The build retains existing chunk-size and stale Browserslist warnings.

## Publishing visualizer works to the PDS — 2026-09-18

- Added the `com.luminframe.visualizer` record boundary. Publish writes a named plyr
  song reference, listening preferences, and the image-free serialized effect
  palette, including per-effect sound mappings. No audio or source image is
  uploaded.
- Music now has a visible **Publish to PDS** action beside local Save composition;
  it uses the existing OAuth session and reports a PDS record link on success.
  Image publishing remains a separate `com.luminframe.image` workflow.
- QWAN review: one musical work has one durable home. The song and the forces
  that shape its effects travel together, while pixels remain owned by the image
  record and playback remains local and disposable.
- Verification: 65 suites / 514 tests / one snapshot passed; production build
  passed. Lexicon registration and remote listing still require the authority
  account and a later read-side implementation.

## Musical reactivity audit after cleanup — 2026-09-19

- Audited the recent composition/audio-boundary cleanup against the live path:
  `BrowserSoundSession` → `SoundSessionPort` → `useEditorSound` → renderer
  `sample()` → `effectiveParameter()` → shader uniform. The cleanup changed
  durable selection ownership and UI disclosures; it did not change signal
  calibration, hit envelopes, sound-response math, or the GPU modulation loop.
- Focused verification passed: 5 suites / 47 tests covering renderer pixels,
  independent mappings, gestures, hit envelopes, transport lifecycle, and song
  retention across mode switches. Full-suite coverage remains 65 suites / 514
  tests.
- Debug checkpoint for a native run: `renderer-input attached` confirms the
  bridge; `audio` must show `playing:true`, `validity:"valid"`, and nonzero
  `signals`; `renderer` must show an enabled route with changing `response` and
  `uniformValue`. A zero at each stage identifies the failing boundary.
- Browser integration verification remains pending because the Playwright
  harness could not bind its configured localhost port in this environment.

## Canonical local built-ins for music publishing — 2026-09-19

- Dev authoring copies of registered shaders now collapse to their canonical
  recipe keys at the effect registry and publish boundary. A composition using
  `local://chromatic-aberration` therefore publishes as `chromaticAberration`.
- Genuinely custom `local://` and `draft://` effects remain blocked until they
  are published from the Shader Editor, preserving durable-record integrity.
- QWAN review: the authoring copy and the published identity now have one clear
  center; the boundary still tells the truth about effects that have no durable
  home.
- Verification: focused key-normalization and publishability tests passed;
  TypeScript/Vite production build passed; `git diff --check` passed.
