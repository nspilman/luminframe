# Image and Music: one workspace, two intentions

Image is the existing photo editor. Music opens the same photo and effect stack
as an audiovisual composition, with its transport, audio connections, expanded
surface, and named composition controls. Switching away stops audio and retains
authored work. There is one renderer and one edit pipeline.

A composition v1 is a legacy named document that holds the editor snapshot v4,
including embedded photo assets. New Music records use composition v2: they hold
the ordered effects, hidden state, parameters, sound connections, active draft,
and a public plyr track ID and title, volume, continuous sensitivity, transient
sensitivity, and reduced motion, but deliberately contain no image. Opening a v2
record applies its reusable setup to the image already in the workspace. Image
valued effect parameters cannot be saved in a v2 music record. Records contain no
audio samples and never automatically start playback on restoration.
Effect identifiers remain references: missing effects cause opening to fail before
changing the workspace. Embedded shader definitions and migration between changed
versions of custom shaders are not yet supported.

Local Save composition commits a complete music document to IndexedDB. Export
backup produces the same song-and-effects document as JSON; it does not include
the image. Import validates before saving and restoring a new copy with its own
identity. Local data belongs to this browser/origin and may be evicted or cleared,
so a portable backup matters. The limit is 32 MiB per document.

## AT Protocol boundary

`lexicons/com/luminframe/visualizer.json` defines the public record for a reusable
visualizer work. **Publish to PDS** writes the name, song metadata, listening settings,
and an image-free JSON palette containing the editor snapshot, effect parameters,
and sound mappings. The rendered `com.luminframe.image` record remains unchanged.
The PDS record contains a plyr locator and attribution, never audio bytes or a
copy of the source image.

The lexicon is included in the existing `scripts/publish-lexicon.mjs` walk, so the
authority account can register it alongside the other Luminframe schemas. Remote
listing and reopening are intentionally a later read-side feature; local save and
portable backup remain available if the network is unavailable.

## Alexander-inspired review log

1. Two entrances: Image and Music make the user's intention visible. One mounted
   workspace preserves continuity; switching modes does not fork the photo.
2. A composition has a name and a home: save/open belongs beside music controls,
   separate from rendered-image publication. Store full authored state, including
   the draft. Missing dependencies are visible, never silently erased. Music waits
   for a deliberate Play action. Local storage has a portable escape route.

Each step is reviewed through Alexander's principles, not attributed as a literal
review by Christopher Alexander. Browser persistence and mode-switch verification passed for the local workflow;
see PROGRESS.md for the evidence and limitations.

3. Faithful reopening: typed parameters and gestures are checked before replacing
   work. Image actions are labeled separately in Music. The native round trip
   verifies the source and full authored state, and mode switching leaves the
   applied stack intact. The public lexicon boundary remains explicit and inactive.

4. Durable continuity: song selection belongs to the workspace; the disposable
   playback session owns audio resources. Leaving Music stops playback but retains
   the selected song and preferences. Saving also works with Sound off.
5. Local repair: IndexedDB v2 stores summaries beside documents in one transaction.
   Migration inspects records individually; unreadable documents remain available
   for raw recovery export without blocking valid work. Backup imports get new IDs.
6. Respect the present: restoring a document is canceled if an edit or a newer
   source operation overtakes decoding. Malformed mapping targets are rejected at
   the document boundary instead of silently changing which control receives sound.
7. One public center: the visualizer record owns the song and its effect response as a
   single image-free object. Image publication continues to describe pixels, so
   the two records do not compete or imply that an audio work needs a poster.
