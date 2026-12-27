# Luminframe — A Pattern Language for the Architecture

**A living reference.** This document names the patterns that prevail in Luminframe
today, so that future work can reference them, amend them deliberately, and stay
aligned with the whole. It is written as a *pattern language* in the spirit of
Christopher Alexander: each pattern names a recurring situation, states the tension
in it, and resolves that tension with a rule — grounded in the actual files so the
claim can always be checked against the code.

> **The prime directive is wholeness.** Every part should be alive (reached by
> something), honest (it does what it says), and helping the parts around it. A
> part that is dead, lying, or duplicated weakens the whole even when it "works."
> When a pattern below and the code disagree, one of them is wrong — fix the code,
> or amend the pattern, but never let them drift apart in silence.

**How to use this document.** Before adding a subsystem, read the patterns it
touches. When you change an architectural boundary, update the pattern here in the
same commit. When you find the code has outgrown a pattern, amend the pattern —
this file is versioned code, not scripture.

---

## The shape of the whole

Luminframe is a **hexagonal (ports-and-adapters) architecture**. Dependencies point
*inward*: infrastructure knows about the application, the application knows about the
domain, and the domain knows about nothing but itself.

```
        ┌───────────────────────────────────────────────────────────┐
        │  Presentation — React (ClientApp, components/, hooks/)      │
        │  owns state orchestration + rendering; talks to the app     │
        │  through the ApplicationContext and a few small hooks.      │
        ├───────────────────────────────────────────────────────────┤
        │  Application — src/application/                              │
        │  ports/ (interfaces) + usecases/ (orchestration) +          │
        │  ApplicationContext (the DI container).                     │
        ├───────────────────────────────────────────────────────────┤
        │  Domain — src/domain/                                        │
        │  models/ (Image, EditPipeline) + value-objects/             │
        │  (Color, Dimensions, ImageFormat). No framework imports.    │
        ├───────────────────────────────────────────────────────────┤
        │  Infrastructure — src/infrastructure/                       │
        │  adapters/ (Three.js, browser FS, AT Protocol publish) +    │
        │  atproto/ (OAuth). Implements the ports; hides the engines. │
        └───────────────────────────────────────────────────────────┘
```

Supporting the layers: `src/parameters/` (the control-rendering registry),
`src/lib/shaders/` (the effect library + its curated catalog), and `src/lib/`
(pure helpers: history, session serialization, export).

---

## A · The layers and their boundaries

### 1. The Dependency Rule

*Context:* every module in the tree.

**Left unchecked, a rendering library or a network SDK creeps into the domain, and
the core can no longer be reasoned about or tested without a GPU or a logged-in user.**

**Therefore:** dependencies point inward only. `src/domain/` imports nothing from
`application`, `infrastructure`, `hooks`, or `components`, and never imports Three.js
or `@atproto/*`. The application layer (`src/application/`) depends on the domain and
on *port interfaces* — never on a concrete adapter. Only `src/infrastructure/` and the
composition root touch Three.js and the AT Protocol SDK.

*Grounded in:* [src/domain/](src/domain) (zero framework imports),
[src/application/usecases/RenderEditUseCase.ts](src/application/usecases/RenderEditUseCase.ts)
(depends on `RenderingPort` + `ShaderRepositoryPort`, not on `ThreeJSRenderingAdapter`).

*Related:* §2, §3, §4.

### 2. Ports Are Earned, Not Speculative

*Context:* the interfaces in [src/application/ports/](src/application/ports).

**A port added "for flexibility" but wired to nothing is decorative structure: it
implies a boundary that isn't load-bearing, and the reader trusts a seam that would
tear the moment it was leaned on.**

**Therefore:** a port exists only when it has *both* a live implementation *and* a
live caller. Every method on a port is exercised by a use case or hook. When a port
loses its last caller, delete the port — do not keep it "in case."

*Grounded in:* the live ports — `RenderingPort`, `ShaderRepositoryPort`,
`ImageLoaderPort`, `ImageExportPort`, `PublishPort` — each with an adapter and a
caller. The counter-example is instructive: `TexturePort` was deleted because nothing
implemented it and its Three.js-hiding purpose was unfulfilled (texture handling is an
*internal* detail of [ThreeJSRenderingAdapter](src/infrastructure/adapters/ThreeJSRenderingAdapter.ts),
not an application boundary). `ShaderRepositoryPort` was cut from eight methods to two
(`getShader`, `getAvailableTypes`) when the metadata/search surface proved unreachable.

*Related:* §15 (No Dead Code).

### 3. One Container Wires the Graph

*Context:* object construction across the app.

**If components `new` up their own adapters, the wiring is scattered, the singletons
multiply, and swapping an implementation means a search-and-replace.**

