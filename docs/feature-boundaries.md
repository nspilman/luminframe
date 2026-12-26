# Luminframe feature boundaries

The central object is the work a person is making. A change of room, a slow
network request or a failed save should leave that work recognizable and editable.
This review follows the December 25 feature inventory at `be977c1`. Its 573
actions describe the product surface. The 23 findings below group actions that
depend on the same rule. They are also a guide to where a change belongs.

## The edit and its surroundings

| Finding | Owner | What the user can rely on |
| --- | --- | --- |
| R1 · View changes | ClientApp and useProjects | Image and Music share one revision. Opening a project keeps the current workspace. Sign-in remembers where to return. |
| S5 · Gallery return | Gallery routes, useGalleryLinks and useShaderEditor | Links preserve the originating workspace. A linked photo, look and attribution apply in one undo step. Failure, cancellation or a newer edit leaves the current work intact. Client screens and edge metadata use the same route parser. |
| S2 · Preview and capture | EditPipeline.preview, useLayerDraft and ThreeJSRenderingAdapter | Controls follow the layer when it moves. Apply keeps the preview. Cancel restores the original layer including visibility. Export waits for all image inputs and cancels if the edit changes during capture. |
| S3 · Image ownership | useOwnedImages and ThreeJSRenderingAdapter | Undo and redo keep photos alive. Thumbnails borrow them. GPU textures can be released independently and a hidden editor pauses its loop. |
| S1 · Secondary photos | ImageUpload and useAsyncStatus | Replacing or removing a secondary photo cancels pending file picks. Reset clears the old loading state and errors. A full project preserves it. A single-photo visualizer refuses unsupported inputs. |
| R10 · Input formats | BrowserFileSystemAdapter | BMP and SVG become PNG at ingestion. JPEG aliases normalize before storage. The same rule applies to secondary inputs. |

### From opening a photo to saving an edit

- `PhotoStart` owns the initial choices. `CanvasWorkspace` keeps the same canvas through uploads, previews and swaps. Replacing a photo or losing focus ends the original-image comparison.
- `EffectPicker` uses one list of available effects for browsing, family jumps and search. Enter selects the first visible match. `EditorSidebar` keeps keyboard focus with the preview or layer being changed.
- `CompositionControls` opens a short naming form on the first save. Projects owns opening, importing and backing up work. Escape discards an unfinished rename. The save shortcut leaves other views, dialogs and text fields alone.
- `ModalPortal` keeps keyboard focus within the active dialog and restores the opener on close. Leaving the editor hides its dialogs while retaining unfinished form entries. A nested Bluesky handle search dismisses suggestions before closing the form or the surrounding dialog.

## Definitions and discovery

| Finding | Owner | What the user can rely on |
| --- | --- | --- |
| R4 · Discovery versus retention | useEffectRegistry and ApplicationContext | The picker can drop an entry while an open layer or history still needs it. The final reference releases it. |
| R9 · Effect identity | effectKeys and effectVersions | Local effects, draft revisions and public effects have separate identities. Fingerprinted projects detect changed definitions on open. |
| R12 · Library refresh | useOfficialEffects and useFollowedCollections | Failed or incomplete refreshes leave a usable snapshot intact. A successful empty response can replace it. |
| R11 · Lookup retry | publicNetwork | Concurrent lookups share work. A failed request can be retried. |
| S4 · Incomplete results | repoRecords, luminframeFeed and useLineage | A truncated or failed listing can be distinguished from a complete result. Gallery reads belong to one account, image and retry. A delayed response cannot fill a different preview. |
| R6 · Reused recipes | readRecipe | An unavailable or incompatible step is identified. Using the compatible subset requires a decision. Before replacing an edit, the gallery lists layers that need a replacement image. The publish dialog derives the same list from the public recipe. A look selected before a photo already occupies the normal layer stack. |
| S6 · Value interpretation | parameterValues and restoreEdit | Range, boolean, text, image, vector and color values are checked against the effect inputs. Restoring a project also checks sound targets. Numeric controls share step precision. Colors and vector axes each have their own accessible label. |
| S8 · Effect authoring | useWorkingDraft, effectDrafts, useDraftValidation and useRecordPublish | Changed or missing drafts can be saved as a separate copy with unfinished parameter JSON. Try leaves an unchanged draft’s timestamp alone. An incoming remix yields to newer edits. Validation and publishing results belong to the submitted draft. A manual preview takes precedence over a delayed initial photo. |

### Effect controls and revisions

The editor, music connections and layer summaries share the names in `controlPresentation`. A range can display degrees while recipes and audio peaks retain their original units. The host owns `opacity` (Overall Strength). Authors can check for conflicting names in the creator or the publishing script. Existing records with ambiguous labels get distinct names at display time.

The featured collection in the `luminframe.com` repository controls picker membership. The editor resolves its records once per author and keeps unlisted official short keys for existing recipes. Recents follow the current featured version. Explicit follows and old projects keep their exact keys. A new effect uses its full AT-URI unless a historical recipe alias exists. Other authors retain their own URIs even with a matching slug. When several sources return a record with the same key, the registry prefers the featured revision. The picker reads the description from that same revision. Opening a network collection cannot change an applied layer.

A partial response preserves usable entries in collection order, falls back to previously validated copies by exact key and names unresolved items in the picker. Retry and reconnect refresh the collection. Only a complete result replaces the offline snapshot. Gallery chips and share cards use account names when available. The edge renderer can derive readable labels from official slugs and historical recipe aliases without contacting additional authors.

The collection’s optional `categories` list assigns a family to each effect by its full URI. Each effect can have one assignment. The picker and gallery share that lookup. Original and revised recipe keys share a family, and existing Focus links retain the `soften` identifier. A missing or unfamiliar category uses the historical family for known keys and Featured for new keys.

