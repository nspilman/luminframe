# Luminframe

A browser-based image editor powered by Three.js and GLSL shaders. Load an image,
stack real-time WebGL effects on it, and publish the result to the AT Protocol
(Bluesky and Grain).

![Luminframe Screenshot](public/luminframe-ui.png)

## Local MCP server

[Connect Codex to Luminframe](docs/mcp.md) to search plyr.fm, browse Grain
galleries, inspect sound-responsive effects and check local rendering. The
server is read-only by default. Enable private drafts to edit layers and map
sound to controls. With authorized local WAVs you can find low hits and compare
a saved scene before, during and after a hit. Test private shaders in an
isolated browser or inspect a host-provided local station snapshot.
No publishing credentials are needed.

## Image and Music modes (local integration)

Choose **Image** for photo editing or **Music** (`/music`) for sound-driven animation.
Load a photo or use **Try a sample**, then search plyr.fm for a public song. Enable **Let sound move Amount** on Chromatic Aberration,
or choose a numeric target on another effect. **Hits** and **Low hits** use
**Essentia.js 0.1.3 / SuperFlux**; Energy and frequency bands remain continuous meters.
Enable movement beside a second parameter to connect it to its own audio source. For example, Low hits can move Amount while Highs moves Strength.
Each parameter has one mapping, with independent direction, peak, and gesture.
Choose a direction and **Peak** value; the authored slider remains the resting value.
For Hits and Low hits, open **Shape the movement** for independent attack, hold,
decay, and curve controls, or start with Snap, Bloom, or Drift. The curve preview
follows the same gesture as the effect. Each new hit restarts it. Apply keeps the
connection; existing saved responses retain their previous behavior until edited.

**Listening settings → All Hits** adjusts detection from 0.25× to 4× (1× is the
original calibration). Higher values catch subtler attacks. This saved listening
preference is shared by all Hits connections; Low hits retains its calibration.
Changes reanalyze after 400 ms without further adjustment while playback continues.

In either mode, **Save project** keeps an editable copy in this browser, including
photos, hidden layers, the pending edit, movement and a reference to the song.
Use **Projects** to name it, save a copy, start over, or move a backup between
browsers. **Export look without photos** makes a preset for another image.
Opening a project leaves playback paused until you press **Play**.

**Download** and **Publish image** use the resting effect settings.
**Share visualizer** publishes the unfiltered photo along with the visible
effects and song reference. Anyone with the link can open the player.
Audio stays on plyr.fm. See [composition architecture](docs/compositions.md).

Detection runs locally in a cancellable Web Worker, separate from drawing. The song is
fetched for analysis and decoded to 44.1 kHz by Web Audio; eight-second sections with
one-second overlap become usable progressively. Playback follows event timestamps,
with browser output-clock compensation where available. Low hits analyze low-pass audio;
**they are not isolated kick drums**. No custom onset detector remains.

```sh
npm ci
npm run dev -- --host 127.0.0.1 --port 3012
npm test -- --runInBand
npm run build
```

Open `http://127.0.0.1:3012/`. Development proxies plyr requests to accommodate
plyr's CORS policy and the editor's loopback OAuth requirement. Production builds
connect directly to plyr; `https://luminframe.com` is permitted by its current policy.
For native signal calibration, open `/tests/browser/sound-analysis.html` on the dev
server and click **Run audio checks**. This harness is not included in production.

Listening settings include sensitivity, reduced motion, and raw input diagnostics.
Downloads and published images use resting parameter values and existing shader animation, and
**they do not include the music or live sound modulation**. No microphone capture,
new renderer, or audio upload is introduced by sound mode.

See [PROGRESS.md](PROGRESS.md) for verified behavior and remaining limitations.
This branch is a local integration, not a deployment to luminframe.com.

## Features

- ✨ **Account-curated shader effects** — organized into Tone, Color, Focus, Distort,
  Optics, Stylize, Light, Texture, Composite and Time with live thumbnails of your image.
- 🎚️ **Stackable, reorderable edits** — apply effects into a pipeline; undo/redo,
  reorder, and hold-to-compare against the original.
- 🎛️ **Generated controls** — each effect's parameters render their own controls
  (sliders, color, image, toggle) from a single declaration.
- 🖱️ **Drag-and-drop upload** — the whole workspace is the drop target.
- ⚡ **GPU-accelerated** — a synchronous multi-pass WebGL chain; no per-pass readback.
- 📤 **Publish over AT Protocol** — sign in with Bluesky, publish to Bluesky or Grain
  with least-privilege OAuth scopes.
- 💾 **Export & reuse** — download the render, or feed it back in as a second input.

## Tech Stack

- **React 18** + **TypeScript** — UI and type safety
- **Three.js** — WebGL rendering (used directly through an adapter; not react-three-fiber)
- **GLSL** — the effect shaders
- **@atproto/api** + **@atproto/oauth-client-browser** — Bluesky/Grain publishing
- **Vite** — build & dev server
- **TailwindCSS** + **Radix UI** — styling and headless components
- **Jest** — testing

