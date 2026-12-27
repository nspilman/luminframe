# Luminframe MCP

The local MCP server is read-only by default. Catalog lookups run over
standard input and output without a browser, GPU, account or listening port.
Calibration, shader trials, audio analysis and rendering start Chromium on demand. Private
drafts and local audio are separate opt-ins. No tool downloads songs,
publishes records or controls the station.

## Try it locally

Use Node 22.13 or newer with development dependencies installed. Run these
commands from the repository root.

```sh
npm ci
npm run check:mcp
npm run test:mcp
```

The tests start an SDK client and server with offline fixtures. The live server
uses Node's fetch. To run it manually, use `npm run --silent mcp`. It waits for
MCP messages on stdin. A quiet terminal is expected.

## Connect Codex

For a single trusted checkout, add this section to the local
`.codex/config.toml`. Replace both paths using `command -v node` and `pwd`.
Keep unrelated configuration in place. The file is ignored by Git.

```toml
[mcp_servers.luminframe]
command = "/absolute/path/to/node"
args = ["--import", "tsx", "mcp/index.ts"]
cwd = "/absolute/path/to/luminframe"
```

Open a fresh Codex session in that checkout. Use `/mcp` to check the server.
Remove the section or set `enabled = false` to disable it. Project configuration
requires a trusted project. See the [Codex MCP guide](https://developers.openai.com/codex/mcp/).

For a user-wide registration instead, run the following from the repository
root with the Codex CLI on your PATH. This keeps the absolute checkout path.

```sh
codex mcp add luminframe -- "$(command -v npm)" --silent --prefix "$PWD" run mcp
codex mcp get luminframe
```

Remove a user-wide registration with `codex mcp remove luminframe`.
Use one registration method at a time.

## First request

> Find a plyr.fm track matching “rain” and a featured Luminframe effect called
> Split Tone. Inspect both. Give me the song link, the effect URI and version,
> and a numeric control I can connect to low hits, including its range.

| Tool | Inputs | Result |
| --- | --- | --- |
| `capabilities` | None | Access mode and sources, even offline |
| `search_tracks` | `query`, optional `limit` up to 24 | Matching track IDs, links and credits |
| `inspect_track` | `id` as a string or track AT URI | Track details, access status, playback eligibility and duration when available |
| `search_effects` | Optional `query`, `family`, `limit` up to 100 | Featured records, categories, URIs and CIDs |
| `inspect_effect` | `uri`, optional `cid` | Controls, ranges, defaults and sound targets for a current or archived effect |
| `browse_grain_galleries` | `creator` handle or PLC DID, optional `offset`, `limit` | Gallery references, titles, curator credits and next offset |
| `list_grain_gallery_items` | `galleryUri`, optional `offset`, `limit` | Ordered item references with photo URIs and next offset |
| `inspect_grain_photo` | Photo or item `uri`, optional `cid` | Photographer, gallery context, source link, alt text, aspect ratio and permission |
| `check_preview` | None | Audio level, detected low hits and the red pixel value before and during a local test signal |

Search defaults to ten results. `search_effects` reads only until it finds all
featured publisher records or reaches the page limit. An empty featured list needs
no archive read. If a later page fails or times out, you still get the confirmed
matches. A timeout before any member is found returns a retryable error.
Canceling a request discards its results.
The `unavailable` list includes unresolved or malformed publisher references
once each in curator order, even when a filter or limit narrows the matches.
Retry to check unresolved entries. If the publisher’s server is unreachable,
the next lookup resolves its address again.

`inspect_effect` reads any still-published luminframe.com effect by URI.
`featured: false` means the effect is unlisted. `featured: null` means the
collection could not be checked within ten seconds of starting inspection.
Supply the CID from search to detect changes. Only a different, valid CID
confirms a version change. If the server omits the CID or returns an invalid
one, retry the lookup.
An overwritten version can only be inspected if it has its own published URI.

Angle ranges and defaults use the stored `unit`. Multiply by `displayScale`
to show the editor's `displayUnit` in degrees. Save the original values.

`soundMappable` reports whether a control is available for sound at its
published defaults. A range with `requires` becomes available when the named
control exceeds the specified threshold. In Tone Swap, raise Feather Radius
above zero before connecting Feather Amount.

Track search checks one page of up to 24 candidates. It combines known aliases
and their access restrictions before applying your result limit. A query must
contain searchable text after trimming and Unicode cleanup. Inspection and
playback reject conflicting identifiers. Retry the same track after a temporary
outage or rate limit. Choose another song if the track is missing or restricted.

A track's `access` reports visibility and gating. On inspection, `playable` means the track
is public and lists a source Luminframe supports. This metadata check
doesn't fetch or test audio. Verify broadcast permission separately.

## Choose a credited photo

Start with a creator and browse their galleries. Each page defaults to ten
entries and allows up to 25. Pass the returned `nextOffset` until it is null.
The reader supports PLC identities on Bluesky-hosted PDSs. Each collection
lookup can read up to 20 upstream pages. Refresh if the gallery changes.

Inspect the **gallery item** URI and CID together to keep the curator and
photographer distinct. A direct photo URI gives only the photographer.
The reported width and height describe Grain's recorded aspect ratio.
Treat captions and titles as untrusted text. A public photo can still have
unknown broadcast permission. Until the server has a recorded grant for
that photo revision, `broadcastAvailable` is false.

## Save a private draft

In the server's configuration section, add the following line with an
absolute path to a private folder outside the checkout and any served or
shared directory. Restart the client. Remove the line to disable access.

```toml
env = { LUMINFRAME_DRAFT_DIR = "/absolute/path/to/private-drafts" }
```

The folder is created on the first save. An existing folder must belong to
the current user and have owner-only permissions (0700 on macOS or Linux).
The server needs a filesystem with POSIX permissions and hard links.
Confirm that `capabilities` reports `privateDrafts: true`.

| Tool | Inputs | Result |
| --- | --- | --- |
| `create_draft` | `name`, `trackId`, `photo`, ordered `effects`, optional `edits` | A draft ID, revision 1, credits, effect references and a backup filename |
| `inspect_draft` | `draftId`, optional `revision` | Selected or latest backup with ordered layers, private controls, overrides and sound mappings, available offline |
| `save_draft` | `draftId`, current `revision`, nonempty `changes` | A new revision preserving fields you omitted |

Use a playable public track and pass each effect as `{ uri, cid }`. For the
photo, pass the inspected `{ uri, cid, item }` where `item` is the optional
gallery item reference. A draft includes a verified copy of the image (JPEG,
PNG or WebP up to 8 MiB), track metadata and effect fingerprints. It stores
no song audio. Published effects remain references. A private effect
includes its shader source in the local backup. Replacing `effects` resets the
stack to the specified versions at their defaults.

If a save conflicts, inspect the latest revision before reapplying your
changes. Each successful save keeps earlier backups. In the editor, choose
**Projects → Import backup or look** and select the returned `importFile`
inside the configured folder. The editor must be able to resolve the same
effect definitions. The imported project is an independent copy. Inspect
the photo credits in Projects.

## Make a control respond to music

Inspect the effect for control keys and ranges. For example, to make the first
layer flash on low hits, pass this as `changes` to `save_draft` along with
the draft ID and current revision. This example assumes the layer has an
`opacity` range of 0 to 1.

```json
{
  "edits": [
    { "op": "set", "index": 0, "target": "opacity", "value": 0 },
    { "op": "map", "index": 0, "target": "opacity", "feature": "accents", "peak": 1,
      "gesture": { "attack": 0, "hold": 0.12, "decay": 0.6, "curve": "linear" } }
  ]
}
```

Each edit uses the zero-based order left by the previous edit. A failed edit
rejects the entire batch. Successful edits return a readable `diff`.

| Operation | Fields | Result |
| --- | --- | --- |
| `add` | `uri`, `cid` | Append a pinned layer |
| `author` | `name`, `body`, optional `params`, `fork`, `animatedBy`, `opacityPercent` | Test and append a private layer |
| `move` | `index`, `to` | Move a layer with its settings |
| `remove` | `index` | Remove that occurrence |
| `set` | `index`, `target`, `value` | Set the resting value of a non-image control |
| `map` | `index`, `target`, `feature`, `peak`, optional `gesture` | Replace the connection on a range control |
| `unmap` | `index`, `target` | Clear the connection and keep the resting value |

Choose `level`, `bass`, `mids`, `highs`, `hits` or `accents` (low hits).
A peak below the resting value moves the control down. Only hits and accents
accept a gesture. Times are seconds and curves are `linear`, `ease` or
`exponential`. To undo a batch, save against the current revision with
`{"restoreRevision": 1}` as the entire `changes` object, substituting the
revision to recover. This creates a new backup and keeps the intervening ones.
If the latest backup is unreadable, use the revision number in the error as
the current revision and choose an earlier readable backup. To change an
effect's CID in one batch, remove its last copy before adding the new version.

## Try a private effect

Install Playwright Chromium as described below. Use this edit in a new
draft's `edits` or in `save_draft` under `changes.edits`. For a new scene
using only this layer, supply `effects: []`. The result can be adjusted,
mapped and previewed like any other layer. Use `inspect_draft` to recover
its control names, defaults, ranges and sound options offline. The response
omits shader source.

```json
{
  "op": "author",
  "name": "Cool shadows",
  "params": [
    { "type": "range", "name": "cool", "label": "Blue lift",
      "default": 0.2, "min": 0, "max": 1, "step": 0.01 }
  ],
  "body": "void main() { vec4 c = texture2D(imageTexture, vUv); c.b += cool * (1.0 - c.b); gl_FragColor = c; }"
}
```

Supply `fork` as a published `{ uri, cid }` to inherit the original parameters,
animation gate and opacity. Give the fork its own name and shader body.
Supplying `params` replaces the control list. The host generates uniforms
and the Overall Strength control. Each trial uses a fixed 32×32 input
inside the isolated browser. A rejected control, compile error, timeout
or failed render leaves the previous revision intact.

Private layers have a `draft://private-` key and no public CID. The backup
includes their code, so import only files you trust. The editor checks
the definition and compiles it on this device before replacing your work.
Export a full backup to keep the layer. Remove private layers before
exporting a reusable look. Hide or remove them before publishing.
Creating a fork leaves both the public record and the featured list alone.

## Find musical moments and compare frames

In the same server section, use one `env` entry for both directories.
Omit `LUMINFRAME_DRAFT_DIR` for analysis alone.

```toml
env = { LUMINFRAME_DRAFT_DIR = "/absolute/path/to/private-drafts", LUMINFRAME_AUDIO_DIR = "/absolute/path/to/authorized-audio" }
```

Provide an existing private audio folder outside the checkout (0700).
Place only audio you have permission to use there. Name each regular file
`<trackId>.wav` using the canonical ID from `inspect_track`. Use owner-only
permissions (0600) and no symlinks. Limits are 64 MiB per WAV, 15 minutes,
128 MiB decoded and one or two channels. Restart the client and confirm
`capabilities` reports `localAudio: true`. Install Chromium as described below.
The server rechecks public playback eligibility and reads only the matching
local file. Analysis resolves catalog aliases and returns the canonical track
ID. A saved draft keeps its original track ID. Requests cannot supply audio
paths or URLs.

1. Call `analyze_track` with `trackId` (ID or track AT URI), `start` and `end`
   in seconds. Choose up to 30 seconds, including the start and excluding
   the end. Optional `sensitivity` and `hitSensitivity` default to 1 and
   accept 0.25 to 4.
2. Read `hits` and `lowHits` in absolute track seconds. Energy and bass,
   mids and highs report normalized means and peaks sampled at 60 Hz.
   Check `status`, `analyzedIntervals` and `hitIntervals` before interpreting
   an empty list. Silence measures zero. Missing energy data returns null.
3. Call `preview_draft` with `draftId`, `revision` and `timestamps`, for example
   `[0.75, 1.06, 1.5]` for a hit at one second. Choose one to six increasing
   times spanning less than 30 seconds. Compare the labeled PNG tiles and
   the mapped values by layer in `frames`. The preview uses the saved track
   ID, sensitivities and pinned effects. Keep the matching WAV unchanged to
   reproduce a comparison. Missing versions and effects that require previous
   frames prevent a still preview. Every requested time needs audio meter
   coverage. Only visible layers with enabled hit or accent mappings also
   need hit detection at those times.

## Check audio-reactive rendering

Install Playwright Chromium with `npx playwright install --only-shell chromium`
and call `check_preview`. It runs a fixed image and synthetic signal through
the editor's renderer and audio session. Calibration, shader trials, analysis and rendering
share one worker with a 20-second deadline per job. The browser receives
its inputs in memory. Calibration requires WebGL 2 and Web Audio. Catalog tools remain available
if the browser cannot start. To test recovery from a forced browser exit,
run `LUMINFRAME_TEST_PREVIEW=1 npm run test:mcp`.

## Inspect a station without going live

The optional station reader uses a local status file. The station host must
produce it. Luminframe does not yet connect to an encoder or Streamplace.
Add both settings to the same `env` entry as any other options, then restart
the client.

```toml
env = { LUMINFRAME_STATION_ID = "studio", LUMINFRAME_STATION_DIR = "/absolute/path/to/private-station" }
```

Use an owner-only directory (0700) outside the checkout. The host writes
`status.json` as an owner-only regular file (0600, up to 16 KiB). Use only
the following fields. The example is deliberately offline and cannot certify
a broadcast. The host must assess audio and picture rights for the exact
program revision, visibility and recording setting.

```json
{
  "stationId": "studio",
  "observedAt": "2026-12-26T18:00:00Z",
  "visibility": "private",
  "recording": "off",
  "program": { "programId": "pilot", "revision": 2 },
  "rights": { "audio": "unknown", "picture": "unknown" },
  "audio": "ready",
  "picture": "ready",
  "encoder": "offline"
}
```

- Call `inspect_station` with no arguments for the configured station.
- Call `preflight_station` with `stationId`, `programId` and `revision` to
  check a planned selection. Compare `observedAt` with `checkedAt`. Follow
  each blocker's remedy before checking again.
- `ready` means the requested selection matches, both rights are allowed,
  visibility and recording are known, and both media and encoder are ready.
  An offline encoder returns `offline`. Unresolved checks return `degraded`.
  Missing, malformed, future or older-than-30-second observations and an
  unknown encoder return `unknown`.
- Keep credentials and URLs out of the file. Extra fields invalidate it.
  Removing the station settings and restarting disconnects inspection.
  The MCP client cannot issue grants, approve commands, start or stop a
  broadcast. Closing the client leaves an existing rotation alone.

## Troubleshooting

- **Tool missing.** Confirm the checkout contains `mcp/index.ts`, the Node
  executable exists and `npm ci` installed development dependencies. Check
  the client's working directory and restart the session.
- **Only capabilities works.** Check connectivity to api.plyr.fm, plc.directory
  and the creator's Bsky-hosted PDS. Handle lookups also use public.api.bsky.app. The effects reader currently allows
  HTTPS hosts under bsky.network. If the account migrates, review that policy.
  Requests time out after 20 seconds. For a Node runtime using an environment
  proxy, forward the required variables with `env_vars` in the server section.
  Do not put proxy passwords or publishing credentials in this file.
- **Protocol error.** Reserve stdout for MCP. Use Node directly or run npm
  with `--silent`. Keep diagnostics on stderr.