Production ships no effect definitions. The `effects/` directory supplies development previews, tests and publishing inputs. Each effect can specify an initial `opacityPercent` from 0 to 100. Omission means full strength. Keep released records stable and publish changes at new slugs. See the [migration sequence](../README.md#moving-the-14-previously-bundled-revisions).

The [essentials list](../effects/essentials.json) sets the initial family and order for new records. The development picker and publishing plan read the same list. The account collection owns subsequent curation. Full AT-URIs round-trip through recipes and sound controls without new client aliases. Activation records the pack ID in the same collection write. Subsequent runs preserve removals, explicit ordering and category edits.

Motion detection ignores layers at zero Overall Strength for still export. Live audio can still modulate them. An `animatedBy` range may declare `loopRate` as `cyclesPerMinute`. The exporter uses a complete cycle, preferring a shared period up to 60 seconds for layered loops. When periods cannot align within that limit it uses the longest supported period. Free-running effects alone use a 2.4-second clip. The renderer streams frames and resets feedback before a fallback encode.

Run `tests/browser/effect-controls.html` through Vite to check the WebGL output, neutral settings, layer bypass, secondary image input and motion gates.

## Projects and recovery

| Finding | Owner | What the user can rely on |
| --- | --- | --- |
| R8 · Identity | CompositionControls, useProjects and CompositionStore | Save updates the named project even after a rename. A newer local edit stays unsaved. If another tab updated or removed the project, the version check prevents a stale write and offers Save a copy. The previous save cannot rename or claim a replacement workspace. |
| R2 · Sign-in | CompositionStore and useProjects | Checkpoint and recovery yield to a new photo, edit or navigation. A backup remembers the saved version, name, unsaved changes and whether the photo changed. Recovery checks the saved version again and offers a copy on conflict. Older backups without a saved version return as unsaved copies. |
| R7 · References | Composition | Duplicate photo IDs, broken references and invalid value tags fail before decoding. |
| R13 · Late restores | useProjects and useShaderEditor | If a newer change arrives during decoding, including a song change, the pending open cannot replace that work. |
| S10 · Data contracts | SerializedSession, useProjects and captureVisualizer | Project storage and public playback receive explicit snapshots. Only a full project needs hidden layers, working state and embedded secondary photos. |

## Playback and publishing

| Finding | Owner | What the user can rely on |
| --- | --- | --- |
| R3 · Track selection | useSoundMode and SoundPlayer | A failed or superseded selection cannot become the saved song. A late song start cannot close a newer search. Search and settings take turns in the space below the player. Escape restores focus to the opener. |
| R5 · Listening preferences | useEditorSound and BrowserSoundSession | Volume and reduced motion stay with the listener. Viewer overrides are local and project restore respects the device. |
| S9 · Public viewing | captureVisualizer, VisualizerViewer and restoreEdit | New visualizers fingerprint visible effects so the viewer can flag changed definitions. Playback uses the editor’s decoding and rendering rules without starting history, shortcuts or saving. |
| S7 · Partial delivery | photoPublication, usePublish, useMusicPublish, createOnce and visualizerDelivery | Check caption, attribution, alt text and recipe before capture. Check the active account and edit before each upload and record write. A retry uses its reserved address and a matching record confirms delivery. Failed shares can retry separately. A still-only result is disclosed. |

### Which record can change

- `useLuminframeDelete` checks the current account and collection. Both Gallery views and the Shader Editor supply the displayed record’s content identifier (CID). The server checks that version on deletion. A changed record requires a fresh review.
- `putEffectRecord` creates new effects without replacing an unseen record. Updates require the displayed CID. After an uncertain response, a matching public definition confirms success.

## Startup

The editor stays mounted while the gallery, individual image page, visualizer
and shader editor load on demand. A failed screen load leaves the navigation
and edit accessible. Session discovery still runs on startup. Only an authenticated
session loads the write SDK. Animation encoding loads when there are frames to
export.

## Limits and checks

- Browser draft storage compares the displayed draft with the saved one before each write. It preserves unreadable stores. Local storage cannot make that comparison and write atomic across simultaneous tabs. Named projects use an IndexedDB transaction.
- A look or song chosen before the first photo requires confirmation before replacement or sign-in. Choose a photo to save a complete project first.
- Retaining an effect in an open edit does not archive its code. New saves in secure browser contexts can detect a changed definition. Legacy files without fingerprints rely on parameter validation. See [compositions.md](compositions.md).
- Undo keeps up to 100 past edits and estimates a 128 MiB budget for historical photos beyond the live edit. Count each additional image once at the larger of its encoded size and four bytes per pixel. A commit always retains its immediate predecessor, even if that one step exceeds the budget. Actual browser and GPU memory can exceed this estimate.
- Requests already sent can still succeed. Within the open dialog, photo retries reuse the capture and mentions and skip confirmed writes. Switching accounts resets the form and destinations. Grain resumes at the first unconfirmed photo, gallery or item write.
- A visualizer can resume an unfinished page write across reloads when storage is available. Otherwise retry in the same tab. The browser keeps up to 24 pending entries with a content digest, record key, timestamp and optional public CID. Older pending deliveries retain their original format.
- The optional clip uses the OAuth permission `blob:video/mp4`. An existing session may need a fresh sign-in. Network tests use simulated responses. Live account publishing remains a release check.

Run `node_modules/.bin/jest --runInBand` and `npm run build`. The fixtures under
`tests/browser` exercise browser storage upgrades, real image decoding, canvas
rendering, input gestures and audio analysis. For a manual integration check,
open Music with a sample, connect a parameter, apply the layer, hide it, edit it
and cancel. Check that the preview stays in place and the hidden layer keeps its
mapping. Repeat at phone and desktop widths.
