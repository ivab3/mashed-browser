# Stage 7.1–7.9 — local import, offline play, loading, compression, gamepads and browser compatibility

Folder and disc import landed on 2026-11-07. Offline delivery followed on 2026-11-28. M3 remains open.

## Player flow

1. Open the game from an HTTP(S) host. In production, no local extractor/server endpoints are required.
2. Click **Import game folder** and select an installed game directory containing `TOASTART` archives,
   or an extractor output directory containing expanded `TOASTART` resources. Alternatively choose
   **Import disc image** and select the matching `.cue` and `.bin` files together.
3. The Worker unpacks the admitted PIZ archives, validates resource contents with production readers,
   and writes the library into IndexedDB. The page shows progress and offers cancellation.
4. Successful import atomically activates the library and reloads the game. Choose a track and car
   from the existing visual catalog, then start a match.
5. On the next visit to the same origin and browser profile, the catalog and assets come from browser
   storage; no directory permission or file selection is needed.

After cancellation, navigation or tab closure, choose the folder or CUE/BIN pair again. Saved payloads are reused
by SHA-256; every selected payload is hashed and parsed again, so same-name changed resources are
not silently mistaken for completed work. The browser does not retain directory access: resumption
requires selecting the source again. The UI reports any unfinished import on startup.

## Implementation and boundaries

- `browser-import.ts` reads only bounded PIZ tables, holds payloads as Blob slices, normalizes paths,
  rejects traversal/case collisions/duplicate installations, and builds the admitted catalog.
- An installed/extracted folder may contain other resources; only the four admitted tracks, 15
  vehicles / 90 intact paints, shared pickup/AI/LED metadata, preview TXD and permanent sound bank
  enter this library. EXEs, unrelated documents, other tracks and movies are ignored.
- Selecting the complete extractor output prefers source archives over their expanded duplicates.
- Course identity and required world/collision/AI/texture/lap files are checked before saving.
  Nonstandard Arctic filenames come from COURSE.LUA. Partial model/texture pairs are rejected.
- The dedicated module Worker uses existing asset/Lua readers; Lua is parsed as data, never executed.
- `mashed-local-content` IndexedDB v1 stores SHA-256-addressed payloads and separate active/pending
  manifests. Every completed payload and its pending checkpoint share one transaction. Activation
  and clearing the pending marker share one transaction. An error, cancellation or quota failure
  leaves the previous active library intact.
- Web Locks serialize imports across tabs. Unreferenced payloads are reclaimed at the beginning of
  the next import while preserving the active library and resumable payloads. During replacement,
  storage may need room for both the old library and changed payloads.
- Runtime reads individual cached files on demand, using the existing loading Worker and track/car
  catalog. Original bytes are not embedded in the production bundle or uploaded anywhere.
- Development retains `/__mashed` catalog fallback when there is no saved library; production never
  requests it. Settings and championship localStorage records remain independent of content storage.
- Browser eviction/private-mode restrictions may require reimport. Missing saved payloads produce
  an explicit repair message. Changing host, port or browser profile creates a separate library.

## Verification

```bash
pnpm test
pnpm typecheck
pnpm build
pnpm import:validate
pnpm import:validate game-data/expanded/piz
```

The 7.1 suite passed **225 tests**; all workspace typechecks and both production builds passed.
Existing large-chunk warnings remain. New source-free tests cover PIZ bounds/path/collision failures,
archive-versus-expanded selection, incomplete catalog rejection, persistent restore, interrupted
pending state, orphan cleanup and missing-cache repair.

`import:validate` uses the same browser-compatible extraction and validation code with the user's
local data. The installed-directory corpus produced **280 files / 45,356,943 bytes**, four tracks,
15 vehicles and 90 paints, with every imported file passing the production readers. Expanded-only
input also passed: 279 files / 43,027,711 bytes (the separate permanent audio bank is absent).

For reproducible browser Worker acceptance, run `pnpm web` and open
`/test/import-browser.html`. This development-only fixture page reads ignored local archives and
passes File objects into the same production import client. It is not included in the build.

Observed browser acceptance:

- On a fresh production origin, **Import game folder** opened the directory chooser. Selecting
  `game-data/files` ran the production Worker and automatically reloaded the game. Reopening that
  same origin later restored four tracks / 15 cars / 43.3 MiB. This confirms the real folder-input
  path independently of the fixture driver. The immediate automation snapshot after selection was
  stale; checking the completed reload resolved the initial apparent chooser failure.

