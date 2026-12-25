# One project across Image and Music

A project has one photo and one stack. Switching to Image stops playback and retains
the selected song. A new photo keeps the stack and changes the source attribution.
Undo restores both together. New project clears the work after checking for unsaved edits.
Image and Music are views of that same project. Switching views leaves the saved
revision clean, and opening a project keeps the current view. Playback volume and
reduced motion belong to the listener. New documents use neutral values in those
legacy fields so older readers can still load them.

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
fingerprint for every used effect when Web Crypto is available. A change to
the shader, input definitions, defaults or motion rules stops the open before
photo decoding and identifies the affected effects. The fingerprint detects
changes but cannot reconstruct a previous version. Older documents still open
after validation of the available definitions and saved parameters.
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

A page points to a specific visualizer revision. A failed page write can retry
against the same visualizer. Changing the author or authored work invalidates
the receipt. The read-only viewer checks the referenced CID when supplied and
owns a separate rendering context. Publishing the updated lexicon and deploying
the compatible viewer are release steps.

Song search and track lookup use plyr.fm XRPC. Numeric IDs in old saves use
`legacyId`. Current PLC-based links resolve through the track AT URI.
The player accepts public, ungated audio on the supported plyr.fm media hosts.
No audio bytes are stored in a project or published by Luminframe.
