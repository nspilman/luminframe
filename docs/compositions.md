# One project across Image and Music

A project has one photo and one stack. Switching to Image stops playback and retains
the selected song. A new photo keeps the stack and changes the source attribution.
Undo restores both together. New project clears the work after checking for unsaved edits.
Image and Music are views of that same project. Switching views leaves the saved
revision clean, and opening a project keeps the current view. Playback volume and
reduced motion belong to the listener. New documents use neutral values in those
legacy fields so older readers can still load them.

While a replacement photo loads, the project counts as unsaved. Save,
export and publishing wait for the photo. If loading fails, the previous
photo and its controls remain available.

## What each action keeps

| Action | Contents | Destination |
| --- | --- | --- |
| Save project | Source and secondary photos, lineage, hidden layers, pending edit and mappings, song reference and sensitivity | IndexedDB in this browser |
| Save a copy | The same contents with a new identity | New IndexedDB record |
| Export backup | The complete project as JSON | Local file |
| Export look without photos | Effects, pending edit, mappings, song reference and sensitivity without photo references | Local preset file |
| Download | Rendered image or native shader animation at resting values | Local file |
| Publish image | Rendered result and the representable steps from the visible preview | Public destinations chosen in the dialog |
| Share visualizer | Public unfiltered photo, visible preview with sound mappings, song reference and settings | Visualizer record and a page that references it |

## Persistence and recovery

The image-bearing v1 envelope holds an editor snapshot v4. The image-free v2
envelope is a reusable look. Earlier v2 documents still need a photo and explicit
consent to replace the current look. Image-valued parameters require a full backup.
Imports start as unsaved copies. Project files can be up to 32 MiB.

Rename and save updates the same project. Save a copy starts a new one.
IndexedDB version 3 stores lightweight summaries beside documents in one
transaction. An update checks the last saved timestamp in that same transaction.
If another tab changed or removed the project, Save a copy gives this draft a
new identity. Upgrades identify existing sign-in backups by their recovery data.
Unreadable documents can still be exported raw.

During sign-in the tab remembers a separate backup ID and the return workspace.
The backup records which saved version the draft came from and whether it has
unsaved changes or a replacement photo. Older backups without that version
reopen as unsaved copies.
Canceled sign-ins and successful returns remove only that temporary backup.
If the page closes, or an effect is missing, the backup stays in Projects. Retry
the return or open the backup as an unsaved copy, export it or explicitly discard
it. Dismissing the reminder leaves the backup intact. If backup storage fails,
sign-in pauses and the editor stays open.

Every photo ID must be unique, and every reference must resolve before decoding.
Changing the edit or song during an open cancels the pending restore.

Effects are references. A backup with a local shader needs that shader in the
receiving browser. New projects, portable looks, visualizers and recovery backups record a
fingerprint for every used effect when Web Crypto is available. The editor
and viewer check available definitions against that fingerprint. If none
match, they can request the exact published URI once. A mismatch leaves
the current work intact. A successful open keeps the verified
definitions through decoding and undo, even if the catalog refreshes.
Reverting a local draft can give it a new revision key. A project with a
fingerprint can use that revision if both the draft ID and the fingerprint
match. A fingerprint alone cannot recreate missing code. Older documents
still need their original draft keys.

Refreshing the catalog leaves the current edit alone. Choosing a new version
of an effect counts as an edit even when all the slider values stay the same.
The editor checks for unsaved changes and clears the previous sharing link.

Gallery recipes can be partially applied only with explicit consent. When a
link includes both a photo and a look, they open together. One Undo restores
the previous photo, attribution and applied layers. Playback waits for Play.

## Public records

The visible stack folds in a pending edit once, omitting hidden steps.
Public visualizers require shareable effects and a single photo. The editor
re-encodes that photo to strip camera metadata, with a 4096 px longest edge
and a 10 MB upload limit. The optional source blob is defined in
`lexicons/com/luminframe/visualizer.json`. Existing visualizers with no source
display a labeled sample. New records that reference a missing source fail visibly.

A page must name the visualizer URI and its exact CID. Both the viewer and
a page retry check that revision. A temporary failure keeps the pending
reservation for another retry. If the author deleted or replaced the
visualizer, retry stops and a new publication requires a separate action.
Changing the author or authored work invalidates the receipt. The read-only
viewer owns a separate rendering context. Publishing the updated lexicon
and deploying the compatible viewer are release steps.

When a Grain share partly succeeds, retry checks the photo and gallery
records already written. A temporary error leaves the retry available.
An edited or deleted record stops that share and leaves the saved
Luminframe image intact.

Song search and track lookup use plyr.fm XRPC. Numeric IDs in old saves use
`legacyId`. Current PLC-based links resolve through the track AT URI.
The player accepts public, ungated audio on the supported plyr.fm media hosts.
Search results and feedback belong to the submitted query. Known aliases
appear once. Pause can cancel an outstanding play request during lookup or
buffering. The new song's seek control appears once playback starts. The
player follows browser Play and Pause commands. Muting survives a switch
out of Music and back in the same tab even when preference storage fails.
No audio bytes are stored in a project or published by Luminframe.