- Cancellation after five saved payloads left `active: null`, `pending: 5/280`.
- Resume activated all 280 payloads and removed the pending marker.
- Invalid PIZ input was rejected without altering the active 280-file library.
- Reload during a replacement import preserved the active library and a partial pending journal;
  resume completed successfully.
- The dev server was stopped and replaced by a plain static server serving only `apps/web/dist`
  on the same origin. Production restored four tracks / 15 cars / 43.3 MiB from IndexedDB.
- Warzone (136 checkpoints) and Wildfire loaded from browser storage; the Hard CPU completed a full
  physical lap in 55.32 seconds, pause/resume worked, and the console contained no warnings/errors. Server
  requests during this check were only for the application shell/JS/CSS/Worker files, not game data.

Verification limits: browser acceptance above used the in-app Chromium browser. Standalone Chrome
on this machine failed WebGL initialization before the importer ran. Firefox/Safari,
storage-pressure failure and full cross-browser acceptance remain Beta work. Directory selection
uses the standard `webkitdirectory` input.

## Slice 7.2 — browser CUE/BIN import

Implemented and verified on 2026-11-07. Supported input is the reference Fully Loaded Europe
single-track MODE1/2352 image with InstallShield v6 DATA1.HDR / DATA*.CAB. The browser uses no CLI,
external process, or remote extraction service. It reads slices of the user-selected BIN in the
import Worker and expands only admitted archive payloads.

- `disc-reader.ts`: strict CUE pairing, nonzero INDEX 01, validated raw sectors, bounded ISO directory
  traversal, duplicate/cycle/depth checks, both-endian extent validation and bounded random access.
- `installshield.ts`: bounded v6 descriptor/string tables, cabinet identity/index/range checks,
  raw-DEFLATE blocks with output limits, exact expanded size and original per-file MD5 verification.
  `@noble/hashes` provides MD5 for format integrity; SHA-256 remains the library storage identity.
- `disc-import.ts`: maps numbered CAB volumes within the ISO, admits only known PIZ/permanent RWS
  paths, rejects duplicate resources, and reports extraction progress. It never fetches installer
  URLs or runs code from the image. Reader metadata is capped; selected expanded archives are capped
  at 256 MiB in total, 64 MiB per archive, and DEFLATE output at 64 KiB per block.
- `import-client.ts` and the existing Worker share both source modes with the same validation,
  cancellation, atomic publication and cached-resource loading contract.

Disc extraction does not checkpoint raw CAB blocks. After cancellation/tab closure, reselect the
CUE/BIN pair: the disc metadata and selected archives are reread/decompressed, then already saved
resource blobs are reused after content verification. A cancellation during extraction has no new
resource checkpoint yet and leaves the previous active/pending library unchanged.

Unsupported inputs fail explicitly: multiple tracks/BINs, MODE2/audio images, path-based CUE file
references, ISO multi-extent/interleaved files, other InstallShield versions, and selected split,
linked or obfuscated CAB payloads. Generic ISO/ZIP import and all releases of Mashed are not claimed.
Raw-DEFLATE DecompressionStream support is required; unsupported browsers receive a folder-import
fallback message. Firefox/Safari acceptance remains open.

The reference image has a mastering inconsistency: its final manual PDF extends beyond the PVD's
stated volume length while staying within the actual MODE1 track. File extents are therefore bounded
by the physical track; directory metadata remains bounded by the declared volume. The manual is not
selected or read. A synthetic regression covers this behavior without relaxing physical bounds.

### 7.2 verification

```bash
pnpm test
pnpm typecheck
pnpm build
pnpm disc:validate "/path/to/Mashed - Fully Loaded (Europe) (En,Fr,De,Es,It).cue"
```

The full suite passed **237 tests**, including 12 new source-free cases for CUE/sector/ISO/CAB parsing,
unsafe paths, malformed bounds, checksums, output budgets, cancellation, missing volumes and a
complete synthetic CUE → BIN → ISO → CAB chain. All typechecks and both builds passed; only the
existing large-chunk build warnings remain.

The local disc gate used the browser extraction code and compared every extracted archive with
`game-data/files` from the accepted CLI extraction, using SHA-256. All **24 PIZ/RWS archives matched**.
It read **31,429,776 raw BIN bytes** and produced the same **280 resources / 45,356,943 bytes**, four
tracks, 15 vehicles and 90 paints. Every resource then passed the production readers.

