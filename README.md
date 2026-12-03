# Tawny

Tawny records your meetings, turns speech into text and summarises them into key points, decisions and action items. Everything runs on your own computer: speech recognition uses [whisper.cpp](https://github.com/ggml-org/whisper.cpp) on your machine, notes and recordings stay on your disk, and there is no Tawny server.

> **Status: beta.** Tawny is a personal project in active development. The interface is in Vietnamese today (the app was first called *Cú Nốt*, and some screens and file names still use that name); English is in progress. Expect rough edges and back up your notes with **Settings › Data › Backup**.

## Contents

- [Privacy](#privacy)
- [Install](#install)
- [Features by operating system](#features-by-operating-system)
- [Choose a summary model](#choose-a-summary-model)
- [Build from source](#build-from-source)
- [Documentation](#documentation)
- [Contributing, security and licence](#contributing-security-and-licence)

## Privacy

- **Audio, transcripts and notes stay on your computer.** They are stored in the app's own data folder; nothing is uploaded unless you choose a cloud model.
- **Speech to text runs locally** with whisper.cpp, bundled with the app. It works offline.
- **Summaries use the model you choose.** With a local model ([Ollama](https://ollama.com) or LM Studio) nothing leaves your machine. With a cloud provider (OpenAI, Anthropic, Google Gemini) the notes and transcript of the meeting you summarise are sent to that provider and billed to your API key. The **Local only** switch, on by default, blocks cloud providers.
- **API keys** are encrypted with the operating system's secure storage (macOS Keychain) and never reach the app's web page.
- **No telemetry, no accounts.** Tawny does not phone home.
- Tell the people in the meeting before you record. Tawny asks you to confirm this before each recording, and can copy a ready-made notice for the meeting chat.

## Install

Download the latest build from [GitHub Releases](https://github.com/quangphung218/hootnote/releases). Builds are **not signed** with a paid developer certificate yet, so your operating system warns you the first time you open them.

### macOS (Apple Silicon, macOS 13 or later)

1. Open the `.dmg` and drag the app into **Applications**.
2. The first time, macOS says the app "cannot be opened" or "is damaged". Open **System Settings › Privacy & Security**, scroll down and click **Open Anyway** next to the app's name, then confirm. If no button appears, run this once in Terminal (adjust the name to the app you installed) and open the app again:

   ```bash
   xattr -dr com.apple.quarantine /Applications/CuNot.app
   ```

3. Allow the microphone when asked. To record the other side of an online meeting, choose **Microphone and system audio** as the source and allow system audio capture (macOS 14.2 or later).

### Ubuntu (22.04 or later, x64)

Linux builds are being added; once a release lists them:

- **AppImage:** `chmod +x Tawny-*.AppImage`, then run it. Ubuntu 22.04+ may need `sudo apt install libfuse2`.
- **.deb:** `sudo apt install ./tawny_*.deb`.

### Windows (10 or 11, x64)

Windows builds are being added; once a release lists them, run the `Setup` `.exe`. SmartScreen warns about an unrecognised app: click **More info › Run anyway**.

## Features by operating system

| Feature | macOS | Ubuntu | Windows |
| --- | --- | --- | --- |
| Record from the microphone, pause, bookmarks | Yes | In progress | In progress |
| Local transcription (whisper.cpp, bundled) | Yes (Metal GPU) | In progress | In progress |
| Summaries, action items, Q&A with Ollama, LM Studio or cloud providers | Yes | In progress | In progress |
| Record system audio (the other side of Zoom, Meet, Teams) | macOS 14.2+ | Not yet | Not yet |
| "You" / "Other side" speaker split for mic + system audio recordings | Yes | Not yet | Not yet |
| Speaker diarisation (sherpa-onnx, on device) | Yes | Not yet | Not yet |
| Meetings from the local calendar | Yes (Calendar app, including Google and Outlook accounts added there) | Not yet | Not yet |
| Prompt to record when a meeting app starts using the microphone | macOS 14+ | Not yet | Not yet |
| Menu bar icon and floating meeting prompt | Yes | Not yet | Not yet |
| Import audio files, export Markdown, text, subtitles (.srt) | Yes | In progress | In progress |

A web build (`npm run dev`) also runs in Chrome for trying the interface; it has no bundled whisper and cannot call cloud providers.

## Choose a summary model

Tawny does not pick a model for you. Open **Model AI** in the sidebar:

1. **Local (recommended):** install [Ollama](https://ollama.com/download), run `ollama pull qwen2.5:7b` (or another model), choose **Ollama**, click **Connect**, pick the model and **Save**. LM Studio works the same way (`http://localhost:1234/v1`).
2. **Cloud:** turn off **Local only**, choose Google, OpenAI or Anthropic, paste an API key, **Connect**, pick a model and save.

Long meetings are split into parts, summarised part by part and merged. The [user guide](docs/user-guide.md) covers every screen.

## Build from source

You need Node.js 20+ and, for the desktop app on macOS, Xcode Command Line Tools (`xcode-select --install`) and cmake (`brew install cmake`).

```bash
git clone https://github.com/quangphung218/hootnote.git
cd hootnote
npm install
npx playwright install chromium   # for end-to-end tests and icon generation

npm run dev            # web build at http://localhost:5173, no whisper
npm run whisper:dev    # once: build whisper.cpp and download a model for the desktop app
npm run electron:dev   # desktop app from source
npm run dist:mac       # package an Apple Silicon .app and .dmg into release/
```

Checks: `npm run typecheck`, `npm test` (Vitest), `npm run test:e2e` (Playwright). [CONTRIBUTING.md](CONTRIBUTING.md) explains the workflow; [docs/architecture.md](docs/architecture.md) explains how the pieces fit together. A longer developer guide in Vietnamese is in [docs/phat-trien.md](docs/phat-trien.md).

## Documentation

| Page | For |
| --- | --- |
| [docs/user-guide.md](docs/user-guide.md) | Using the app (English) |
| [docs/huong-dan-su-dung.md](docs/huong-dan-su-dung.md) | Using the app (Vietnamese) |
| [docs/architecture.md](docs/architecture.md) | How the app is built: processes, IPC, whisper, diarisation, storage |
| [docs/desktop.md](docs/desktop.md) | Desktop technical reference (Vietnamese) |
| [docs/README.md](docs/README.md) | Index of all docs, including the original spec and historical reports (Vietnamese) |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version |

## Contributing, security and licence

- Contributions are welcome: read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).
- Report security problems privately as described in [SECURITY.md](SECURITY.md), not in public issues.
- Tawny is licensed under the [Apache License 2.0](LICENSE). Copyright 2026 Quang Phung. The packaged app includes third-party software and models under their own permissive licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
