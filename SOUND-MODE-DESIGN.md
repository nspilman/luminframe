# Sound mode: the existing image, listening

Original design proposal · 7 September 2026

Implementation update: Sound mode is now integrated. Essentia.js SuperFlux supplies Hits and Low hits; connections can drive existing numeric effect parameters, including Amount. The original proposal below records the design rationale; current behavior, verification, and limits are in PROGRESS.md and ARCHITECTURE.md §29.

## Assignment

Add sound mode to Luminframe’s existing image editor. Search for and play a public song from plyr.fm; let its sound modulate existing effect strengths. The photograph, effect stack, sliders, and renderer remain the instrument. Atmospheric means restrained, coherent changes that let the image and song remain recognizable.

This supersedes the separate `/world` prototype. That local work has not been deployed. Its audio analysis and cancellation tests may be reused after removing unrelated inputs; its scene and navigation do not belong in this design. The remaining proposal text describes the original scope; subsequent implementation is recorded above.

## What the source already provides

- `useShaderEditor` owns the photo, immutable `EditPipeline`, committed-effect history, and live draft. A draft can replace an applied effect in place while it is being edited.
- `RenderEditUseCase` resolves that structure into ordered passes. Hidden effects are omitted at this single rendering boundary.
- `ThreeJSRenderingAdapter` owns multipass drawing, an animation clock, and export. Its loop currently runs for time-dependent or feedback shaders.
- `ShaderEffect.inputs` describes numeric bounds; the parameter registry renders controls. `shaderConfig` automatically supplies every effect with an `opacity` uniform.
- The repository’s architecture already emphasizes wholeness, one rendering path, earned ports, and hooks that orchestrate presentational components.

## Patterns adapted from Christopher Alexander