Production browser acceptance used a fresh origin served by a plain static HTTP server:

- Selected the actual CUE and BIN via **Import disc image**, completed import and automatic reload.
- Restored the 43.3 MiB library after a separate reload without file reattachment.
- Selected only CUE: actionable missing-pair error; the saved library remained available.
- Loaded Warzone and Wildfire entirely from IndexedDB; the Hard CPU finished all 136 checkpoints
  in 55.32 seconds through normal race rules.
- No console errors or warnings; no requests for original assets to the static server.

The automation's file-transfer duration is not an import benchmark: passing the large BIN through
the browser-control bridge is separate from the application's bounded reads and extraction.

Format references: [unshield file reader](https://github.com/twogood/unshield/blob/main/lib/file.c),
[header layout](https://github.com/twogood/unshield/blob/main/lib/cabfile.h), and
[DecompressionStream](https://developer.mozilla.org/en-US/docs/Web/API/DecompressionStream/DecompressionStream).
The unshield MIT attribution and noble-hashes license accompany the public build in `licenses/`.

## Slice 7.3 — offline launch and PWA

Open the production build over HTTPS or localhost. Once **Ready to play offline.** appears, close
the browser, disconnect, and open the same URL in the same profile. The browser's install command
can also add a standalone launcher. An existing 7.1 or 7.2 library qualifies on its first visit
to the updated build.

The production build generates a versioned service worker from the final HTML, CSS, JavaScript
(including both Workers and the lazy Rapier runtime), install manifest and icons. Installation
verifies the SHA-256 digest of every file and commits the cache in one batch. An update waits
for tabs using the old build to close before activation and cleanup. Game resources continue to
load from IndexedDB. The development server uses live Vite modules.

### 7.3 verification

- Chrome on macOS, clean profile, production build mounted under `/play/` on a static server.
  A 503 for one required icon prevented offline readiness. Restoring the file and reloading
  completed installation. Chrome reported zero manifest installability errors.
- Importing the reference CUE/BIN through the production file input restored four tracks
  and 15 vehicles after the automatic reload. The shell cache contained nine application files.
- The static server was stopped and Chrome was closed. A new Chrome process using the same
  profile opened `/play/index.html?offlineQA=1` with the network offline and HTTP cache disabled.
  Warzone and Wildfire loaded from browser storage. Starting the race with a mouse click
  let the Hard CPU pass checkpoint 1 of 136 at 21 km/h. No JavaScript exceptions were observed.
- All 237 workspace tests, typechecks and both production builds passed. The browser check used
  headless Chrome with software WebGL. OS launcher installation and Firefox/Safari remain untested.

## Slice 7.4 — on-demand tracks and audio

Opening the catalog reads its shared preview dictionary. Choosing a track reads `COURSE.LUA`
first, then the world, textures, models, explosive-object placements and gameplay files used by
that course. Selecting the active track again reuses it. Switching tracks releases the previous
track's parsed resources and keeps the garage models and textures. Changes of vehicle paint
no longer rebuild the track geometry or collision.

The first race with audible volume reads the optional `PERMDICT.RWS` through the loading Worker.
Starting muted defers that read until sound is enabled. Tracks and subsequent races share one
successful bank load per page session. Web Audio allocates buffers as individual samples are
used and reuses them on resume. A missing or unreadable bank allows play with synthesized audio.
After a read error the next audible start or unmute retries. These changes work with the v1
catalog already in IndexedDB. Import still validates the full library before activation.

### 7.4 verification

On macOS, headless Chrome imported the reference CUE/BIN into a clean profile. A second Chrome
process opened the production build offline with the static server stopped. Instrumenting IndexedDB
blob reads showed one preview dictionary read at startup. The following counts include the course
descriptor and shared gameplay files.

| Selected track | Files listed in v1 catalog | Blobs read on selection | Checkpoints |
| --- | ---: | ---: | ---: |
| City | 41 | 20 | 117 |
| Neustein | 36 | 21 | 72 |
| Arctic | 33 | 19 | 94 |
| Warzone | 68 | 45 | 136 |

Choosing Warzone again added zero reads. Choosing Wildfire added two for the selected paint and
texture dictionary. The Hard CPU passed a Warzone checkpoint with sound muted and the bank unread.
An injected missing bank at unmute kept the race running with synthesized sounds. Restoring the
blob and toggling sound on loaded original samples. A subsequent City race reused the bank.
After a page reload, the first audible race read the bank exactly once. A missing lap file on a
track switch cleared the failed selection. Restoring the file allowed City to load and race again.

All 239 workspace tests, typechecks and both production builds passed. The browser check used
software WebGL and observed Web Audio buffer creation. Listening quality, Firefox/Safari and
hardware frame-time measurements remain unverified.

## Slice 7.5 — optional KTX2/Basis and Opus

With a saved library, open **Local game content → Texture and sound compression** and check
**Use KTX2 and Opus**. This opt-in preference persists locally. It applies to the next load.
Reload to replace already loaded resources. The catalog preview and development folder fallback
keep using the original readers.

- The loading Worker converts selected track and car textures to sRGB KTX2 with Basis UASTC
  and Zstandard. It flips the base image before encoding, regenerates mip chains when required
  and keeps the original alpha classification, filtering and addressing. It transcodes to BC7,
  ASTC 4×4 or ETC2 RGBA according to WebGL capabilities. The renderer uploads compressed blocks
  directly. When unsupported, the existing RGBA path remains available.
- The first audible race load converts the permanent sound bank into independent mono Opus
  streams at 48 kHz and 64 kb/s with 20 ms packets. The Worker compensates encoder delay and
  restores each original PCM sample rate and frame count. Decoded PCM still crosses the Worker
  boundary and Web Audio still creates buffers on demand. Starting muted defers the bank.
- IndexedDB v1 stores disposable copies under a separate key prefix with a codec version and
  source SHA-256. A checksum covers metadata and payloads. An invalid copy is rebuilt from the
  original. A failed write allows in-memory use. A failed codec load falls back to the original
  parser. **Clear compressed copies** and the next import prune derived entries. Neither action
  needs a schema migration. Compression adds storage while preserving the original library.
- Codecs ship with the offline build, including about 3.8 MB of extra uncompressed application
  files. See `licenses/basis.txt` and `licenses/opus.txt` in the build. The loading Worker
  terminates after ten seconds idle following codec use to release its WASM heaps.

### 7.5 verification

Run `pnpm import:validate --compression` against the local reference extraction. This validates
all 280 admitted files and performs in-memory codec round trips for 19 dictionaries and one bank.
All 293 textures transcoded to all three targets. All 45 sounds retained names, rates and lengths.

| Resource | Decoded bytes | Compressed cache payload bytes | Bytes returned by Worker |
| --- | ---: | ---: | ---: |
| City | 2,831,704 | 653,326 | 710,368 |
| Neustein | 3,040,808 | 659,890 | 761,600 |
| Arctic | 4,307,636 | 935,097 | 1,077,552 |
| Warzone | 3,828,364 | 865,847 | 958,608 |
| Wildfire | 1,497,768 | 194,456 | 374,496 |
| All four tracks and 15 cars combined | 36,671,624 | 6,123,900 | 9,175,040 |
| PERMDICT.RWS | 2,320,192 | 434,011 | 2,320,192 |

Counts exclude IndexedDB overhead and dictionary metadata. The combined row measures the whole
catalog across separate loads. It does not estimate peak memory during a race.

Headless Chrome on macOS with software WebGL imported the reference CUE/BIN and loaded all four
tracks, Wildfire and the sound bank. Compressed WebGL uploads and Web Audio buffer creation were
observed. A second browser process with the server stopped reused all six copies. In one run,
Warzone preparation took 1,316 ms on first use and 31 ms from cache with Basis already initialized.
The offline race started muted. Unmuting after idle Worker termination restored the cached bank.
Clearing the cache left 279 distinct source blobs. Removing the cached Basis WASM in the isolated
offline profile forced City back to RGBA and restored all 117 checkpoints.

All 243 tests, typechecks and both builds passed with Node 20.20.1. The libopus-wasm package
declares Node 22 or newer for Node use. Codec tests cover a non-square mip chain, Y orientation,
Opus timing, corrupted cache data and simulated quota failure. Hardware performance, listening
quality, actual ASTC/ETC2 hardware uploads and Firefox/Safari remain unverified.

## Slice 7.6 — gamepad profiles and reconnect

Open **Settings → Gamepad bindings** in the menu or results. Press a button to expose a device
to the browser. Choose P1–P4, select an action, then press a button or move a centered axis.
Each direction is independent. A control held before capture must return to rest first.
Choosing an occupied control swaps the actions. Escape, closing the panel, changing player,
disconnecting or starting a match cancels capture. **Reset P1 bindings** resets just that
profile. The main **Reset** restores all four alongside the keyboard and general settings.

- The local storage key `mashed-browser:gamepads:v1` contains version 1 and four player profiles.
  Each stores eight unique controls with zero-based indices 0–99, such as `B7`, `A0-` and `A0+`.
  Invalid records restore defaults. Failed writes leave the active bindings usable in memory.
  Device names and assignments last only for this page session.
- The default layout uses left stick X, RT/LT for drive, A/B for brakes and X/Y for item/recovery.
  Analog buttons retain travel. Axis directions use the existing deadzone. The runtime samples
  one browser snapshot per animation frame and shares it across physics steps. Keyboard input
  remains available to P1/P2 if the Gamepad API is unavailable.
- The runtime preserves exact device index and ID matches before checking for a moved ID.
  A human player's disconnect pauses the match. Reconnect or select another controller under
  **Device**, then resume manually. Held item and recovery controls need a fresh press.
  The menu can reuse disconnected slots for additional devices. During a match, selecting
  another player's device swaps owners without moving their saved bindings.
- If identical controllers reconnect together at different indices, the browser ID cannot
  distinguish them. Verify assignments under **Device** and swap manually if necessary.
  Raw axes that rest at an extreme instead of the center have no separate calibration.

### 7.6 verification

All 256 tests, workspace typechecks and both builds passed with Node 24.23.0. Input and storage
tests cover analog values, independent bindings, held controls, malformed records, blocked
storage, sparse device arrays and reconnects. A production Chrome run on macOS used synthetic
Gamepad API snapshots and the built-in simulation. It checked profile restoration after reload,
axis swaps, disabled editing during play, movement with the new accelerator, human disconnect
pause, CPU disconnect, manual replacement, changed browser indices and keyboard driving with
the API blocked. In a four-player run all four slots received devices after the API returned.
Two controllers reported the same ID. Swapping them kept the remapped reverse axis on P4.
Disconnecting P4 paused the game. P4 reconnected at a new index and P3 retained its device.
This check used software WebGL and did not measure hardware latency.

## Slice 7.7 — browser compatibility

### Reproduce the checks

From the repository root, install the pinned browsers once and build and test the web app.

```bash
pnpm exec playwright install chromium firefox webkit
pnpm smoke:browser
```

The default run uses the built-in simulation and a synthetic incomplete disc selection. Each
engine checks the import error, persistence of mute settings, a four-player simulation, keyboard
acceleration, pause, resume, results and return to menu. A second test injects Gamepad API
snapshots, remaps acceleration to B4, reloads the profile, drives, disconnects, reconnects at a
different index and verifies that the user must resume manually. Since slice 7.9, each engine
also checks that a suspended audio device cannot block a race.

Set either variable or both to include local files. The disc directory must contain exactly
one CUE and one BIN. Append `--project firefox` to select a single browser.

```bash
MASHED_FOLDER=game-data/files MASHED_DISC="/path/to/disc-directory" pnpm smoke:browser
```

Each test starts with fresh browser storage. The server binds to loopback on a random port,
serves only the production build under `/play/`, rejects unexpected output paths and disables
HTTP caching. Offline tests shut the server down before navigating to a new URL in the same
scope. Local imports use the production file chooser and Worker. After automatic reload a bad
replacement must leave the saved library usable. The offline checks load City, Neustein, Arctic
and Warzone, verify checkpoint counts, choose Wildfire and require the Hard CPU to pass a
checkpoint before pause and resume. The disc run also enables compression.

The manual **Beta browser matrix** workflow runs the nine source-free checks on each of Ubuntu,
Windows and macOS. It does not upload test artifacts. Keep local traces, screenshots and game
files out of CI. The development server still offers the local catalog. Vite preview no longer
mounts the development file routes.

### Storage fix and recovery

Safari 18.2 returned a PIZ header in place of the preview TXD after a successful folder import.
Playwright WebKit rejected both imports while writing Blob data to IndexedDB. The Worker now
writes the validated ArrayBuffer for each resource. This keeps only the bytes of that resource
and avoids persisting a file-backed slice. The v1 reader still accepts existing Blob records.
Reimporting compares the cached size and SHA-256 with the selected resource before reuse.
Damaged or unreadable entries are replaced during normal checkpointing. No database reset or
save migration is required.

### Verification on macOS 15.2 arm64

All 12 Playwright checks passed with both local sources enabled. The 257 workspace tests
and typechecks passed on Node 20.20.1 and 24.23.0. Both production builds passed on Node 24
with the existing large-chunk warnings. See slice 7.9 for hosted results.

| Browser | Folder | CUE/BIN | Offline race | Disc compression |
| --- | --- | --- | --- | --- |
| Playwright Chromium 153 | Passed | Passed | Checkpoint | KTX2 BC7 and Opus |
| Playwright Firefox 155 | Passed | Passed | Checkpoint | Original textures and Opus |
| Playwright WebKit 26.6 | Passed | Passed | Checkpoint | KTX2 BC7 and Opus |
| Safari 18.2 | Passed after reimport | Untested | Full lap | Untested |

Safari was checked separately through the native UI. Reimport of the same folder repaired
previews in the affected library. With Vite preview stopped, a new navigation restored four
tracks and 15 vehicles. Warzone loaded 45 files from storage. Wildfire with the Hard CPU
finished 136/136 checkpoints in 55.32 seconds with pause and resume. Audio was muted.
Firefox reported GPU compression unavailable and completed the race start via the original
texture path.

## Slice 7.8 — hardware performance

Run from the repository root with Google Chrome installed, a foreground display at 60 Hz
or above and hardware acceleration enabled. The default source is `game-data/files`.
For a different folder or a single course, use the second example.

```bash
pnpm perf:browser
MASHED_FOLDER="/path/to/game" pnpm perf:browser --grep Warzone
```

Each test starts in a fresh Chrome context, imports the folder through the production UI,
stops the HTTP server and opens the cached app with `?betaPerformance=1`. The test checks the
WebGL renderer string and rejects known software backends. It selects four Hard CPU drivers
with Wildfire, Bahnstormer, Shuriken and Venom. Graphics stay at Quality with a 1920×1080
drawing buffer, audio enabled and optional compression off. Keep the window in front throughout
the test. Losing focus pauses the game and interrupts the sample.

After the countdown the test warms up for one second, then records six seconds of racing.
The QA mode supplements the real combat snapshot with render-only rockets and emits particle
bursts every half second. The extra load exercises the M1 soak budgets without adding damage,
collision queries or AI targets. At least 90% of measured frames must simultaneously show
12 or more projectiles, 8 bursts and 128 particles. This allows for gaps as bursts expire.

The report counts every fixed step separately, including AI, rules, collisions and vehicle
simulation. Render CPU time includes preparing the scene and submitting WebGL work. GPU
completion time is outside this timer. Frame intervals come directly from animation
timestamps, including stalls. The check requires all four vehicles and at least 1080p
throughout, average FPS ≥59, p95 frame interval ≤20 ms, p95 step ≤4 ms and p95 render CPU
≤8 ms. The simulation must advance at 60 Hz with no dropped time. Resource Timing must stay
empty after warmup. Each test writes a local `performance.json` under `test-results/performance/`.
The hardware check is separate from the source-free CI matrix.

### Verification on Apple M1

Two consecutive four-course runs passed on macOS 15.2 arm64, Chrome 159.0.8154.113 and
ANGLE Metal on the 7-core Apple M1 GPU. The final run below also checked that the renderer
submitted triangles and P1 passed a checkpoint. Each course averaged about 60 FPS with zero
dropped simulation time and zero resource entries.

| Course | Full load / frames | Frame p95 (ms) | Step p95 (ms) | Render CPU p95 (ms) | Peak draws |
| --- | ---: | ---: | ---: | ---: | ---: |
| City | 340 / 361 | 17.0 | 1.4 | 2.5 | 402 |
| Neustein | 344 / 361 | 17.0 | 1.7 | 1.9 | 169 |
| Arctic | 343 / 361 | 17.0 | 1.5 | 1.9 | 136 |
| Warzone | 340 / 361 | 16.8 | 1.8 | 1.8 | 218 |

An earlier standalone Warzone sample averaged 59.33 FPS with one 82.3 ms interval.
Three immediate reruns peaked at 17.8 ms. The cause of the outlier remains unknown.
These short samples cover the opening of each race on one machine. Longer sessions,
other GPUs and other browser engines still need hardware measurements.

All 260 workspace tests and typechecks passed on Node 20.20.1 and 24.23.0. Both production
builds passed on Node 24. The 12 Chromium, Firefox and WebKit checks passed with local
folder and disc imports enabled.

## Slice 7.9 — audio startup and platform checks

### Race startup

The [first hosted run](https://github.com/ivab3/mashed-browser/actions/runs/52382599351)
exposed several platform differences. Both Firefox tests on Ubuntu stayed in `loading` after Start.
On Windows, WebKit raised a missing `AudioContext` error on resume and Firefox could not
create a WebGL context at boot.

The regression test supplies an audio context whose first `resume()` never settles.
It reproduced the loading timeout before the fix. Starting or resuming at zero volume now
skips the audio device. When sound is enabled the game requests playback during the user
gesture and handles rejection in the loading details. Only bank preparation can hold up
the countdown. The test also checks that a muted resume makes no extra request and that
unmuting retries playback without interrupting the race if the device rejects it.

For Windows GitHub Actions only, the temporary Playwright Firefox profile sets
[`webgl.force-enabled`](https://bugzilla.mozilla.org/show_bug.cgi?id=1970486) to allow
software rendering on the hosted runner. Local browser profiles are unchanged. The tests
still require WebGL rendering and vehicle motion.

On the hosted Mac, Firefox reached Results but the 60-second scenario limit expired
while clicking **Back to menu**. The gamepad scenario took 56 seconds. The hosted macOS
Firefox project now allows 120 seconds per scenario. The action and assertion limits
remain 15 seconds each.

### Native Safari 18.2 on macOS 15.2 arm64

Two fresh loopback origins started at **No library yet**. On each, selecting the matching
Europe CUE and BIN together in Safari saved 4 tracks and 15 vehicles (43.3 MB). After
**Ready to play offline**, the preview server was stopped and the tab closed. Opening
`/index.html?offline=1` in a new tab restored the catalog without another file selection.

The first run used the baseline build with sound enabled. Warzone and Wildfire saved KTX2
BC7 textures and the shared bank saved a 424 KiB Opus copy. With a pause and resume,
Hard CPU finished 136/136 checkpoints in 55.32 seconds.

On the updated build, selecting only the CUE after import produced the missing-pair
diagnostic and left the library usable. The mute setting survived offline navigation.
The same course and vehicle started muted and resumed muted. Turning sound on at checkpoint
6 triggered Opus preparation. Safari showed playback while the car continued driving.
The second run also finished 136/136 in 55.32 seconds.

### Automated verification

All 260 workspace tests and typechecks passed on Node 20.20.1 and 24.23.0. Both production
builds passed on Node 24. On the local Mac, all 15 Playwright tests passed with both sources
enabled in Chromium 153, Firefox 155 and WebKit 26.6. Firefox used original textures and
Opus. Chromium and WebKit used BC7 and Opus.

The [first rerun](https://github.com/ivab3/mashed-browser/actions/runs/52383796436)
passed all nine tests on each of Windows, Ubuntu and macOS. The longest macOS Firefox
scenario took 58.8 seconds with the original 60-second timeout. After the timeout change,
the [follow-up matrix](https://github.com/ivab3/mashed-browser/actions/runs/52385080254)
passed on Windows and Ubuntu. GitHub cancelled all three macOS attempts before assigning
an ARM64 runner. All nine tests passed locally on macOS with Node 22.23.1 and the CI configuration
in 23.8 seconds.

## Next slices

- Test physical controllers on multiple models. The automated tests use synthetic controllers.
  Record the OS, browser, controller models and USB or Bluetooth connection. Assign P1 and P2,
  remap acceleration, reload and drive both cars. Disconnect P1 during the race, verify the
  pause, reconnect and check that P2 keeps its device. Resume manually and verify both cars
  again. Repeat with a replacement controller and with two units reporting the same ID.
- Verify local folder and disc imports on Windows and Linux with user-owned files. Hosted
  jobs use only the built-in simulation and synthetic input.

Platform references: [directory inputs](https://developer.mozilla.org/en-US/docs/Web/API/HTMLInputElement/webkitdirectory)
and [IndexedDB transactions](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB).