## Quick Start

```bash
npm install
npm run dev      # development server (Vite, localhost:5173)
npm test         # run the test suite
npm run build    # typecheck + production build
```

## Architecture

Luminframe is a **hexagonal (ports-and-adapters) architecture**: dependencies point
inward, the domain knows nothing of frameworks, and Three.js and the AT Protocol SDK
live only behind adapters.

```
Presentation (React: ClientApp, components/, hooks/)
        ↓  through ApplicationContext + small hooks
Application (src/application/: ports/ + usecases/ + ApplicationContext)
        ↓  depends on domain + port interfaces only
Domain (src/domain/: models/ + value-objects/ — no framework imports)
        ↑  implemented by
Infrastructure (src/infrastructure/: Three.js, browser FS, AT Protocol)
```

**📖 The canonical reference is [ARCHITECTURE.md](./ARCHITECTURE.md)** — a pattern
language of 24 named patterns (the Dependency Rule, Ports Are Earned, One Engine One
Door, No Dead or Lying Code, …), each grounded in a real file. Read it before changing
an architectural boundary, and amend it in the same commit when you do.

## Project Structure

```
src/
├── domain/              # Business logic — no framework imports
│   ├── models/          #   Image, EditPipeline
│   └── value-objects/   #   Color, Dimensions, ImageFormat
├── application/         # The application core
│   ├── ports/           #   interfaces (Rendering, ShaderRepository, ImageLoader, …)
│   ├── usecases/        #   RenderEdit, LoadImage, ExportCanvas, SaveCanvasAsInput
│   └── ApplicationContext.ts   # the DI container
├── infrastructure/      # Adapters implementing the ports
│   ├── adapters/        #   ThreeJS rendering, texture, browser FS, publish (Bluesky/Grain)
│   └── atproto/         #   OAuth client + scopes
├── parameters/          # Parameter-control registry + renderers
├── lib/                 # Pure helpers
│   └── shaders/         #   effect hydration and recipe compatibility
├── hooks/               # useRenderingEngine, useImageLoader, usePublish, …
├── ClientApp/           # App shell: ClientApp, useShaderEditor, EditorSidebar
└── components/          # Presentational components + RenderCanvas
```

## Publishing and featuring effects

The editor reads the featured collection from `@luminframe.com` on startup. It caches the last working library for offline use. Loading other authors and browsing their collections remain optional.

1. Publish a new effect in Shader Editor while signed in as the intended author, or run `npm run publish:effect -- effects/<directory>`. Choose a fresh slug for a changed shader so old recipes stay reproducible.
2. For effects owned by `@luminframe.com`, run `npm run effects:feature -- --family Texture <slug>` as the curator. Choose Tone, Color, Focus, Distort, Optics, Stylize, Light, Texture, Composite or Time. Passing an already featured slug changes its family in place. The collection may also reference another author's URI while preserving their authorship.
3. Reload the editor. The assigned family applies to browsing, search, gallery filters and effect links. New effects without a recognized family remain discoverable under Featured.

During development, append `?localEffects=1` to the editor URL to preview files from `effects/` under Yours. Saved local keys still resolve in development with this option off. Production excludes the authoring files.

CLI writes use `ATP_IDENTIFIER` and `ATP_APP_PASSWORD` from the shell environment. Keep credentials out of source files, commands and the browser build.

### Previewing and publishing the 17 essentials

Open the development editor with `?localEffects=preview` to try the proposed additions alongside the account library. Local layers use `local://` keys. Use the published versions when sharing a recipe.

| Family | Additions | When to use them |
| --- | --- | --- |
| Tone | Exposure & Contrast, Shadows & Highlights, Levels | Adjust the whole image, target tonal regions, or set black, midtone and white points. |
| Color | Saturation, White Balance, Hue Shift | Adjust all colors, correct casts or rotate hues. Vibrance favors muted colors. |
| Focus | Motion Blur, Denoise | Add directional streaks or smooth small variations while keeping edges. |
| Distort | Bulge & Pinch, Mirror | Reshape a region or reflect one side of the image across a seam. |
| Optics | Zoom Blur | Streak detail toward a focal point without animating the frame. |
| Stylize | Negative, Emboss | Invert colors or give edges a raised appearance. |
| Light | Spotlight | Place a colored light with a soft edge. |
| Texture | Film Dust | Add repeatable flecks and scratches. |
| Composite | Chroma Key | Replace a selected color with a second image. Shared recipes omit the background image. |
| Time | Slow Zoom | Loop a push in and out around an anchor. The default export loops over ten seconds. Set speed or Overall Strength to zero for a still. |