**Therefore:** [ApplicationContext](src/application/ApplicationContext.ts) is the single
place adapters and use cases are constructed. It is a singleton; components reach it
through [useRenderingEngine](src/hooks/useRenderingEngine.ts), which hands back a small,
named surface (`renderEdit`, `saveCanvasAsInput`, `downloadImage`, `updateDimensions`).

*The one sanctioned exception:* the offscreen thumbnail renderer
([src/lib/effectThumbnails.ts](src/lib/effectThumbnails.ts)) constructs its *own*
`ThreeJSRenderingAdapter` because it genuinely needs a **separate** offscreen canvas.
When you must build outside the container, say why in a comment — a second wiring site
is a deliberate act, not an accident.

*Related:* §12 (One Engine, One Door).

### 4. Infrastructure Hides Behind Adapters

*Context:* Three.js, the Canvas API, the AT Protocol SDK.

**Every place that touches a concrete engine directly is a place coupled to it; let
that spread and the engine becomes unremovable.**

**Therefore:** each external system is reached only through an adapter that implements
a port. Three.js lives behind [ThreeJSRenderingAdapter](src/infrastructure/adapters/ThreeJSRenderingAdapter.ts)
and [TextureAdapter](src/infrastructure/adapters/TextureAdapter.ts); the browser file
system behind [BrowserFileSystemAdapter](src/infrastructure/adapters/BrowserFileSystemAdapter.ts);
the network publish behind the `PublishPort` adapters (§19). Within infrastructure,
adapters may share concrete types freely (e.g. `TextureAdapter` hands a live
`THREE.Texture` to the rendering adapter) — the boundary that matters is the one the
*application* sees, and it sees only ports.

*Related:* §1, §19.

---

## B · One source of truth

### 5. Every Concept Has a Single Home

*Context:* any fact the code repeats — the effect taxonomy, an input's shape, a URL
format.

**When the same fact is stated in two places, they drift; one becomes a quiet lie,
and no test necessarily catches it.**

**Therefore:** each concept is stated once and read from that home everywhere.

- The **effect taxonomy** (which family each effect belongs to, its one-line blurb)
  lives once in [src/lib/shaders/catalog.ts](src/lib/shaders/catalog.ts). The picker,
  the sidebar, and the repository all read it; none re-derive categories from string
  heuristics.
- The **shape of a shader input** lives once as the discriminated union
  `ShaderInputDefinition` in [src/types/shader.ts](src/types/shader.ts). The builder
  produces it, `ShaderEffect.inputs` holds it, the renderers consume it.

*Grounded in:* [catalog.test.ts](src/lib/shaders/catalog.test.ts) pins the invariant
that *every* registered shader sits in exactly one family — so a concept's single home
cannot silently lose an entry.

*Related:* §6, §7, §8.

### 6. Preserve the Discriminant

*Context:* union types that flow across a boundary.

**A discriminated union widened to a loose shape (`{ type: string; min?: number }`)
throws away the very information that lets a consumer act safely — which then has to be
clawed back with an `as` cast, an unchecked assertion that rots the moment the union
changes.**

**Therefore:** carry the precise discriminated type all the way to its consumer; never
widen it at a boundary and re-narrow it with a cast. A consumer recovers the specific
member with a `param.type === '…'` guard, which the compiler checks.

*Grounded in:* `ShaderInputDefinition` stays discriminated from the builder
([shaderConfig.ts](src/lib/shaderConfig.ts)) through `ShaderEffect.inputs` to the
renderers, where
[RangeRenderer](src/parameters/renderers/RangeRenderer.tsx) narrows with
`if (param.type !== 'range') return null` instead of `param as RangeParameterDefinition`.

*Related:* §5, §7.

### 7. The Registry Routes, the Members Narrow

*Context:* rendering a control for each parameter type.

**A giant `if/else` over parameter types in one component couples every control to
every other and grows unboundedly; but a registry that erases types forces casts.**

**Therefore:** [ParameterRegistry](src/parameters/ParameterRegistry.ts) maps an input
`type` to a `ParameterRenderer`. Each renderer declares the value type it handles
(`ParameterRenderer<number>`, `<Color>`, …) and narrows the descriptor by its
discriminant inside `render`. The registry holds them type-erased
(`ParameterRenderer<any>`) because it is inherently heterogeneous — the single honest
`any` is at the registry, not smeared across every call site. Wiring lives once in
[defaultRegistry.ts](src/parameters/defaultRegistry.ts).

