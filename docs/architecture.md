# Architecture

How Tawny is put together: which processes run, how they talk, where the audio goes from the microphone to a summary, and where data is stored. Written from the code at the time of the 0.1.0 release; file paths point to the source of truth. The Vietnamese [desktop reference](desktop.md) has more detail on each part.

## Processes

```mermaid
flowchart LR
  subgraph Electron app
    R["Renderer<br/>index.html + src/<br/>(app://tawny)"]
    P["Preload<br/>electron/preload.ts<br/>window.tawny"]
    M["Main process<br/>electron/main.ts"]
    PU["Meeting popup<br/>popup.html + src/popup/"]
  end
  W["whisper-server<br/>(whisper.cpp)<br/>127.0.0.1:port/&lt;secret&gt;"]
  H["tawny-helper<br/>(Swift, macOS)"]
  D["sherpa-onnx diarization<br/>(one process per job)"]
  L["Ollama / LM Studio<br/>localhost"]
  C["Cloud providers<br/>OpenAI, Anthropic, Google"]

  R <-->|contextBridge| P
  P <-->|IPC tawny:*| M
  PU <-->|IPC tawny:popup-*| M
  R -->|HTTP: transcribe WAV| W
  M -->|spawn, restart, stop| W
  M -->|spawn: audio-tap, events, mic-users| H
  M -->|spawn per job| D
  M -->|net.fetch, localhost only| L
  M -->|net.fetch with stored key| C
```

