# One project across Image and Music

A project has one photo and one stack. Switching to Image stops playback and retains
the selected song. A new photo keeps the stack and changes the source attribution.
Undo restores both together. New project clears the work after checking for unsaved edits.

## What each action keeps

| Action | Contents | Destination |
| --- | --- | --- |
| Save project | Source and secondary photos, lineage, hidden layers, pending edit and mappings, song reference and preferences | IndexedDB in this browser |
| Save a copy | The same contents with a new identity | New IndexedDB record |
| Export backup | The complete project as JSON | Local file |
| Export look without photos | Effects, pending edit, mappings and listening settings without photo references | Local preset file |
| Download | Rendered image or native shader animation at resting values | Local file |
| Publish image | Rendered result and the representable steps from the visible preview | Public destinations chosen in the dialog |
| Share visualizer | Public unfiltered photo, visible preview with sound mappings, song reference and settings | Visualizer record and a page that references it |

## Persistence and recovery

The image-bearing v1 envelope holds an editor snapshot v4. The image-free v2
envelope is a reusable look. Earlier v2 documents still need a photo and explicit
consent to replace the current look. Image-valued parameters require a full backup.
Imports start as unsaved copies. Project files can be up to 32 MiB.

The IndexedDB schema has its own version number. Version 2 keeps summaries beside
documents in one transaction. Corrupt documents can be exported raw. During sign-in
the browser keeps a separate recovery copy and the tab carries its ID. If storage
fails the editor stays open. If dependencies are unavailable the copy survives for
a retry. Editing while assets decode cancels the stale restore.

Effects are references. A backup with a local shader needs that shader in the
receiving browser. Missing effects block project restore. A gallery look can be
partially applied only with explicit consent. Playback waits for Play.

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