1. Run `npm run effects:expand` for a read-only comparison with the account. Review the list in `effects/essentials.json` and the planned counts.
2. Run `npm run effects:expand -- --stage` to create the missing public records. The featured list stays unchanged. Repeat the check and expect zero missing records.
3. With the category-aware client deployed, run `npm run effects:expand -- --activate` to feature the new records. Check again for zero pending changes. New items lead each family and existing items keep their relative order.

The first activation adds `essentials-v1` to `installedPacks` on the featured collection. Later runs preserve effects that the curator removed, reordered or recategorized. A collection without that marker is treated as a first installation.

This sequence is independent of the revision migration. Both use the verified account and a repository version check. A conflicting definition stops the operation.

### Moving the 14 previously bundled revisions

1. Run `npm run effects:migrate` for a public, read-only check. It verifies ownership, original CIDs, featured membership and any existing revision definitions.
2. Run `npm run effects:migrate -- --stage` to create missing versioned records under the official DID. This leaves the current picker and all original records intact.
3. Deploy the account-backed client before switching the list. Confirm the staged keys resolve for saved projects. While staged, new layers follow the original featured list.
4. Run `npm run effects:migrate -- --activate` to change the 14 references in place. The update fills in missing categories for known effects and preserves curator choices, order, descriptions and other authors. Refresh older tabs. Run the read-only check again and expect zero pending changes.

Each write checks the repository revision. If the account changes during a run, check the new state before retrying. Keep both generations published for replay.

## Testing

```bash
npm test              # all tests
npm run test:watch    # watch mode
npm run test:coverage # coverage
```

The suite favors high signal over coverage: each test catches a real bug class,
documents a deliberate decision, or pins math the reader can't eyeball. Pure logic is
tested directly; the GPU ping-pong is tested as pure data (`renderChainPlan`).

## Contributing

Grow the codebase in small, verified slices: each change is its own commit, leaves
`tsc` clean and the suite green, and — when it's observable — is checked in the browser.
Align with the patterns in [ARCHITECTURE.md](./ARCHITECTURE.md); if the code outgrows a
pattern, amend the pattern in the same commit.

---

Built with [Three.js](https://threejs.org/), the [AT Protocol](https://atproto.com/),
and [shadcn/ui](https://ui.shadcn.com/).

### Debugging sound response

Open `http://127.0.0.1:3012/?debug=1`, or turn Sound on and click **Sound debug** without reloading your edit. Logging continues while the panel is closed; **Stop logging** disables it. **Prepare debug report** exposes selectable text, and the existing **Copy debug log** button includes the trace plus browser errors/device details.

The trace records playback/context states and clocks, sample rate, RMS/peak/band powers, normalized controls, the selected UI binding, actual per-pass shader Strength, draw counts, connected/lost canvas state, and a fingerprint of nine canvas points. Minimum/maximum Strength and peak accents are aggregated between the 2 Hz log samples. History is capped at 300 entries; it stores no audio samples, image pixels, or stream URLs. Pixel probes run only in debug mode and can affect performance. An unchanged sparse fingerprint is not proof the entire image is unchanged.

For mastered/compressed music, **Energy** may legitimately stay steady. Choose
**Low hits** for SuperFlux events from audio low-passed at 250 Hz, or **Hits** for
full-band attacks. These events trigger a visual decay envelope; they are not a beat grid
or instrument classifier. Changing Chromatic Aberration's **Amount** moves the color
separation; changing Strength blends the effect.

Native regression pages: `/tests/browser/sound-analysis.html` (meters),
`/tests/browser/sound-render.html` (GPU pixels), and `/tests/browser/superflux.html`
(actual WASM detector against known attacks, constant-RMS music, stereo phase, steady bass and silence).
Analysis currently limits encoded files to 64 MB and decoded duration to 15 minutes.
A separate analysis fetch/decode costs bandwidth and memory; long songs and mobile
performance need further profiling. Playback continues if analysis is unavailable.
Essentia.js is AGPL-3.0; see THIRD_PARTY_NOTICES.md before distributing this integration.

Sound mode uses the full preview workspace for effects while keeping the photo at its usual fitted size. Displaced pixels can enter the surrounding gutters. Still and animation downloads retain their existing framing.


### Repeatable browser verification

After `npm ci`, install the test browser once with `npx playwright install chromium`.
Run `npm run test:browser` to build and execute the GPU/audio contract fixtures.
The runner uses port 3014 and keeps the editor on 3012 separate. Test reports are
ignored by git. In this Codex sandbox, launching Playwright Chromium was blocked;
the same native harnesses can be opened through the in-app browser under
`/tests/browser/expanded-canvas.html`, `superflux.html`, and `analysis-client.html`.

Sound analysis serializes jobs and caps encoded audio at 64 MiB, duration at 15
minutes, and decoded PCM at 128 MiB. Duration/PCM limits apply after native decoding;
there is no claimed hard browser peak-memory ceiling. Progress distinguishes pending
coverage from a region with no hits. The surface compatibility contract and legacy
fallback are documented in ARCHITECTURE.md §§30–34.