| Process | Code | Role |
| --- | --- | --- |
| Renderer | `index.html`, `src/` (Vite + TypeScript, no framework; `idiomorph` morphs the DOM) | All screens and app state, recording (`MediaRecorder`, Web Audio), transcript assembly, summary prompts, storage. Loaded from the custom `app://tawny` scheme so its storage origin is stable across builds. |
| Preload | `electron/preload.ts` | Exposes a narrow `window.tawny` API through `contextBridge`. The renderer has no Node.js access. |
| Main | `electron/*.ts` | Window and menu, permissions, the custom protocol, whisper-server lifecycle, HTTP proxy to local AI servers, cloud provider calls, encrypted key storage, `tawny-helper` and diarisation child processes, menu bar tray, meeting popup, global shortcut, power events, launch guard. |
| Meeting popup | `popup.html`, `src/popup/`, `electron/meeting-popup.ts`, `electron/popup-preload.ts` | Small always-on-top panel that offers to record when a meeting starts while the main window is hidden. |
| whisper-server | built from whisper.cpp by `scripts/fetch-whisper.sh` or `npm run whisper:dev`; started by `electron/whisper.ts` | Speech to text on device (Metal GPU on macOS). |
| tawny-helper | `native/tawny-helper/*.swift`; built by `scripts/build-native.mjs` | macOS APIs Electron lacks: system audio capture (Core Audio tap, macOS 14.2+), Calendar events (EventKit), which apps are using the microphone (macOS 14+). |
| Local agents (#55) | user-installed CLIs (Claude Code, Codex CLI, Gemini CLI, Aider, custom commands); `electron/agents.ts`, `electron/agent-runner.ts`, `src/agents/` | Runs a coding agent on a meeting note in a working folder the user picked. The main process decides what runs: custom commands and the first-run warning go through native dialogs, the folder through the native folder picker. See `docs/desktop.md`. |
| Diarisation | `sherpa-onnx-offline-speaker-diarization` from the sherpa-onnx release; `electron/diarize.ts`, `electron/diarize-worker.ts` | Splits the "other side" channel into several speakers (pyannote segmentation 3.0 + 3D-Speaker CAM++ embeddings). |

## IPC

All channels are named `tawny:*`. The main process checks the sender of every message: app channels accept only frames loaded from `app://tawny`, popup channels only the popup's own `webContents`. Payloads are type-checked and length-limited.

| Area | Channels | Notes |
| --- | --- | --- |
| whisper | `tawny:whisper` (sync) | Returns the endpoint with its secret path and the log file path. |
| Local AI HTTP | `tawny:http`, `tawny:http-abort`, `tawny:http-body` | `net.fetch` from main, `localhost`/`127.0.0.1` only, no redirects; the body streams back in pieces. Avoids CORS setup in Ollama and LM Studio. |
| Cloud AI | `tawny:ai-connect`, `tawny:ai-chat`, `tawny:ai-chat-abort` | Main lists models and streams chat with the stored key; the renderer gets text, error kinds and a `••••1234` hint, never the key. |
| Keys | `tawny:secret` (sync: `available`, `has`, `set`, `delete`) | No operation returns a key. |
| Data | `tawny:flush-storage`, `tawny:wipe` | Flush localStorage to disk after a save; delete all app data. |
| Notes on disk (#160) | `tawny:notes-load` (sync), `tawny:notes-write`, `tawny:notes-write-sync`, `tawny:notes-import` (sync), `tawny:notes-premigrate-is`, `tawny:notes-drop-premigrate` | Read the note store at launch, write one batch of changed notes, move notes out of `tawny-v1` once. |
| Microphone | `tawny:ask-microphone` | macOS permission prompt. |
| System audio | `tawny:sysaudio-probe`, `-start`, `-stop` | PCM from `tawny-helper audio-tap` arrives over a `MessagePort` in ~100 ms chunks and is played into an `AudioWorkletNode`. |
| Calendar | `tawny:calendar` (`status`, `fetch`) | Runs `tawny-helper events`. |
| Meeting detection | `tawny:meeting-detect` | Runs `tawny-helper mic-users --watch`. |
| Diarisation | `tawny:diarize`, `tawny:diarize-abort` | Renderer sends a 16 kHz mono WAV of the system channel. |
| Menu bar, popup, shortcut, power | `tawny:rec-state`, `tawny:tray-action`, `tawny:popup-*`, `tawny:shortcut-get`, `-set`, `tawny:power`, `tawny:crash-notice` | Recording itself always stays in the main window's renderer; main only relays. |

## From microphone to summary

1. **Record** (`src/recording/`). The pre-recording check picks the microphone and the source. With *Microphone and system audio*, the renderer mixes the microphone and the helper's system audio into a two-channel recording (`capture.ts`, `sysaudio.ts`) and keeps a per-100 ms energy trace of each channel. Watchers stop the recording on long silence, after the calendar end time, at the maximum length, when the Mac sleeps, or when the meeting app releases the microphone (`src/detect/`).
2. **Transcribe** (`src/transcript/whisper.ts`). The audio is converted to 16 kHz WAV and posted to `whisper-server` (`no_context`, `suppress_nst`; the server runs with Silero VAD). Segments with high no-speech probability and low log-probability, and segments repeating the previous one, are dropped.
3. **Who spoke** (`src/transcript/channels.ts`). For two-channel recordings each segment goes to the channel with at least 1.5× the energy: microphone = the user, system = "Other side". Optional diarisation (`src/transcript/diarize.ts`) then splits the other side into "Other side 1, 2…".
   **Corrections** (`src/transcript/edit.ts`, #153). The user can edit a line's text, change one line's speaker (or the run of following lines by the same speaker), add a speaker (id `u-…`, never `spkN`) and find & replace with the same diacritic folding as search. Edits change the line array in place and set a 5th tuple element (1 = text, 2 = speaker); merging turns keeps it, diarisation skips lines with flag 2, and re-transcribing asks before discarding edited lines. Edits drop the summary's chunk cache and, after more than 2 edited lines, the Summary tab offers to summarise again. A replace-all of 2 or more matches offers to add the word to `recording.vocab`, which whisper gets as its `prompt`.
4. **Summarise** (`src/ai/`). `summary.ts` builds the prompt from notes and transcript, splitting long transcripts into chunks that are summarised and merged. `llm.ts` calls Ollama or an OpenAI-compatible local server through the main-process HTTP proxy, or a cloud provider through `tawny:ai-chat`. The JSON reply becomes the overview, key points, decisions, action items, open questions and a folder suggestion. Each run is kept as a version (`versions.ts`).

## Storage

| Data | Where | Code |
| --- | --- | --- |
| Notes, transcripts, summaries, tasks (desktop) | `<userData>/notes/`: `<id>.json` (note without transcript), `<id>.t.json` (transcript), `index.json` (order), `journal.json` (batch being applied). Each save sends only the notes that changed (#160) | `electron/notes-store.ts`, `src/data/notes-store.ts`, `src/data/save.ts` |
| Folders, templates, settings (and notes in the web build) | `localStorage` key `tawny-v1`, versioned schema with migrations. On desktop it holds `notesStore: 'files'` and no notes | `src/data/store.ts`, `src/data/migrate.ts` |
| Old `tawny-v1` with notes, kept until the next successful launch after moving notes to files | `localStorage` key `tawny-v1-premigrate` (when it fits) and `<userData>/notes-premigrate.json` | `src/data/store.ts`, `electron/notes-store.ts` |
| Unsaved typing (crash safety) | `localStorage` key `tawny-draft-v1` | `src/data/store.ts`, `src/data/save.ts` |
| Audio recordings | IndexedDB database `tawny-audio` | `src/data/audio-db.ts` |
| Encrypted API keys | `<userData>/secrets.json`, encrypted with Electron `safeStorage` (Keychain on macOS) | `electron/main.ts` |
| whisper port of the last run | `<userData>/whisper.json` | `electron/whisper-port.ts` |
| Logs | `<userData>/logs/whisper-server.log`, `diarize.log`, `agent.log` | `electron/whisper.ts`, `electron/diarize.ts`, `electron/agents.ts` |
| Local agents: custom commands, approved folders, first-run consent | `<userData>/agents.json` (0600, not in localStorage so backups never carry it) | `electron/agents.ts` |
| Snapshot of every `localStorage` key while Local Storage is rewritten after a delete (removed when the rewrite finishes; read back on the next launch if the app stopped half-way) | `<userData>/storage-rescue.json` (0600) | `electron/storage-compact.ts`, `src/data/compact.ts` |

`<userData>` is `~/Library/Application Support/Tawny/` on macOS (Electron names it after `productName` in `package.json`). The browser storage lives inside it, under the `app://tawny` origin for the packaged app and under the Vite address for `npm run electron:dev`, so the two do not share data. **Delete all data** in Settings asks main to clear storage, caches and logs (`electron/wipe.ts`). Deleting a note, clearing a transcript, replacing a recording, resetting the sample data or restoring a backup asks main to rewrite Local Storage (`clearStorageData`, then the renderer writes the remaining keys back), because `localStorage.setItem` leaves the old text in the LevelDB log until a compaction (`src/data/compact.ts`).

## Security boundaries

- **Renderer isolation:** sandboxed renderers with context isolation, no Node.js integration and web security on, a narrow preload API, sender checks on every IPC channel.
- **Keys:** sent from the renderer once when connecting, stored encrypted, used only in main; results and errors never echo the key or the raw provider reply.
- **Local servers:** the main-process HTTP proxy only reaches `localhost`/`127.0.0.1` and refuses redirects. whisper-server listens on `127.0.0.1` behind a random request path per launch, because whisper.cpp answers any origin and has a `/load` endpoint.
- **Packaged app hardening:** Electron fuses turn off `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` and `--inspect` and enforce a hash-checked `app.asar`; `electron/launch-guard.ts` drops development switches and `TAWNY_*` variables (`electron-builder.yml`, checked by `scripts/check-packaged-launch.mjs`).
- **Child processes:** the helper and diarisation run with fixed arguments chosen by main; the helper exits when main's stdin closes.
- **Cloud providers** are blocked while **Local only** is on (the default).

## Build and packaging

`npm run dist:mac` (see `package.json`) bundles whisper and its model (`scripts/whisper-bundle.mjs`), builds and signs `tawny-helper`, downloads and checks the diarisation models and sherpa-onnx by SHA-256 (`scripts/fetch-diarize.mjs`), builds the icons, the renderer and the main process, runs electron-builder (`electron-builder.yml`, ad-hoc signed, hardened runtime, not notarised), then checks the bundle and launches it once. Third-party components are listed in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

## Tests

- `tests/unit/` (Vitest, jsdom): data, AI, recording, scripts, main-process modules with fakes.
- `tests/e2e/` (Playwright): the web build against `vite preview`, parity screenshots against the prototype, an offline run, and Electron specs (`tests/e2e/electron/`) with a fake keychain, fake helper and fake whisper server.
