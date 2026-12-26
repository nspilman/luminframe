# Luminframe MCP

The local server exposes five read-only tools over standard input and output.
It needs no account, .env file, browser, GPU or listening port. It never plays
audio, downloads a song, edits a project or publishes a record.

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

## Troubleshooting

- **Tool missing.** Confirm the checkout contains `mcp/index.ts`, the Node
  executable exists and `npm ci` installed development dependencies. Check
  the client's working directory and restart the session.
- **Only capabilities works.** Check connectivity to api.plyr.fm, plc.directory
  and the publisher's Bsky-hosted PDS. The effects reader currently allows
  HTTPS hosts under bsky.network. If the account migrates, review that policy.
  Requests time out after 20 seconds. For a Node runtime using an environment
  proxy, forward the required variables with `env_vars` in the server section.
  Do not put proxy passwords or publishing credentials in this file.
- **Protocol error.** Reserve stdout for MCP. Use Node directly or run npm
  with `--silent`. Keep diagnostics on stderr.