*Related:* §6, §17 (Don't Guard Impossible States).

### 8. The Builder Is the Only Door to a Descriptor

*Context:* how the sixteen effects declare their inputs.

**If each effect hand-writes raw input-descriptor objects, the shape is restated
sixteen times and drifts sixteen ways.**

**Therefore:** effects declare inputs through the fluent builder in
[src/lib/shaderConfig.ts](src/lib/shaderConfig.ts) —
`createShaderVariable('amplitude').asRange('Amplitude', 0.02, 0, 0.1, 0.001)`. The
builder is the sole producer of `ShaderInputDefinition` values and the sole owner of
cross-cutting seams like the automatic per-effect `opacity` uniform
(`wrapBodyWithOpacity`). No effect file writes a raw `{ type: '…' }` literal.

*Related:* §5, §24 (Adding an Effect).

---

## C · The domain speaks for itself

### 9. Immutable Models, Operations Return New Values

*Context:* the domain models.

**Mutating a shared model in place makes change action-at-a-distance; two holders of
the same object surprise each other, and undo/redo becomes impossible to reason about.**

**Therefore:** domain models are immutable; every operation returns a new value.
[EditPipeline](src/domain/models/EditPipeline.ts) has a private constructor and
`append`/`removeAt`/`move`/`withSource` each return a fresh pipeline. This is exactly
what lets undo/redo be a plain [history](src/lib/history.ts) of past presents.

*Related:* §11.

### 10. Value Objects Trimmed to Their Reachable Identity

*Context:* `Color`, `Dimensions`, `ImageFormat`, `Image`.

**A value object that advertises a rich vocabulary the app never speaks is a
dishonest abstraction — and worse, its tests vouch for surface nothing uses, lending
false wholeness.**

**Therefore:** a value object carries only the surface its role needs. `Color` is
hex↔float conversion for the picker and the GPU. `Dimensions` is validated width/height
plus `toArray`. Keep an abstraction *one wire from use* only when the seam is real —
e.g. `ImageFormat` keeps PNG/JPEG/WEBP because the export path is genuinely
parameterized by format, even though only PNG is wired today. Latent *data* on a live
seam is acceptable; unreachable *behavior* is not.

*Related:* §2, §15.

### 11. The Pipeline Is the Center

*Context:* how an edit is modelled.

**If "apply an effect," "undo," "reorder," and "before/after" are each built as a
separate feature, they fight; each new view needs its own bespoke state.**

**Therefore:** the edit is one structure — a source image with an ordered pipeline of
committed effects folded over it ([EditPipeline](src/domain/models/EditPipeline.ts)) —
and every capability is a *view* onto it. The live "draft" effect renders on top of the
committed fold; "Apply" appends the draft; undo/redo step the pipeline's history;
reorder is `move`. New capabilities should become views onto the pipeline, not parallel
state.

*Related:* §9, §12.

---

## D · One engine, one door

### 12. A Single Rendering Path

*Context:* everything that draws to a canvas.

**Two rendering paths drift: a fix or a feature lands in one and not the other, and the
offscreen path quietly diverges from the on-screen one.**

**Therefore:** all rendering flows through
[RenderEditUseCase](src/application/usecases/RenderEditUseCase.ts) → the port's
`renderChain`. The live editor and the offscreen thumbnail renderer render the *same
way* (an `EditPipeline` + a draft effect); the thumbnail case is just an empty committed
pipeline with the effect as the lone pass. There is no second "single-effect" entry
point.

*Related:* §3, §13.

### 13. Plans as Pure Data

*Context:* the multi-pass GPU pipeline.

**Correctness logic entangled with GPU calls can only be verified by running the GPU —
so it usually isn't verified at all.**

**Therefore:** express the correctness of a mechanism as pure data that can be tested
without the engine. [renderChainPlan.ts](src/infrastructure/adapters/renderChainPlan.ts)
computes the ping-pong of framebuffers (first pass reads the source, each later pass
reads the previous pass's output, only the last draws to the canvas) as a plain array,
tested in isolation. The adapter then merely executes the plan.

*Related:* §12, §18.

### 14. Hooks Orchestrate, Components Present

*Context:* the React tree.

**Business logic inside a presentational component cannot be reused or tested, and the
component stops being about what the user sees.**

**Therefore:** orchestration lives in hooks; components render props.
[useShaderEditor](src/ClientApp/useShaderEditor.ts) owns the editor's state machine
(selected effect, params, history, render wiring) and hands
[ClientApp](src/ClientApp/ClientApp.tsx) a flat prop bag; `ClientApp` and
[EditorSidebar](src/ClientApp/EditorSidebar.tsx) stay presentational. Cross-cutting
async concerns get their own small hooks:
[useAsyncStatus](src/hooks/useAsyncStatus.ts) is the single loading-state primitive;
[useImageLoader](src/hooks/useImageLoader.ts) is the single door for loading a source.

*Related:* §3, §7.

---

## E · Honesty — no dead or lying code

### 15. No Dead Code — Every Part Has a Live Caller

*Context:* the whole tree.

**Dead code reads as intentional. A method with no caller, a returned value nothing
destructures, a component nothing mounts — each invites a reader to build on a thing
that is already severed from the fabric.**

**Therefore:** if a symbol has no live production caller, delete it (and the tests that
only exist to keep it green). Verify reachability against the *compiler*, not a hasty
grep — the grep that "proved" `Image.dispose` dead had excluded the adapter file where
its real caller lived; `tsc` caught it. Measure before you cut (§23).

*Related:* §2, §10, §18, §23.

### 16. Comments Describe the Present

*Context:* every doc comment.

**A comment that names a vanished API (`useShader`, `ImageScene`, `renderScene`) is
worse than none — it hands the next reader a false map with the authority of intent.**

**Therefore:** comments describe what *is*. When you remove or rename something, fix the
comments that named it in the same commit. A comment's job is to explain the *why* the
code can't state itself — never to preserve a memory of the code that used to be here.

*Related:* §15. (This document is itself bound by this rule.)

### 17. Don't Guard Impossible States

*Context:* defensive branches.

**A guard against a state the type system and every producer forbid is a lie about the
code's real shape: it implies a danger that cannot occur, and the reader wastes trust
deciphering it.**

**Therefore:** trust the types the boundary guarantees. Once the parameter vocabulary
was unified (§6), `ColorRenderer` no longer coerces arrays or falls back to a "safe"
black — its value *is* a `Color`, from the defaults, the picker, and session-restore
alike. Where a runtime value genuinely is untyped (a value from the store), narrow it
honestly at that one point; do not sprinkle impossible-case guards everywhere.

*Related:* §6, §7.

### 18. Tests Catch Real Bug Classes

*Context:* the test suite (see the project's `unit-tests` guidance).

**Coverage is a vanity metric; a test that would still pass under a plausible bug, or
that only re-states the implementation, is noise that dilutes the signal of real
failures.**

**Therefore:** every test earns its keep on one of three grounds — it catches a
regression a typo would introduce, it documents a deliberate decision, or it pins math
the reader can't eyeball. Prefer pure logic over jsdom; pure functions need no mocks;
one assertion per test; parallel test names within a `describe`. The keystone tests
([catalog.test.ts](src/lib/shaders/catalog.test.ts),
[renderChainPlan](src/infrastructure/adapters/renderChainPlan.ts) tests) are the safety
nets that let the structure change without silently losing a part.

*Related:* §5, §13, §15.

---

## F · Identity and the network

### 19. One Identity, Many Targets

*Context:* publishing a finished render.

**Baking one network's API into the publish flow makes a second network a rewrite.**

**Therefore:** publishing is a [PublishPort](src/application/ports/PublishPort.ts) — the
caller hands over bytes + metadata and gets back a record URI. Each network is an adapter
behind it ([BlueskyPublishAdapter](src/infrastructure/adapters/BlueskyPublishAdapter.ts),
[GrainPublishAdapter](src/infrastructure/adapters/GrainPublishAdapter.ts)), and
[usePublish](src/hooks/usePublish.ts) picks the adapter by target and maps the result
URI to a human web URL. Record-building is pure and separately tested
([grainRecords.ts](src/infrastructure/adapters/grainRecords.ts),
[blueskyPostRecord.ts](src/infrastructure/adapters/blueskyPostRecord.ts)).

*Related:* §4, §20.

### 20. Least-Privilege Scopes

*Context:* the OAuth request.

**A broad `transition:generic` scope asks the user to trust the app with more than it
needs, and hides what the app actually does.**

**Therefore:** the requested scope is the exact set of collections and actions the app
writes, stated once in [scope.ts](src/infrastructure/atproto/scope.ts) and shared by the
runtime client and the build-time client-metadata generation. Adding a publish target
means adding its `repo:<collection>?action=create` — nothing wider. (Changing the scope
set forces re-consent for signed-in users; treat it as a visible act.)

*Related:* §19.

### 21. Survive the Redirect

*Context:* an in-progress edit when the user signs in.

**OAuth navigates the page away; an edit held only in React state is lost on return.**

**Therefore:** the edit is serialized to `localStorage` before the sign-in redirect and
rehydrated once on return ([editorSession.ts](src/lib/editorSession.ts), consumed in
[useShaderEditor](src/ClientApp/useShaderEditor.ts)). Serialization is versioned: a
snapshot from an older shape is discarded rather than rehydrated into a dead effect key.

*Related:* §9.

---

## G · How the whole grows

### 22. Piecemeal, Verified Growth

*Context:* every change to this codebase.

**A large unverified change lands as a cliff: when it breaks, the cause is buried
somewhere in the whole of it.**

**Therefore:** grow in the smallest coherent, independently-shippable slices. Each slice
is its own commit, leaves `tsc` clean and the suite green, and — when the change is
observable — is verified in the browser (`preview_*`), not assumed. A commit whose
subject is a single honest sentence is a commit that did one thing.

*Related:* §18, §23.

### 23. Measure Twice, Cut Once

*Context:* before deleting or restructuring.

**Confidence from a quick grep is how live code gets deleted (see §15's `dispose`
near-miss).**

**Therefore:** reconnoiter before you cut. Confirm callers with the compiler and a
whole-tree search; read the target before overwriting it; when the target contradicts
how it was described, surface that rather than proceeding. The four-agent audit that
produced this document is the pattern at scale: read widely, verify each claim, then act.

*Related:* §15, §22.

### 24. The Recipes — Adding to the Library

**Adding an effect**

Publish a `com.luminframe.effect` record and add its URI to the account's featured collection. See [publishing and featuring effects](README.md#publishing-and-featuring-effects). Existing short keys preserve recipe compatibility. New effects use full AT-URIs.

*Adding a parameter type:*
1. Add a member to the `ShaderInputDefinition` union
   ([src/types/shader.ts](src/types/shader.ts)) — keep it discriminated (§6).
2. Add a builder method in [shaderConfig.ts](src/lib/shaderConfig.ts) (§8).
3. Add a `ParameterRenderer` that narrows by `param.type`, and register it in
   [defaultRegistry.ts](src/parameters/defaultRegistry.ts) (§7).
4. Map its value → GPU uniform in `convertToUniforms`
   ([ThreeJSRenderingAdapter](src/infrastructure/adapters/ThreeJSRenderingAdapter.ts)).

*Adding a publish target:* implement [PublishPort](src/application/ports/PublishPort.ts)
as a new adapter, add its scopes to [scope.ts](src/infrastructure/atproto/scope.ts) (§20),
and wire it into [usePublish](src/hooks/usePublish.ts) (§19).

---

## Amending this document

This file is versioned code. When an architectural boundary changes, change the pattern
here in the same commit that changes the code. When the code has outgrown a pattern,
rewrite the pattern — do not leave it stale (§16). If you find a pattern the code
follows but this document doesn't name yet, add it. The goal is not fidelity to this
text; it is a codebase that is whole, and a map that always tells the truth about it.

### 28. Sound Is a Live View of the Authored Edit

*Context:* a song moves an existing effect's numeric parameter while the user keeps editing.

**Writing audio samples into slider state would destroy the authored look and flood
history; a parallel canvas would sever the connection to the existing editor.**

**Therefore:** optional `SoundBinding` belongs to each `AppliedEffect` and its live
draft. Apply, retune, hide, reorder and history carry the binding with that instance.
Session v4 stores these connections and the revision index; v3 still loads. Published
recipes retain their existing schema and authored values.

`useEditorSound` wires a route-owned `SoundSessionPort` through the composition factory
`createSoundSession`, and supplies its measurements to the existing `RenderingPort`.
This session is intentionally not retained by the renderer singleton: disabling sound
or leaving the editor releases media, nodes, requests and the audio context. Returning
never autoplays. UI meters read at 10 Hz; the renderer's one RAF samples signals and
updates cached pass uniforms. Static drawing stops after the sound response settles.

`SoundAnalysis` is continuous meter measurement and smoothing; it does not detect hits. The browser adapter owns
stereo routing, playback and plyr response translation. `SoundBinding` applies bounded,
signed modulation to a numeric parameter using its declared range without changing authored params. The float measurements,
normalized controls and displayed strength are separate facts, visible in optional
diagnostics. Disconnected analysers route through a permanently silent gain to ensure
the browser pulls their input without duplicating audible playback.

Export temporarily suppresses sound and isolates feedback, restoring live rendering
in `finally`. Audio does not change export type and is not included in exported media.
Materials are retained per pass while its effect/params identity is unchanged and
numeric strength/time uniforms update in place; disposal follows pass replacement.

*Grounded in:* `SoundAnalysis.test.ts`, `BrowserSoundSession.test.ts`,
`useSoundMode.test.ts`, the pipeline/session/editor lifecycle tests,
`ThreeJSRenderingAdapter.test.ts`, and the native Web Audio calibration page at
`tests/browser/sound-analysis.html`. The creative pattern language and deferred
capabilities are recorded in `SOUND-MODE-DESIGN.md`.


### 29. Delegate Detection; Own the Musical Connection

SuperFlux from the pinned Essentia.js dependency owns filtering, onset novelty and
peak picking. `infrastructure/audio/onsets` contains only loading, bounded worker
orchestration, channel/event merging and library calls. There is no parallel custom
onset heuristic. Each analysis worker has one engine, releases WASM vectors and is
terminated on completion/error/song change. Native decoding resamples to the library's
44.1 kHz reference rate. Overlapping eight-second sections allow progressive results;
padded final FFT boundaries are excluded. Channels are analyzed independently to
avoid cancellation during stereo downmixing.

`HitTimeline` performs playhead lookup and a visual decay envelope; it does not infer
beats or kicks. `BrowserSoundSession` aligns the playhead with audible output when
`getOutputTimestamp` is available. Rendering never determines detector sampling cadence.
The detector is for recorded songs; live/microphone analysis is not implemented.

Each `SoundBinding` can name a numeric target and decay. Missing targets in legacy
sessions mean opacity. The effect's own input descriptor supplies bounds, and every
frame restores authored values before applying the live offset. Export suppresses all
modulation, including spatial parameters. Debug records the target and actual uniform.
New routes prefer Amount when an effect offers it. Established routes are preserved.

The library and its license remain explicit in `package.json` and
`THIRD_PARTY_NOTICES.md`. Verification lives in `superflux.html`, `HitTimeline.test.ts`,
`OnsetClient.test.ts`, renderer and persistence tests. A passing fixture test does not
establish instrument-specific accuracy on every recording.


### 30. The Photo Has a Stable Place

`RenderLayout` is an explicit normalized photo rectangle and edge policy, passed
with drawing-buffer dimensions from layout to `RenderingPort`. Audio attachment
has no say in that geometry. The photo retains its CSS contain fit; the buffer
has a four-million-pixel / 4096-side budget independent of display size. Replacing
a photo updates layout even if buffer dimensions do not change. Export uses the
image layout and defers display resizes until capture finishes, then restores the
latest display dimensions and rectangle.

### 31. An Explicit Edge, a Conservative Legacy Path

Surface interface v1 distinguishes photo coordinates, surface coordinates, and
image/history sampling. `extendEffectSampling` uses the pinned ShaderFrog parser
and its scope references. It changes only references to the global photo UV and
direct calls using the image/history uniforms; comments and locally shadowed names
remain intact. The parser owns GLSL syntax. Luminframe owns the small adaptation.

Edge continuation evaluates displacement at the nearest photo edge and adds the
outside distance during sampling. That preserves the interior while preventing
Chromatic's cubic displacement from folding over in the gutters. Unsupported
sampling, preprocessing, reserved names, or parser failures retain the original
shader: the entire stack renders in the image viewport with correctly sized
intermediate targets. Debug reports this compatibility choice. Programs are
cached per immutable effect with a WeakMap, never reparsed per frame.

The pinned Three r170 framebuffer-copy helper can reuse a cached unit-0 binding
without activating it. Feedback explicitly selects unit 0 through Three's state
cache before copying. The native GPU regression protects this compatibility fix;
reassess it when upgrading Three rather than carrying it forever by assumption.

### 32. One Connection, One Meaning

`resolveSoundBinding` supplies the same target, bounds, resting value and inactive
reason to UI and rendering. Missing legacy targets mean opacity; removed named
targets are inactive, never silently redirected. New defaults use stable parameter
keys (`soundTarget`, then `amount`, then `opacity`), not translated display labels.
Signed depth remains the persisted direction representation. Detection and visual
decay retain their existing responsibilities and the authored edit is unchanged.

### 33. One Analysis Job Owns Its Work

A serialized analysis queue prevents overlapping native decodes during rapid song
changes. Fetch and worker computation are abortable. Native decoding is not: its
job finishes and discards stale output before the next job starts; canceled queued
jobs never fetch. The client enforces 64 MiB encoded, 15-minute duration, and 128 MiB
decoded PCM limits before copying channels to a worker. Duration/PCM checks occur
after native decode, so these limits do not constitute a hard browser peak-memory
ceiling. A custom decoder is not introduced to conceal that limitation.

Worker messages form a typed union. Each progress message sends newly finalized
events and coverage, rather than retransmitting the full timeline. The session
retains analyzed-through time and reports when playback is ahead of it. Failure,
pending coverage, silence and detected events have distinct meanings. Essentia
continues to own detection, filtering and peak picking.

### 34. Every Extension Leaves a Protective Trace

`npm run test:browser` builds production assets and uses Playwright to run native
GPU/audio fixtures. The matrix includes real Chromatic monotonicity, legacy sampler
helpers, multipass output, feedback, export/resize restoration, audio-independent
layout, native decode, and detector events around eight-second chunk boundaries.
It checks both development and packaged workers. Unit tests cover scope-aware
adaptation, binding resolution, layout replacement, cancellation and decoded-input
budgets. Browser/OS constraints can prevent launching the runner; document that
separately from the results obtained through the in-app browser. Listening and
visual judgment remain necessary for musical quality.


### 35. A Shared Event, An Individual Gesture

Detection belongs to the source; expression belongs to each connection. One event
timeline supplies playhead-relative ages to every effect. A pure SoundGesture
function evaluates attack, hold, decay, and curve from that age, so an immediate
chromatic burst and a slow bloom can follow the same hit independently. Seeking
is deterministic; inactive input returns home; each new hit restarts the gesture.
There is no extra timer, analysis job, or renderer loop per connection.

The authored parameter is the resting value. An optional absolute peak defines the
other endpoint in that parameter's units. Reduced motion scales the excursion,
not the saved edit. Changing targets clears the endpoint because units can differ.
Legacy depth and decay retain their exact behavior when new fields are absent;
validated additive fields survive editor persistence without a schema migration.

The small SVG preview and GPU effect use the same envelope function. Details hold
timing controls; Snap, Bloom, and Drift are editable starting points. Three.js
continues to own rendering. No separate visualization framework is needed here.
Signal tests cover timing, independent expression, bounds, and invalid storage;
a native GPU fixture checks rest, peak, hold, decay, pause, and seek with pixels.

This boundary can later accept stem-derived events without changing effect code.
Instrument separation, stem selection, alternative retrigger policies, and per-route
continuous-signal followers remain future work. Low-frequency attacks are not
presented as isolated kicks.

### 36. One Meaning Across Every View

SoundBinding owns event selection, envelope evaluation, endpoint editing, and
bounded direction changes. UI components present those rules; renderer diagnostics
report the same shaped response as the shader receives. Raw band measurements
remain separately visible. A resting gesture is not evidence of a failed route.
New connections capture an explicit peak on enable. Existing connections retain
legacy depth semantics until their peak is edited. When a direction clips at a
parameter boundary, depth retains the requested excursion so reversal can recover
it. Changing the peak deliberately resets that excursion.

The complete path remains:

`source/session → shared signals and event ages → per-effect binding → resolved parameter → renderer`

The session owns source lifecycle and cancellation. The binding owns expression.
The editor owns authored values and persisted connections. The renderer owns GPU
resources, layout and capture. The UI and bounded diagnostics observe these
contracts. Future sources supply signals through the session port; future effects
supply parameter declarations. Neither should introduce an independent detector,
clock, routing rule, or copy of the authored state.


### 37. Detection Sensitivity Belongs to the Shared Source

Transient sensitivity is a persisted session preference, separate from continuous
meter sensitivity and per-effect gesture shape. At 1×, SuperFlux retains its
original ratio threshold 16 and difference threshold 0.05. Both thresholds are
divided by sensitivity (bounded 0.25–4); higher values admit subtler full-band
attacks. Low-pass detection retains its original parameters. This changes peak
picking inside Essentia, without introducing a second detector.

The session coalesces changes for 400 ms, cancels obsolete work, and restarts the
existing serialized analysis pipeline. Every callback checks media identity and
its abort signal before publishing progress or results. Stop/source replacement
cancels pending timers. Playback is untouched. Hit maps are temporarily unavailable
while reanalysis catches up; encoded audio is fetched and decoded again under the
existing limits. There is no retained decoded-audio cache. Diagnostics include the
selected sensitivity; worker metadata records the effective thresholds.


### 38. Two Intentions, One Workbench

Image and Music are explicit routes over one mounted editor. Only Music owns an
active listening session and expanded sound surface. Switching modes retains
source and authored effects; leaving Music disposes audio. Image publishing still
means a rendered image. Music composition saving means reusable authored state.

A composition document owns a named editor snapshot and music preferences. The
session serializer continues to own typed parameters and deduplicated photo assets;
IndexedDB owns durable local transactions. Portable JSON uses the same validated
document, not a second serialization. Restoration waits for effect-library loading,
fails on missing effects, and never autoplays. The proposed composition lexicon
references a versioned JSON blob to keep floats and embedded assets outside the
AT record data model. See docs/compositions.md for public integration boundaries.

The editor supplies one revision for its layers, draft, photos, attribution
and the executable definitions those layers and draft use. Projects add
the name and authored music settings. Save checks and sharing use that same
revision. A page retry also requires the original record reservation.

Opening a project replaces the history. Applying a gallery recipe adds an
undo step. Both install the definitions that validated the incoming layers
alongside the history, so discovery can refresh while a photo loads.
The viewer, page retries and Grain retries share one
[record version check](src/infrastructure/atproto/recordVersion.ts).
An inconclusive read leaves delivery pending. A changed or deleted parent
stops the dependent write.


### 39. Many Connections, One Writer Per Parameter

An effect's sound field accepts its legacy single binding or a bounded list of up
to 32 bindings. soundRoutes is the compatibility boundary; each binding retains
its existing response semantics. One target has one writer. The UI excludes
occupied targets, persistence rejects duplicate targets, and rendering ignores
unexpected duplicates defensively. An empty list explicitly removes modulation.

The renderer evaluates every route from one shared signal sample and tracks
release offsets and diagnostic ranges per effect and target. Removing or changing
a target restores its authored value immediately; disabling a route uses its
existing short release. Capture suppresses all routes and restores preview state.
No route owns an audio session, detector, or render loop. Applied state, undo,
drafts, and composition documents carry the same route list.

Alexander-inspired review: each connection is a small, complete relationship with
its own source, destination, and movement. Grouping them inside the effect keeps
the whole understandable. One writer per parameter avoids hidden mixing rules.
New mappings at an upper bound start downward so their initial excursion is useful.

### 40. Shared catalogs for the editor and assistant

A track lookup needs neither playback nor an audio device. An effect's control
names and bounds should agree in every client. The application defines
[TrackCatalogPort](src/application/ports/TrackCatalogPort.ts) and
[EffectCatalogPort](src/application/ports/EffectCatalogPort.ts). The browser
and assistant share the plyr.fm metadata reader, the account collection reader,
the effect contract and the control presentation rules.

[The MCP entry point](mcp/index.ts) wires those readers to a local stdio
transport. [Tool handlers](mcp/server.ts) own wire schemas, deadlines and
cancellation. SDK imports stay outside the editor and application layers.
The process receives no publishing adapter or player. Only the browser playback
path resolves a media origin. Metadata and server responses remain distinct
from creator permission to broadcast.

The featured collection determines discovery order. The editor and assistant
resolve each member independently so a damaged record has a visible, local
failure. Exact effect inspection reads the publisher's URI directly and checks
the requested CID. Legacy recipe aliases have no role in that lookup.
The catalog and player share track identity checks, and the editor and MCP
share the conversion from stored angle values to display units.

[Editor effect entries](src/lib/shaders/effectEntries.ts) apply one validation
and compilation pipeline to featured, followed and replayed records. Each
collection lists a URI once and preserves explicit categories per revision.
Replay shares concurrent lookups by exact URI and can retry a failed record
without changing the collection.

The composition keeps its credits when playback resumes. A new song selection
can replace them. Sound connections use the effect contract's parameter names,
and a save must preserve every connection. The editor and MCP consult the same
control conditions before offering a parameter as a sound target.

[The client check](tests/mcp/client.test.ts) exercises the actual transport
with fixture responses. See [MCP setup](docs/mcp.md) for a live verification.

### Private work stays with its revision

The editor and MCP use the [same effect grammar](src/effects-contract/draftDefinition.ts)
and [compiler diagnostics](src/lib/shaders/compileCheck.ts). Only a private
layer carries its shader source in a full project backup. The editor asks
before opening code from an imported file. Each layer must match its saved
fingerprint. Offline inspection derives private controls from the verified
definition. Each edit sees the preceding stack. Removing the last copy frees
its version pin, and an untouched layer needs no catalog lookup. Recovery
checks the latest revision number and copies a readable backup into a new
revision. Public visualizers reject private layers before any photo upload.

[One preview worker](mcp/previewWorker.ts) reserves the browser before
reading media. It uses a synthetic image for a shader trial, then closes the
browser before releasing the slot. A successful trial allows a private save
only while the session can still write and the requested revision is current.
Analysis and still previews use locally supplied audio and the same signal
and rendering paths as Music mode. A frame's signal sample and shader passes
share one playhead position. A capture pins that position explicitly. Only
visible, enabled hit and accent mappings require hit detection for a still.

### Inspection and authority have separate owners

The host binds each session to its [access](src/application/station/StationAccess.ts).
The [station reader](mcp/station.ts) accepts only a local, bounded observation
for that station. [Preflight](src/domain/station/StationPreflight.ts) checks
freshness, program revision, rights, destination settings and media readiness.
The observation has no authority to change playback. Revocation, caller
cancellation or a 20-second deadline ends the wait even for a stalled reader.

Host-side approval covers one operator session, station, command, program
revision and time window. The host consumes it before off-air preparation.
The authority checks the operator, approval, time window and supersession
again before synchronous activation. A newer command cancels the pending
start. Revoking access leaves an active rotation running. Emergency stop
also invalidates outstanding approvals and takes effect synchronously.
Only a fake adapter exercises these commands today. No MCP tool receives
the authority, an approval handle or a stream key.
