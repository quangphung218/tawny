# Architecture

This page explains how Tawny is built, for developers who change the code. It shows which processes run and how they talk. It follows the audio from the microphone to a summary, and shows where data is stored. The page describes the code at the 0.1.0 release. File paths point to the source of truth. The Vietnamese [desktop reference](desktop.md) has more detail on each part.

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
| Floating window | `popup.html`, `src/popup/`, `electron/meeting-popup.ts`, `electron/popup-preload.ts` | Small always-on-top panel. It offers to record when a meeting starts, shows the live transcript while another app is in front, then shows the result. |
| whisper-server | built from whisper.cpp by `scripts/fetch-whisper.sh` or `npm run whisper:dev`; started by `electron/whisper.ts` | Speech to text on device (Metal GPU on macOS). If the selected model is slower than the speech, `electron/whisper-live.ts` starts a second one with a small model for the live transcript (#330). |
| llama-server | built from llama.cpp by `scripts/fetch-llama.sh`; started by `electron/translate.ts` | Translates speech during a recording and the transcript of a note after the meeting (#287). It runs only while one of these two jobs needs it. |
| tawny-helper | `native/tawny-helper/*.swift`; built by `scripts/build-native.mjs` | macOS APIs Electron lacks: system audio capture (Core Audio tap, macOS 14.2+), Calendar events and Reminders (EventKit), which apps are using the microphone (macOS 14+), streaming decode of imported audio and video (AVFoundation), text recognition in screenshots (Vision). |
| CLI as the summary model (#213) | Claude Code or Codex CLI signed in on the computer; `electron/cli-llm.ts`, IPC `tawny:cli-llm` in `electron/agents.ts`, `src/ai/cli.ts` | Runs `claude -p` or `codex exec` for summaries and Q&A with no tools (`CLAUDE_ARGS`, `CODEX_ARGS`), in an empty temporary folder that is deleted after each run. The prompt goes in through stdin only. Reuses the detection and `startAgent` of #55. |
| Local agents (#55) | user-installed CLIs (Claude Code, Codex CLI, Gemini CLI, Aider, custom commands); `electron/agents.ts`, `electron/agent-runner.ts`, `src/agents/` | Runs a coding agent on a meeting note in a working folder the user picked. The main process decides what runs: custom commands and the first-run warning go through native dialogs, the folder through the native folder picker. See `docs/desktop.md`. |
| Diarisation | `sherpa-onnx-offline-speaker-diarization` from the sherpa-onnx release; `electron/diarize.ts`, `electron/diarize-worker.ts` | Splits the "other side" channel into several speakers (pyannote segmentation 3.0 + 3D-Speaker CAM++ embeddings). |
| Voice recognition (#154), off by default | `voice-embed` (`native/voice-embed`, built with the C API of the same sherpa-onnx release); `electron/voices.ts`, `electron/voice-store.ts`, `electron/voice-embed.ts` | Suggests the names of people the user named in earlier meetings. See `docs/desktop.md`. |

## IPC

All channels are named `tawny:*`. The main process checks the sender of every message: app channels accept only frames loaded from `app://tawny`, popup channels only the popup's own `webContents`. Payloads are type-checked and length-limited.

| Area | Channels | Notes |
| --- | --- | --- |
| whisper | `tawny:whisper` (sync) | Returns the endpoint with its secret path and the log file path. |
| whisper | `tawny:whisper-live` (invoke) | Starts the second whisper-server with the small downloaded model and returns its endpoint. Returns an empty string if there is no such model. |
| translate | `tawny:translate-start`, `tawny:translate-line` (invoke), `tawny:translate-abort`, `tawny:translate-stop` (send) | Starts and stops llama-server, translates one sentence, cancels one sentence. The start and stop calls name the job: `live` or `note`. `translate-line` returns an empty string for an answer that is not usable, and `null` when there is no answer. |
| Local AI HTTP | `tawny:http`, `tawny:http-abort`, `tawny:http-body` | `net.fetch` from main, `localhost`/`127.0.0.1` only, no redirects; the body streams back in pieces. Avoids CORS setup in Ollama and LM Studio. |
| Cloud AI | `tawny:ai-connect`, `tawny:ai-chat`, `tawny:ai-chat-abort` | Main lists models and streams chat with the stored key; the renderer gets text, error kinds and a `••••1234` hint, never the key. |
| Keys | `tawny:secret` (sync: `available`, `has`, `set`, `delete`) | No operation returns a key. |
| Slack and Notion (#155) | `tawny:send`, `tawny:send-link`, `tawny:send-linked` | Main holds the webhooks and the token and makes all requests (`electron/send.ts`). Main waits until the Notion page link is on disk before it sends the next batch. |
| Data | `tawny:flush-storage`, `tawny:wipe` | Flush localStorage to disk after a save; delete all app data. |
| Share as PDF (#158) | `tawny:share-pdf` | The renderer sends one self-contained HTML page (`src/export/share-page.ts`). The minutes part of the page is in `src/export/minutes-page.ts`, and its fonts are in the page as data. Main prints the page with `printToPDF` in a hidden sandboxed window (`electron/share-pdf.ts`). The page footer comes from the `<title>` and `<meta name="footer">` of the page (`electron/share-pdf-footer.ts`). Print window: JavaScript off, in-memory session, all network requests cancelled, window destroyed on success and on error. |
| Notes on disk (#160) | `tawny:notes-load` (sync), `tawny:notes-write`, `tawny:notes-write-sync`, `tawny:notes-import` (sync), `tawny:notes-premigrate-is`, `tawny:notes-drop-premigrate` | Read the note store at launch (each transcript arrives as the raw JSON text of its file, and the renderer parses it once, #290), write one batch of changed notes, move notes out of `tawny-v1` once. |
| Full disk (#405) | `tawny:disk-free`, `tawny:unsaved`, `tawny:download-failed` | Main reads the free space and reports a failed download. The renderer tells main when notes or audio are not on the disk, or when it saves a recording that just stopped. Main then asks before it quits, and does not restart for an update (`electron/disk.ts`). |
| Microphone | `tawny:ask-microphone` | macOS permission prompt. |
| System audio | `tawny:sysaudio-probe`, `-start`, `-stop`, `tawny:open-sysaudio-settings` | PCM from `tawny-helper audio-tap` goes to a utility process (`electron/pcm-relay.ts`). That process sends ~100 ms chunks over a `MessagePort` directly to the `AudioWorklet`. The main process and the page do not touch the PCM. |
| Calendar | `tawny:calendar` (`status`, `fetch`) | Runs `tawny-helper events`. |
| Reminders (#156) | `tawny:reminders` (`status`, `ask`, `read`, `apply`) | Runs `tawny-helper reminders`, one call at a time. Main accepts only keys that Tawny generates, never an Apple reminder id. |
| Meeting detection | `tawny:meeting-detect` | Runs `tawny-helper mic-users --watch`. |
| Import decode (#224) | `tawny:decode-available` (sync), `tawny:decode-begin`, `-write`, `-run`, `-read`, `-end`, `tawny:decode-progress` | The renderer copies the imported file to `userData/tmp` in 8 MB pieces. `tawny-helper decode` (AVFoundation) writes a 16 kHz mono WAV to disk. The renderer reads 30-second chunks back. No process holds the whole decoded file. Main deletes the temp files on end, reload, crash and quit. |
| Screenshot text (#265) | `tawny:ocr` | The renderer sends one image. Main sends it to the stdin of `tawny-helper ocr --serve`, one image at a time, with no temp file. One helper process reads all images and stops after 30 seconds with no image (#292). If the helper has no `--serve` mode, main starts one `tawny-helper ocr` process for each image. The text is stored in `note.shots[].text`. `src/ai/screen-text.ts` puts it in the prompt as a marked data block. |
| Slide capture (#266) | `tawny:capture-arm`, `tawny:capture-visible` | `arm` reserves the next video-only `getDisplayMedia` request for one window; main returns that window or nothing, never a screen. `visible` tells a minimized window from a static slide. `src/media/slide-watch.ts` compares frames in the renderer. |
| Diarisation | `tawny:diarize`, `tawny:diarize-abort` | Renderer sends a 16 kHz mono WAV of the system channel. |
| Voice recognition (#154) | `tawny:voices` (`state`, `enable`, `remove`, `clear`, `bind`, `set`, `listen`) | The renderer sends and receives names only. Voice embeddings never leave main. |
| Menu bar, popup, shortcut, power | `tawny:rec-state`, `tawny:tray-action`, `tawny:popup-*`, `tawny:shortcut-get`, `-set`, `tawny:power`, `tawny:crash-notice` | Recording itself always stays in the main window's renderer; main only relays. |

## From microphone to summary

1. **Record** (`src/recording/`). The pre-recording check picks the microphone and the source. With *Microphone and system audio*, the renderer mixes the microphone and the helper's system audio into a two-channel recording (`capture.ts`, `sysaudio.ts`). Watchers in `src/detect/` stop the recording on long silence, at the calendar end time, or at the maximum length. They also stop it when the Mac sleeps or the meeting app releases the microphone.
2. **Transcribe** (`src/transcript/whisper.ts`). The audio is converted to 16 kHz WAV and posted to `whisper-server` (`no_context`, `suppress_nst`; the server runs with Silero VAD). Segments with high no-speech probability and low log-probability, and segments repeating the previous one, are dropped.
   For a two-channel recording, each channel is one track (#287). Each track has its own segments and its own language (`note.trackLang`, `src/data/meeting-lang.ts`). By default, the app detects the language of the other people (#363). The two tracks share one whisper-server and one queue. This applies to the live transcript (`src/transcript/live.ts`) and to the transcription after the recording. Lines are in the order of their start times.
   `src/transcript/bleed.ts` finds the sound of the other people in the microphone channel and mutes it. `dropEcho` in `whisper-lines.ts` then removes a microphone line that repeats the other people. Three conditions must be true. Most of the line is inside the time when they speak. The same words are almost adjacent in their line. The microphone does not differ clearly from the system channel at that time (`Bleed.maybe`).
3. **Who spoke** (`src/transcript/channels.ts`). The track gives the speaker: microphone = the user, system = "Other side". Optional diarisation (`src/transcript/diarize.ts`) then splits the other side into "Other side 1, 2…".
   **Corrections** (`src/transcript/edit.ts`, #153). The user can edit a line's text and change one line's speaker (or the run of following lines by the same speaker). The user can also add a speaker (id `u-…`, never `spkN`). Find & replace uses the same diacritic folding as search. Edits change the line array in place and set a 5th tuple element (1 = text, 2 = speaker). Merging turns keeps this element. Diarisation skips lines with flag 2. Re-transcribing asks before it discards edited lines. Edits drop the summary's chunk cache. After more than 2 edited lines, the Summary tab offers to summarise again. A replace-all of 2 or more matches offers to add the word to `recording.vocab`, which whisper gets as its `prompt`.
4. **Summarise** (`src/ai/`). `summary.ts` builds the prompt from notes and transcript, splitting long transcripts into chunks that are summarised and merged. `llm.ts` calls Ollama or an OpenAI-compatible local server through the main-process HTTP proxy, or a cloud provider through `tawny:ai-chat`. The JSON reply becomes the overview, key points, decisions, action items, open questions and a folder suggestion. Each run is kept as a version (`versions.ts`).

## Storage

| Data | Where | Code |
| --- | --- | --- |
| Notes, transcripts, summaries, tasks (desktop) | `<userData>/notes/`: `<id>.json` (note without transcript), `<id>.t.json` (transcript), `index.json` (order), `journal.json` (batch being applied). Each save sends only the notes that changed (#160). Deleted notes stay in `trash/` for 30 days, with `deletedAt` (#316) | `electron/notes-store.ts`, `src/data/notes-store.ts`, `src/data/save.ts` |
| Folders, templates, settings (and notes in the web build) | `localStorage` key `tawny-v1`, versioned schema with migrations. On desktop it holds `notesStore: 'files'` and no notes | `src/data/store.ts`, `src/data/migrate.ts` |
| Old `tawny-v1` with notes, kept until the next successful launch after moving notes to files | `localStorage` key `tawny-v1-premigrate` (when it fits) and `<userData>/notes-premigrate.json` | `src/data/store.ts`, `electron/notes-store.ts` |
| Unsaved typing (crash safety) | `localStorage` key `tawny-draft-v1` | `src/data/store.ts`, `src/data/save.ts` |
| Audio recordings | IndexedDB database `tawny-audio` | `src/data/audio-db.ts` |
| Recording in progress (crash safety, #303) | IndexedDB database `tawny-audio`: `pending-0`, `pending-1`… (5 seconds of audio each) and `pending-meta` (note, format, channels, seconds). Each part and `pending-meta` are written in one transaction. If an earlier recording is not saved yet, the next one uses `pending1-…`, `pending2-…` (#405). Data from 0.3.4 has no `pending-meta` | `src/recording/capture.ts`, `src/recording/recovery.ts` |
| Encrypted API keys, Slack webhooks, Notion token | `<userData>/secrets.json`, encrypted with Electron `safeStorage` (Keychain on macOS) | `electron/main.ts` |
| Local servers that the app started (#400): pid, start time, path, arguments. At launch, main stops the servers of a run that ended suddenly | `<userData>/servers.json` | `electron/server-pids.ts` |
| whisper port of the last run | `<userData>/whisper.json` | `electron/whisper-port.ts` |
| Logs | `<userData>/logs/whisper-server.log`, `diarize.log`, `agent.log`, `quit.log` (only after a forced quit) | `electron/whisper.ts`, `electron/diarize.ts`, `electron/agents.ts`, `electron/main.ts`, `electron/quit-guard.ts` |
| Local agents: custom commands, approved folders, first-run consent | `<userData>/agents.json` (0600, not in localStorage so backups never carry it) | `electron/agents.ts` |
| Voice samples of named people (#154): embeddings, names, note ids | `<userData>/voices.json` (0600, exists only while the switch is on, not in backups) | `electron/voice-store.ts` |
| Snapshot of every `localStorage` key while Local Storage is rewritten after a delete (removed when the rewrite finishes; read back on the next launch if the app stopped half-way) | `<userData>/storage-rescue.json` (0600) | `electron/storage-compact.ts`, `src/data/compact.ts` |

`<userData>` is `~/Library/Application Support/Tawny/` on macOS (Electron names it after `productName` in `package.json`). The browser storage is inside it. The packaged app uses the `app://tawny` origin, and `npm run electron:dev` uses the Vite address. Thus the two do not share data. **Delete all data** in Settings asks main to clear storage, caches and logs (`electron/wipe.ts`). Some actions ask main to rewrite Local Storage: delete a note permanently, clear a transcript, or replace a recording. A reset of the sample data and a restored backup do this too. Main calls `clearStorageData`, then the renderer writes the remaining keys back (`src/data/compact.ts`). This is necessary because `localStorage.setItem` leaves the old text in the LevelDB log until a compaction.

## Security boundaries

- **Renderer isolation:** sandboxed renderers with context isolation, no Node.js integration and web security on, a narrow preload API, sender checks on every IPC channel.
- **Keys:** the renderer sends a key once, when it connects. Main stores the key encrypted and is the only process that uses it. Results and errors never echo the key or the raw provider reply.
- **Local servers:** the main-process HTTP proxy only reaches `localhost`/`127.0.0.1` and refuses redirects. whisper-server listens on `127.0.0.1` behind a random request path per launch, because whisper.cpp answers any origin and has a `/load` endpoint.
- **Packaged app hardening:** Electron fuses turn off `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` and `--inspect`, and enforce a hash-checked `app.asar` (`electron-builder.yml`, checked by `scripts/check-packaged-launch.mjs`). `electron/launch-guard.ts` drops development switches and `TAWNY_*` variables.
- **Child processes:** the helper and diarisation run with fixed arguments chosen by main; the helper exits when main's stdin closes. During a quit on macOS and Linux, a bash script (`electron/quit-guard.ts`) runs outside the app. If the main thread is blocked for 12 seconds, the script stops the app and its processes (#137).
- **Cloud providers** receive meeting content only when the user chooses one of their models. There is no app-wide block (#275).

## Build and packaging

`npm run dist:mac` (see `package.json`) does these steps in order:

1. Bundle `whisper-server`, its libraries, and the VAD model (`scripts/whisper-bundle.mjs`). The packaged app has no whisper model (#56).
2. Build and sign `tawny-helper`.
3. Download the diarisation models and sherpa-onnx, and check them by SHA-256 (`scripts/fetch-diarize.mjs`). Only the sherpa-onnx binary goes into the app. The models are for development and checks only (#56).
4. Build the icons, the renderer, and the main process.
5. Run electron-builder (`electron-builder.yml`, ad-hoc signed, hardened runtime, not notarised).
6. Check the bundle and launch it once.

The user downloads the whisper and diarisation models in the app, into `<userData>/models/whisper` and `<userData>/models/diarize`. The user can also import a model file from disk. Third-party components are listed in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

## Tests

- `tests/unit/` (Vitest, jsdom): data, AI, recording, scripts, main-process modules with fakes.
- `tests/e2e/` (Playwright): the web build against `vite preview`, parity screenshots against the prototype, and an offline run. It also has Electron specs (`tests/e2e/electron/`) with a fake keychain, fake helper, and fake whisper server.
