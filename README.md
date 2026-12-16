# Tawny

Tawny records your meetings, turns speech into text, and summarises each meeting into key points, decisions, and action items. This page is for people who want to install Tawny, and for developers who want to build it from source.

Tawny runs on your own computer:

- Speech recognition uses [whisper.cpp](https://github.com/ggml-org/whisper.cpp) on your machine.
- Notes and recordings stay on your disk.
- There is no Tawny server.

![Tawny: the summary of a meeting with key points, decisions and action items](docs/media/en-summary.png)

**[Watch the demo video (MP4, 37 s)](https://github.com/quangphung218/tawny/releases/latest/download/Tawny-demo.mp4)** · [GIF, 10 s](docs/media/demo.gif). The demo shows these screens in order:

Home → recording → transcript → summary → action items → ask across meetings → images and diagrams → AI models.

> **Status: beta.** Tawny is a personal project in active development. The interface is in Vietnamese today; English is in progress. Expect rough edges and back up your notes with **Settings › Data › Backup**.

## Contents

- [Privacy](#privacy)
- [Install](#install)
- [Screens](#screens)
- [Features by operating system](#features-by-operating-system)
- [Choose a summary model](#choose-a-summary-model)
- [Build from source](#build-from-source)
- [Documentation](#documentation)
- [Contributing, security and licence](#contributing-security-and-licence)

## Privacy

- **Audio, transcripts, and notes stay on your computer.** Tawny stores them in the app's own data folder. Tawny uploads nothing unless you choose a cloud model.
- **Speech to text runs locally** with whisper.cpp, bundled with the app. It works offline.
- **Summaries use the model you choose.** With a local model ([Ollama](https://ollama.com) or LM Studio), nothing leaves your machine. With a cloud provider (OpenAI, Anthropic, Google Gemini), Tawny sends the notes, the transcript and the text in screenshots of the meeting to that provider. The provider bills your API key. The **Local only** switch is on by default and blocks cloud providers.
- **API keys** are encrypted with the operating system's secure storage (macOS Keychain). They never reach the app's web page.
- **No telemetry, no accounts.** Tawny does not phone home.
- Tell the people in the meeting before you record. Tawny asks you to confirm this before each recording. It can also copy a ready-made notice for the meeting chat.

## Install

Download the latest build from [GitHub Releases](https://github.com/quangphung218/tawny/releases). The builds are **not signed** with a paid developer certificate yet. Thus your operating system shows a warning the first time you open them.

### macOS (Apple Silicon, macOS 13 or later)

1. Open the `.dmg` and drag the app into **Applications**.
2. Open the app. The first time, macOS says the app "cannot be opened" or "is damaged".
3. Open **System Settings › Privacy & Security**. Scroll down and click **Open Anyway** next to the app's name, then confirm.
4. If no button appears, run this command once in Terminal. Change the name if your app has a different name:

   ```bash
   xattr -dr com.apple.quarantine /Applications/Tawny.app
   ```

   Then open the app again.

5. Allow the microphone when macOS asks.
6. To record the other side of an online meeting, choose **Microphone and system audio** as the source. Then allow system audio capture (macOS 14.2 or later).

### Ubuntu (22.04 or later, x64)

Download the AppImage or the .deb from the [latest release](https://github.com/quangphung218/tawny/releases/latest):

- **AppImage:** `chmod +x Tawny-*.AppImage`, then run it. Ubuntu 22.04+ may need `sudo apt install libfuse2`.
- **.deb:** `sudo apt install ./Tawny-*.deb`.

### Windows (10 or 11, x64)

Windows builds are in progress. When a release lists them, run the `Setup` `.exe`. SmartScreen warns about an unrecognised app: click **More info › Run anyway**.

## Screens

| | | |
| --- | --- | --- |
| [<img src="docs/media/en-home.png" width="260" alt="Home">](docs/media/en-home.png)<br>Home | [<img src="docs/media/en-recording.png" width="260" alt="Recording">](docs/media/en-recording.png)<br>Recording | [<img src="docs/media/en-transcript.png" width="260" alt="Transcript">](docs/media/en-transcript.png)<br>Transcript |
| [<img src="docs/media/en-summary.png" width="260" alt="Summary">](docs/media/en-summary.png)<br>Summary | [<img src="docs/media/en-tasks.png" width="260" alt="Action items">](docs/media/en-tasks.png)<br>Action items | [<img src="docs/media/en-ai-models.png" width="260" alt="AI models">](docs/media/en-ai-models.png)<br>AI models |
| [<img src="docs/media/en-home-dark.png" width="260" alt="Home, dark theme">](docs/media/en-home-dark.png)<br>Dark theme | [<img src="docs/media/en-summary-dark.png" width="260" alt="Summary, dark theme">](docs/media/en-summary-dark.png)<br>Summary, dark | [<img src="docs/media/en-templates.png" width="260" alt="Templates">](docs/media/en-templates.png)<br>Templates |
| [<img src="docs/media/en-ask.png" width="260" alt="Ask across meetings">](docs/media/en-ask.png)<br>Ask across meetings | [<img src="docs/media/en-media.png" width="260" alt="Images and diagrams in a note">](docs/media/en-media.png)<br>Images and diagrams | [<img src="docs/media/en-mic-warning.png" width="260" alt="Silent microphone warning">](docs/media/en-mic-warning.png)<br>Silent mic warning |
| [<img src="docs/media/en-whisper-models.png" width="160" alt="Whisper models">](docs/media/en-whisper-models.png)<br>Whisper models (desktop) | [<img src="docs/media/en-agents.png" width="260" alt="Local agents">](docs/media/en-agents.png)<br>Local agents (desktop) | [<img src="docs/media/en-meeting-popup.png" width="220" alt="Floating meeting popup">](docs/media/en-meeting-popup.png)<br>Meeting popup (desktop) |

The screenshots use the app's sample data. The Vietnamese versions (`vi-*.png`) illustrate [the Vietnamese guide](docs/huong-dan-su-dung.md). The command `npm run docs:shots` makes these files again:

- The screenshots in `docs/media/`. Electron takes the desktop screenshots.
- The demo GIF.
- The demo MP4 in `release/docs/`, if ffmpeg is installed. This file is not committed: each tagged release attaches `Tawny-demo.mp4`.

## Features by operating system

| Feature | macOS | Ubuntu | Windows |
| --- | --- | --- | --- |
| Record from the microphone, pause, bookmarks | Yes | In progress | In progress |
| Local transcription (whisper.cpp; speech model downloaded in the app, 60 MB–1.6 GB) | Yes (Metal GPU) | In progress | In progress |
| Summaries, action items, Q&A with Ollama, LM Studio or cloud providers | Yes | In progress | In progress |
| Record system audio (the other side of Zoom, Meet, Teams) | macOS 14.2+ | Not yet | Not yet |
| "You" / "Other side" speaker split for mic + system audio recordings | Yes | Not yet | Not yet |
| Speaker diarisation (sherpa-onnx, on device) | Yes | Not yet | Not yet |
| Meetings from the local calendar | Yes (Calendar app, including Google and Outlook accounts added there) | Not yet | Not yet |
| Send action items to Apple Reminders | Yes | No | No |
| Prompt to record when a meeting app starts using the microphone | macOS 14+ | Not yet | Not yet |
| Menu bar icon and floating meeting prompt | Yes | Not yet | Not yet |
| Import audio files, export Markdown, text, subtitles (.srt) | Yes | In progress | In progress |
| Write a document from a template (minutes, PRD, ADR, weekly report), export Markdown or PDF | Yes | In progress | In progress |
| Images, screenshots during recording and Mermaid diagrams in notes, export as .zip | Yes | In progress | In progress |
| Capture slides automatically from the meeting window | Yes | In progress | In progress |
| Read text in screenshots on the device, for summaries and search | Yes | No | No |
| Import folder: recordings saved there become notes (iCloud Drive on Mac) | Yes | In progress | In progress |
| Share a meeting as one .html page, or as PDF | Yes | In progress | In progress |

A web build (`npm run dev`) also runs in Chrome, so you can try the interface. It has no bundled whisper and cannot call cloud providers.

## Choose a summary model

Tawny does not pick a model for you. Open **Model AI** in the sidebar, then choose one of these options:

- **Local (recommended):**
  1. Install [Ollama](https://ollama.com/download).
  2. Run `ollama pull qwen2.5:7b` (or another model).
  3. Choose **Ollama** and click **Connect**.
  4. Pick the model and click **Save**.

  LM Studio works the same way (`http://localhost:1234/v1`).
- **Cloud:**
  1. Turn off **Local only**.
  2. Choose Google, OpenAI, or Anthropic.
  3. Paste an API key and click **Connect**.
  4. Pick a model and save.

Tawny splits a long meeting into parts. It summarises each part, then merges the summaries. The [user guide](docs/user-guide.md) covers every screen.

## Build from source

Before you begin, install these tools:

- Node.js 20+.
- For the desktop app on macOS: Xcode Command Line Tools (`xcode-select --install`) and cmake (`brew install cmake`).

```bash
git clone https://github.com/quangphung218/tawny.git
cd tawny
npm install
npx playwright install chromium   # for end-to-end tests and icon generation

npm run dev            # web build at http://localhost:5173, no whisper
npm run whisper:dev    # once: build whisper.cpp and download a model for the desktop app
npm run electron:dev   # desktop app from source
npm run dist:mac       # package an Apple Silicon .app and .dmg into release/
```

Checks: `npm run typecheck`, `npm test` (Vitest), `npm run test:e2e` (Playwright). More pages for developers:

- [CONTRIBUTING.md](CONTRIBUTING.md) explains the workflow.
- [docs/architecture.md](docs/architecture.md) explains how the parts of the app work together.
- [docs/phat-trien.md](docs/phat-trien.md) is a longer developer guide in Vietnamese.
- [docs/writing-style.md](docs/writing-style.md) gives the writing rules for the docs.

## Documentation

| Page | For |
| --- | --- |
| [docs/user-guide.md](docs/user-guide.md) | Using the app (English) |
| [docs/huong-dan-su-dung.md](docs/huong-dan-su-dung.md) | Using the app (Vietnamese) |
| [docs/architecture.md](docs/architecture.md) | How the app is built: processes, IPC, whisper, diarisation, storage |
| [docs/desktop.md](docs/desktop.md) | Desktop technical reference (Vietnamese) |
| [docs/README.md](docs/README.md) | Index of all docs, including the original spec and historical reports (Vietnamese) |
| [docs/writing-style.md](docs/writing-style.md) | How to write and check the docs |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version |

## Contributing, security and licence

- Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).
- Report security problems privately as [SECURITY.md](SECURITY.md) describes. Do not report them in public issues.
- Tawny is licensed under the [Apache License 2.0](LICENSE). Copyright 2026 Quang Phung.
- The packaged app includes third-party software and models under their own permissive licences. [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists them.
