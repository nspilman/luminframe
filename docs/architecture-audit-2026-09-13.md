# Architecture audit — 13 September 2026

Scope: mode separation, composition persistence, multiple sound mappings, and the
uncommitted fullscreen change. HEAD inspected: 0613074. This applies an
Alexander-inspired lens; it does not claim a literal review by Christopher Alexander.
The center is a person shaping a musical composition and returning to it reliably.

## Findings, in repair order

### 1. P1 — Import can silently overwrite a newer saved composition

CompositionControls.tsx:48 opens the imported document, then saves it using its
existing ID. CompositionStore.ts:22 uses IndexedDB put, which replaces that ID.
Export A, continue editing and save A, then import the old backup: the newer local
A is overwritten without a replace decision. If storage fails, the workspace has
already changed even though the operation reports failure.

Alexander lens: boundaries should protect an established center. Import is an
arrival of another work, not implicitly an instruction to replace its descendant.
Import as a new local copy by default; offer an explicit replace operation when
appropriate. Put import sequencing and recovery in an application use case.
Evidence: source trace, not a destructive browser reproduction.

### 2. P2 — A mode switch can lose or revert the chosen song

useSoundMode.ts:17–21 disposes playback when Music is left, and lines 9–10 reset
its snapshot. CompositionControls.tsx:24–27 saves the song from that snapshot or
its own song state. Its song state updates only on composition save/open, not when
a different song is selected. Select song B, visit Image, return to Music, then
save: an unsaved B is lost, or an older saved song A is substituted.
ClientApp.tsx:179 also disables all composition actions when Sound is off, coupling
document persistence to playback activation.

Alexander lens: the composition should remain a strong center while its player
comes and goes. Keep selected track and musical preferences in an editor-owned
composition model. Let the playback session own only disposable playback resources.
Saving and exporting should work with sound off. Evidence: lifecycle/source trace.

### 3. P2 — Validation can accept a route that restores to a different target

Composition.ts:57 validates by asking whether readSoundBinding returns a value,
but returns the original document. editorSession.ts:92 silently omits invalid
target names. resolveSoundBinding interprets an absent legacy target as opacity.
Thus an imported target `amount-invalid` passes composition validation, then
becomes a Strength route on restoration. Invalid decay can similarly fall back
rather than faithfully preserve or reject the document.

A read-only executable probe confirmed acceptance of `amount-invalid` followed by
readSoundRouting returning the same binding without its target. No audio/image or
saved composition was modified by the probe.

Alexander lens: a relationship must keep its meaning across boundaries. Separate
strict document validation from forgiving legacy migration. Return a validated,
canonical document; never accept a field that restoration silently discards.

### 4. P2 — Opening is not protected against newer workspace actions

useShaderEditor.ts:506–518 awaits image decoding, then unconditionally replaces
source, draft and history. CompositionControls' busy flag disables its own actions,
but not the rest of the editor. Drop another photo or make an edit during a slow
open: the older open can complete afterward and replace newer work. The audio
settings are applied later, in a separate UI-owned sequence.

Alexander lens: transformations should preserve the whole at each step. Stage
restoration, track a document-operation generation, and commit only if it remains
current. Make the workspace transition deliberate and coherent, with a recoverable
previous state. Evidence: asynchronous control-flow trace.

### 5. P2 — One bad saved record can hide the entire library

CompositionStore.ts:19 loads all records and maps readComposition over them without
per-record isolation. One invalid or future-version record rejects the entire
listing, hiding otherwise usable compositions. getAll also materializes every
embedded photo merely to show names; 32 MiB per document does not bound total
listing memory. CompositionControls keeps the whole list plus a current document.

Alexander lens: each saved work should support the collection, not hold it hostage.
List compact metadata, load a selected document on demand, and surface unreadable
records individually with a recovery/export path. Evidence: source trace.

## What is already coherent

- Image and Music are clear entrances over one mounted editor and one pipeline.
- Detection is shared; per-route gestures use playhead-relative ages.
- One writer per parameter is explicit in UI, persistence and rendering.
- Source values are restored before modulation; image capture suppresses routes.
- Fullscreen expands the existing canvas instead of building another renderer.
- Local composition saving and public image publishing are distinct actions.

## Recommended next transformation

Create one editor-owned composition state and a small application controller for
capture/open/import/save. UI controls become views over it; playback and IndexedDB
become adapters. First protect identity and song continuity, then make restoration
atomic, then improve the library boundary. Avoid a broad framework rewrite.
Move the reusable document schema out of the OAuth-session serializer: the current
domain composition imports lib/editorSession, tying durable work to a temporary
navigation snapshot and duplicating some validation rules.

## Verification and unfinished work

This was a code audit with one executable validation probe, not a rerun of the
full suite or a listening test. Existing test counts are not evidence that the
failure cases above are covered. Add targeted regressions for stale backup import,
mode-switch song retention, invalid target rejection, superseded restoration, and
mixed-validity library records before considering these findings resolved.

CanvasWorkspace.tsx remains modified and uncommitted from the interrupted
fullscreen implementation. Button entry/exit was previously inspected, but the
later explicit Escape handler was not verified before interruption. This audit
leaves that code unchanged and does not claim fullscreen completion.

QWAN review of this audit: prioritize continuity of the user's work and honest
boundaries. The mapping engine needs no replacement; the document lifecycle needs
a clearer center and protective transitions.


## Cleanup follow-through

The concrete identity, song continuity, mapping validation, superseded-open, and
library recovery findings were addressed after this audit. The interrupted
fullscreen change was completed and Escape was verified in the native browser.
See PROGRESS.md entries dated 2026-09-13 for test evidence and remaining limits.
The original findings above are preserved as the audit record.