These are applications of Alexander’s work to this editor, not quotations or claims of his endorsement. His account of centers says additions should strengthen the significant places already present. [Source: An Introduction to Centers](https://www.patternlanguage.com/sequences/otherinfo/centers.html).

| Pattern | Concrete design consequence |
| --- | --- |
| Strengthen the existing center | Keep the image canvas central. Add a small Sound control to the editor and a compact plyr transport near the canvas edge. |
| A boundary that serves the center | Track title, artist, play/pause, and volume remain accessible. Search expands temporarily, then closes to restore room for the image. |
| Local relationships | A sound connection lives beside the strength slider it affects. Selecting “Low,” “Mid,” or “High” has an immediately visible local consequence. |
| Gradual transitions | Strength eases toward its audio-driven value and settles back to the authored value in silence. Song changes release the old response before the next enters. |
| Echoes | Effects can share one smoothed musical signal, with different depths. They feel related without moving identically. |
| Inner calm | Begin with one subtle response. Keep the resting slider position visible; show a quiet moving marker for the rendered value. Avoid flashing controls or automatically animating every effect. |
| Unfolding through small improvements | Judge one song, one image, and one strength connection before adding more signal types or routing controls. |

## One path from song to image

```text
plyr search / public track resolution
                ↓
      browser audio playback
          ↙             ↘
 pre-volume analysis   listening volume → speakers
          ↓
 smoothed low / mid / high / loudness
          ↓
 effect binding + authored strength → bounded effective strength
          ↓
 existing render passes → existing Three.js canvas
```

Plyr documents unauthenticated public search and streaming. Use these through a small adapter, retaining title, artist, and the original track link. Resolve playable media through the API; an opaque embedded player would not give our analyser ownership of the audio graph. Verify cross-origin analysis on actual resolved streams and report blocked/unavailable tracks honestly. No account integration is needed for this first slice. [Source: plyr developer documentation](https://docs.plyr.fm/developers/).

### Domain: authored state and modulation

A sound binding contains a feature, a signed depth expressed as a fraction of the parameter’s range, and an enabled flag. Initially the only target is `opacity`; the existing range descriptor is the authority for its bounds.

For normalized signal `s`, base value `b`, depth `d`, and bounds `[lo, hi]`:

`effective = clamp(b + d × (hi − lo) × s, lo, hi)`

The ordinary slider changes `b`. Sound never overwrites it. Negative depth supports breathing down from a full-strength effect. The UI must indicate when a setting has no room to move because the result is clamped.

Attach optional bindings to each applied-effect instance, alongside its authored parameters. This avoids addressing an effect by array index or shader name: two copies can respond independently, and reorder moves the binding with its effect. A live draft has the same binding state; Apply, cancel, replace, undo, and redo carry it consistently. Hidden effects retain bindings but contribute no rendered response.

Local editor-session serialization versions this optional state. Existing sessions load with sound disabled. Public recipe records remain compatible; sound configuration is not silently added to the published schema.

### Application: one sound session

A `useSoundMode` hook orchestrates selection, transport, connection edits, and readable status. Small playback and track-catalog ports are constructed at the existing composition boundary. Pure analysis and modulation code stays independent of React, Three.js, and plyr’s response shapes.

Audio features live in a bounded session snapshot, read by the renderer. React updates transport and meters at a modest rate; it does not rewrite the effect stack on every audio frame.

### Rendering: extend the existing clock

Extend the current rendering port with a live numeric-modulation input. `RenderEditUseCase` resolves authored passes and their bindings together, preserving the correspondence through hidden-effect filtering and draft substitution.

The adapter’s existing frame loop samples modulation and applies effective numeric uniforms while drawing those same passes. Run while a time-based effect needs frames or sound modulation is active; continue briefly for release-to-rest. Do not introduce a second canvas, a second render loop, or per-frame history entries. Inspect material caching and uniform updates before connecting continuous input so the change does not cause avoidable shader/material churn.

### Lifecycle and export

Pause stops playback and releases the sound response to authored values. Disabling sound or leaving the editor disposes playback and analysis, including pending requests; returning never starts music automatically. Listening volume sits after the analysis split, so quieter speakers do not erase the response. Respect reduced motion by reducing depth and lengthening smoothing.

For the first slice, download and publish use the authored look and existing animation semantics, explicitly labeled when sound mode is active. Live sound modulation is suspended during export and restored afterward. Audio-reactive video export would require a deterministic audio timeline and is separate work.

## Smallest complete increment

1. Plyr search, track attribution, and play/pause inside the current editor.
2. Connect the selected effect’s Strength to smoothed loudness; adjust signed response depth. Apply preserves the connection in the stack.
3. Verify that one image breathes convincingly with one song, then expose low/mid/high choices using the same mechanism.
4. Expand to other continuous numeric parameters only after this interaction works. Integer/discrete controls, microphone input, routing graphs, and a new 3D scene are outside this slice.

Tests should cover bounded modulation, silence release, unchanged authored values, duplicate effects, draft/Apply/cancel, reorder/undo, pending track cancellation, route cleanup, and export isolation. Browser/listening checks must establish real plyr playback and analysis, the relationship to the music, and an unchanged normal editing experience. Performance must be measured with an actual effect stack; no frame-rate promise is assumed.

## Audio vocabulary and ideal default mappings

Added 7 September 2026. These are artistic defaults to audition, not universal laws relating sound to color. Alexander’s useful constraint is a hierarchy of responses: one broad movement, a smaller supporting change, then occasional detail. The image should retain quiet areas and its authored character.

| Attribute | Honest meaning | Suggested existing effect connection | Initial response character |
| --- | --- | --- | --- |
| Overall energy | Short-window RMS, combined across channels | Dream Strength | Broad breathing; 100 ms attack / 600 ms release; 10–15 percentage points of opacity travel |
| Low energy | Power in roughly 35–250 Hz | Wave Strength | Weight and slow displacement; 70 ms / 450 ms; 5–10 points, using a gently authored Wave amplitude |
| Mid energy | Power in roughly 250–2,400 Hz | Temperature or another chosen color effect’s Strength | Body and warmth; 150 ms / 700 ms; 5–10 points |
| High energy | Power in roughly 2,400–12,000 Hz, limited by Nyquist | Neon Glow Strength | Fine luminous detail; 60 ms / 300 ms; 3–6 points; conservative source effect settings |
| Spectral brightness, later | Spectral centroid within a defined frequency range, gated by usable energy | Temperature Strength, with selectable direction | Slow tonal shading; 300 ms / 1,000 ms; no automatic rainbow cycling |
| Spectral change, later | Positive spectral differences at a fixed analysis hop | Small Chromatic Aberration Strength response | Brief detail with a long enough release to avoid flicker; off by default |
| New attack, later | An inferred onset event, derived from spectral change and an adaptive threshold | A restrained accent on an already chosen effect | One event envelope; no full-frame white flash; off by default |
| Sample peak | Highest absolute sample, kept unclamped for diagnostics | Meter only | Headroom warning, never an automatic visual trigger |

Only the first row ships in the first increment. Low/mid/high follow through the same connection mechanism. Suggested effects must resolve in the actual registry; never silently substitute or add an effect. Modulate Strength (`opacity`) first. The individual shader’s amplitude, brightness, or other parameters remain authored controls. Candidate depth and timing values above are design starting points, not validated perceptual thresholds.

A low base strength can breathe upward; an effect already at strength 1 needs negative depth to move. Offer an explicit suggested resting strength when useful, without silently changing the user’s value. Each connection has a bypass and clear range preview. Once multiple connections are enabled, reduce the overall response depth rather than letting every effect peak aggressively together.

## Reading the input correctly

### Audio graph and units

Own one media element and its Web Audio source node. Set cross-origin mode before assigning a plyr media URL. Feed playback directly to the output gain, and branch to analysis before that gain. Analyse left and right separately with a channel splitter; combine channel powers, not waveforms. For stereo, `RMS = sqrt((mean(L²) + mean(R²)) / 2)`; mono uses its one channel. Keep speaker output unchanged by the analysis branch. Reject unsupported channel layouts explicitly until their combination policy is tested.

For the initial envelope implementation, use float time-domain and frequency-domain readings from native AnalyserNodes. Start with FFT size 2048 and `smoothingTimeConstant = 0`; use the actual AudioContext sample rate. A bin represents `k × sampleRate / fftSize`. Convert frequency dB values to linear power with `10^(dB/10)` before combining bins; `-Infinity` is silence. The analyser already windows the FFT: do not apply a second window to its spectrum. These API behaviors are specified by [Web Audio](https://www.w3.org/TR/webaudio-1.0/#AnalyserNode).

For band measurements, combine per-channel bin powers, use explicit boundary weighting, and document whether reporting integrated band energy or energy density. Choose integrated band energy for the musical controls. Calibrate FFT/window scaling with known signals; do not present spectral dB as calibrated broadband dBFS. Compute an RMS-derived dBFS meter separately, with its convention documented: a full-scale sine has RMS approximately −3.01 dBFS. Do not call it LUFS, perceived loudness, bass-instrument detection, or vocal isolation.

### Raw measurement, normalization, response

Keep three distinct stages:

1. **Raw:** RMS, sample peak, band powers; their units and validity.
2. **Control signal:** bounded 0–1 value, using a documented noise floor, reference range, and compression curve.
3. **Visual response:** connection depth, attack/release, descriptor bounds, and reduced-motion adjustment.

Replace the prototype’s unexplained per-band multipliers with named calibration parameters. Preserve raw values for diagnostics; never clamp the meter before assessing overload. A peak near full scale means limited headroom or possible clipping, not proof of clipping or a true-peak measurement.

Start with calibrated fixed reference ranges plus a user Sensitivity control. This is predictable and preserves a song’s dynamics. If quiet recordings need automatic adaptation, add an optional slow reference estimator later, bounded by a minimum span and an absolute silence gate. Do not normalize every frame to its own maximum: that would turn a fade-out or noise into full-strength motion. Freeze adaptation during silence, buffering, and pause.

Use time-based smoothing, `a = 1 − exp(−dt/tau)`, so the response remains comparable at different display rates. Distinguish analysis window latency from intentional visual easing and test their combined effect. Avoid accidentally smoothing once in the analyser and again in multiple application layers.

### Timing, validity, and lifecycle

For continuous energy controls, snapshot the native analysers on the existing frame schedule, with preallocated arrays and at most one read per analyser per frame. This is appropriate for eased visual envelopes; it is not a fixed-hop onset detector. Do not claim sample-synchronous channel reads or event timing from this approach.

Before shipping spectral-change/onset mappings, use audio-clock, fixed-hop analysis with a bounded AudioWorklet implementation or a vetted equivalent. Display stalls must not change the detector’s definition. Give snapshots an audio timestamp, sequence, source generation, and validity state; drop old results instead of queueing a backlog. Flux and onset are distinct: flux measures change, while an onset detector decides whether that change is an event. [Essentia’s flux definition](https://essentia.upf.edu/reference/std_Flux.html) and [onset methods](https://essentia.upf.edu/reference/streaming_OnsetDetection.html) provide useful reference implementations and literature.

Reset analysis history on track replacement, seek, and discontinuity so a jump does not become a false attack. While buffering, suspended, disconnected, or failed, release modulation to rest and show the actual state. Silence is valid audio with little energy; it is not interchangeable with unavailable analysis. CORS-related zero output cannot always be distinguished from real silence by samples alone: validate stream access and show uncertainty rather than claiming a diagnosis. Do not replay old events after tab visibility returns.

Cancel pending searches and track starts by source generation; late results cannot replace the new song. Keep one live analysis session and dispose it on exit. No microphone or file-input work is required for this plyr-first increment.

## Verification contract before calling it robust

- Known sine amplitude: verify RMS, sample peak, and the −3.01 dBFS full-scale-sine convention within documented numerical tolerance.
- 44.1 and 48 kHz: use tones centered within and near each band boundary; test frequency indexing, window leakage, and power-combination policy. Include another supported rate to catch hardcoded assumptions.
- Stereo: identical channels, one silent channel, mono, and opposite-polarity channels. Opposite polarity must retain energy; identical stereo must not gain 3 dB compared with mono under our averaging convention.
- Silence, DC, low noise, sweeps, impulses, amplitude steps, and overload: finite controls, no false full-strength normalization, predictable release. Document DC handling and keep DC out of the musical bands.
- Playback graph: changing output volume must leave analysis unchanged; replacing or seeking a track resets history; buffering and errors do not masquerade as playing.
- Real browser integration: load actual generated signals through the Web Audio graph, then several public plyr tracks with very different dynamics. Mocked spectrum arrays alone cannot verify correct browser input readings or CORS behavior.
- Frame-rate and lifecycle tests: compare response at 30/60/120 Hz, main-thread stalls, pause/resume, stale network completion, and route exit. Fixed-hop event tests are a separate gate before enabling onset mappings.
- Rendering: reuse pass materials and update numeric uniforms. The inspected adapter currently allocates a ShaderMaterial per pass per draw; avoid carrying that churn into the new continuous mode. Check that authored state, undo history, and export remain unaffected.

Use an optional diagnostic disclosure showing raw energy, normalized signal, base strength, rendered strength, and analysis state. That makes an unexpectedly weak response explainable without putting signal-processing jargon in the normal editor.

These are planned acceptance checks. The paused prototype and its unit tests do not yet satisfy this verification contract.
